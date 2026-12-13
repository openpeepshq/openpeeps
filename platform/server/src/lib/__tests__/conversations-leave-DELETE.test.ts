import { beforeEach, describe, expect, it, vi } from 'vitest';

// Unit-level test of the conversation-leave endpoint: the param schema must
// reject a malformed conversation id before it reaches the DB lookup, and
// the handler must 403 a non-participant. The endpoint's external
// dependencies — auth (`#lib/auth`) and the DB-backed post lookups +
// leaveConversation (`@openpeepshq/core/*`) — are mocked while the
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
  leaveConversation: vi.fn(async () => undefined),
}));

import {
  findPost,
  findLatestThreadPostId,
  findPostsForAuth,
  leaveConversation,
} from '@openpeepshq/core/posts';
import {
  apiEndpoint,
  Param,
} from '../../api/openpeeps/core/v1/conversations/[conversationId]/leave/DELETE';

const event = { context: { authData: {} } } as never;

const UUID_ID = '11111111-1111-4111-8111-111111111111';

const dmRoot = () =>
  ({
    id: 'root-post',
    visibility: 'direct',
    inReplyToId: null,
    profile: { id: 'other-1' },
    audience: [{ id: 'profile-1' }, { id: 'other-1' }],
  }) as never;

const call = (conversationId: string) =>
  apiEndpoint.handle({
    body: undefined,
    query: {},
    param: { conversationId },
    event,
  });

beforeEach(() => {
  vi.mocked(findPost).mockReset();
  vi.mocked(findLatestThreadPostId).mockReset();
  vi.mocked(findPostsForAuth).mockReset();
  vi.mocked(leaveConversation).mockReset();
  vi.mocked(findPost).mockResolvedValue(dmRoot() as never);
  vi.mocked(findLatestThreadPostId).mockResolvedValue('root-post');
});

describe('DELETE /conversations/:id/leave', () => {
  it('requires a UUID conversationId', () => {
    expect(() => Param.parse({ conversationId: 'not-a-uuid' })).toThrow();
    expect(Param.parse({ conversationId: UUID_ID })).toEqual({
      conversationId: UUID_ID,
    });
  });

  it('leaves as a participant', async () => {
    await expect(call('root-post')).resolves.toEqual({ success: true });
    expect(vi.mocked(leaveConversation)).toHaveBeenCalledTimes(1);
  });

  it('forbids a non-participant', async () => {
    // A non-participant's findPost result: the caller is not in the
    // audience. Inlined (no spread of the typed-as-never helper) so tsc
    // accepts the literal.
    vi.mocked(findPost).mockResolvedValue(
      ({
        id: 'root-post',
        visibility: 'direct',
        inReplyToId: null,
        profile: { id: 'other-1' },
        audience: [{ id: 'other-1' }],
      }) as never,
    );

    await expect(call('root-post')).rejects.toMatchObject({ status: 403 });
    expect(vi.mocked(leaveConversation)).not.toHaveBeenCalled();
  });
});
