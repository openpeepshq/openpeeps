import { POST_MAX_VISIBLE_LENGTH } from '@openpeepshq/common';
import { OpenpeepsRichMarkdownInput } from './OpenpeepsRichMarkdownInput';

/**
 * The composer's props. It always renders the rich editor, so this is the
 * forwarded set plus the two markdown-mode-only props that are now accepted
 * but ignored.
 */
export interface OpenpeepsComposerInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Visible-text character budget; forwarded to the rich editor. */
  maxLength?: number;
  /**
   * Markdown-mode-only; accepted but ignored now that the composer always
   * renders the rich editor (kept so existing callers still compile).
   */
  blockOverflow?: boolean;
  /**
   * Markdown-mode-only; accepted but ignored now that the composer always
   * renders the rich editor (kept so existing callers still compile).
   */
  rows?: number;
  placeholder?: string;
  /**
   * Extra classes. Markdown-mode-only before this change; now forwarded to the
   * editing surface (the contenteditable).
   */
  className?: string;
  testId?: string;
}

/**
 * Posts and messages always use the rich editor: it covers the markdown use
 * cases (its toolbar carries a rich-text / source switch), so the external
 * Markdown / Rich text toggle, the markdown preview and the separate
 * formatting-help row are gone.
 *
 * `value`, `onChange`, `maxLength`, `placeholder`, `testId` and `className`
 * are forwarded to the rich editor. `rows` and `blockOverflow` are
 * markdown-mode-only and are now accepted but ignored; `className` was also
 * markdown-mode-only before this change and now reaches the editing surface.
 */
export const OpenpeepsComposerInput = (props: OpenpeepsComposerInputProps) => (
  <OpenpeepsRichMarkdownInput
    value={props.value}
    onChange={props.onChange}
    maxLength={props.maxLength ?? POST_MAX_VISIBLE_LENGTH}
    placeholder={props.placeholder}
    testId={props.testId}
    className={props.className}
    compact
  />
);
