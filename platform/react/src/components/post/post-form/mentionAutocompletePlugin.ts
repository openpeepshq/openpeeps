import { $getSelection, $isRangeSelection, type LexicalEditor } from 'lexical';
import {
  createActiveEditorSubscription$,
  realmPlugin,
  type RealmPlugin,
} from '@mdxeditor/editor';
import {
  EditorView,
  keymap,
  type KeyBinding,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import type { Extension } from '@codemirror/state';

import { mentionTriggerFrom, type MentionTrigger } from './mentionAutocomplete';

export interface MentionAutocompleteState {
  trigger: MentionTrigger;
  caretRect: DOMRect;
}

/**
 * Per-editor mention state. Each RichMarkdownEditor instance gets its own
 * state object keyed by a unique editor ID (Symbol) to avoid cross-editor
 * contamination (e.g., DM composer + create-conversation dialog both mounted).
 */
interface EditorMentionState {
  current: MentionAutocompleteState | null;
  editor: LexicalEditor | null;
  /** The live CodeMirror view while source mode is mounted, else null. */
  sourceView: EditorView | null;
  /** Keyboard handlers shared by both surfaces (move/insert/close). */
  handlers: {
    moveSelection: (delta: number) => void;
    insertSelected: () => void;
  };
  listeners: Set<() => void>;
}

const editorStates = new Map<symbol, EditorMentionState>();

export function getEditorState(editorId: symbol): EditorMentionState {
  let state = editorStates.get(editorId);
  if (!state) {
    state = {
      current: null,
      editor: null,
      sourceView: null,
      handlers: { moveSelection: () => {}, insertSelected: () => {} },
      listeners: new Set(),
    };
    editorStates.set(editorId, state);
  }
  return state;
}

/**
 * Drops the per-editor state once its `RichMarkdownEditor` unmounts: the map
 * is module-level, so without this every visited composer screen would leave
 * a stale state object (with its listener set) resident for the session.
 */
export function releaseEditorState(editorId: symbol): void {
  editorStates.delete(editorId);
}

function notify(state: EditorMentionState) {
  for (const listener of state.listeners) listener();
}

function close(state: EditorMentionState) {
  if (state.current === null) return;
  state.current = null;
  notify(state);
}

/**
 * Replaces the partial `@token` before the collapsed selection with
 * `@handle ` inside a single Lexical update (one undo step). Returns whether
 * a mention was actually inserted, so the caller only closes the dropdown
 * when the pick landed.
 */
export const insertMentionIntoRichEditor = (
  editorId: symbol,
  handle: string,
): boolean => {
  const state = getEditorState(editorId);
  const editor = state.editor;
  if (!editor) return false;
  let inserted = false;
  editor.update(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;
    const anchor = selection.anchor;
    if (anchor.type !== 'text') return;
    const textNode = anchor.getNode();
    const offset = anchor.offset;
    const trigger = mentionTriggerFrom(
      textNode.getTextContent().slice(0, offset),
    );
    if (!trigger) return;
    textNode.spliceText(
      trigger.tokenStart,
      offset - trigger.tokenStart,
      `@${handle} `,
      true,
    );
    inserted = true;
  });
  if (inserted) close(state);
  return inserted;
};

const caretRectFromSelection = (): DOMRect | null => {
  const domSelection = window.getSelection();
  if (!domSelection || domSelection.rangeCount === 0) return null;
  const rect = domSelection.getRangeAt(0).getBoundingClientRect();
  if (!Number.isNaN(rect.top) && (rect.width > 0 || rect.height > 0)) {
    return rect;
  }
  const node = domSelection.anchorNode;
  const el = node instanceof HTMLElement ? node : node?.parentElement;
  return el ? el.getBoundingClientRect() : null;
};

/**
 * Source-surface trigger detection: mirrors the live `@token` before the
 * CodeMirror caret into the per-editor state, exactly like the rich
 * surface. `null` (caret outside a token, or no caret position) closes the
 * dropdown, so a dropdown opened in rich mode goes stale-proof when the
 * caret leaves the token in source mode.
 */
const updateSourceTriggerState = (
  state: EditorMentionState,
  view: EditorView,
): void => {
  const head = view.state.selection.main.head;
  const before = view.state.doc.sliceString(0, head);
  const trigger = mentionTriggerFrom(before);
  const line = view.state.doc.lineAt(head);
  const rect = view.coordsAtPos(line.from);
  if (!trigger || !rect) {
    close(state);
    return;
  }
  // CM's `Rect` ({left,right,top,bottom}) → `DOMRect` so the shared
  // per-editor state carries one caret-rect shape across both surfaces.
  const caretRect = new DOMRect(
    rect.left,
    rect.top,
    rect.right - rect.left,
    rect.bottom - rect.top,
  );
  const prev = state.current;
  if (
    prev?.trigger.query === trigger.query &&
    prev?.trigger.tokenStart === trigger.tokenStart &&
    prev.caretRect.top === caretRect.top &&
    prev.caretRect.left === caretRect.left
  ) {
    return;
  }
  state.current = { trigger, caretRect };
  notify(state);
};

/**
 * Inserts the picked handle into the CodeMirror document, replacing the
 * live `@token` before the caret. Returns whether the insert landed.
 */
const insertMentionIntoSourceEditor = (
  view: EditorView,
  handle: string,
): boolean => {
  const head = view.state.selection.main.head;
  const before = view.state.doc.sliceString(0, head);
  const trigger = mentionTriggerFrom(before);
  if (!trigger) return false;
  // `before` is the doc text from start to the caret, so `trigger.tokenStart`
  // is already an absolute document position.
  view.dispatch({
    changes: {
      from: trigger.tokenStart,
      to: head,
      insert: `@${handle} `,
    },
    selection: { anchor: trigger.tokenStart + handle.length + 2 },
    userEvent: 'input',
  });
  return true;
};

