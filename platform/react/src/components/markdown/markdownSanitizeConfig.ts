import type { Config } from 'dompurify';
import {
  MARKDOWN_HTML_ALLOWED_ATTRS,
  MARKDOWN_HTML_ALLOWED_TAGS,
  MARKDOWN_HTML_FORBIDDEN_ATTRS,
  MARKDOWN_HTML_FORBIDDEN_TAGS,
} from '@openpeepshq/common/lib';

// The one DOMPurify config for the web markdown sanitizer. Both sanitize
// call sites (compileMarkdown.ts's browser branch and CompiledMarkdown.tsx)
// import it so the two paths cannot drift — the split config was how they
// diverged before. Built from the shared @openpeepshq/common policy arrays
// (the same source the Node/email and RN branches consume).
export const markdownDomPurifyConfig: Config = {
  ALLOWED_TAGS: [...MARKDOWN_HTML_ALLOWED_TAGS],
  ALLOWED_ATTR: [...MARKDOWN_HTML_ALLOWED_ATTRS],
  FORBID_TAGS: [...MARKDOWN_HTML_FORBIDDEN_TAGS],
  FORBID_ATTR: [...MARKDOWN_HTML_FORBIDDEN_ATTRS],
};
