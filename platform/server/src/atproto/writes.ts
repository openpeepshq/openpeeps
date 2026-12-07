import {
  AP_LIKE_REACTION,
  checkRoleCapabilities,
} from '@openpeepshq/common/lib';
import { ATPROTO_COLLECTIONS } from '@openpeepshq/common/types';
import type { Role } from '@openpeepshq/common/types';
import {
  deleteProjectedRecord,
  findPostIdByAtUri,
  findProfileByDid,
  getRecord,
  projectFollow,
  projectLike,
  projectPublicNote,
  storeBlob,
} from '@openpeepshq/core/atproto';
import type { AtprotoSessionClaims } from '@openpeepshq/core/atproto';
import { config } from '@openpeepshq/core/config';
import { findProfile, follow } from '@openpeepshq/core/profiles';
import {
  createPost,
  deletePost,
  findPost,
  reactToPost,
  updatePost,
} from '@openpeepshq/core/posts';

/**
 * Collections a session may create through the write surface.
 * `app.bsky.actor.profile` is deliberately absent: a free-form `createRecord`
 * of a profile record would write a record the projection does not own
 * (profile mutations flow through the core profile path, and the profile
 * record is projection-managed at rkey `self`). The schema is still
 * registered for reads via the core projection.
 */
export const WRITE_COLLECTIONS = new Set<string>([
  ATPROTO_COLLECTIONS.post,
  ATPROTO_COLLECTIONS.follow,
  ATPROTO_COLLECTIONS.like,
]);

export const canCreatePublicNote = (roles: Role[]) =>
  checkRoleCapabilities(roles, ['core-posts-create-note-public']).success;

/** `putRecord` replace is only representable where the client can address
 * the record by rkey (posts). Thrown for projection-assigned rkeys. */
export class MethodNotImplemented extends Error {}

/** Blob rejected by a configured limit (size or mime type), not by the
 * storage layer — the XRPC handler maps it to a 400 without string
 * matching. */
export class BlobError extends Error {}

const postText = (record: Record<string, unknown>) =>
  typeof record.text === 'string' ? record.text : '';

/**
 * Creates a record for a collection the write surface owns. A follow/like
 * whose projection fails throws (→ 400) instead of reporting a synthetic
 * `cid: ''` for a record that does not exist in the CAR. The collection
 * allowlist is enforced HERE (the XRPC handlers do not re-check it).
 */
export const createRecordForSession = async (
  claims: AtprotoSessionClaims,
  input: {
    collection: string;
    rkey?: string;
    record: Record<string, unknown>;
  },
) => {
  if (!WRITE_COLLECTIONS.has(input.collection)) {
    throw new Error('Collection not allowed');
  }
  const profile = await findProfile(claims.profileId);
  if (!profile) throw new Error('Unknown profile');
  if (input.collection === ATPROTO_COLLECTIONS.post) {
    if (!canCreatePublicNote(profile.roles)) {
      throw new Error('Missing core-posts-create-note-public');
    }
    const post = await createPost(
      { type: 'note', content: postText(input.record) },
      profile,
      { type: 'note', visibility: 'public', creatorId: profile.id },
      {},
    );
    const projected = await projectPublicNote(post);
    if (!projected) throw new Error('Failed to project public note');
    return projected;
  }
  if (input.collection === ATPROTO_COLLECTIONS.follow) {
    const subject =
      typeof input.record.subject === 'string' ? input.record.subject : '';
    const followed = await findProfileByDid(subject);
    if (!followed) throw new Error('Unknown subject');
    await follow(profile, followed, { reblogs: true, notify: true });
    const projected = await projectFollow(profile, followed);
    if (!projected) throw new Error('Failed to project follow');
    return projected;
  }
  if (input.collection === ATPROTO_COLLECTIONS.like) {
    const subject = input.record.subject as { uri?: string } | undefined;
    const postId = subject?.uri ? await findPostIdByAtUri(subject.uri) : null;
    if (!postId) throw new Error('Unknown subject');
    const post = await findPost(postId);
    if (!post) throw new Error('Unknown subject');
    await reactToPost(post, profile, { reaction: AP_LIKE_REACTION });
    const projected = await projectLike(profile, post, AP_LIKE_REACTION);
    if (!projected) throw new Error('Failed to project like');
    return projected;
  }
  throw new Error('Collection not allowed');
};

/**
 * Replace the record at `(did, collection, rkey)`. Implemented for posts
 * (client-addressable rkeys): the underlying note is updated and re-projected
 * at the same rkey, so the record count stays one while `cid`/`rev` advance.
 * Follow / like use projection-assigned rkeys the client cannot address, so
 * they throw {@link MethodNotImplemented} (→ 501). The collection allowlist
 * is enforced HERE.
 */
export const putRecordForSession = async (
  claims: AtprotoSessionClaims,
  input: {
    collection: string;
    rkey: string;
    record: Record<string, unknown>;
  },
) => {
  if (!WRITE_COLLECTIONS.has(input.collection)) {
    throw new Error('Collection not allowed');
  }
  const profile = await findProfile(claims.profileId);
  if (!profile) throw new Error('Unknown profile');
  if (input.collection !== ATPROTO_COLLECTIONS.post) {
    throw new MethodNotImplemented(
      `com.atproto.repo.putRecord is not implemented for ${input.collection}`,
    );
  }
  const existing = await getRecord(claims.did, input.collection, input.rkey);
  if (!existing) throw new Error('Unknown record');
  const postId = await findPostIdByAtUri(existing.uri);
  const post = postId ? await findPost(postId) : undefined;
  if (!post) throw new Error('Unknown record');
  if (post.creatorId !== profile.id) throw new Error('Not your record');
  const updated = await updatePost(post, profile, {
    type: 'note',
    content: postText(input.record),
  });
  const projected = await projectPublicNote(updated);
  if (!projected) throw new Error('Failed to project public note');
  return projected;
};

export const deleteRecordForSession = async (
  claims: AtprotoSessionClaims,
  input: { collection: string; rkey: string },
) => {
  if (!WRITE_COLLECTIONS.has(input.collection)) {
    throw new Error('Collection not allowed');
  }
  const profile = await findProfile(claims.profileId);
  if (!profile) throw new Error('Unknown profile');
  const uri = `at://${claims.did}/${input.collection}/${input.rkey}`;
  if (input.collection === ATPROTO_COLLECTIONS.post) {
    const postId = await findPostIdByAtUri(uri);
    const post = postId ? await findPost(postId) : undefined;
    if (post) await deletePost(post, profile);
  }
  await deleteProjectedRecord(claims.did, input.collection, input.rkey);
  return { uri, success: true };
};

export const uploadBlobForSession = async (
  claims: AtprotoSessionClaims,
  bytes: Uint8Array,
  mimeType?: string,
) => {
  const atproto = (await config()).atproto;
  if (bytes.byteLength > atproto.maxBlobBytes) {
    throw new BlobError(`Blob exceeds ${atproto.maxBlobBytes} bytes`);
  }
  const mime = (mimeType ?? '').split(';')[0]?.trim().toLowerCase();
  if (!mime || !atproto.allowedBlobMimeTypes.includes(mime)) {
    throw new BlobError('Blob mime type not allowed');
  }
  return storeBlob({ did: claims.did, bytes, mimeType: mime });
};
