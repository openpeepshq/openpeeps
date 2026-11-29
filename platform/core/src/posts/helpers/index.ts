import {
  AuthorizationData,
  PostWithMeta,
  PostDataUnion,
  Profile,
  EntryData,
  Post,
  GroupWithMeta,
  Hashtag,
  MentionData,
  ProfileWithMeta,
  hashtagRegex,
  normalizeHashtagTag,
  EntryWithProfile,
  ReactionProfile,
  MentionWithProfile,
  MentionWithPublicProfile,
  RepostWithProfile,
  DbPost,
  DbEntry,
  DbMention,
} from '@openpeepshq/common/types';
import { findProfileByHandle } from '../../profiles/finders';
import { getPublicProfile } from '../../profiles/cache';
import {
  composeFilters,
  connectionFinder,
  connector,
  disconnector,
  filterAndTransform,
} from '../../db/helpers';
import { allpeepDb, collectionInfos } from '../../db';
import type { PgQueryResult } from '../../db/pg/map/types';
import { capabilitiesConfig } from '../../config';
import { canReadPost } from './filters';
import {
  currentReactionsFromEntries,
  isBlockedPair,
  isReactionHistoryEntry,
  isReactionType,
  matchFederatedMentionTokens,
  matchMentionHandles,
  normalizePostDataFromDb,
  toHiddenPost,
  tombstoneProfileWithMetaIfDeleted,
} from '@openpeepshq/common/lib';
import { findProfileByHandleAndDomain } from '../../federation/profiles';
import { ObjectFilter } from '../../db/types';
import { EMBEDDED_REPOSTS_LIMIT } from '../mapping';
import { loadThreadPreviewReplies } from '../threadPreview';

export const isDirect = (post: PostWithMeta) => post.visibility === 'direct';
export const isPrivate = (post: PostWithMeta) => post.visibility === 'private';
export const isUnlisted = (post: PostWithMeta) =>
  post.visibility === 'unlisted';
export const isPublic = (post: PostWithMeta) => post.visibility === 'public';
export const isGroup = (post: PostWithMeta) => post.visibility === 'group';
export const isLocal = (post: PostWithMeta) => post.visibility === 'local';

export * from './filters';

const getTags = (text?: string) => {
  if (!text) return [];
  return (text.match(hashtagRegex) || []).map((tag) =>
    normalizeHashtagTag(tag.substring(1)),
  );
};

