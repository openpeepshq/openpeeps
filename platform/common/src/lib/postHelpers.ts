import {
  Answer,
  AnswerWithPublicProfile,
  AuthorizationData,
  CapabilitiesConfig,
  EntryWithPublicProfile,
  Event,
  GroupWithMeta,
  POLL_OPTION_MAX_LENGTH,
  PostType,
  PostDataUnion,
  PublicPost,
  PublicProfile,
  PublicRsvp,
  Question,
  Role,
  RSVP,
  Thread,
  VisibilityType,
  visibilityTypeValues,
} from '../types';
import { canModerateJam } from './jamHelpers';
import {
  canAnnouncePosts,
  isCommunityWideVisibility,
} from './capabilitiesHelpers';
import {
  defaultRsvpRecurrenceId,
  effectiveEventTimes,
  eventRecurrenceId,
  isRecurringEvent,
  listRsvpOccurrences,
  sameRecurrenceId,
} from './eventRecurrence';
import { formatEventWhen } from './eventTime';
import {
  checkCapabilities,
  checkGroupCapabilities,
  checkPostCapabilities,
  checkRoleCapabilities,
  getGroupCapabilities,
} from './capabilitiesHelpers';
import { scopeMatches } from './scopeHelpers';
import { countBy, dateSorter, groupBy, transformValues } from './utils';
import { truncateText } from './text';

const buildThread = (rootPost: PublicPost, postList: PublicPost[]): Thread => ({
  ...rootPost,
  children: postList
    .filter((p) => p.inReplyToId === rootPost.id)
    .map((post) => buildThread(post, postList)),
});

export const buildThreads = (posts: PublicPost[]) =>
  posts
    .filter((p) => !posts.find((p2) => p2.id === p.inReplyToId))
    .map((post) => buildThread(post, posts))
    .sort(dateSorter());

export type ThreadPreviewPost = {
  id: string;
  createdAt: string;
  inReplyToId?: string | null;
  replyTo?: ThreadPreviewPost | null;
};

export type ThreadPreviewGroup = {
  skippedAncestor: boolean;
  ancestor?: ThreadPreviewPost;
  posts: ThreadPreviewPost[];
};

const parentIdOf = (post: ThreadPreviewPost) =>
  post.inReplyToId ?? post.replyTo?.id;

