import { withDeletedProfileIdentity } from '@openpeepshq/common/lib';
import * as documents from '../schema/documents';
import * as edges from '../schema/edges';
import {
  modelTimestampsFromRow,
  normalizeIsoDatetime,
  rowToModel,
  type RowTimestamps,
} from '../mappers';

// Drizzle table handles are passed through dynamic lookups; keep loose typing.
export type PgTable = unknown;

export const asTable = (table: PgTable): Record<string, unknown> =>
  table as Record<string, unknown>;

/**
 * Column the map layer treats as a document's id. Profile settings are
 * addressed by profile id; legacy rows keep a different primary key.
 */
export const documentIdColumn = (
  collection: string,
  table: Record<string, unknown>,
) => (collection === 'profileSettings' ? table.profileId : table.id);

export type DocumentConfig = {
  kind: 'document';
  table: PgTable;
  splitPatch: (data: Record<string, unknown>) => {
    scalars: Record<string, unknown>;
    body: Record<string, unknown>;
  };
};

export type EdgeConfig = {
  kind: 'edge';
  table: PgTable;
  fromCollection: string;
  toCollection: string;
};

export type CollectionConfig = DocumentConfig | EdgeConfig;

const bodyOnly = (data: Record<string, unknown>) => ({
  scalars: {},
  body: { ...data },
});

const withScalars =
  (...scalarKeys: string[]) =>
  (data: Record<string, unknown>) => {
    const scalars: Record<string, unknown> = {};
    const body: Record<string, unknown> = { ...data };
    for (const key of scalarKeys) {
      if (key in body) {
        scalars[key] = body[key];
        delete body[key];
      }
    }
    return { scalars, body };
  };

const postsSplit = (data: Record<string, unknown>) => {
  const {
    type,
    visibility,
    creatorId,
    lastActivityAt,
    publishedAt,
    data: postBody,
    uri,
    inReplyToUri,
    atUri,
    cid,
    ...rest
  } = data;
  const scalars: Record<string, unknown> = {};
  if (type !== undefined) scalars.type = type;
  if (visibility !== undefined) scalars.visibility = visibility;
  if (creatorId !== undefined) scalars.creatorId = creatorId;
  if (lastActivityAt !== undefined) scalars.lastActivityAt = lastActivityAt;
  if (publishedAt !== undefined) scalars.publishedAt = publishedAt;
  if (uri !== undefined) scalars.uri = uri;
  if (inReplyToUri !== undefined) scalars.inReplyToUri = inReplyToUri;
  if (atUri !== undefined) scalars.atUri = atUri;
  if (cid !== undefined) scalars.cid = cid;
  const body =
    postBody !== undefined ? { ...(postBody as object) } : { ...rest };
  if (postBody === undefined) {
    delete (body as Record<string, unknown>).type;
    delete (body as Record<string, unknown>).visibility;
    delete (body as Record<string, unknown>).creatorId;
    delete (body as Record<string, unknown>).lastActivityAt;
    delete (body as Record<string, unknown>).publishedAt;
    delete (body as Record<string, unknown>).uri;
    delete (body as Record<string, unknown>).inReplyToUri;
    delete (body as Record<string, unknown>).atUri;
    delete (body as Record<string, unknown>).cid;
  }
  return { scalars, body };
};

const ACTOR_SCALAR_KEYS = [
  'uri',
  'inboxUrl',
  'sharedInboxUrl',
  'publicKeyPem',
  'privateKeyPem',
  'keyId',
  'fetchedAt',
  'did',
  'atHandle',
  'pdsEndpoint',
  'atSigningPublicKey',
  'atSigningPrivateKey',
] as const;

const profilesSplit = (data: Record<string, unknown>) => {
  const { handle, type, activityPub, ...rest } = data;
  const scalars: Record<string, unknown> = {};
  if (handle !== undefined) scalars.handle = handle;
  if (type !== undefined) scalars.type = type;
  if (activityPub !== undefined) {
    const domain = (activityPub as { domain?: string }).domain;
    if (domain !== undefined) scalars.activityPubDomain = domain;
  }
  const body: Record<string, unknown> = { ...rest };
  for (const key of ACTOR_SCALAR_KEYS) {
    if (key in body) {
      scalars[key] = body[key];
      delete body[key];
    }
  }
  return { scalars, body };
};

/** App model uses `tag`; Postgres column is `name`. */
const hashtagsSplit = (data: Record<string, unknown>) => {
  const normalized = { ...data };
  if ('tag' in normalized && !('name' in normalized)) {
    normalized.name = normalized.tag;
    delete normalized.tag;
  }
  if (typeof normalized.name === 'string') {
    normalized.name = normalized.name.trim().toLowerCase();
  }
  return withScalars('name')(normalized);
};

