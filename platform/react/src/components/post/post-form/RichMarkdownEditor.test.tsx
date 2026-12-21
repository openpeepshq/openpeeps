/**
 * Re-sync contract against the *real* @mdxeditor/editor (not the stub in
 * OpenpeepsRichMarkdownInput.test.tsx). `MDXEditor.setMarkdown` replaces the
 * document with `muteChange$` set, so it must update the contenteditable
 * without firing `onChange`; the input relies on that to re-sync a refused
 * edit without entering a change loop.
 */
/** @vitest-environment jsdom */
import * as React from 'react';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { useMediaUpload, useSearchProfiles } = vi.hoisted(() => ({
  useMediaUpload: vi.fn(),
  useSearchProfiles: vi.fn(),
}));

vi.mock('../../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: { useMediaUpload, useSearchProfiles },
  }),
}));

vi.mock('../../../i18n', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? key,
}));

vi.mock('../../../lib/canvasUtils', () => ({
  convertToWebpIfHeic: vi.fn(async (file: File) => file),
  normalizeSvgFile: vi.fn(async (file: File) => file),
}));

import { isPageReloadBlocked } from '../../../pwa/pageReload';
// The dropdown rows render the real ProfileCard, which needs a live
// ServerDataProvider; the autocomplete tests only care that a row exists
// per profile and that picking it inserts the handle.
vi.mock('../../profile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../profile')>();
  return {
    ...actual,
    ProfileCard: ({
      profile,
      onSelect,
    }: {
      profile: { handle: string };
      onSelect?: (profile: { handle: string }) => void;
    }) =>
      createElement(
        'button',
        {
          type: 'button',
          'data-testid': `mention-profile-${profile.handle}`,
          onClick: () => onSelect?.(profile),
        },
        `@${profile.handle}`,
      ),
  };
});

import {
  RichMarkdownEditor,
  type RichMarkdownEditorHandle,
} from './RichMarkdownEditor';
import { EditorView } from '@codemirror/view';

