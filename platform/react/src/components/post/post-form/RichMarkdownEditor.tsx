import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
// @mdxeditor/editor is pinned exactly in package.json (no range): it is the
// visual editor's kernel (MDX parse/serialize + the toolbar), so an unreviewed
// bump could change parsing or toolbar behavior. Re-pin intentionally.
import {
  BlockTypeSelect,
  BoldItalicUnderlineToggles,
  CodeToggle,
  CreateLink,
  DiffSourceToggleWrapper,
  InsertCodeBlock,
  InsertImage,
  InsertThematicBreak,
  ListsToggle,
  MDXEditor,
  Separator,
  StrikeThroughSupSubToggles,
  UndoRedo,
  codeBlockPlugin,
  codeMirrorPlugin,
  diffSourcePlugin,
  headingsPlugin,
  imagePlugin,
  linkDialogPlugin,
  linkPlugin,
  listsPlugin,
  markdownShortcutPlugin,
  quotePlugin,
  thematicBreakPlugin,
  toolbarPlugin,
  type MDXEditorMethods,
  type Translation,
} from '@mdxeditor/editor';
import '@mdxeditor/editor/style.css';
import { cn } from '@openpeepshq/react-ui';
import type { PublicProfile } from '@openpeepshq/common/types';
import { useT } from '../../../i18n';
import { useOpenpeeps } from '../../../contexts/openpeeps';
import {
  convertToWebpIfHeic,
  normalizeSvgFile,
} from '../../../lib/canvasUtils';
import { blockPageReload } from '../../../pwa/pageReload';
import { OPENPEEPS_MARKDOWN_PROSE_CLASS } from '../../markdown/classes';
import {
  getEditorState,
  insertMentionIntoActiveSurface,
  releaseEditorState,
  createMentionAutocompletePlugin,
  createMentionAutocompleteSourceExtension,
  setMentionAutocompleteHandlers,
} from './mentionAutocompletePlugin';
import {
  MentionPopover,
  useMentionAutocomplete,
  type MentionTriggerState,
} from './useMentionAutocomplete';
import './richMarkdown.css';

export interface RichMarkdownEditorHandle {
  setMarkdown: (value: string) => void;
}

export interface RichMarkdownEditorProps {
  value: string;
  onChange: (value: string, initialMarkdownNormalize: boolean) => void;
  onParseError?: () => void;
  placeholder?: string;
  className?: string;
  testId?: string;
  /** Shorter writing surface for posts and messages. */
  compact?: boolean;
}

const CODE_BLOCK_LANGUAGES = {
  txt: 'Text',
  js: 'JavaScript',
  ts: 'TypeScript',
  json: 'JSON',
  bash: 'Shell',
  css: 'CSS',
  html: 'HTML',
  md: 'Markdown',
};

export const RichMarkdownEditor = forwardRef<
  RichMarkdownEditorHandle,
  RichMarkdownEditorProps
