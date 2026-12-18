/**
 * Editor-surface-agnostic `@`-mention trigger matcher. This is the exact
 * contract the RN markdown input (`mentionQueryFrom`) and the pre-WYSIWYG web
 * textarea input used: a partial `@token` immediately before the caret.
 *
 * For federated identities (`@handle@domain`), the full `handle@domain` is
 * returned as the query so the backend's WebFinger resolver can fetch the
 * remote profile. This matches what `parseRemoteIdentity` expects.
 */
export interface MentionTrigger {
  /** The typed fragment after the `@` (may be empty), or the full `handle@domain` for federated identities. */
  query: string;
  /** Index of the `@` in the text before the caret. */
  tokenStart: number;
}

// Matches a full federated identity fragment: @handle@domain[.tld…]
// Requires at least one dot in the domain part so `@ada@ex` (no dot yet)
// is not treated as a complete remote identity.
const FEDERATED_TOKEN_PATTERN =
  /@([a-zA-Z0-9_-]+@[a-zA-Z0-9_-]+\.[a-zA-Z0-9_.-]+)$/;
// Matches a local handle: @token with no further @ in the token.
const LOCAL_TOKEN_PATTERN = /@([a-zA-Z0-9_-]*)$/;

export const mentionTriggerFrom = (
  textBeforeCaret: string,
): MentionTrigger | null => {
  // A complete `handle@domain.tld` fragment is passed to search verbatim so
  // the backend's WebFinger resolver can fetch the remote profile.
  const fedMatch = textBeforeCaret.match(FEDERATED_TOKEN_PATTERN);
  if (fedMatch) {
    return { query: fedMatch[1] ?? '', tokenStart: fedMatch.index ?? 0 };
  }
  // Otherwise the usual local-handle rule applies (the fragment after the
  // last `@`, e.g. `ada` for `@ada@ex` — a partially typed remote identity
  // is searched as a plain handle until the domain dot appears).
  const localMatch = textBeforeCaret.match(LOCAL_TOKEN_PATTERN);
  if (!localMatch) return null;
  return { query: localMatch[1] ?? '', tokenStart: localMatch.index ?? 0 };
};