/**
 * Inserts the picked handle into whichever surface is active — the source
 * CodeMirror view when one is mounted, otherwise the rich Lexical editor.
 * Closes the dropdown (plugin state) only when the insert landed, so a
 * stale trigger that no longer matches leaves the dropdown open for the
 * user to react.
 */
export const insertMentionIntoActiveSurface = (
  editorId: symbol,
  handle: string,
): boolean => {
  const state = getEditorState(editorId);
  const inserted = state.sourceView
    ? insertMentionIntoSourceEditor(state.sourceView, handle)
    : insertMentionIntoRichEditor(editorId, handle);
  if (inserted) close(state);
  return inserted;
};

/**
 * Key bindings for the dropdown while it is open over the source surface.
 * `stopPropagation: true` stops the event at CM's own keydown, so mdxeditor's
 * outer handlers and Lexical never see the key. When the dropdown is closed
 * the commands are no-ops and the event propagates as usual.
 */
const sourceMentionKeymap = (
  state: EditorMentionState,
): readonly KeyBinding[] => [
  {
    key: 'ArrowDown',
    run: (view) => {
      if (state.current === null) return false;
      updateSourceTriggerState(state, view);
      state.handlers.moveSelection(1);
      return true;
    },
    stopPropagation: true,
  },
  {
    key: 'ArrowUp',
    run: (view) => {
      if (state.current === null) return false;
      updateSourceTriggerState(state, view);
      state.handlers.moveSelection(-1);
      return true;
    },
    stopPropagation: true,
  },
  {
    key: 'Enter',
    run: () => {
      if (state.current === null) return false;
      state.handlers.insertSelected();
      return true;
    },
    stopPropagation: true,
  },
  {
    key: 'Tab',
    run: () => {
      if (state.current === null) return false;
      state.handlers.insertSelected();
      return true;
    },
    stopPropagation: true,
  },
  {
    key: 'Escape',
    run: () => {
      if (state.current === null) return false;
      close(state);
      return true;
    },
    stopPropagation: true,
  },
];

/**
 * CodeMirror extension for the source surface. The `ViewPlugin` registers
 * the live view in the per-editor state on construction (and clears it on
 * destroy, so the shared insert handler targets the rich editor again once
 * source mode unmounts). Mounting it closes any rich-surface trigger (a
 * stale dropdown must not linger over the CM surface) and the update
 * listener then mirrors the live `@token` + caret rect into the same state
 * the rich surface uses, so one dropdown serves both surfaces. Inject via
 * `diffSourcePlugin({ codeMirrorExtensions: [...] })`.
 */
export const createMentionAutocompleteSourceExtension = (
  editorId: symbol,
): Extension => {
  const state = getEditorState(editorId);
  return [
    ViewPlugin.fromClass(
      class {
        readonly view: EditorView;
        constructor(view: EditorView) {
          this.view = view;
          state.sourceView = view;
          // Entering source mode invalidates any rich-surface trigger, so a
          // dropdown opened in rich mode does not stay stale over the CM
          // surface; the update listener re-opens it if the new caret is in
          // a live token.
          close(state);
        }
        update(update: ViewUpdate) {
          if (
            update.selectionSet ||
            update.docChanged ||
            update.viewportChanged
          ) {
            updateSourceTriggerState(state, update.view);
          }
        }
        destroy() {
          if (state.sourceView === this.view) {
            state.sourceView = null;
            close(state);
          }
        }
      },
    ),
    keymap.of(sourceMentionKeymap(state)),
  ];
};

/**
 * Wires the shared pick/keyboard handlers from the hook into the per-editor
 * state. Called from the `RichMarkdownEditor` bridge effect so the handlers
 * always call the latest `pick` / `moveSelection` closures without
 * re-creating the plugin.
 */
export const setMentionAutocompleteHandlers = (
  editorId: symbol,
  handlers: EditorMentionState['handlers'],
): void => {
  const state = getEditorState(editorId);
  state.handlers = handlers;
};

/**
 * Factory that creates a realmPlugin for a specific editor instance.
 * Each editor gets its own isolated mention state.
 */
export const createMentionAutocompletePlugin = (
  editorId: symbol,
): RealmPlugin => {
  const state = getEditorState(editorId);
  return realmPlugin({
    init(realm) {
      realm.pub(createActiveEditorSubscription$, (editor: LexicalEditor) => {
        state.editor = editor;
        return editor.registerUpdateListener(({ editorState }) => {
          editorState.read(() => {
            const selection = $getSelection();
            if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
              close(state);
              return;
            }
            const anchor = selection.anchor;
            let text = '';
            if (anchor.type === 'text') {
              text = anchor.getNode().getTextContent().slice(0, anchor.offset);
            } else if (anchor.type === 'element') {
              const parent = anchor.getNode();
              text =
                typeof parent.getTextContent === 'function'
                  ? parent.getTextContent().slice(0, anchor.offset)
                  : '';
            }
            const trigger = mentionTriggerFrom(text);
            if (!trigger) {
              close(state);
              return;
            }
            const caretRect = caretRectFromSelection();
            if (!caretRect) {
              close(state);
              return;
            }
            const prev = state.current;
            if (
              prev?.trigger.query === trigger.query &&
              prev?.trigger.tokenStart === trigger.tokenStart
            ) {
              return;
            }
            state.current = { trigger, caretRect };
            notify(state);
          });
        });
      });
    },
  })();
};
