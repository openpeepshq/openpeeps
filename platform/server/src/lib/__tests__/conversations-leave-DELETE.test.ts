import { beforeEach, describe, expect, it, vi } from 'vitest';

// Unit-level test of the conversation-leave endpoint. Mirrors the
// conversations-post-POST.test.ts pattern: auth (`#lib/auth`) and the
// DB-backed post lookups (`@openpeepshq/core/posts`) are mocked while the
// endpoint's own branch logic runs unmocked.
vi.mock('#lib/auth', () => ({
  ensureLocalProfile: vi.fn(async () => ({ id: 'profile-1' })),
  ensureScope: vi.fn(async () => undefined),
  ensurePostCapabilities: vi.fn(async () => undefined),
}));

vi.mock('@openpeepshq/core/posts', () => ({
  findPost: vi.fn(),
  findLatestThreadPostId: vi.fn(),
  findPostsForAuth: vi.fn(),
  leaveConversation: vi.fn(),
}));

import {
  findPost,
  findLatestThreadPostId,
  findPostsForAuth,
  leaveConversation,
} from '@openpeepshq/core/posts';
import { ensureLocalProfile } from '#lib/auth';
import {
  apiEndpoint,
  Param,
} from '../../api/openpeeps/core/v1/conversations/[conversationId]/leave/DELETE';

const event = { context: { authData: {} } } as never;

const UUID = '11111111-1111-4111-8111-111111111111';
const OTHER_UUID = '22222222-2222-4222-8222-222222222222';
const OTHER_ID = OTHER_UUID;

const directRoot = (audienceIds: string[]) =>
  ({
    id: UUID,
    visibility: 'direct',
    type: 'note',
    inReplyToId: null,
    profile: { id: 'profile-1' },
    audience: audienceIds.map((id) => ({ id })),
  }) as never;

const call = (conversationId: string) =>
  apiEndpoint.handle({
    body: {},
    query: {},
    param: { conversationId },
    event,
  });

beforeEach(() => {
  vi.mocked(ensureLocalProfile)
    .mockReset()
    .mockImplementation(async () => ({ id: 'profile-1' }));
  vi.mocked(findPost).mockReset();
  vi.mocked(findLatestThreadPostId).mockReset();
  vi.mocked(findPostsForAuth).mockReset();
  vi.mocked(leaveConversation).mockReset();
  vi.mocked(findLatestThreadPostId).mockResolvedValue(UUID);
});

describe('DELETE /conversations/:id/leave', () => {
  it('pins the endpoint contract against schema drift', () => {
    // The param must be a uuid: a non-UUID conversationId today would
    // reach findPost and surface as a 500 instead of a validation error.
    expect(() => Param.parse({ conversationId: UUID })).not.toThrow();
    expect(() => Param.parse({ conversationId: 'not-a-uuid' })).toThrow();
  });

  it('leaves a conversation where the caller is in the newest audience', async () => {
    vi.mocked(findPost).mockResolvedValueOnce(
      directRoot(['profile-1', OTHER_ID]),
    );
    vi.mocked(findPostsForAuth).mockResolvedValueOnce([
      directRoot(['profile-1', OTHER_ID]),
    ]);

    await expect(call(UUID)).resolves.toEqual({ success: true });
    expect(vi.mocked(leaveConversation)).toHaveBeenCalledTimes(1);
  });

  it('403s when the caller is not a participant (leaver rejoining)', async () => {
    // The caller is the group's third participant who already left; the
    // newest post is a normal message by another participant and no longer
    // reaches them. The participation check must reject this even though
    // the caller is still in the root's audience.
    vi.mocked(findPost).mockResolvedValueOnce(directRoot([OTHER_ID]));
    vi.mocked(findLatestThreadPostId).mockResolvedValue(OTHER_UUID);
    vi.mocked(findPostsForAuth).mockResolvedValueOnce([
      {
        id: OTHER_UUID,
        visibility: 'direct',
        type: 'note',
        profile: { id: OTHER_ID },
        audience: [{ id: OTHER_ID }],
      } as never,
    ]);

    await expect(call(UUID)).rejects.toMatchObject({ status: 403 });
    expect(vi.mocked(leaveConversation)).not.toHaveBeenCalled();
  });

  it('403s when the caller is not a participant', async () => {
    vi.mocked(findPost).mockResolvedValueOnce(directRoot([OTHER_ID]));
    vi.mocked(findPostsForAuth).mockResolvedValueOnce([directRoot([OTHER_ID])]);

    await expect(call(UUID)).rejects.toMatchObject({ status: 403 });
    expect(vi.mocked(leaveConversation)).not.toHaveBeenCalled();
  });

  it('403s when a group leaver calls leave on the group thread', async () => {
    // The issue-#2476 thread shape: a group whose newest post is a leave
    // note — its audience is the remaining members, so the note is the
    // thread's `lastPost`. The leaver is excluded from that audience, so
    // calling DELETE must hit the participation gate even though they were
    // in the root's audience.
    //
    // The caller is the leaver ('leaver-3'), not the test's default
    // 'profile-1' — so we override ensureLocalProfile for this call.
    vi.mocked(ensureLocalProfile)
      .mockReset()
      .mockResolvedValueOnce({ id: 'leaver-3' } as never);
    vi.mocked(findPost).mockResolvedValueOnce(
      directRoot(['profile-1', OTHER_ID, 'leaver-3']),
    );
    vi.mocked(findLatestThreadPostId).mockResolvedValue(OTHER_UUID);
    vi.mocked(findPostsForAuth).mockResolvedValueOnce([
      {
        id: OTHER_UUID,
        visibility: 'direct',
        type: 'note',
        inReplyToId: UUID,
        profile: { id: 'leaver-3' },
        // The leave note 'leaver-3' authored: the remaining members only —
        // 'leaver-3' is left out of its own audience.
        audience: [{ id: 'profile-1' }, { id: OTHER_ID }],
      } as never,
    ]);

    await expect(call(UUID)).rejects.toMatchObject({ status: 403 });
    expect(vi.mocked(leaveConversation)).not.toHaveBeenCalled();
  });

  it('lets a remaining group participant leave after another member left', async () => {
    // The caller ('profile-1') is a remaining participant: someone else
    // (OTHER_ID) left, so their leave note's audience still names the
    // caller. The healthy-remaining path must still work on a group.
    vi.mocked(findPost).mockResolvedValueOnce(
      directRoot(['profile-1', OTHER_ID, 'leaver-3']),
    );
    vi.mocked(findLatestThreadPostId).mockResolvedValue(OTHER_UUID);
    vi.mocked(findPostsForAuth).mockResolvedValueOnce([
      {
        id: OTHER_UUID,
        visibility: 'direct',
        type: 'note',
        inReplyToId: UUID,
        profile: { id: OTHER_ID },
        // OTHER_ID left; the note's audience is the remaining members,
        // which include the caller 'profile-1'.
        audience: [{ id: 'profile-1' }, { id: 'leaver-3' }],
      } as never,
    ]);

    await expect(call(UUID)).resolves.toEqual({ success: true });
    expect(vi.mocked(leaveConversation)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(leaveConversation)).toHaveBeenCalledWith(
      expect.objectContaining({ id: UUID }),
      expect.objectContaining({ id: 'profile-1' }),
    );
  });

  it('404s when the post does not exist', async () => {
    vi.mocked(findPost).mockResolvedValueOnce(undefined as never);

    await expect(call(UUID)).rejects.toMatchObject({ status: 404 });
    expect(vi.mocked(leaveConversation)).not.toHaveBeenCalled();
  });
});