// mdxeditor schedules its change pipeline through the gurx realm on the
// microtask queue; flush a few ticks after each editor mutation.
const flush = async () => {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

describe('RichMarkdownEditor re-sync (real mdxeditor)', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    useMediaUpload.mockReturnValue({ upload: vi.fn() });
    // Mirror the real hook's `enabled` semantics: a disabled query returns
    // no data (TanStack leaves `data` undefined), so an idle editor can
    // never leak results into the dropdown.
    useSearchProfiles.mockImplementation(
      (query: string, _limit?: number, options?: { enabled?: boolean }) => ({
        data: options?.enabled && query ? { pages: [] } : undefined,
      }),
    );
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
  });

  it('blocks page reloads while mounted', async () => {
    expect(isPageReloadBlocked()).toBe(false);
    await act(async () => {
      root!.render(
        createElement(RichMarkdownEditor, { value: '', onChange: vi.fn() }),
      );
    });
    expect(isPageReloadBlocked()).toBe(true);
    act(() => {
      root!.render(null);
    });
    expect(isPageReloadBlocked()).toBe(false);
  });

  // Review r5 item 5: the closed editor never renders a bare listbox, and
  // (item 4) an idle editor never searches (asserted after the mount call
  // above: the mock itself is invoked by mounting, so it is cleared first).
  const idleEditor = async () => {
    await act(async () => {
      root!.render(
        createElement(RichMarkdownEditor, {
          value: 'hi there',
          onChange: vi.fn(),
        }),
      );
    });
    await flush();
  };

  it('does not call the profile search while the dropdown is closed', async () => {
    await idleEditor();
    useSearchProfiles.mockClear();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    await flush();
    expect(
      useSearchProfiles,
      'an idle editor must not issue background searches',
    ).not.toHaveBeenCalled();
  });

  it('renders no listbox while the dropdown is closed', async () => {
    await idleEditor();
    expect(container!.querySelector('[role="listbox"]')).toBeNull();
  });

  it('setMarkdown re-syncs the contenteditable without an onChange round-trip', async () => {
    const onChange = vi.fn();
    const ref = React.createRef<RichMarkdownEditorHandle>();
    // Plain text that survives mdxeditor's mount normalization untouched,
    // so the mount does not itself call onChange.
    await act(async () => {
      root!.render(
        createElement(RichMarkdownEditor, {
          ref,
          value: 'hello world',
          onChange,
        }),
      );
    });
    await flush();
    expect(onChange).not.toHaveBeenCalled();

    const editable = container!.querySelector<HTMLElement>('[contenteditable]');
    expect(editable).not.toBeNull();
    expect(editable!.textContent).toBe('hello world');

    // The re-sync path: an over-budget edit was refused, the input pushes
    // the accepted document back in through the handle.
    act(() => {
      ref.current!.setMarkdown('synced value');
    });
    await flush();

    expect(editable!.textContent).toBe('synced value');
    expect(onChange).not.toHaveBeenCalled();
  });

  // Round-6 review (issue #136) item 3: pin the documented "prop-driven
  // sizing wins" contract for the source surface — a caller `min-h-*`
  // lands on the source `.cm-editor` without an inline `min-height`, and
  // without one the component's default applies as an inline style.
  const enterSourceMode = async () => {
    const toggle = container!.querySelector<HTMLElement>(
      '[aria-label="Source mode"]',
    );
    expect(toggle, 'source-mode toolbar toggle must be present').not.toBeNull();
    act(() => {
      toggle!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
  };

  it('source surface keeps a caller min-h-* and skips the inline default', async () => {
    await act(async () => {
      root!.render(
        createElement(RichMarkdownEditor, {
          value: 'hello world',
          onChange: vi.fn(),
          className: 'min-h-48',
        }),
      );
    });
    await flush();
    await enterSourceMode();

    const editor = container!.querySelector<HTMLElement>(
      '.mdxeditor-source-editor .cm-editor',
    );
    expect(
      editor,
      'the source-mode CodeMirror surface must mount',
    ).not.toBeNull();
    expect(editor!.classList.contains('min-h-48')).toBe(true);
    expect(editor!.style.minHeight).toBe('');
    const scroller = editor!.querySelector<HTMLElement>('.cm-scroller');
    expect(scroller!.classList.contains('min-h-48')).toBe(true);
    expect(scroller!.style.minHeight).toBe('');
  });

  it('source surface falls back to the inline default min-height without a caller min-h-*', async () => {
    await act(async () => {
      root!.render(
        createElement(RichMarkdownEditor, {
          value: 'hello world',
          onChange: vi.fn(),
        }),
      );
    });
    await flush();
    await enterSourceMode();

    const editor = container!.querySelector<HTMLElement>(
      '.mdxeditor-source-editor .cm-editor',
    );
    expect(
      editor,
      'the source-mode CodeMirror surface must mount',
    ).not.toBeNull();
    // 384px = 24rem, the non-compact rich editor surface height.
    expect(editor!.style.minHeight).toBe('384px');
    expect(
      editor!.querySelector<HTMLElement>('.cm-scroller')!.style.minHeight,
    ).toBe('384px');
  });
});

/**
 * Plan item 7 (round-3 review items 27/33): editor-level coverage of the
 * mention dropdown against the *real* editor surfaces — typing `@…` opens
 * the popover with the mocked search rows, keyboard selection + pick insert
 * `@handle ` and close it, and the bridge cannot feed a render loop while
 * the trigger is open (item 28) with non-empty results driving the rows
 * (item 33).
 */