export const extractHashtags = (data: PostDataUnion) => {
  const fromContent = getTags(data?.content);
  if (data.type !== 'resource') return fromContent;
  const fromTags = (data.tags ?? []).map((tag) =>
    normalizeHashtagTag(tag.replace(/^#/, '')),
  );
  return [...new Set([...fromContent, ...fromTags])];
};

export const extractMentionHandles = (text?: string): string[] =>
  matchMentionHandles(text);

/**
 * Every mention token in the text: local `@handle` plus remote
 * `handle@domain` (domain lowercased).
 */
export const extractFederatedMentionTokens = (text?: string): string[] =>
  matchFederatedMentionTokens(text);

export const resolveMentionsForPost = async (
  data: PostDataUnion,
): Promise<MentionWithPublicProfile[]> => {
  const byProfileId = new Map<string, MentionWithPublicProfile>();

  for (const token of extractFederatedMentionTokens(data.content)) {
    const [handle, domain] = token.includes('@')
      ? token.split('@')
      : [token, undefined];

    // Local remains the fast path; a remote `handle@domain` token resolves
    // through the federated finder first, then falls back to a local profile
    // with the same handle (keeps behavior for ambiguous local handles).
    // Fallback side effect: when the federated finder misses and a *local*
    // profile matches, the stored `MentionData.text` keeps the `@domain`
    // suffix (`@bob@mastodon.social` against local bob). Consumers of
    // `MentionData.text` must therefore handle both the bare local-handle
    // shape and the `handle@domain` shape for the same profile.
    const profile = domain
      ? ((await findProfileByHandleAndDomain(handle, domain)) ??
        (await findProfileByHandle(handle)))
      : await findProfileByHandle(handle);

    if (profile) {
      // Handles are case-insensitive identity keys, so the stored mention text
      // is normalised to lowercase on both branches (remote tokens are already
      // lowercased at extraction) to keep `MentionData.text` a consistent shape.
      byProfileId.set(profile.id, {
        profile,
        text: `@${handle.toLowerCase()}${domain ? `@${domain}` : ''}`,
      });
    }
  }

  return [...byProfileId.values()];
};

export const entryConnector = connector<Profile, Post, EntryData>(
  collectionInfos.profilesCollection,
  collectionInfos.postsCollection,
  collectionInfos.entriesCollection,
);

export const entryDisconnector = disconnector<Profile, Post>(
  collectionInfos.profilesCollection,
  collectionInfos.postsCollection,
  collectionInfos.entriesCollection,
);

export const replyConnector = connector<Post, Post>(
  collectionInfos.postsCollection,
  collectionInfos.postsCollection,
  collectionInfos.repliesCollection,
);

export const groupConnector = connector<Post, GroupWithMeta>(
  collectionInfos.postsCollection,
  collectionInfos.groupsCollection,
  collectionInfos.postGroupsCollection,
);

export const audienceConnector = connector<Post, Profile>(
  collectionInfos.postsCollection,
  collectionInfos.profilesCollection,
  collectionInfos.audienceCollection,
);

export const audienceConnectionFinder = connectionFinder<Post, Profile>(
  collectionInfos.postsCollection,
  collectionInfos.profilesCollection,
  collectionInfos.audienceCollection,
);

export const hashtagConnector = connector<Post, Hashtag>(
  collectionInfos.postsCollection,
  collectionInfos.hashtagsCollection,
  collectionInfos.postHashtagsCollection,
);

export const hashtagDisconnector = disconnector<Post, Hashtag>(
  collectionInfos.postsCollection,
  collectionInfos.hashtagsCollection,
  collectionInfos.postHashtagsCollection,
);

export const mentionConnector = connector<Post, Profile, MentionData>(
  collectionInfos.postsCollection,
  collectionInfos.profilesCollection,
  collectionInfos.mentionsCollection,
);

export const mentionsConnectionFinder = connectionFinder<Post, Profile>(
  collectionInfos.postsCollection,
  collectionInfos.profilesCollection,
  collectionInfos.mentionsCollection,
);

export const repostConnector = connector<Post, Post>(
  collectionInfos.postsCollection,
  collectionInfos.postsCollection,
  collectionInfos.repostCollection,
);

export const bookmarkConnector = connector<Profile, Post>(
  collectionInfos.profilesCollection,
  collectionInfos.postsCollection,
  collectionInfos.bookmarksCollection,
);

export const bookmarkDisconnector = disconnector<Profile, Post>(
  collectionInfos.profilesCollection,
  collectionInfos.postsCollection,
  collectionInfos.bookmarksCollection,
);

export const postSeenConnector = connector<Profile, Post>(
  collectionInfos.profilesCollection,
  collectionInfos.postsCollection,
  collectionInfos.postSeenCollection,
);

const loadPublicProfile = async (profileId: string, ignoreSoftDelete = false) =>
  tombstoneProfileWithMetaIfDeleted(
    await getPublicProfile(profileId, ignoreSoftDelete),
  );

const addProfileForEntry = async (
  rawEntry: DbEntry,
): Promise<DbEntry & { profile: ProfileWithMeta }> => ({
  ...rawEntry,
  // ignoreSoftDelete: authorship must survive account removal
  profile: (await loadPublicProfile(rawEntry.profile.id, true))!,
});

const addProfileForMention = async (
  rawMention: DbMention,
): Promise<MentionWithProfile> => ({
  ...rawMention,
  profile: (await loadPublicProfile(rawMention.profile.id, true))!,
});

const leanRepostsFromWrappers = async (
  wrappers: DbPost['reposts'],
): Promise<RepostWithProfile[]> => {
  if (!wrappers?.length) return [];

  const withProfiles = await Promise.all(
    wrappers.map(async (wrapper) => {
      const createEntry = wrapper.entries?.find(
        (entry) => entry.type === 'create',
      );
      const profileId = createEntry?.profile?.id ?? wrapper.creatorId;
      if (!profileId) return null;
      const profile = createEntry?.profile
        ? await loadPublicProfile(createEntry.profile.id, true)
        : await loadPublicProfile(profileId, true);
      if (!profile) return null;
      return {
        profile,
        createdAt: wrapper.createdAt,
      } satisfies RepostWithProfile;
    }),
  );

  return withProfiles
    .filter((r): r is RepostWithProfile => !!r)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, EMBEDDED_REPOSTS_LIMIT);
};

export const transformPost = async (
  post: DbPost,
  currentProfile?: ProfileWithMeta,
  options: { embedThreadPreview?: boolean } = {},
): Promise<PostWithMeta> => {
  const embedThreadPreview = options.embedThreadPreview ?? true;
  const nested = { embedThreadPreview: false };
  const allEntries = post.entries
    ? await Promise.all(post.entries.map(addProfileForEntry))
    : [];
  const entries = allEntries.filter(
    (entry) => !isReactionHistoryEntry(entry.type),
  ) as EntryWithProfile[];
  // Legacy logs can carry malformed/empty reactions, so drop anything
  // unusable before it can fail response validation. Reactions attached
  // before a community removed them from its configured set (orphans) are
  // intentionally kept — only new reactions are constrained by the write path.
  const reactions: ReactionProfile[] = currentReactionsFromEntries(allEntries)
    .filter((item) => isReactionType(item.reaction))
    // Privacy boundary: hide reactions from blocked pairs (either direction),
    // mirroring how blocked creators are tombstoned via withBlockTombstone.
    .filter(
      (item) =>
        !currentProfile || !isBlockedPair(currentProfile, item.profile.id),
    )
    .map((item) => ({
      reaction: item.reaction as ReactionProfile['reaction'],
      profile: item.profile as ProfileWithMeta,
    }));
  const reposts = await leanRepostsFromWrappers(post.reposts);
  const audience = post.audience
    ? (
        await Promise.all(post.audience.map((p) => loadPublicProfile(p.id)))
      ).filter((profile): profile is ProfileWithMeta => !!profile)
    : [];
  // Hydrate co-organizer profiles (event posts only) so `FullEvent` can render
  // the co-organizer management tab without an extra query — mirroring the
  // `audience` hydration above.
  const coOrganizerIds =
    post.data?.type === 'event' ? (post.data.coOrganizers ?? []) : [];
  const coOrganizers = coOrganizerIds.length
    ? (
        await Promise.all(coOrganizerIds.map((id) => loadPublicProfile(id)))
      ).filter((profile): profile is ProfileWithMeta => !!profile)
    : undefined;
  const mentions = post.mentions
    ? await Promise.all(post.mentions.map(addProfileForMention))
    : [];
  const createProfile = entries.find(
    (entry) => entry.type === 'create',
  )?.profile;
  const profile =
    createProfile ??
    (post.creatorId
      ? await loadPublicProfile(post.creatorId, true)
      : undefined);
  const preview = embedThreadPreview
    ? await loadThreadPreviewReplies(post.id, currentProfile)
    : {
        replies: (post.latestReplies ?? []) as DbPost[],
        hasMore: !!post.latestRepliesHasMore,
      };
  const latestReplies = (
    await Promise.all(
      preview.replies.map((reply) =>
        transformPost(reply, currentProfile, nested),
      ),
    )
  ).filter((reply) => !!reply.profile);
  return {
    ...post,
    publishedAt: post.publishedAt ?? undefined,
    isDraft: post.publishedAt == null,
    data: post.data ? normalizePostDataFromDb(post.data) : post.data,
    seen: currentProfile ? post.seen : undefined,
    replyTo: post.replyTo
      ? withBlockTombstone(
          await transformPost(post.replyTo, currentProfile, nested),
          currentProfile,
        )
      : undefined,
    latestReplies: latestReplies.map((reply) =>
      withBlockTombstone(reply, currentProfile),
    ),
    latestRepliesHasMore: preview.hasMore,
    repost: post.repost
      ? await transformPost(post.repost, currentProfile, {
          embedThreadPreview,
        })
      : undefined,
    rsvps: entries
      .filter((entry) => entry.type === 'rsvp')
      .map((entry) => ({
        profile: entry.profile,
        response: entry.data.response,
        recurrenceId: entry.data.recurrenceId,
        ...(entry.data.waitlistJoinedAt
          ? { waitlistJoinedAt: entry.data.waitlistJoinedAt }
          : {}),
        ...(entry.data.offerExpiresAt
          ? { offerExpiresAt: entry.data.offerExpiresAt }
          : {}),
        createdAt: entry.createdAt,
      })),
    audience,
    mentions,
    coOrganizers,
    profile: profile!,
    entries,
    reactions,
    reposts,
  };
};

const withBlockTombstone = <T extends PostWithMeta>(
  post: T,
  currentProfile?: ProfileWithMeta,
): T => {
  const creatorId = post.creatorId ?? post.profile?.id;
  return creatorId && isBlockedPair(currentProfile, creatorId)
    ? (toHiddenPost(post) as T)
    : post;
};

export const toFilteredPostsList = async (
  queryResult: PgQueryResult<DbPost>,
  options: {
    authData: AuthorizationData;
    limit?: number;
    offset?: number;
    filters?: ObjectFilter<PostWithMeta>[];
  },
) => {
  const { authData, limit = 100, offset = 0, filters = [] } = options;
  const { db } = await allpeepDb();
  const config = await capabilitiesConfig();
  return filterAndTransform(queryResult, db, {
    filter: composeFilters(canReadPost(config, authData), ...filters),
    transform: (post) => transformPost(post, authData.profile),
    limit,
    offset,
  });
};
