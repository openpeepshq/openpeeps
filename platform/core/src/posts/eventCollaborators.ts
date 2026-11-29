import {
  checkCapabilities,
  getGroupRelationships,
} from '@openpeepshq/common/lib';
import {
  AuthorizationData,
  GroupWithMeta,
  Profile,
  ProfileWithMeta,
  Role,
  VisibilityType,
} from '@openpeepshq/common/types';

import { findProfile } from '../profiles';
import { unprocessableRequest } from '../errors';

const hasRoleLevelUpdate = (roles: readonly Role[] | undefined): boolean =>
  (roles ?? []).some(
    (role) =>
      checkCapabilities(
        ['core-posts-update'],
        role.capabilities ?? { add: [], remove: [] },
      ).success,
  );

/**
 * Throws 422 (`error.eventCoOrganizersForbidden`) when the caller may not
 * change the co-organizer list at all (not the organizer, an existing
 * co-organizer, a jam moderator, or role-level `core-posts-update`), or when
 * a co-organizer / jam moderator tries to remove anyone but themself. Pure
 * over its inputs so it can be unit-tested without the target-resolution
 * side effects.
 */
const checkCallerAuthority = (args: {
  callerId: string;
  roles: readonly Role[] | undefined;
  organizerId: string;
  previous: readonly string[];
  next: readonly string[];
  jamModeratorIds: readonly string[];
}): void => {
  const { callerId, roles, organizerId, previous, next, jamModeratorIds } =
    args;
  const callerIsOrganizer = callerId === organizerId;
  const callerIsCoOrganizer = previous.includes(callerId);
  const isJamModerator = jamModeratorIds.includes(callerId);
  const roleLevel = hasRoleLevelUpdate(roles);

  if (
    !callerIsOrganizer &&
    !callerIsCoOrganizer &&
    !isJamModerator &&
    !roleLevel
  ) {
    throw unprocessableRequest({
      errorKey: 'error.eventCoOrganizersForbidden',
    });
  }
  // A co-organizer or jam moderator (who is neither the organizer nor
  // role-level) may add co-organizers and may step down, but may not remove
  // anyone else.
  if (
    (callerIsCoOrganizer || isJamModerator) &&
    !callerIsOrganizer &&
    !roleLevel
  ) {
    const removedOthers = previous.filter(
      (id) => !next.includes(id) && id !== callerId,
    );
    if (removedOthers.length) {
      throw unprocessableRequest({
        errorKey: 'error.eventCoOrganizersForbidden',
      });
    }
  }
};

/**
 * Resolves every id in `next` (skipping the caller, who is never looked up)
 * and throws 422 if any target is not a valid existing local profile or
 * cannot see the event. Returns `next` unchanged on success.
 */
const validateTargets = async (args: {
  next: readonly string[];
  callerId: string;
  post: {
    visibility: VisibilityType;
    group?: GroupWithMeta | null;
    audienceIds: readonly string[];
  };
}): Promise<string[]> => {
  const { next, callerId, post } = args;
  const resolved = new Map<string, ProfileWithMeta | undefined>();
  await Promise.all(
    next.map(async (id) => {
      if (id === callerId || resolved.has(id)) return;
      resolved.set(id, await findProfile(id));
    }),
  );

  for (const id of next) {
    if (id === callerId) continue;
    const target = resolved.get(id);
    if (!target || target.id !== id || target.type !== 'local') {
      throw unprocessableRequest({
        errorKey: 'error.eventCoOrganizerInvalid',
      });
    }
    if (!canSeeEvent(target, post)) {
      throw unprocessableRequest({
        errorKey: 'error.eventCoOrganizerInvisible',
      });
    }
  }

  return [...next];
};