>(
  (
    { value, onChange, onParseError, placeholder, className, testId, compact },
    ref,
  ) => {
    const t = useT();
    const editorRef = useRef<MDXEditorMethods>(null);
    const { upload } = useOpenpeeps().openpeepsApi.useMediaUpload();
    const [popupRoot, setPopupRoot] = useState<HTMLDivElement | null>(null);
    // The element that owns keyboard focus on the active surface (rich
    // contenteditable or source CodeMirror) — the ARIA combobox whose
    // `aria-activedescendant` names the highlighted listbox option.
    const activeSurfaceRef = useRef<HTMLElement | null>(null);
    const [activeSurface, setActiveSurface] = useState<HTMLElement | null>(
      null,
    );

    // Per-editor identity for the mention plugin state (see
    // `createMentionAutocompletePlugin`): each mounted editor instance gets
    // its own trigger state, so a second surface (e.g. DM composer under a
    // create-conversation dialog) cannot close or steal the first one's
    // dropdown.
    const editorId = useRef(Symbol('editor')).current;
    const insertRichMention = useCallback(
      (profile: PublicProfile) => {
        insertMentionIntoActiveSurface(editorId, profile.handle);
      },
      [editorId],
    );
    const mention = useMentionAutocomplete({ insert: insertRichMention });

    // Bridge the rich surface: the plugin writes trigger state into the
    // per-editor state on every Lexical update; mirror it into
    // the hook's React state. `mention.setTriggerState` is the stable
    // `useState` setter (the whole API object is memoized by the hook), so
    // the effect subscribes once per mount: `sync` only calls the setter
    // when the trigger actually changed, and calling it never re-runs this
    // effect, so the mirror cannot feed a render loop.
    useEffect(() => {
      let last: MentionTriggerState | null = null;
      const state = getEditorState(editorId);

      const sync = () => {
        const current = state.current;
        if (current === null) {
          if (last === null) return;
          last = null;
          mention.setTriggerState(null);
          return;
        }
        if (
          last &&
          last.query === current.trigger.query &&
          last.caretRect === current.caretRect
        ) {
          return;
        }
        const next: MentionTriggerState = {
          query: current.trigger.query,
          caretRect: current.caretRect,
        };
        last = next;
        mention.setTriggerState(next);
      };
      sync();
      state.listeners.add(sync);
      return () => {
        state.listeners.delete(sync);
        releaseEditorState(editorId);
      };
    }, [editorId, mention.setTriggerState]);

    // Publish the dropdown's keyboard/pick handlers to the per-editor state
    // so the source-surface keymap (created once, below) can call the latest
    // `pickSelected` / `moveSelection` without the plugin depending on
    // React state.
    useEffect(() => {
      setMentionAutocompleteHandlers(editorId, {
        moveSelection: (delta) => mention.moveSelection(delta),
        insertSelected: () => mention.pickSelected(),
      });
    }, [editorId, mention]);

    // Keyboard control for the dropdown: ↑/↓ move the highlight, Enter/Tab
    // pick, Esc dismisses. mdxeditor and CodeMirror keep their other keys.
    const handleMentionKeyDown = useCallback(
      (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (!mention.open) return;
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          event.stopPropagation();
          mention.moveSelection(1);
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          event.stopPropagation();
          mention.moveSelection(-1);
        } else if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          event.stopPropagation();
          mention.pickSelected();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          mention.close();
        }
      },
      [mention],
    );

    useImperativeHandle(ref, () => ({
      setMarkdown: (markdown) => editorRef.current?.setMarkdown(markdown),
    }));

    // A reload would close the composer mid-sentence. Held here rather than in
    // the lazy-loading wrapper, so that a missing editor chunk can still reload.
    useEffect(() => blockPageReload(), []);

    // In source mode the visible surface is the CodeMirror `.cm-editor`, not
    // the (hidden) rich contenteditable, so the `className` prop only reaches
    // it if we copy it here. The `className` prop is documented as "extra
    // classes for the editing surface" and may carry a `min-h-*` utility
    // (e.g. `min-h-48` in EventForm); the default surface height is therefore
    // an inline style (which only applies when the caller did not supply a
    // `min-h-*`), letting prop-driven sizing win as documented.
    useEffect(() => {
      const root = popupRoot;
      if (!root) return;
      const userClasses = (className ?? '').trim().split(/\s+/).filter(Boolean);
      const hasMinHeight = userClasses.some((c) => c.startsWith('min-h-'));
      const min = compact ? 96 : 384; // 6rem / 24rem, matching the rich editor
      const apply = () => {
        // Scope to the source-mode editor only: rich-mode code blocks (via
        // codeMirrorPlugin) also render `.cm-editor` inside the
        // contenteditable, and must not inherit the surface min-height.
        const editor = root.querySelector<HTMLElement>(
          '.mdxeditor-source-editor .cm-editor',
        );
        if (!editor) return;
        for (const el of [
          editor,
          editor.querySelector<HTMLElement>('.cm-scroller'),
        ]) {
          if (!el) continue;
          for (const c of userClasses) el.classList.add(c);
          el.style.minHeight = hasMinHeight ? '' : `${min}px`;
        }
      };
      apply();
      const observer = new MutationObserver(apply);
      observer.observe(root, { childList: true, subtree: true });
      return () => observer.disconnect();
    }, [popupRoot, className, compact]);

    // Playwright fills the contenteditable the event form used to expose as a
    // textarea. The id has to land on that node, not the toolbar wrapper.
    useEffect(() => {
      if (!testId || !popupRoot) return;
      const editable =
        popupRoot.querySelector<HTMLElement>('[contenteditable]');
      editable?.setAttribute('data-testid', testId);
    }, [popupRoot, testId]);

    const translateEditor: Translation = useCallback(
      (key, defaultValue, interpolations) =>
        t(`form.richMarkdown.${key}`, {
          defaultValue,
          ...interpolations,
        }),
      [t],
    );

    // The per-editor mention plugin is created inside `useMemo` with the
    // same identity rules as the rest of the plugin list.
    const mentionPlugin = useMemo(
      () => createMentionAutocompletePlugin(editorId),
      [editorId],
    );

    // Track the element that owns keyboard focus on the active surface so
    // the listbox can point `aria-activedescendant` at the highlighted
    // option (rich contenteditable vs source CodeMirror). Only switch when
    // the mention dropdown is actually open to avoid a brief cross-surface
    // flicker if a toolbar mutation fires while source mode is active.
    useEffect(() => {
      const root = popupRoot;
      if (!root) return;
      const read = () => {
        const source = root.querySelector<HTMLElement>(
          '.mdxeditor-source-editor .cm-content',
        );
        const target =
          source ??
          root.querySelector<HTMLElement>(
            '.mdxeditor-rich-text-editor [contenteditable="true"]',
          );
        // Only update if the dropdown is open — the per-editor plugin state
        // (which is surface-scoped) owns the trigger, so the dropdown cannot
        // be open on the wrong surface. This avoids a theoretical race where
        // a toolbar mutation in rich mode briefly points activeSurface at the
        // rich contenteditable while source mode is the active editor.
        if (target !== activeSurfaceRef.current && mention.open) {
          activeSurfaceRef.current = target;
          setActiveSurface(target);
        }
      };
      read();
      const observer = new MutationObserver(read);
      observer.observe(root, { childList: true, subtree: true });
      return () => observer.disconnect();
    }, [popupRoot, mention.open]);

    // The source-surface (CodeMirror) counterpart of the plugin above:
    // mdxeditor's `diffSourcePlugin` accepts custom CodeMirror extensions
    // that are prepended to the source editor's state, so the same
    // per-editor mention state drives source mode's trigger detection and
    // dropdown keys.
    const mentionSourceExtension = useMemo(
      () => createMentionAutocompleteSourceExtension(editorId),
      [editorId],
    );

    const plugins = useMemo(
      () => [
        headingsPlugin({ allowedHeadingLevels: [1, 2, 3, 4] }),
        listsPlugin(),
        quotePlugin(),
        thematicBreakPlugin(),
        markdownShortcutPlugin(),
        linkPlugin(),
        linkDialogPlugin(),
        mentionPlugin,
        imagePlugin({
          disableImageResize: true,
          allowSetImageDimensions: false,
          imageUploadHandler: async (file) => {
            const processed = await normalizeSvgFile(
              await convertToWebpIfHeic(file),
            );
            const attachment = await upload({
              file: processed,
              usage: 'markdown-image',
            });
            return attachment.url;
          },
        }),
        codeBlockPlugin({ defaultCodeBlockLanguage: 'txt' }),
        codeMirrorPlugin({
          codeBlockLanguages: CODE_BLOCK_LANGUAGES,
          autoLoadLanguageSupport: false,
        }),
        diffSourcePlugin({
          viewMode: 'rich-text',
          codeMirrorExtensions: [mentionSourceExtension],
        }),
        toolbarPlugin({
          toolbarClassName: 'op-rich-markdown-toolbar',
          toolbarContents: () => (
            <DiffSourceToggleWrapper options={['rich-text', 'source']}>
              <UndoRedo />
              <Separator />
              <BoldItalicUnderlineToggles options={['Bold', 'Italic']} />
              <StrikeThroughSupSubToggles options={['Strikethrough']} />
              <CodeToggle />
              <Separator />
              <BlockTypeSelect />
              <Separator />
              <ListsToggle options={['bullet', 'number']} />
              <Separator />
              <CreateLink />
              <InsertImage />
              <InsertThematicBreak />
              <InsertCodeBlock />
            </DiffSourceToggleWrapper>
          ),
        }),
      ],
      [upload],
    );

    return (
      <div
        ref={setPopupRoot}
        className="op-rich-markdown-popups relative"
        onKeyDown={handleMentionKeyDown}
      >
        <MDXEditor
          ref={editorRef}
          className="op-rich-markdown"
          markdown={value}
          placeholder={placeholder}
          trim={false}
          translation={translateEditor}
          overlayContainer={popupRoot}
          plugins={plugins}
          contentEditableClassName={cn(
            OPENPEEPS_MARKDOWN_PROSE_CLASS,
            compact ? 'min-h-24 px-3 py-2' : 'min-h-96 px-4 py-3',
            className,
          )}
          onChange={onChange}
          onError={() => onParseError?.()}
          toMarkdownOptions={{
            emphasis: '*',
            strong: '*',
            bullet: '-',
          }}
        />
        {mention.open ? (
          <MentionPopover
            open={mention.open && mention.profiles.length > 0}
            container={popupRoot}
            comboboxElement={activeSurface}
            label={t('form.richMarkdown.mentionListboxLabel', {
              defaultValue: 'Profile mentions',
            })}
            caretRect={mention.caretRect}
            profiles={mention.profiles}
            selectedIndex={mention.selectedIndex}
            onPick={mention.pick}
          />
        ) : null}
      </div>
    );
  },
);
