import type { PublicProfile } from '@openpeepshq/common/types';

export interface ProfileNameProps {
  /** `PublicProfile`-shaped; only `displayName`/`handle` are read. */
  profile: Pick<PublicProfile, 'displayName' | 'handle'>;
}

/**
 * Display name with the `@handle` fallback, matching the RN client's
 * `ProfileName` naming (a distinct component — the RN version truncates and
 * navigates, so the two are not shared).
 *
 * New call sites should render this component instead of copying the
 * `profile.displayName || \`@${profile.handle}\`` fallback inline (several
 * pre-existing copies remain across the package — e.g. `Reports.tsx`,
 * `Invites.tsx`, `Members.tsx`, `GroupMembers.tsx`, `pages/Profile.tsx` —
 * converting them is a deliberate follow-up, not the pattern to extend).
 * `settings/Blocked.tsx` is a *variant*, not a copy: it falls back to the
 * bare handle (no `@`), so swapping it for this component would change the
 * rendered text whenever `displayName` is empty — treat that conversion as
 * a behavior-changing decision, not a mechanical one.
 * @todo #441-followup: convert pre-existing inline copies.
 */
export const ProfileName = ({ profile }: ProfileNameProps) => (
  // User-chosen display name takes precedence over the system handle
  <>{profile.displayName || `@${profile.handle}`}</>
);