/**
 * Validates the privilege-bearing co-organizer id list at the single write
 * chokepoint for event creation/update.
 *
 * Co-organizers derive their edit / RSVP-management rights from this list via
 * the `collaborator` post relationship (see `getPostRelationships`), so the
 * list is a grant of power and must be validated on write.
 *
 * Invoked only for event posts — the `data.type === 'event'` branch of
 * `createPost` / `updatePost` is the sole gate — so non-event posts never
 * reach this function and no internal reindexing path exists for them.
 *
 * - Every id must resolve to an existing **local** profile (federated/guest
 *   accounts cannot perform instance-side event management). Unknown target
 *   → 422.
 * - Every target must be able to see the event (public/local → any local
 *   profile; group → member; direct → a member of the post's audience edge,
 *   since a direct post is only readable by its audience). Target that cannot
 *   see the event → 422.
 * - Only the primary organizer, an existing co-organizer, a jam moderator,
 *   or a caller with role-level `core-posts-update` may change the list.
 *   Co-organizers and jam moderators may add others and may step down, but
 *   may not remove another co-organizer. Unauthorized change → 422.
 *   Jam moderators are admitted on the same authority as RSVP management
 *   (`canManageEventRsvps` grants them both — see the approved plan), so
 *   callers that see the co-organizer UI can act on it.
 */
export const validateEventCoOrganizers = async (args: {
  caller: Profile & { roles?: Role[] };
  organizerId: string;
  post: {
    id: string;
    visibility: VisibilityType;
    group?: GroupWithMeta | null;
    /**
     * Ids in the post's audience edge (the post's creator is always one).
     * Required for `direct` events: a direct post is only readable by its
     * audience, so a co-organizer outside it could never read the event —
     * the read-before-write guarantee would not hold (see issue #383 round-6
     * review). Ignored for public/local/group.
     */
    audienceIds: readonly string[];
    /**
     * Profile ids of the event's jam moderators (`data.jam.moderators`),
     * threaded from the write path. A jam moderator changes the list on the
     * same authority as RSVP management — the UI gate (`canManageEventRsvps`)
     * admits them — so the server must match it (issue #383 round-8 review).
     */
    jamModeratorIds: readonly string[];
  };
  /** Co-organizer ids on the stored event (empty on create). */
  previous: string[];
  /** Co-organizer ids from the incoming payload (undefined on create). */
  next: string[] | undefined;
}): Promise<string[]> => {
  const { caller, organizerId, post, previous } = args;
  const next = dedupeStringArray(args.next);

  const unchanged =
    next.length === previous.length &&
    [...next].sort().join('\u0000') === [...previous].sort().join('\u0000');
  if (unchanged) return previous;

  checkCallerAuthority({
    callerId: caller.id,
    roles: caller.roles,
    organizerId,
    previous,
    next,
    jamModeratorIds: post.jamModeratorIds,
  });

  return await validateTargets({ next, callerId: caller.id, post });
};

/**
 * Whether `target` can read `post` — the read-before-write precondition for
 * a co-organizer (a co-organizer must be able to see the event they manage).
 * public/local → any local profile; direct → a member of the post's audience
 * edge; group → a member of the group.
 */
export const canSeeEvent = (
  target: ProfileWithMeta,
  post: {
    visibility: VisibilityType;
    group?: GroupWithMeta | null;
    audienceIds: readonly string[];
  },
): boolean => {
  switch (post.visibility) {
    case 'public':
    case 'local':
      return true;
    case 'direct':
      // A direct post is only readable by its audience (creator + audience
      // edge), so the co-organizer must be in it. `updatePost` never changes
      // the audience edge, and every audience member is also in the stored
      // edge on create, so the invariant holds for the post's lifetime.
      return post.audienceIds.includes(target.id);
    case 'group': {
      if (!post.group) return false;
      const relationships = getGroupRelationships(
        {
          profile: target,
          account: undefined,
          scopes: [],
        } satisfies AuthorizationData,
        post.group,
      );
      return relationships.includes('member');
    }
    default:
      return false;
  }
};

/**
 * Deduplicates a possibly-`undefined` id list and drops non-string entries,
 * preserving first-seen order.
 */
const dedupeStringArray = (ids: string[] | undefined): string[] => [
  ...new Set((ids ?? []).filter((id): id is string => typeof id === 'string')),
];
