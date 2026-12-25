import type {
  PostWithMeta,
  Profile,
  ProfileWithMeta,
} from '@openpeepshq/common/types';
import { describe, expect, it, vi } from 'vitest';

// Pins what installAtproto re-projects from hub events: the AT profile on
// profileCreated and profileSettingsUpdated, the public note on postUpdated,
// and the retraction of likes and follows on their delete events. A bare
// `updateProfile` displayName change emits no hub event, so the projected
// record keeps the stale name until a settings write. This suite documents
// that boundary so a follow-up either closes it or keeps it explicit.
//
// `profileCreated` projects through the top-level `projectProfile` import
// (synchronous call inside the handler); `profileSettingsUpdated` re-reads
// the profile by id via a dynamic `import('@openpeepshq/core/profiles')`
// before re-projecting, so that side is asserted by polling the
// fire-and-forget promise chain.
vi.mock('@openpeepshq/core/atproto', () => ({
  atprotoIsActive: vi.fn(async () => true),
  isDesignatedLike: vi.fn(() => false),
  projectFollow: vi.fn(),
  projectLike: vi.fn(),
  projectProfile: vi.fn(async () => null),
  projectPublicNote: vi.fn(async () => undefined),
  deleteProjectedFollow: vi.fn(async () => undefined),
  deleteProjectedLike: vi.fn(async () => undefined),
}));
vi.mock('@openpeepshq/core/events', () => ({
  hub: { on: vi.fn(), ready: vi.fn(async () => undefined) },
}));
vi.mock('@openpeepshq/core/log', () => ({
  logger: () => ({
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  }),
}));
// install.ts only destructures `findProfile` from this dynamic import.
vi.mock('@openpeepshq/core/profiles', () => ({ findProfile: vi.fn() }));
vi.mock('../atproto/wellKnown', () => ({ mountWellKnown: vi.fn() }));
vi.mock('../atproto/xrpc', () => ({ atprotoXrpcRouter: vi.fn() }));
vi.mock('../atproto/subscribe', () => ({ attachSubscribeRepos: vi.fn() }));
// install.ts also mounts the OAuth surface; mock it so the suite does not
// transitively load the notifications barrel (whose default handlers call
// hub.on/once at import time) under the `hub: { on }` stub above.
vi.mock('../atproto/oauth', () => ({ mountOauth: vi.fn() }));

import {
  deleteProjectedFollow,
  deleteProjectedLike,
  projectProfile,
  projectPublicNote,
} from '@openpeepshq/core/atproto';
import { findProfile } from '@openpeepshq/core/profiles';
import { hub } from '@openpeepshq/core/events';
import { installAtproto } from './install';

const listenerFor = (event: string) =>
  vi.mocked(hub.on).mock.calls.find(([name]) => name === event)?.[1] as
    | ((...args: unknown[]) => void)
    | undefined;

const makeApp = () => ({ use: vi.fn() }) as never;

const profileWith = (displayName: string): Profile =>
  ({ id: 'p1', handle: 'alice', displayName }) as Profile;

// The settingsUpdated listener is fire-and-forget; poll until `fn` stops
// throwing so we can assert on the async promise-chain output.
const pollUntil = async (fn: () => void, timeoutMs = 2000, intervalMs = 5) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      fn();
      return;
    } catch (err) {
      if (Date.now() > deadline) throw err;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
};

describe('installAtproto profile re-projection', () => {
  it('projects on profileCreated and re-projects on profileSettingsUpdated; a displayName-only updateProfile emits nothing', async () => {
    const on = vi.mocked(hub.on);
    on.mockClear();

    const teardown = await installAtproto(makeApp());
    expect(teardown).toBeDefined();

    // Coverage: both profile events have listeners...
    expect(listenerFor('profileCreated')).toBeDefined();
    expect(listenerFor('profileSettingsUpdated')).toBeDefined();
    // ...and the displayName write path has none — that is the boundary.
    const subscribed = on.mock.calls.map(([name]) => name);
    expect(subscribed).not.toContain('profileUpdated');

    // profileCreated: the captured profile is projected as-is (the initial
    // projection — displayName is correct here because it is set at create).
    vi.mocked(projectProfile).mockClear();
    const created = profileWith('Alicia');
    listenerFor('profileCreated')!(created);
    expect(projectProfile).toHaveBeenCalledWith(created);

    // profileSettingsUpdated: the listener re-reads the profile by id and
    // re-projects it, so a later settings write carries the fresh name.
    vi.mocked(projectProfile).mockClear();
    vi.mocked(findProfile).mockClear();
    const renamed = profileWith('Alicia (renamed)');
    vi.mocked(findProfile).mockResolvedValue(renamed as never);
    listenerFor('profileSettingsUpdated')!('p1');
    await pollUntil(() => expect(findProfile).toHaveBeenCalledWith('p1'));
    await pollUntil(() => expect(projectProfile).toHaveBeenCalledWith(renamed));
  });

  it('retracts the projected like/follow on reactionDeleted/followDeleted and awaits hub.ready()', async () => {
    // Round-29 item 1: local retreats must retract the AT projection the
    // create side wrote (mirrors the remote delete-op path). Round-29 item 3:
    // installAtproto awaits hub.ready() after registering its hub.on
    // subscriptions so a boot-time emit cannot race an unsettled subscription.
    vi.mocked(deleteProjectedLike).mockClear();
    vi.mocked(deleteProjectedFollow).mockClear();
    vi.mocked(hub.ready).mockClear();

    const teardown = await installAtproto(makeApp());
    expect(teardown).toBeDefined();
    expect(vi.mocked(hub.ready)).toHaveBeenCalledTimes(1);

    const unfollower = profileWith('bob');
    const followed = profileWith('carol') as unknown as ProfileWithMeta;
    const post = { id: 'post-1' } as unknown as PostWithMeta;

    expect(listenerFor('reactionDeleted')).toBeDefined();
    expect(listenerFor('followDeleted')).toBeDefined();

    listenerFor('reactionDeleted')!(unfollower, post, { reaction: 'like' });
    listenerFor('followDeleted')!(unfollower, followed);

    // Both handlers are fire-and-forget; poll until the async chain settles.
    await pollUntil(() =>
      expect(deleteProjectedLike).toHaveBeenCalledWith(unfollower, post),
    );
    await pollUntil(() =>
      expect(deleteProjectedFollow).toHaveBeenCalledWith(unfollower, followed),
    );
  });

  it('re-projects the public note on postUpdated (web edit keeps the AT record in step)', async () => {
    // The web `PUT /posts/:id` path runs `updatePost`, which emits
    // `postUpdated`; without a listener the projected app.bsky.feed.post
    // record kept the pre-edit text/cid while the local post changed.
    // The projection stays privacy-gated inside `projectPublicNote`
    // (still-public only), which also routes an already-projected rkey
    // through the `update` op path.
    const on = vi.mocked(hub.on);
    on.mockClear();
    vi.mocked(projectPublicNote).mockClear();

    const teardown = await installAtproto(makeApp());
    expect(teardown).toBeDefined();

    expect(listenerFor('postUpdated')).toBeDefined();
    const edited = {
      id: 'post-1',
      type: 'note',
      visibility: 'public',
    } as unknown as PostWithMeta;
    listenerFor('postUpdated')!(edited, [], [], 'p1');
    await pollUntil(() =>
      expect(projectPublicNote).toHaveBeenCalledWith(edited),
    );
  });
});