/** Older jam events stored jamId; the column is post_id. */
const jamEventsSplit = (data: Record<string, unknown>) => {
  const { postId, jamId, recurrenceId, ...rest } = data;
  const scalars: Record<string, unknown> = {};
  const resolvedPostId = postId ?? jamId;
  if (resolvedPostId !== undefined) {
    scalars.postId = resolvedPostId;
  }
  if (recurrenceId !== undefined) {
    scalars.recurrenceId = recurrenceId;
  }
  return { scalars, body: { ...rest } };
};

/** Legacy settings docs use profile id as document id, not profileId. */
const profileSettingsSplit = (data: Record<string, unknown>) => {
  const { profileId, id, ...rest } = data;
  const scalars: Record<string, unknown> = {};
  const resolvedProfileId = profileId ?? id;
  if (resolvedProfileId !== undefined) {
    scalars.profileId = resolvedProfileId;
  }
  return { scalars, body: { ...rest } };
};

export const documentRegistry: Record<string, DocumentConfig> = {
  accounts: {
    kind: 'document',
    table: documents.accounts,
    splitPatch: withScalars('email', 'passwordHash', 'emailValidated', 'guest'),
  },
  profiles: {
    kind: 'document',
    table: documents.profiles,
    splitPatch: profilesSplit,
  },
  posts: {
    kind: 'document',
    table: documents.posts,
    splitPatch: postsSplit,
  },
  groups: {
    kind: 'document',
    table: documents.groups,
    splitPatch: withScalars('handle'),
  },
  hashtags: {
    kind: 'document',
    table: documents.hashtags,
    splitPatch: hashtagsSplit,
  },
  roles: {
    kind: 'document',
    table: documents.roles,
    splitPatch: withScalars('key', 'isDefault'),
  },
  notifications: {
    kind: 'document',
    table: documents.notifications,
    splitPatch: withScalars('profileId'),
  },
  reports: {
    kind: 'document',
    table: documents.reports,
    splitPatch: bodyOnly,
  },
  accessTokens: {
    kind: 'document',
    table: documents.accessTokens,
    splitPatch: bodyOnly,
  },
  pushSubscriptions: {
    kind: 'document',
    table: documents.pushSubscriptions,
    splitPatch: bodyOnly,
  },
  inviteLinks: {
    kind: 'document',
    table: documents.inviteLinks,
    splitPatch: withScalars('slug'),
  },
  jamEvents: {
    kind: 'document',
    table: documents.jamEvents,
    splitPatch: jamEventsSplit,
  },
  mediaAttachments: {
    kind: 'document',
    table: documents.mediaAttachments,
    splitPatch: bodyOnly,
  },
  processingStats: {
    kind: 'document',
    table: documents.processingStats,
    splitPatch: withScalars('filetype', 'filesize'),
  },
  profileSettings: {
    kind: 'document',
    table: documents.profileSettings,
    splitPatch: profileSettingsSplit,
  },
  configs: {
    kind: 'document',
    table: documents.configs,
    splitPatch: bodyOnly,
  },
  i18n: {
    kind: 'document',
    table: documents.i18nEntries,
    splitPatch: withScalars('locale', 'namespace'),
  },
};

