// AT Protocol handle-label sanitizer, shared by the server
// (platform/core/atproto) and the standalone tier-0 conformance harness
// (platform/tests/atproto/test-identity.mjs), which cannot import
// @openpeepshq/core.
//
// Kept in a dependency-free leaf (no imports) so the harness can load the
// compiled file directly by relative path without pulling the rest of
// @openpeepshq/common — the full entrypoint has runtime deps that a
// standalone `--ignore-workspace` install would not resolve.
//
// S1 rules: lowercase, drop non-[a-z0-9-], collapse leading hyphens,
// collapse consecutive hyphens to one, cap at 63 chars, strip a trailing
// hyphen, fall back to 'user'.
export const sanitizeAtHandleLabel = (handle: string): string => {
  const label = handle
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+/, '')
    .replace(/-+/g, '-')
    .slice(0, 63)
    .replace(/-$/, '');
  return label.length > 0 ? label : 'user';
};