export const buildThreadPreview = (
  rootId: string,
  replies: ThreadPreviewPost[],
): ThreadPreviewGroup[] => {
  const sorted = [...replies].sort(
    (a, b) =>
      a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  if (!sorted.length) return [];

  const ids = new Set(sorted.map((post) => post.id));
  const parent = new Map(sorted.map((post) => [post.id, post.id]));
  const find = (id: string): string => {
    const current = parent.get(id) ?? id;
    if (current !== id) {
      const root = find(current);
      parent.set(id, root);
      return root;
    }
    return id;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const post of sorted) {
    const parentId = parentIdOf(post);
    if (parentId && ids.has(parentId)) union(post.id, parentId);
  }

  const grouped = new Map<string, ThreadPreviewPost[]>();
  for (const post of sorted) {
    const key = find(post.id);
    const list = grouped.get(key) ?? [];
    list.push(post);
    grouped.set(key, list);
  }

  return [...grouped.values()]
    .map((posts) => {
      const start =
        posts.find((post) => {
          const parentId = parentIdOf(post);
          return !parentId || !ids.has(parentId);
        }) ?? posts[0]!;
      const ordered: ThreadPreviewPost[] = [];
      const used = new Set<string>();
      let current: ThreadPreviewPost | undefined = start;
      while (current && !used.has(current.id)) {
        ordered.push(current);
        used.add(current.id);
        current = posts.find(
          (post) => parentIdOf(post) === current?.id && !used.has(post.id),
        );
      }
      for (const post of posts) {
        if (!used.has(post.id)) ordered.push(post);
      }

      const startParentId = parentIdOf(start);
      const ancestor =
        startParentId && startParentId !== rootId
          ? (start.replyTo ?? undefined)
          : undefined;
      const skippedAncestor = !!(
        ancestor &&
        ancestor.inReplyToId &&
        ancestor.inReplyToId !== rootId
      );
      return { skippedAncestor, ancestor, posts: ordered };
    })
    .sort((a, b) => {
      const aKey = a.ancestor?.createdAt ?? a.posts[0]?.createdAt ?? '';
      const bKey = b.ancestor?.createdAt ?? b.posts[0]?.createdAt ?? '';
      return aKey.localeCompare(bKey);
    });
};

export const getReactionCount = (post: PublicPost) => {
  return countBy(post.reactions, (r) => r.reaction);
};

export const countVotes = (optionsCount: number, answers: Answer[]) => {
  const voteCounts: number[] = new Array(optionsCount).fill(0);
  for (const answer of answers) {
    for (const index of answer.selection) {
      if (index < optionsCount) {
        voteCounts[index] = voteCounts[index] + 1;
      }
    }
  }
  return voteCounts;
};

/** Fill blank poll choices with their placeholder label (e.g. "Option 1"). */
export const resolvePollOptionContents = (
  options: readonly string[],
  fallbackLabel: (index: number) => string,
): string[] =>
  options.map((text, index) => {
    const trimmed = text.trim();
    return trimmed.length > 0 ? trimmed : fallbackLabel(index);
  });

/** Longer choices are rejected by `questionSchema`, so block submit instead. */
export const pollOptionsWithinLimit = (options: readonly string[]): boolean =>
  options.every((text) => text.trim().length <= POLL_OPTION_MAX_LENGTH);

export const collectVotes = (
  post: PublicPost,
): { voteCounts: number[]; votes: AnswerWithPublicProfile[] } => {
  if (post.type !== 'question') {
    return {
      voteCounts: [],
      votes: [],
    };
  }

  const postData = post.data as Question;

  const sortedVoteEntries = post.entries
    .filter((e) => e.type === 'answer')
    .sort(dateSorter<EntryWithPublicProfile>());

  const votesByProfile = groupBy<EntryWithPublicProfile, string>(
    sortedVoteEntries,
    (e) => e.profile.id,
  );

  const lastVoteByProfile = transformValues(
    votesByProfile,
    (votes) => votes.slice(-1)[0],
  );

  const votes: AnswerWithPublicProfile[] = [...Object.values(lastVoteByProfile)]
    .filter((ve) => (ve.data as Answer).selection.length > 0)
    .map((entry) => ({
      profile: entry.profile,
      selection: entry.data.selection,
    }));

  const voteCounts = countVotes(postData.options.length, votes);

  return {
    votes,
    voteCounts,
  };
};

// Records (RSVPs, notices) stored before the wall-clock fix key drifted
// ids that no expanded slot carries anymore; matching through the
// wall-clock key of the requested id resolves those rows to the same
// nominal occurrence (see eventRecurrenceId).
const rsvpIdForEvent = (
  event: Event | undefined,
  recurrenceId: string,
): string => eventRecurrenceId(event, recurrenceId) ?? recurrenceId;

const latestRsvpPerProfile = (rsvps: PublicRsvp[], recurrenceId?: string) => {
  const scoped = rsvps.filter((rsvp) => {
    if (recurrenceId) {
      if (rsvp.recurrenceId) {
        return sameRecurrenceId(rsvp.recurrenceId, recurrenceId);
      }
      return true;
    }
    return true;
  });
  const rsvpsByProfile = groupBy(scoped, (r) => r.profile.id);
  return Object.values(rsvpsByProfile).map((profileRsvps) => {
    const instanceRsvps = recurrenceId
      ? profileRsvps.filter((rsvp) =>
          sameRecurrenceId(rsvp.recurrenceId, recurrenceId),
        )
      : [];
    const seriesRsvps = recurrenceId
      ? profileRsvps.filter((rsvp) => !rsvp.recurrenceId)
      : profileRsvps;
    const pool =
      recurrenceId && instanceRsvps.length > 0 ? instanceRsvps : seriesRsvps;
    const sorted = pool.sort(dateSorter<PublicRsvp>());
    return sorted[sorted.length - 1];
  });
};

export const calculateEffectiveRsvps = (
  post: PublicPost,
  recurrenceId?: string,
) => {
  const event = post.data?.type === 'event' ? post.data : undefined;
  return latestRsvpPerProfile(
    (post.rsvps ?? []).map((rsvp) => {
      if (!rsvp.recurrenceId || !event) return rsvp;
      return {
        ...rsvp,
        recurrenceId: rsvpIdForEvent(event, rsvp.recurrenceId),
      };
    }),
    recurrenceId && event ? rsvpIdForEvent(event, recurrenceId) : recurrenceId,
  ).filter((rsvp): rsvp is PublicRsvp => !!rsvp);
};

export const getEffectiveRsvp = (
  post: PublicPost,
  profileId: string,
  recurrenceId?: string,
) =>
  calculateEffectiveRsvps(post, recurrenceId).find(
    (r) => r.profile.id === profileId,
  );

export const countYesRsvps = (post: PublicPost, recurrenceId?: string) =>
  calculateEffectiveRsvps(post, recurrenceId).filter(
    (r) => r.response === 'yes',
  ).length;

export const countSeriesYesRsvps = (post: PublicPost) =>
  (post.rsvps ?? []).filter((r) => !r.recurrenceId && r.response === 'yes')
    .length;

const attendingResponse = (response?: PublicRsvp['response']) =>
  response === 'yes' || response === 'tentative';

/** Current roster: attending guests, plus organizer removals that can be restored. */
export const listedRsvps = (rsvps: PublicRsvp[]) =>
  rsvps.filter(
    (rsvp) =>
      rsvp.response === 'yes' ||
      rsvp.response === 'tentative' ||
      rsvp.response === 'removed',
  );

/** Set only when a member leaves an attending RSVP. A second "no" stays unset. */
export type RsvpCancelNotice = {
  occurrenceIds: string[];
  series: boolean;
};

export const isRsvpCancelNotice = (data: unknown): data is RsvpCancelNotice => {
  if (!data || typeof data !== 'object') return false;
  const notice = data as RsvpCancelNotice;
  return (
    typeof notice.series === 'boolean' &&
    Array.isArray(notice.occurrenceIds) &&
    notice.occurrenceIds.every((id) => typeof id === 'string')
  );
};

export const rsvpCancelNotice = (
  post: PublicPost,
  profileId: string,
  response: PublicRsvp['response'],
  occurrenceIds?: string[],
): RsvpCancelNotice | undefined => {
  if (response !== 'no') return undefined;
  const event = post.data?.type === 'event' ? post.data : undefined;
  if (!event) return undefined;

  if (occurrenceIds?.length) {
    const canceled = occurrenceIds.filter((id) =>
      attendingResponse(getEffectiveRsvp(post, profileId, id)?.response),
    );
    if (!canceled.length) return undefined;
    return { occurrenceIds: canceled, series: false };
  }

  if (attendingResponse(getEffectiveRsvp(post, profileId)?.response)) {
    return { occurrenceIds: [], series: isRecurringEvent(event) };
  }

  if (!event.recurrence) return undefined;

  const canceled = instanceRsvpIdsForProfile(post, profileId).filter((id) =>
    attendingResponse(getEffectiveRsvp(post, profileId, id)?.response),
  );
  if (!canceled.length) return undefined;
  return { occurrenceIds: canceled, series: false };
};

export type RsvpCancellation = {
  profile: PublicRsvp['profile'];
  recurrenceId?: string;
  canceledAt: string;
  series: boolean;
};

const instanceRsvpKey = (profileId: string, recurrenceId: string) =>
  `${profileId}|${recurrenceId}`;

/** Attending → no transitions, newest first. Later re-RSVPs do not erase them. */
export const listRsvpCancellations = (post: PublicPost): RsvpCancellation[] => {
  const event = post.data?.type === 'event' ? post.data : undefined;
  const recurring = event ? isRecurringEvent(event) : false;
  // Key by the wall-clock id: a pre-fix drifted id and the regenerated id of
  // the same nominal occurrence (or a lookup bridged from either) must group
  // as one instance.
  const keyFor = (profileId: string, recurrenceId: string) =>
    instanceRsvpKey(profileId, rsvpIdForEvent(event, recurrenceId));
  const seriesResponse = new Map<string, PublicRsvp['response']>();
  const instanceResponse = new Map<string, PublicRsvp['response']>();
  const records: RsvpCancellation[] = [];

  for (const rsvp of [...(post.rsvps ?? [])].sort(dateSorter())) {
    const profileId = rsvp.profile.id;
    if (rsvp.response === 'no') {
      if (rsvp.recurrenceId) {
        const key = keyFor(profileId, rsvp.recurrenceId);
        const previous = instanceResponse.has(key)
          ? instanceResponse.get(key)
          : seriesResponse.get(profileId);
        if (attendingResponse(previous)) {
          records.push({
            profile: rsvp.profile,
            recurrenceId: rsvp.recurrenceId,
            canceledAt: rsvp.createdAt,
            series: false,
          });
        }
      } else if (attendingResponse(seriesResponse.get(profileId))) {
        records.push({
          profile: rsvp.profile,
          canceledAt: rsvp.createdAt,
          series: recurring,
        });
      }
    }

    if (rsvp.recurrenceId) {
      instanceResponse.set(keyFor(profileId, rsvp.recurrenceId), rsvp.response);
    } else {
      seriesResponse.set(profileId, rsvp.response);
    }
  }

  return records.reverse();
};

export const rsvpCancelWhenLabels = (
  post: PublicPost,
  notice: RsvpCancelNotice,
): { series: boolean; labels: string[] } => {
  const event = post.data?.type === 'event' ? post.data : undefined;
  if (!event || notice.series) return { series: notice.series, labels: [] };
  const format = (start: string, end?: string) =>
    formatEventWhen(start, {
      end,
      timeZone: event.timeZone,
      allDay: event.wholeDay,
    });
  if (!notice.occurrenceIds.length) {
    return { series: false, labels: [format(event.start, event.end)] };
  }
  return {
    series: false,
    labels: notice.occurrenceIds.map((id) => {
      // A notice recorded before the wall-clock fix keys the drifted id;
      // resolve it to the regenerated slot so the label shows the real time.
      const times = effectiveEventTimes(
        event,
        eventRecurrenceId(event, id) ?? id,
      );
      return format(times.start, times.end);
    }),
  };
};

export const instanceRsvpIdsForProfile = (
  post: PublicPost,
  profileId: string,
): string[] => {
  const event = post.data?.type === 'event' ? post.data : undefined;
  const ids = new Set<string>();
  for (const rsvp of post.rsvps ?? []) {
    if (rsvp.profile.id !== profileId || !rsvp.recurrenceId) continue;
    ids.add(rsvpIdForEvent(event, rsvp.recurrenceId));
  }
  return [...ids];
};

export const overlaySeriesRsvpEntries = (
  response: RSVP['response'],
  instanceIds: string[],
): RSVP[] => [
  { response },
  ...instanceIds.map((recurrenceId) => ({ response, recurrenceId })),
];

export const seriesYesBlockedByCapacity = (
  post: PublicPost,
  profileId: string,
  now = new Date(),
): boolean => {
  const event = post.data?.type === 'event' ? post.data : undefined;
  const maxAttendees = event?.maxAttendees;
  if (!event || !maxAttendees || !event.recurrence) return false;
  const occurrences = listRsvpOccurrences(event, now);
  // No open date left (the current one has ended and nothing follows).
  if (occurrences.length === 0) {
    const current = getEffectiveRsvp(post, profileId);
    if (
      current?.response !== 'yes' &&
      countSeriesYesRsvps(post) >= maxAttendees
    ) {
      return true;
    }
    return false;
  }
  return occurrences.some((occurrence) => {
    const current = getEffectiveRsvp(post, profileId, occurrence.recurrenceId);
    if (current?.response === 'yes') return false;
    return countYesRsvps(post, occurrence.recurrenceId) >= maxAttendees;
  });
};

export const occurrenceHasCapacity = (
  post: PublicPost,
  recurrenceId?: string,
  profileId?: string,
): boolean => {
  const event = post.data?.type === 'event' ? post.data : undefined;
  if (!event?.maxAttendees) return true;
  if (profileId) {
    const current = getEffectiveRsvp(post, profileId, recurrenceId);
    if (current?.response === 'yes') return true;
  }
  return countYesRsvps(post, recurrenceId) < event.maxAttendees;
};

/** Series Register stays enabled while any upcoming date still has a seat. */
export const recurringEventHasOpenOccurrence = (
  post: PublicPost,
  profileId?: string,
  now = new Date(),
): boolean => {
  const event = post.data?.type === 'event' ? post.data : undefined;
  if (!event) return false;
  if (!event.recurrence) {
    return occurrenceHasCapacity(post, undefined, profileId);
  }
  return listRsvpOccurrences(event, now).some((occurrence) =>
    occurrenceHasCapacity(post, occurrence.recurrenceId, profileId),
  );
};

/**
 * Series-page RSVP for the Register/Cancel CTA: prefer the default/next date,
 * then any attending instance so a partial RSVP still shows Cancel.
 */
export const displayRsvpForProfile = (
  post: PublicPost,
  profileId: string,
  options?: {
    recurrenceId?: string;
    lockToOccurrence?: boolean;
    now?: Date;
  },
): PublicRsvp | undefined => {
  const event = post.data?.type === 'event' ? post.data : undefined;
  // One-time events have no occurrences. Older claims stamped the start time
  // onto some RSVPs; a newer unscoped waitlist must still be the current one.
  if (event && !event.recurrence) {
    return getEffectiveRsvp(post, profileId);
  }
  const scopedId = options?.lockToOccurrence
    ? options.recurrenceId
    : event
      ? defaultRsvpRecurrenceId(event, options?.recurrenceId, options?.now)
      : options?.recurrenceId;
  const scoped = getEffectiveRsvp(post, profileId, scopedId);
  if (options?.lockToOccurrence) return scoped;
  if (scoped && scoped.response !== 'no') return scoped;
  if (event?.recurrence) {
    for (const occurrence of listRsvpOccurrences(event, options?.now)) {
      const instance = getEffectiveRsvp(
        post,
        profileId,
        occurrence.recurrenceId,
      );
      if (instance && instance.response !== 'no') return instance;
    }
  }
  return scoped;
};

export const isCapacityEvent = (event: Event) => !!event.maxAttendees;

export const DEFAULT_WAITLIST_OFFER_MINUTES = 60;
export const MAX_WAITLIST_OFFER_MINUTES = 7 * 24 * 60;

export const parseEventMaxAttendeesInput = (
  raw: string,
): number | undefined => {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

export const normalizeWaitlistOfferMinutes = (
  value: number | null | undefined,
): number | undefined => {
  if (value == null || !Number.isFinite(value)) return undefined;
  const minutes = Math.trunc(value);
  if (minutes < 1 || minutes > MAX_WAITLIST_OFFER_MINUTES) return undefined;
  return minutes;
};

export const parseEventWaitlistOfferMinutesInput = (
  raw: string,
): number | undefined => {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return normalizeWaitlistOfferMinutes(Number.parseInt(trimmed, 10));
};

export const withoutEventMaxAttendees = <T extends Event>(event: T): T => {
  const { maxAttendees: _, waitlistOfferMinutes: __, ...rest } = event;
  return rest as T;
};

/** A community-wide jam only broadcasts when the creator opted in. */
export const withoutJamNotifyEveryone = <T extends Event>(event: T): T => {
  if (!event.jam?.notifyEveryone) return event;
  return { ...event, jam: { ...event.jam, notifyEveryone: undefined } } as T;
};

/**
 * Broadcast requires community-wide visibility AND the announce capability
 * (same rule as `POST /admin/posts/:postId/announce`); other visibilities or
 * roles drop the flag. The capability check matters because the save path is
 * reachable without the UI toggle: a plain member's role wildcard-matches
 * `core-posts-create-*`, so a crafted API payload could otherwise plant the
 * flag and blast the whole instance.
 *
 * Exported (rather than kept module-local) because `@openpeepshq/core`'s
 * `createPost`/`updatePost` mutations apply it on the server-side save path;
 * it is not a general-purpose utility — unlike `withoutJamNotifyEveryone` and
 * `withoutEventMaxAttendees`, it takes the creator's roles in addition to the
 * event.
 */
export const withoutCommunityJamNotifyEveryone = <T extends Event>(
  event: T,
  visibility: string | undefined,
  roles?: Role[],
): T =>
  isCommunityWideVisibility(visibility) && canAnnouncePosts(roles)
    ? event
    : withoutJamNotifyEveryone(event);

export const normalizeEventDataForSave = <T extends Event>(event: T): T => {
  const { maxAttendees } = event;
  if (
    maxAttendees == null ||
    !Number.isFinite(maxAttendees) ||
    maxAttendees < 1
  ) {
    return withoutEventMaxAttendees(event);
  }
  const minutes = normalizeWaitlistOfferMinutes(event.waitlistOfferMinutes);
  const { waitlistOfferMinutes: _, ...rest } = event;
  return {
    ...rest,
    maxAttendees: Math.trunc(maxAttendees),
    ...(minutes != null ? { waitlistOfferMinutes: minutes } : {}),
  } as T;
};

/** Null capacity means it was cleared; strip for validation/output. */
export const normalizeEventDataFromDb = <T extends Event>(event: T): T => {
  const { maxAttendees, waitlistOfferMinutes, ...rest } = event;
  return {
    ...rest,
    ...(maxAttendees != null ? { maxAttendees } : {}),
    ...(waitlistOfferMinutes != null ? { waitlistOfferMinutes } : {}),
  } as T;
};

export const normalizePostDataFromDb = (data: PostDataUnion): PostDataUnion =>
  data.type === 'event' ? normalizeEventDataFromDb(data) : data;

/** Nested `data` updates send null to remove cleared capacity fields. */
export type EventDbUpdate = Omit<
  Event,
  'maxAttendees' | 'waitlistOfferMinutes'
> & {
  maxAttendees?: number | null;
  waitlistOfferMinutes?: number | null;
};

export const eventDataForDbUpdate = (
  previous: Event | undefined,
  normalized: Event,
): EventDbUpdate => {
  let next: EventDbUpdate = normalized;
  if (previous?.maxAttendees != null && !('maxAttendees' in normalized)) {
    next = { ...next, maxAttendees: null };
  }
  if (
    previous?.waitlistOfferMinutes != null &&
    !('waitlistOfferMinutes' in normalized)
  ) {
    next = { ...next, waitlistOfferMinutes: null };
  }
  return next;
};

export const canManageEventRsvps = (
  profile: Pick<PublicProfile, 'id'> | undefined,
  post: PublicPost,
) =>
  !!(
    profile &&
    (post.profile.id === profile.id ||
      canModerateJam(profile, post) ||
      (post.data?.type === 'event' &&
        post.data.coOrganizers?.includes(profile.id)))
  );

/**
 * Who sees the event's edit affordances (the "Edit" menu on an event) and the
 * host-side jam block on web and native. On events, the primary organizer and
 * co-organizers hold `core-posts-update` via the `self` / `collaborator`
 * relationships — the same gate the server applies to `PUT /posts/:id` — so the
 * UI only surfaces the controls those calls will actually accept. On non-event
 * posts it matches the author, whose edit affordances are gated by the same
 * `core-posts-update` (self relationship) check server-side.
 *
 * Deliberately narrower than {@link canManageEventRsvps}: a non-owner jam
 * moderator can start a live jam but does not edit the event, so they keep the
 * read-only Start/Join button but no edit menu (per issue #383 scope). The
 * inactive "Start jam" button specifically is gated by {@link canStartJam} —
 * organizers can start the room even when absent from `jam.moderators`.
 */
export const canEditPostOrEvent = (
  profile: Pick<PublicProfile, 'id'> | undefined,
  post: PublicPost,
) =>
  !!(
    profile &&
    (post.profile.id === profile.id ||
      (post.data?.type === 'event' &&
        post.data.coOrganizers?.includes(profile.id)))
  );

/**
 * Primary organizer or a named co-organizer of the event — the single
 * "is staff on this event" predicate. Organizers are not attendees: they are
 * never prompted to RSVP and are exempt from the jam's RSVP/capacity gates
 * (issue #383).
 */
export const isEventOrganizer = (
  profile: Pick<PublicProfile, 'id'> | undefined,
  post: PublicPost,
) =>
  !!(
    profile &&
    post.data?.type === 'event' &&
    (post.profile.id === profile.id ||
      post.data.coOrganizers?.includes(profile.id))
  );

/**
 * May open (start) the event's jam room: a `jam.moderators` member, or the
 * event's primary organizer / a co-organizer — the latter even when not
 * listed in `jam.moderators`. Mirrors the server gate in `createJamToken`.
 */
export const canStartJam = (
  profile: Pick<PublicProfile, 'id'> | undefined,
  post: PublicPost,
) => canModerateJam(profile, post) || isEventOrganizer(profile, post);

export type JamCapacityJoinBlock =
  | { blocked: false }
  | {
      blocked: true;
      reason: 'full' | 'rsvp-required' | 'removed' | 'guest-required';
    };

export const getJamCapacityJoinBlock = (
  post: PublicPost,
  profile: Pick<PublicProfile, 'id'> | undefined,
  recurrenceId?: string,
): JamCapacityJoinBlock => {
  const event = post.data?.type === 'event' ? post.data : undefined;
  if (!event?.maxAttendees || !profile?.id) {
    return { blocked: false };
  }

  // Organizers (primary or co-) are not attendees: they join unconditionally,
  // regardless of capacity or their own RSVP (issue #383).
  if (canModerateJam(profile, post) || isEventOrganizer(profile, post)) {
    return { blocked: false };
  }

  const myRsvp = getEffectiveRsvp(post, profile.id, recurrenceId);
  if (myRsvp?.response === 'yes') {
    return { blocked: false };
  }
  if (myRsvp?.response === 'removed') {
    return { blocked: true, reason: 'removed' };
  }
  if (countYesRsvps(post, recurrenceId) >= event.maxAttendees) {
    return { blocked: true, reason: 'full' };
  }
  // A freed seat stays reserved for the waitlist unless this profile holds the offer.
  const waiting = calculateEffectiveRsvps(post, recurrenceId).filter(
    (rsvp) => rsvp.response === 'waitlist' && rsvp.profile.type !== 'federated',
  );
  const mine = waiting.find((rsvp) => rsvp.profile.id === profile.id);
  const offerOpen =
    !!mine?.offerExpiresAt && Date.parse(mine.offerExpiresAt) > Date.now();
  if (waiting.length > 0 && !offerOpen) {
    return { blocked: true, reason: 'full' };
  }
  return { blocked: true, reason: 'rsvp-required' };
};

export const canDeletePost = (
  authData: AuthorizationData,
  post: PublicPost,
  config: CapabilitiesConfig,
) =>
  checkPostCapabilities(authData, ['core-posts-delete'], post, config).success;

export const canCreatePost = (
  authData: AuthorizationData,
  type: PostType,
  visibility: VisibilityType,
  group?: GroupWithMeta,
) =>
  visibility === 'group'
    ? !!group &&
      checkGroupCapabilities(authData, [`core-posts-create-${type}`], group)
        .success
    : checkRoleCapabilities(authData.profile?.roles, [
        `core-posts-create-${type}-${visibility}`,
      ]).success &&
      scopeMatches({
        scopes: authData.scopes,
        requiredScope: { scopeLevel: 'write', resource: { type: 'posts' } },
      });

export const canCreatePostTypeInAnyGroup = (
  authData: AuthorizationData,
  type: PostType,
) =>
  scopeMatches({
    scopes: authData.scopes,
    requiredScope: { scopeLevel: 'write', resource: { type: 'groups' } },
  }) &&
  !!authData.profile?.memberships?.some(
    (m) =>
      checkGroupCapabilities(
        authData,
        [`core-posts-create-${type}`],
        m.group as GroupWithMeta,
      ).success,
  );

export const canCreatePostTypeWithVisibility = (
  authData: AuthorizationData,
  type: PostType,
  visibility: VisibilityType,
) =>
  visibility === 'group'
    ? canCreatePostTypeInAnyGroup(authData, type)
    : checkRoleCapabilities(authData.profile?.roles, [
        `core-posts-create-${type}-${visibility}`,
      ]).success &&
      scopeMatches({
        scopes: authData.scopes,
        requiredScope: { scopeLevel: 'write', resource: { type: 'posts' } },
      });

export const canCreatePostType = (
  authData: AuthorizationData,
  type: PostType,
) =>
  visibilityTypeValues.some((visibility) =>
    canCreatePostTypeWithVisibility(authData, type, visibility),
  );

/**
 * Scope-free variant of {@link canCreatePostType}: may this profile create a
 * post of `type` in any of `visibilities`, judging capabilities only. Token
 * scopes load after the first paint in the clients, so gating UI on them would
 * flash a denial for allowed users; the create and publish endpoints still
 * enforce scopes (publishing a draft goes through `core-posts-update`, the
 * same capability-based scope-checked path as creation).
 */
export const canCreatePostTypeIgnoringScopes = (
  authData: AuthorizationData,
  type: PostType,
  visibilities: readonly VisibilityType[] = visibilityTypeValues,
) =>
  visibilities.some((visibility) =>
    visibility === 'group'
      ? !!authData.profile?.memberships?.some(
          (m) =>
            checkCapabilities(
              [`core-posts-create-${type}`],
              getGroupCapabilities(authData, m.group as GroupWithMeta),
            ).success,
        )
      : checkRoleCapabilities(authData.profile?.roles, [
          `core-posts-create-${type}-${visibility}`,
        ]).success,
  );

export type PostActionAvailability = {
  canReply: boolean;
  canRepost: boolean;
  canReact: boolean;
};

/**
 * Whether Reply / Repost / React should look live. Non-members of a group
 * post stay fully disabled (existing feed rule). Each action also follows
 * the capability the matching write endpoint actually checks: feed replies
 * need `core-posts-reply`, reposts need create-*, reactions need
 * `core-posts-react`.
 *
 * Reply is intentionally gated only on the `core-posts-reply` relationship
 * check, never on `core-posts-create-*` (issue #2443): the reply endpoint
 * itself only checks `core-posts-reply`, so an admin can strip a role's
 * post-creation capabilities without stripping its ability to reply.
 *
 * Drafts disable every action up front: the author's own `self` relationship
 * grants the full post capabilities, so without this check the Drafts page
 * would render live Reply / Repost / React buttons for the owner's own
 * drafts — the server rejects reply/repost with `error.postNotPublished`,
 * and react/vote have their own draft guards in core (no hidden state
 * mutation on an unpublished post).
 */
export const getPostActionAvailability = (
  authData: AuthorizationData,
  post: PublicPost,
  config: CapabilitiesConfig,
): PostActionAvailability => {
  if (post.isDraft === true) {
    return { canReply: false, canRepost: false, canReact: false };
  }

  const isGroupPost = !!post.groupId || !!post.group;
  const membershipExists = !!authData.profile?.memberships?.some(
    (m) => m.group.id === post.group?.id || m.group.id === post.groupId,
  );
  if (isGroupPost && !membershipExists) {
    return { canReply: false, canRepost: false, canReact: false };
  }

  const canReply = checkPostCapabilities(
    authData,
    ['core-posts-reply'],
    post,
    config,
  ).success;

  const canReact = checkPostCapabilities(
    authData,
    ['core-posts-react'],
    post,
    config,
  ).success;

  const canRepost = post.group
    ? checkGroupCapabilities(
        authData,
        [`core-posts-create-${post.type}`],
        post.group,
      ).success
    : canCreatePost(authData, post.type, post.visibility);

  return { canReply, canRepost, canReact };
};

/** Sentinel handle for block-hidden reply tombstones (no name/handle leak). */
export const HIDDEN_AUTHOR_HANDLE = 'hidden';

export const toHiddenPost = <
  T extends {
    data: PostDataUnion;
    profile: PublicProfile;
    entries?: EntryWithPublicProfile[];
  },
>(
  post: T,
): T & { hidden: true } =>
  ({
    ...post,
    hidden: true,
    data: {
      ...post.data,
      ...('content' in post.data ? { content: '' } : {}),
    },
    // create/edit entries each carry a full content snapshot; dropping them
    // keeps the redacted text out of the hidden post's serialized payload.
    entries: post.entries
      ? post.entries.filter(
          (entry) => entry.type !== 'create' && entry.type !== 'edit',
        )
      : post.entries,
    profile: {
      ...post.profile,
      displayName: undefined,
      handle: HIDDEN_AUTHOR_HANDLE,
      avatar: null,
      header: null,
      bio: undefined,
    },
  }) as T & { hidden: true };

export const isHiddenPost = (post: { hidden?: boolean }): boolean =>
  !!post.hidden;

/**
 * Only posts with `visibility === 'public'` are considered worth handing to
 * the outside world. `withPublicPostReadScopes` additionally grants anonymous
 * read to some `group` posts, but sharing a group post to an anonymous
 * audience is consciously out of scope here.
 */
export const isPubliclyShareable = (post: {
  visibility: VisibilityType;
}): boolean => post.visibility === 'public';

export const participantIds = (
  post: Pick<PublicPost, 'audience' | 'profile'> & { creatorId?: string },
): Set<string> => {
  const ids = new Set(
    (post.audience ?? []).map((member) => member.id).filter(Boolean),
  );
  const creatorId = post.creatorId ?? post.profile?.id;
  if (creatorId) ids.add(creatorId);
  return ids;
};

/** Direct message between exactly two participants. */
export const isOneToOneDm = (
  post: Pick<PublicPost, 'visibility' | 'audience' | 'profile'> & {
    creatorId?: string;
  },
): boolean => post.visibility === 'direct' && participantIds(post).size === 2;

/**
 * A direct-message leave is the reply that leaveConversation posts: it
 * replies to the thread's newest post and leaves the leaver out of the
 * audience, so the thread stops reaching them. Replies created through
 * the conversations endpoint always keep their author in the audience
 * (the endpoint rejects posters who are no longer in the newest post's
 * audience), so a reply whose audience lacks its author is only ever a
 * leave — while a root post whose author is missing from the audience is
 * just a message. Deliberately marker-free: leave posts must stay plain
 * notes so they remain valid ActivityPub direct messages.
 */
export const isConversationLeavePost = (
  post: Pick<PublicPost, 'inReplyToId' | 'audience' | 'profile'>,
): boolean => {
  const authorId = post.profile?.id;
  if (!post.inReplyToId || !authorId) return false;
  return !post.audience?.some((p) => p.id === authorId);
};

export type PostVersionOrder = 'oldest' | 'newest';

export type PostEditVersion = {
  id: string;
  createdAt: string;
  data: PostDataUnion;
  /** Author snapshot of the entry that produced this version. */
  profile: EntryWithPublicProfile['profile'];
  /** Create entry is the original text. Each edit entry is that save's text. */
  kind: 'original' | 'edit';
  current: boolean;
};

type SnapshotEntry = Extract<
  EntryWithPublicProfile,
  { type: 'create' | 'edit' }
>;

const isSnapshotEntry = (
  entry: EntryWithPublicProfile,
): entry is SnapshotEntry => entry.type === 'create' || entry.type === 'edit';

/** True when at least one edit has been saved for this post. */
export const postHasEditHistory = (
  entries: readonly EntryWithPublicProfile[] | undefined,
): boolean => !!entries?.some((entry) => entry.type === 'edit');

/**
 * Saved versions of a post. The create entry is the original; each edit entry
 * stores the content written at that save. Oldest first unless `order` is newest.
 * Returns nothing until the post has been edited.
 */
export const postEditVersions = (
  entries: readonly EntryWithPublicProfile[] | undefined,
  order: PostVersionOrder = 'oldest',
): PostEditVersion[] => {
  if (!postHasEditHistory(entries)) return [];

  const chronological = (entries ?? [])
    .map((entry, index) => ({ entry, index }))
    .filter((item): item is { entry: SnapshotEntry; index: number } =>
      isSnapshotEntry(item.entry),
    )
    .sort(
      (a, b) =>
        Date.parse(a.entry.createdAt) - Date.parse(b.entry.createdAt) ||
        a.index - b.index,
    );

  const last = chronological.length - 1;
  const versions = chronological.map(
    ({ entry, index }, position): PostEditVersion => ({
      id: `${entry.type}-${entry.createdAt}-${index}`,
      createdAt: entry.createdAt,
      data: entry.data,
      profile: entry.profile,
      kind: entry.type === 'create' ? 'original' : 'edit',
      current: position === last,
    }),
  );

  return order === 'newest' ? [...versions].reverse() : versions;
};

export const postEditVersionKind = (
  version: Pick<PostEditVersion, 'current' | 'kind'>,
): 'original' | 'edit' | 'current' =>
  version.current ? 'current' : version.kind;

export const postEditVersionTitle = (
  data: PostDataUnion,
): string | undefined => {
  if (data.type === 'article' || data.type === 'resource') {
    return data.title || undefined;
  }
  if (data.type === 'event') return data.name || undefined;
  return undefined;
};

export const isOneToOneWithBlocked = (
  post: Pick<PublicPost, 'visibility' | 'audience' | 'profile'> & {
    creatorId?: string;
  },
  viewer: { id: string } | undefined | null,
  blockedIds?: Set<string> | string[],
): boolean => {
  if (!viewer || post.visibility !== 'direct') return false;
  const blocked =
    blockedIds instanceof Set ? blockedIds : new Set(blockedIds ?? []);
  if (!blocked.size) return false;
  const others = participantIds(post);
  others.delete(viewer.id);
  return others.size === 1 && blocked.has([...others][0]!);
};

/** First usable text field of a post, whitespace-collapsed and truncated. */
export const messagePreviewText = (
  message: PublicPost,
  maxLength = 160,
): string => {
  const data = message.data;
  if (!data || typeof data !== 'object') return '';
  const text =
    'content' in data && typeof data.content === 'string' && data.content
      ? data.content
      : 'name' in data && typeof data.name === 'string'
        ? data.name
        : 'title' in data && typeof data.title === 'string'
          ? data.title
          : '';
  return truncateText(text.replace(/\s+/g, ' ').trim(), maxLength);
};

/** Display names of a post's audience minus the viewer, comma-joined. */
export const conversationLabel = (
  message: PublicPost,
  viewerId?: string,
): string =>
  (message.audience ?? [])
    .filter((profile) => profile.id !== viewerId)
    .map((profile) => profile.displayName || `@${profile.handle}`)
    .join(', ');