export const edgeRegistry: Record<string, EdgeConfig> = {
  follows: {
    kind: 'edge',
    table: edges.follows,
    fromCollection: 'profiles',
    toCollection: 'profiles',
  },
  blocks: {
    kind: 'edge',
    table: edges.blocks,
    fromCollection: 'profiles',
    toCollection: 'profiles',
  },
  requestsFollow: {
    kind: 'edge',
    table: edges.requestsFollow,
    fromCollection: 'profiles',
    toCollection: 'profiles',
  },
  controls: {
    kind: 'edge',
    table: edges.controls,
    fromCollection: 'accounts',
    toCollection: 'profiles',
  },
  mentions: {
    kind: 'edge',
    table: edges.mentions,
    fromCollection: 'posts',
    toCollection: 'profiles',
  },
  audience: {
    kind: 'edge',
    table: edges.audience,
    fromCollection: 'posts',
    toCollection: 'profiles',
  },
  postHashtags: {
    kind: 'edge',
    table: edges.postHashtags,
    fromCollection: 'posts',
    toCollection: 'hashtags',
  },
  entries: {
    kind: 'edge',
    table: edges.entries,
    fromCollection: 'profiles',
    toCollection: 'posts',
  },
  replyTo: {
    kind: 'edge',
    table: edges.replyTo,
    fromCollection: 'posts',
    toCollection: 'posts',
  },
  repost: {
    kind: 'edge',
    table: edges.repost,
    fromCollection: 'posts',
    toCollection: 'posts',
  },
  bookmarks: {
    kind: 'edge',
    table: edges.bookmarks,
    fromCollection: 'profiles',
    toCollection: 'posts',
  },
  postSeen: {
    kind: 'edge',
    table: edges.postSeen,
    fromCollection: 'profiles',
    toCollection: 'posts',
  },
  profileSeen: {
    kind: 'edge',
    table: edges.profileSeen,
    fromCollection: 'profiles',
    toCollection: 'profiles',
  },
  hasSeen: {
    kind: 'edge',
    table: edges.hasSeen,
    fromCollection: 'profiles',
    toCollection: 'posts',
  },
  hasRead: {
    kind: 'edge',
    table: edges.hasRead,
    fromCollection: 'profiles',
    toCollection: 'notifications',
  },
  userGroups: {
    kind: 'edge',
    table: edges.userGroups,
    fromCollection: 'profiles',
    toCollection: 'groups',
  },
  postGroups: {
    kind: 'edge',
    table: edges.postGroups,
    fromCollection: 'posts',
    toCollection: 'groups',
  },
  hasRole: {
    kind: 'edge',
    table: edges.hasRole,
    fromCollection: 'profiles',
    toCollection: 'roles',
  },
  profileAccessTokens: {
    kind: 'edge',
    table: edges.profileAccessTokens,
    fromCollection: 'profiles',
    toCollection: 'accessTokens',
  },
  accountToPushSubscription: {
    kind: 'edge',
    table: edges.accountToPushSubscription,
    fromCollection: 'accounts',
    toCollection: 'pushSubscriptions',
  },
  createdReport: {
    kind: 'edge',
    table: edges.createdReport,
    fromCollection: 'profiles',
    toCollection: 'reports',
  },
  isReportedProfile: {
    kind: 'edge',
    table: edges.isReportedProfile,
    fromCollection: 'reports',
    toCollection: 'profiles',
  },
  isReportedObject: {
    kind: 'edge',
    table: edges.isReportedObject,
    fromCollection: 'reports',
    toCollection: 'posts',
  },
  inviteLinkCreators: {
    kind: 'edge',
    table: edges.inviteLinkCreators,
    fromCollection: 'inviteLinks',
    toCollection: 'profiles',
  },
  inviteLinkRedeemers: {
    kind: 'edge',
    table: edges.inviteLinkRedeemers,
    fromCollection: 'inviteLinks',
    toCollection: 'profiles',
  },
  jamRecordings: {
    kind: 'edge',
    table: edges.jamRecordings,
    fromCollection: 'profiles',
    toCollection: 'posts',
  },
  profileHashtags: {
    kind: 'edge',
    table: edges.profileHashtags,
    fromCollection: 'profiles',
    toCollection: 'hashtags',
  },
};

export const getCollectionConfig = (
  collection: string,
): CollectionConfig | undefined =>
  documentRegistry[collection] ?? edgeRegistry[collection];

export const getTableForCollection = (collection: string): PgTable => {
  const config = getCollectionConfig(collection);
  if (!config) {
    throw new Error(`Unknown collection: ${collection}`);
  }
  return config.table;
};

export const isEdgeCollection = (collection: string): boolean =>
  collection in edgeRegistry;

export const parseDocRef = (
  ref: string,
): { collection: string; id: string } | undefined => {
  const slash = ref.indexOf('/');
  if (slash <= 0) return undefined;
  return { collection: ref.slice(0, slash), id: ref.slice(slash + 1) };
};

export const docRef = (collection: string, id: string) => `${collection}/${id}`;

const rowTimestamps = (row: RowTimestamps) => modelTimestampsFromRow(row);