describe('RichMarkdownEditor mention autocomplete (real editor)', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  const profile = (handle: string) => ({
    id: `profile-${handle}`,
    handle,
    displayName: `Display ${handle}`,
    bio: null,
    avatar: null,
    activityPub: null,
  });

  const typeChar = (editable: HTMLElement, char: string) => {
    act(() => {
      editable.dispatchEvent(
        new InputEvent('beforeinput', {
          inputType: 'insertText',
          data: char,
          bubbles: true,
          cancelable: true,
        }),
      );
      editable.dispatchEvent(
        new InputEvent('input', {
          inputType: 'insertText',
          data: char,
          bubbles: true,
        }),
      );
    });
  };

  /**
   * Places the DOM caret at the end of the contenteditable and notifies
   * Lexical (which listens for `selectionchange`). The caret rect the
   * popover is positioned against comes from the Range.prototype shim in
   * `beforeEach` (jsdom leaves layout zero-sized / absent).
   */
  const setEndCaret = (editable: HTMLElement) => {
    const node = editable.lastChild ?? editable;
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const selection = document.getSelection();
    selection!.removeAllRanges();
    selection!.addRange(range);
    act(() => {
      document.dispatchEvent(new Event('selectionchange'));
    });
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom's Range has no getBoundingClientRect on the prototype; give it a
    // fixed non-zero box so caret-rect reads (popover positioning) work.
    if (!Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = function (this: Range): DOMRect {
        return {
          top: 120,
          bottom: 134,
          left: 40,
          right: 44,
          width: 4,
          height: 14,
          x: 40,
          y: 120,
          toJSON: () => null,
        } as DOMRect;
      };
    }
    useMediaUpload.mockReturnValue({ upload: vi.fn() });
    useSearchProfiles.mockImplementation((query: string) => ({
      data: {
        // pages is an array of pages; each page is an array of items, so the
        // hook's `.flat().map(item => item.data)` yields the profile list.
        pages: query
          ? [[{ data: profile('alice') }, { data: profile('alison') }]]
          : [],
      },
    }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
    vi.restoreAllMocks();
  });

  // mdxeditor's gurx realm schedules on the microtask queue; this flush
  // resolves microtasks without waiting on timers, so it works under
  // `vi.useFakeTimers()` (where a `setTimeout`-based flush would hang).
  const microFlush = async () => {
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        await Promise.resolve();
      });
    }
  };

  const mountEditor = async (
    renders?: { count: number },
    doFlush: () => Promise<void> = flush,
  ) => {
    const onChange = vi.fn();
    await act(async () => {
      if (renders) {
        const Wrapper = () => {
          renders.count += 1;
          return createElement(RichMarkdownEditor, {
            value: 'hi there',
            onChange,
          });
        };
        root!.render(createElement(Wrapper));
      } else {
        root!.render(
          createElement(RichMarkdownEditor, {
            value: 'hi there',
            onChange,
          }),
        );
      }
    });
    await doFlush();
    const editable = container!.querySelector<HTMLElement>('[contenteditable]');
    expect(editable, 'the rich contenteditable must mount').not.toBeNull();
    expect(editable!.textContent).toBe('hi there');
    return { editable: editable!, onChange };
  };

  it('opens on @token, lists mocked profiles, and inserts on pick (real rich editor)', async () => {
    vi.useFakeTimers();
    try {
      const { editable } = await mountEditor(undefined, microFlush);
      setEndCaret(editable);
      // Space separates the token from the existing text so the trigger is
      // boundary-separated, matching how users actually type a mention.
      typeChar(editable, ' ');
      typeChar(editable, '@');
      typeChar(editable, 'a');
      await microFlush();

      // 250ms debounce → the search query becomes the live token fragment.
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      await microFlush();
      expect(useSearchProfiles).toHaveBeenCalledWith('a', 8, {
        enabled: true,
      });

      // Item 33: with non-empty results the popover renders its rows.
      const popover = container!.querySelector<HTMLElement>(
        '[data-testid="mention-autocomplete"]',
      );
      expect(
        popover,
        'the dropdown must open with the mocked search results',
      ).not.toBeNull();
      const rows = popover!.querySelectorAll('[role="option"]');
      expect(rows.length).toBe(2);
      expect(rows[0]!.textContent).toContain('@alice');

      // Item 29: exactly the selected row carries the highlighted
      // attribute (not every row).
      expect(popover!.querySelector('[data-highlighted="false"]')).toBeNull();
      expect(rows[0]!.hasAttribute('data-highlighted')).toBe(true);
      expect(rows[1]!.hasAttribute('data-highlighted')).toBe(false);

      // Review r6: the popover is an accessible listbox — labelled via the
      // translated `mentionListboxLabel` — and the focused contenteditable
      // (the ARIA combobox) points `aria-activedescendant` at the
      // highlighted option.
      expect(popover!.getAttribute('aria-label')).toBe('Profile mentions');
      const optionIds = [...rows].map((row) => row.id);
      expect(optionIds[0]).not.toBe('');
      expect(new Set(optionIds).size).toBe(optionIds.length);
      const editableEl = container!.querySelector<HTMLElement>(
        '.mdxeditor-contenteditable-wrapper [contenteditable="true"]',
      );
      expect(
        editableEl,
        'the rich contenteditable must be mounted',
      ).not.toBeNull();
      expect(editableEl!.getAttribute('aria-activedescendant')).toBe(
        optionIds[0]!,
      );

      // Mouse pick: `@handle ` replaces the token and the dropdown closes.
      act(() => {
        rows[0]!
          .querySelector('button')!
          .dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await microFlush();
      expect(editable.textContent).toBe('hi there @alice ');
      expect(
        container!.querySelector('[data-testid="mention-autocomplete"]'),
      ).toBeNull();
      expect(
        editableEl!.hasAttribute('aria-activedescendant'),
        'the combobox attribute must drop when the list closes',
      ).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets the keyboard selection when the query changes mid-debounce (stale pick window)', async () => {
    // Round-4 review item 3: keyboard picking is new, and the only guard
    // against picking from a superseded result list is that the selection
    // resets when the debounced query changes. Pin that: type `@a`, move the
    // highlight down one, then type `i` (debounce restarts; the `@a` list is
    // still showing with the old selection). Once the `ai` query lands, the
    // selection must be back on the first row — not still pointing at the
    // superseded list's old index.
    vi.useFakeTimers();
    try {
      // Query-dependent results so the `@ai` list differs from the `@a` list
      // and an out-of-range stale index would be visible (no highlighted row).
      useSearchProfiles.mockImplementation((query: string) => ({
        data: {
          pages:
            query === 'a'
              ? [[{ data: profile('alice') }, { data: profile('alison') }]]
              : query === 'ai'
                ? [[{ data: profile('aiida') }]]
                : [],
        },
      }));

      const { editable } = await mountEditor(undefined, microFlush);
      setEndCaret(editable);
      typeChar(editable, ' ');
      typeChar(editable, '@');
      typeChar(editable, 'a');
      await microFlush();
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      await microFlush();
      const popover = container!.querySelector<HTMLElement>(
        '[data-testid="mention-autocomplete"]',
      );
      expect(
        popover,
        'the @a dropdown must be open with two rows',
      ).not.toBeNull();
      const rows = popover!.querySelectorAll('[role="option"]');
      expect(rows.length).toBe(2);

      // Move the highlight to the second row (the `@a` list).
      act(() => {
        editable.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'ArrowDown',
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      await microFlush();
      expect(rows[1]!.hasAttribute('data-highlighted')).toBe(true);
      expect(rows[0]!.hasAttribute('data-highlighted')).toBe(false);

      // Type `i` → the token is now `@ai`, but the 250ms debounce restarts,
      // so the `@a` list is still showing with the stale highlight on row 1.
      // ArrowDown moved the highlight, not the caret, so the caret is still
      // at the end of the token; re-establish it for the rich surface to read.
      setEndCaret(editable);
      typeChar(editable, 'i');
      await microFlush();
      expect(
        container!.querySelector('[data-testid="mention-autocomplete"]'),
      ).not.toBeNull();
      expect(rows[1]!.hasAttribute('data-highlighted')).toBe(true);

      // The `ai` query lands: the list changes to a single row and the
      // selection resets to the first row (a stale index would leave no row
      // highlighted, so this assertion is the regression canary).
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      await microFlush();
      const newRows = container!
        .querySelector('[data-testid="mention-autocomplete"]')!
        .querySelectorAll('[role="option"]');
      expect(newRows.length).toBe(1);
      expect(newRows[0]!.hasAttribute('data-highlighted')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('arrows move the highlight, Tab picks the highlighted row, Esc closes (source mode)', async () => {
    await mountEditor();
    await enterSourceMode();
    const view = EditorView.findFromDOM(
      container!.querySelector('.mdxeditor-source-editor .cm-editor')!,
    );
    expect(view, 'the CodeMirror view must be reachable').not.toBeNull();

    // jsdom has no layout: stub the CM caret rect so the trigger survives.
    view!.coordsAtPos = (() => ({
      left: 60,
      right: 64,
      top: 150,
      bottom: 164,
    })) as EditorView['coordsAtPos'];

    vi.useFakeTimers();
    try {
      // Dispatch on `view.dom` (the `.cm-editor` element CodeMirror binds its
      // keymap to), matching how the insert test drives keys: a `keydown`
      // event whose `key` is the key name (CodeMirror matches on `event.key`).
      const key = (keyName: string) =>
        act(() => {
          view!.dom.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: keyName,
              bubbles: true,
              cancelable: true,
            }),
          );
        });

      // Type " @a" (leading space keeps the token boundary-separated).
      act(() => {
        const doc = view!.state.doc;
        view!.dispatch({
          changes: { from: doc.length, insert: ' @a' },
          selection: { anchor: doc.length + 3 },
        });
      });
      await microFlush();
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      await microFlush();
      const popover = container!.querySelector<HTMLElement>(
        '[data-testid="mention-autocomplete"]',
      );
      expect(popover, 'dropdown must be open in source mode').not.toBeNull();
      const rows = popover!.querySelectorAll('[role="option"]');
      expect(rows.length).toBe(2);
      expect(rows[0]!.hasAttribute('data-highlighted')).toBe(true);

      // Review r5 item 5: the ARIA listbox semantics hold on the source
      // surface too (the same shared popover renders both).
      expect(popover!.getAttribute('role')).toBe('listbox');
      expect(rows[0]!.getAttribute('role')).toBe('option');
      expect(rows[0]!.getAttribute('aria-selected')).toBe('true');
      expect(rows[1]!.getAttribute('aria-selected')).toBe('false');

      // Review r6: the listbox is labelled and the source surface's
      // CodeMirror contenteditable acts as the combobox whose
      // `aria-activedescendant` tracks the highlighted option.
      expect(popover!.getAttribute('aria-label')).toBe('Profile mentions');
      const cmContent = container!.querySelector<HTMLElement>(
        '.mdxeditor-source-editor .cm-content',
      );
      expect(
        cmContent,
        'the CodeMirror contenteditable must be mounted',
      ).not.toBeNull();
      expect(cmContent!.getAttribute('aria-activedescendant')).toBe(
        rows[0]!.id,
      );

      // ArrowDown moves the highlight to row 1.
      key('ArrowDown');
      await microFlush();
      expect(rows[1]!.hasAttribute('data-highlighted')).toBe(true);
      expect(rows[0]!.hasAttribute('data-highlighted')).toBe(false);
      expect(cmContent!.getAttribute('aria-activedescendant')).toBe(
        rows[1]!.id,
      );
      // ArrowUp moves it back.
      key('ArrowUp');
      await microFlush();
      expect(rows[0]!.hasAttribute('data-highlighted')).toBe(true);

      // Tab picks the highlighted row (index 0) and closes the dropdown.
      key('Tab');
      await microFlush();
      expect(view!.state.doc.toString()).toBe('hi there @alice ');
      expect(
        container!.querySelector('[data-testid="mention-autocomplete"]'),
      ).toBeNull();

      // Re-open and close with Esc — no document change.
      act(() => {
        const doc = view!.state.doc;
        view!.dispatch({
          changes: { from: doc.length, insert: ' @a' },
          selection: { anchor: doc.length + 3 },
        });
      });
      await microFlush();
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      await microFlush();
      expect(
        container!.querySelector('[data-testid="mention-autocomplete"]'),
      ).not.toBeNull();
      key('Escape');
      await microFlush();
      expect(
        container!.querySelector('[data-testid="mention-autocomplete"]'),
      ).toBeNull();
      expect(view!.state.doc.toString()).toBe('hi there @alice  @a');
      // Item 2 (round 4): assert the typed fragment survived the
      // reopen+Escape so a regression that closes the dropdown by
      // mutating the document (e.g. deleting the token) is caught, not
      // merely a document that happens to be unchanged.
      expect(view!.state.doc.toString().endsWith(' @a')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the bridge stays calm while the trigger is open (no render loop) with rows rendering', async () => {
    vi.useFakeTimers();
    const renders = { count: 0 };
    try {
      const { editable } = await mountEditor(renders, microFlush);
      const before = renders.count;
      setEndCaret(editable);
      // Space separates the token from the existing text so the trigger is
      // boundary-separated, matching how users actually type a mention.
      typeChar(editable, ' ');
      typeChar(editable, '@');
      typeChar(editable, 'a');
      await microFlush();
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      await microFlush();
      expect(
        container!.querySelector('[data-testid="mention-autocomplete"]'),
        'rows must render while the trigger is open',
      ).not.toBeNull();
      const afterOpen = renders.count;
      // Item 28 regression: with the pre-fix bridge (effect re-running on
      // every render while a trigger is open) the component re-rendered
      // unboundedly here; a calm bridge settles after a handful of renders.
      expect(afterOpen - before).toBeLessThan(30);
      // And it keeps no momentum: waiting does not add renders.
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      expect(renders.count).toBe(afterOpen);
    } finally {
      vi.useRealTimers();
    }
  });

  const enterSourceMode = async () => {
    const toggle = container!.querySelector<HTMLElement>(
      '[aria-label="Source mode"]',
    );
    expect(toggle, 'source-mode toolbar toggle must be present').not.toBeNull();
    act(() => {
      toggle!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
    const editor = container!.querySelector<HTMLElement>(
      '.mdxeditor-source-editor .cm-editor',
    );
    expect(
      editor,
      'the source-mode CodeMirror surface must mount',
    ).not.toBeNull();
    return editor!;
  };

  it('source mode: typing @token opens the dropdown and Enter inserts (real CodeMirror)', async () => {
    const { editable } = await mountEditor();
    void editable;
    await enterSourceMode();
    const view = EditorView.findFromDOM(
      container!.querySelector('.mdxeditor-source-editor .cm-editor')!,
    );
    expect(view, 'the CodeMirror view must be reachable').not.toBeNull();

    // jsdom has no layout: the CM caret rect comes from
    // `view.coordsAtPos`, which returns null there, so stub it to a fixed
    // caret rect.
    view!.coordsAtPos = (() => ({
      left: 60,
      right: 64,
      top: 150,
      bottom: 164,
    })) as EditorView['coordsAtPos'];

    // Switch to fake timers before the dispatch: the ViewPlugin's
    // `update` mirrors the trigger synchronously, and the hook then
    // registers its search-debounce `setTimeout` on the next microtask.
    // The debounce must be a fake timer, so `advanceTimersByTime` can fire
    // it (the earlier mount/surface switch settled under real timers).
    vi.useFakeTimers();
    try {
      // Type " @a" into the source document; the leading space keeps the
      // token boundary-separated, as in the rich-surface test.
      act(() => {
        const doc = view!.state.doc;
        view!.dispatch({
          changes: { from: doc.length, insert: ' @a' },
          selection: { anchor: doc.length + 3 },
        });
      });
      await microFlush();

      // The 250ms debounce → the search query becomes the live token fragment.
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      await microFlush();
      expect(useSearchProfiles).toHaveBeenCalledWith('a', 8, {
        enabled: true,
      });

      const popover = container!.querySelector<HTMLElement>(
        '[data-testid="mention-autocomplete"]',
      );
      expect(
        popover,
        'the dropdown must open in source mode with the mocked rows',
      ).not.toBeNull();
      expect(popover!.querySelectorAll('[role="option"]').length).toBe(2);

      // Enter on the CM surface picks the highlighted row (index 0).
      act(() => {
        view!.dom.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        );
      });
      await microFlush();
      expect(view!.state.doc.toString()).toBe('hi there @alice ');
      expect(
        container!.querySelector('[data-testid="mention-autocomplete"]'),
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
