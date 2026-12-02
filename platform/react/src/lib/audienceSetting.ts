import type {
  AudienceSetting,
  PostCreationData,
  PublicProfile,
} from '@openpeepshq/common/types';

/**
 * Apply a picker result to a draft. Direct posts always include the author
 * so they stay visible to them; other visibilities carry no audience.
 */
export const applyAudienceSetting = <T extends PostCreationData>(
  postData: T,
  settings: AudienceSetting,
  me: PublicProfile | null | undefined,
): T => {
  const audience = settings.audience ?? undefined;
  return {
    ...postData,
    visibility: settings.visibility,
    groupId: settings.groupId ?? undefined,
    audience:
      settings.visibility === 'direct'
        ? withAuthorInAudience(audience ?? [], me)
        : undefined,
  };
};

/**
 * Ensure the author is in a direct post's audience. Composer pickers ban the
 * author from selection, but a stored audience without the author makes the
 * post unreadable by its author and renders as "left the conversation" in DMs.
 */
export const withAuthorInAudience = (
  audience: PublicProfile[],
  me: PublicProfile | null | undefined,
): PublicProfile[] =>
  me && !audience.some((p) => p.id === me.id) ? [...audience, me] : audience;
