import { describe, expect, it, vi } from 'vitest';
import { z } from '@openpeepshq/common/zod';
import type { ProfileWithMeta } from '@openpeepshq/common/types';

const {
  findProfile,
  canFollowProfile,
  follow,
  unfollow,
  resolveRemoteAccount,
  isBlockedPair,
  ensureLocalProfile,
} = vi.hoisted(() => ({
  findProfile: vi.fn(),
  canFollowProfile: vi.fn(),
  follow: vi.fn(),
  unfollow: vi.fn(),
  resolveRemoteAccount: vi.fn(),
  isBlockedPair: vi.fn(),
  ensureLocalProfile: vi.fn(),
}));

vi.mock('@openpeepshq/core/profiles', () => ({
  findProfile: (id: string) => findProfile(id),
  canFollowProfile: (
    profile: unknown,
    target: unknown,
    authData: unknown,
  ) => canFollowProfile(profile, target, authData),
  follow: (follower: unknown, followed: unknown, data: unknown) =>
    follow(follower, followed, data),
  unfollow: (follower: unknown, followed: unknown) =>
    unfollow(follower, followed),
}));

vi.mock('@openpeepshq/core/federation', () => ({
  resolveRemoteAccount: (handle: string) => resolveRemoteAccount(handle),
}));

vi.mock('@openpeepshq/common/lib', () => ({
  isBlockedPair: (a: unknown, b: unknown) => isBlockedPair(a, b),
}));

vi.mock('#lib/auth', () => ({
  ensureLocalProfile: (event: unknown) => ensureLocalProfile(event),
}));

// `follow.ts` imports `z` from the `#lib/` barrel, which re-exports the whole
// server lib and transitively the core media module (heavy, and its import
// chain reaches `@openpeepshq/core/accounts`). The handler uses only `z` from
// that barrel (to build `followParamsSchema`), so stub just `z` from the
// media-free `@openpeepshq/common/zod` subpath to keep this test hermetic.
vi.mock('#lib/', () => ({ z }));

// `#lib/errors` (the real error shape under test) is NOT mocked — `forbidden`/
// `notFound` use its inline `httpError` factory verbatim. It imports
// `isOAuthError` from `@openpeepshq/core/oauth`, whose barrel transitively
// loads `core/accounts` → `core/media`; stub that one leaf so the factory's
// module graph stays loadable without the heavy media deps. `isOAuthError` is
// unused by `forbidden`/`notFound`, so this does not affect the assertion.
vi.mock('@openpeepshq/core/oauth', () => ({
  isOAuthError: (_e: unknown) => false,
}));

import { followProfileHandler } from './follow';

// Minimal RequestEvent stand-in: the handler only reads
// `event.context.authData` (for canFollowProfile) and hands `event` to
// ensureLocalProfile (mocked).
const event = { context: { authData: { type: 'bearer', token: 't' } } };

const selfProfile = { id: 'profile-self' } as ProfileWithMeta;
const targetProfile = { id: 'profile-target' } as ProfileWithMeta;

const blockedInput = { profileId: targetProfile.id, notify: true };

const reset = (blocked: boolean) => {
  vi.resetAllMocks();
  ensureLocalProfile.mockResolvedValue(selfProfile);
  findProfile.mockResolvedValue(targetProfile);
  isBlockedPair.mockReturnValue(blocked);
  canFollowProfile.mockResolvedValue({ success: true, missingCapabilities: [] });
  follow.mockResolvedValue(undefined);
};

describe('followProfileHandler', () => {
  it('rejects a blocked pair with 403 error.cannotInteractBlocked', async () => {
    reset(true);
    await expect(followProfileHandler(blockedInput, event as never)).rejects
      .toMatchObject({
        __HTTP_ERROR__: true,
        status: 403,
        message: 'error.cannotInteractBlocked',
      });
    // The capability check never runs for a blocked pair — the blocked reason
    // is reported instead of a misleading missing-capability error.
    expect(canFollowProfile).not.toHaveBeenCalled();
    expect(follow).not.toHaveBeenCalled();
  });

  it('404s when the follow target cannot be resolved', async () => {
    reset(false);
    findProfile.mockResolvedValue(undefined);
    await expect(followProfileHandler(blockedInput, event as never)).rejects
      .toMatchObject({
        __HTTP_ERROR__: true,
        status: 404,
      });
    expect(follow).not.toHaveBeenCalled();
  });

  it('follows a resolvable, unblocked target', async () => {
    reset(false);
    const result = await followProfileHandler(blockedInput, event as never);
    expect(result).toEqual({ success: true });
    expect(canFollowProfile).toHaveBeenCalledWith(
      selfProfile,
      targetProfile,
      expect.anything(),
    );
    expect(follow).toHaveBeenCalledWith(
      selfProfile,
      targetProfile,
      expect.anything(),
    );
  });
});
