import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostWithMeta } from '@openpeepshq/common/types';

const core = vi.hoisted(() => ({
  findPost: vi.fn(),
  deletePost: vi.fn(async () => undefined),
  updatePost: vi.fn(async () => ({})),
  findJamEvent: vi.fn(),
  closeJam: vi.fn(async () => undefined),
  startRecording: vi.fn(async () => ({})),
  stopRecording: vi.fn(async () => ({})),
  getJamObserverPath: vi.fn(async () => '/observer'),
}));

vi.mock('@openpeepshq/core/posts', () => core);
vi.mock('@openpeepshq/core/jams', () => core);
vi.mock('@openpeepshq/core/stripe', () => ({
  checkSubscription: vi.fn(async () => true),
}));
vi.mock('@openpeepshq/core/config', async () => {
  const { defaultCapabilitiesConfig } = await import(
    '../../../../core/src/config/defaults/capabilities'
  );
  return {
    config: vi.fn(async () => ({ server: { publicContent: true } })),
    capabilitiesConfig: vi.fn(async () => defaultCapabilitiesConfig),
  };
});

import { ensurePostCapabilities } from '#lib/auth';
import { apiEndpoint as deleteEndpoint } from '../../api/openpeeps/core/v1/posts/[postId]/DELETE';
import { apiEndpoint as updateEndpoint } from '../../api/openpeeps/core/v1/posts/[postId]/PUT';
import { apiEndpoint as closeEndpoint } from '../../api/openpeeps/core/v1/jams/[eventId]/close/PUT';
import { apiEndpoint as recordEndpoint } from '../../api/openpeeps/core/v1/jams/[eventId]/recordings/POST';
import { apiEndpoint as stopEndpoint } from '../../api/openpeeps/core/v1/jams/[eventId]/recordings/stop/PUT';
import { apiEndpoint as observerEndpoint } from '../../api/openpeeps/core/v1/jams/[eventId]/recordings/observer-link/GET';

const profile = (id: string, add: string[] = []) => ({
  id,
  type: 'local',
  memberships: [],
  followers: [],
  following: [],
  roles: [{ capabilities: { add: ['core-local', ...add], remove: [] } }],
});

const jam = (visibility: string) =>
  ({
    id: 'jam-1',
    type: 'event',
    visibility,
    profile: { id: 'host' },
    creatorId: 'host',
    data: { type: 'event', jam: { moderators: ['co-moderator'] } },
  }) as unknown as PostWithMeta;

const eventFor = (id: string) => {
  const currentProfile = profile(id);
  const scopes = [{ scopeLevel: 'admin', resource: { type: '*', id: '*' } }];
  return {
    context: {
      currentProfile,
      authorization: { identities: { profile: id }, scopes },
      authData: { profile: currentProfile, scopes },
    },
    request: { headers: new Headers() },
  };
};

const call = (endpoint: unknown, id: string, body: object = {}) =>
  (endpoint as { handle: (args: object) => Promise<unknown> }).handle({
    body,
    query: {},
    param: { postId: 'jam-1', eventId: 'jam-1' },
    event: eventFor(id),
  });

const note = { type: 'note', content: 'changed' };

const postActions = [
  ['delete', deleteEndpoint, core.deletePost],
  ['update', updateEndpoint, core.updatePost],
] as const;
const moderationActions = [
  ['close', closeEndpoint, core.closeJam],
  ['start recording', recordEndpoint, core.startRecording],
  ['stop recording', stopEndpoint, core.stopRecording],
  ['observer link', observerEndpoint, core.getJamObserverPath],
] as const;

describe.each(['public', 'local'])('permissions on a %s jam', (visibility) => {
  beforeEach(() => {
    vi.clearAllMocks();
    core.findPost.mockResolvedValue(jam(visibility));
    core.findJamEvent.mockResolvedValue(jam(visibility));
  });

  it.each([...postActions, ...moderationActions])(
    '%s is refused for another member',
    async (_name, endpoint, action) => {
      await expect(call(endpoint, 'member', note)).rejects.toMatchObject({
        status: 403,
      });
      expect(action).not.toHaveBeenCalled();
    },
  );

  it.each([...postActions, ...moderationActions])(
    '%s is allowed for the host',
    async (_name, endpoint, action) => {
      await call(endpoint, 'host', note);
      expect(action).toHaveBeenCalled();
    },
  );

  it.each(moderationActions)(
    '%s is allowed for a co-moderator',
    async (_name, endpoint, action) => {
      await call(endpoint, 'co-moderator');
      expect(action).toHaveBeenCalled();
    },
  );
});

it('guests can still take part in a public jam', async () => {
  const guest = { ...profile('guest'), type: 'guest', roles: [] };
  const scopes = [
    { scopeLevel: 'read', resource: { type: 'jams', id: 'jam-1' } },
  ];
  const event = {
    context: { currentProfile: guest, authData: { profile: guest, scopes } },
  } as unknown as Parameters<typeof ensurePostCapabilities>[0];
  for (const capability of ['read', 'reply', 'react', 'rsvp', 'vote']) {
    await expect(
      ensurePostCapabilities(event, jam('public'), [
        `core-posts-${capability}`,
      ]),
    ).resolves.toBeUndefined();
  }
});