export const rowToDocument = (
  collection: string,
  row: Record<string, unknown>,
  keepMetadata = false,
): Record<string, unknown> => {
  const config = getCollectionConfig(collection);
  if (!config) {
    throw new Error(`Unknown collection: ${collection}`);
  }

  const timestamps = rowTimestamps(row as RowTimestamps);

  if (config.kind === 'edge') {
    const fromId = row.fromId as string;
    const toId = row.toId as string;
    // Body fields first; row id / edge refs / timestamps always win so a
    // stale body.id (from older inserts) cannot shadow the primary key.
    const base = {
      ...((row.body ?? {}) as Record<string, unknown>),
      id: row.id as string,
      _from: docRef(config.fromCollection, fromId),
      _to: docRef(config.toCollection, toId),
      createdAt: timestamps.createdAt,
      updatedAt: timestamps.updatedAt,
    };
    return keepMetadata ? base : base;
  }

  switch (collection) {
    case 'accounts':
      return rowToModel(
        row.id as string,
        {
          email: row.email,
          passwordHash: row.passwordHash,
          emailValidated: row.emailValidated,
          guest: row.guest ?? undefined,
        },
        timestamps,
      );
    case 'profiles':
      return withDeletedProfileIdentity(
        rowToModel(
          row.id as string,
          {
            handle: row.handle,
            type: row.type,
            ...(row.activityPubDomain
              ? { activityPub: { domain: row.activityPubDomain } }
              : {}),
            ...((row.body ?? {}) as Record<string, unknown>),
            ...(typeof row.uri === 'string' ? { uri: row.uri } : {}),
            ...(typeof row.inboxUrl === 'string'
              ? { inboxUrl: row.inboxUrl }
              : {}),
            ...(typeof row.sharedInboxUrl === 'string'
              ? { sharedInboxUrl: row.sharedInboxUrl }
              : {}),
            ...(typeof row.publicKeyPem === 'string'
              ? { publicKeyPem: row.publicKeyPem }
              : {}),
            // privateKeyPem stays on the column and is never hydrated here.
            ...(typeof row.keyId === 'string' ? { keyId: row.keyId } : {}),
            ...(typeof row.fetchedAt === 'string'
              ? { fetchedAt: normalizeIsoDatetime(row.fetchedAt) }
              : {}),
            ...(typeof row.did === 'string' ? { did: row.did } : {}),
            ...(typeof row.atHandle === 'string'
              ? { atHandle: row.atHandle }
              : {}),
            ...(typeof row.pdsEndpoint === 'string'
              ? { pdsEndpoint: row.pdsEndpoint }
              : {}),
          },
          timestamps,
        ),
      );
    case 'posts': {
      const lastActivityAt = row.lastActivityAt
        ? normalizeIsoDatetime(row.lastActivityAt as string)
        : timestamps.createdAt;
      return {
        ...rowToModel(
          row.id as string,
          {
            type: row.type,
            visibility: row.visibility,
            creatorId: row.creatorId,
            ...(typeof row.uri === 'string' ? { uri: row.uri } : {}),
            ...(typeof row.inReplyToUri === 'string'
              ? { inReplyToUri: row.inReplyToUri }
              : {}),
            ...(typeof row.publishedAt === 'string'
              ? { publishedAt: normalizeIsoDatetime(row.publishedAt) }
              : {}),
            ...(typeof row.atUri === 'string' ? { atUri: row.atUri } : {}),
            ...(typeof row.cid === 'string' ? { cid: row.cid } : {}),
            data: row.body ?? {},
          },
          timestamps,
        ),
        lastActivityAt,
      };
    }
    case 'groups':
      return rowToModel(
        row.id as string,
        {
          handle: row.handle,
          ...((row.body ?? {}) as Record<string, unknown>),
        },
        timestamps,
      );
    case 'hashtags':
      return rowToModel(row.id as string, { tag: row.name }, timestamps);
    case 'roles':
      return rowToModel(
        row.id as string,
        {
          key: row.key,
          isDefault: row.isDefault,
          ...((row.body ?? {}) as Record<string, unknown>),
        },
        timestamps,
      );
    case 'notifications':
      return rowToModel(
        row.id as string,
        {
          profileId: row.profileId,
          ...((row.body ?? {}) as Record<string, unknown>),
        },
        timestamps,
      );
    case 'jamEvents':
      return rowToModel(
        row.id as string,
        {
          jamId: row.postId,
          ...((row.body ?? {}) as Record<string, unknown>),
          // recurrence_id is the denormalized source of truth; a stale body
          // value from a pre-migration write must not shadow it. The column is
          // null for one-off jams, so only a real occurrence id overrides the
          // body (an explicit null would fail the optional-string schema).
          ...(typeof row.recurrenceId === 'string'
            ? { recurrenceId: row.recurrenceId }
            : {}),
        },
        timestamps,
      );
    case 'processingStats':
      return rowToModel(
        row.id as string,
        {
          filetype: row.filetype,
          filesize: row.filesize,
          ...((row.body ?? {}) as Record<string, unknown>),
        },
        timestamps,
      );
    case 'profileSettings':
      return rowToModel(
        row.profileId as string,
        (row.body ?? {}) as Record<string, unknown>,
        timestamps,
      );
    case 'inviteLinks':
      return rowToModel(
        row.id as string,
        {
          slug: row.slug,
          ...((row.body ?? {}) as Record<string, unknown>),
        },
        timestamps,
      );
    default:
      return rowToModel(
        row.id as string,
        (row.body ?? {}) as Record<string, unknown>,
        timestamps,
      );
  }
};

export const searchViewCollections: Record<string, string> = {
  groupSearch: 'groups',
  profileSearch: 'profiles',
  postSearch: 'posts',
};
