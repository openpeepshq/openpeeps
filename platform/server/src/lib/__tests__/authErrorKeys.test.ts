import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateEmailHandler } from '#lib/handlers/auth/validateEmail';
import { validateEmail } from '@openpeepshq/core/accounts';
import { registerHandler } from '#lib/handlers/auth/register';
import { assertHandleAllowed } from '#lib/forbiddenHandles';
import {
  createAccount,
  existsAccountByEmail,
} from '@openpeepshq/core/accounts';
import { existsProfileByHandle } from '@openpeepshq/core/profiles';
import { existsGroupByHandle } from '@openpeepshq/core/groups';
import { config } from '@openpeepshq/core/config';
import { findInviteLinkBySlug } from '@openpeepshq/core/inviteLinks';
import { createSignedProfileAccessToken } from '@openpeepshq/core/accessTokens';
import type {
  AuthorizationData,
  RegisterRequest,
} from '@openpeepshq/common/types';

// Unit-level tests for the errorKey paths introduced in #2472: the
// validate-email 400 and the register 403s must carry their translation keys
// on the wire (`errorKey` alongside the legacy `key`), not just the raw
// English message. Every external dependency is mocked; the handler bodies
// and the `#lib/errors` factories run unmocked.

vi.mock('@openpeepshq/core/accounts', () => ({
  validateEmail: vi.fn(),
  existsAccountByEmail: vi.fn(),
  createAccount: vi.fn(),
}));
vi.mock('#lib/forbiddenHandles', () => ({
  assertHandleAllowed: vi.fn(),
}));
vi.mock('@openpeepshq/core/profiles', () => ({
  existsProfileByHandle: vi.fn(),
}));
vi.mock('@openpeepshq/core/groups', () => ({
  existsGroupByHandle: vi.fn(),
}));
vi.mock('@openpeepshq/core/config', () => ({
  config: vi.fn(),
}));
vi.mock('@openpeepshq/core/inviteLinks', () => ({
  findInviteLinkBySlug: vi.fn(),
}));
vi.mock('@openpeepshq/core/accessTokens', () => ({
  createSignedProfileAccessToken: vi.fn(),
}));

const registerRequest = (overrides: Partial<RegisterRequest> = {}) =>
  ({
    handle: 'newuser',
    password: 'password123',
    email: 'new@openpeeps.test',
    displayName: 'New User',
    ...overrides,
  }) as RegisterRequest;

describe('validateEmailHandler — errorKey paths (#2472)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(validateEmail).mockResolvedValue(false);
  });

  it('throws 400 with errorKey auth.validateEmail.invalidToken for a bad token', async () => {
    const err = await validateEmailHandler({ token: 'bad' }).catch((e) => e);
    expect(err).toMatchObject({ status: 400 });
    expect((err as { errorKey: string }).errorKey).toBe(
      'auth.validateEmail.invalidToken',
    );
  });

  it('returns success for a valid token', async () => {
    vi.mocked(validateEmail).mockResolvedValue(true);
    const res = await validateEmailHandler({ token: 'good' });
    expect(res).toEqual({ success: true });
  });
});

describe('registerHandler — errorKey paths (#2472)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(assertHandleAllowed).mockResolvedValue(undefined);
    vi.mocked(existsProfileByHandle).mockResolvedValue(false);
    vi.mocked(existsGroupByHandle).mockResolvedValue(false);
    vi.mocked(existsAccountByEmail).mockResolvedValue(false);
    vi.mocked(config).mockResolvedValue({
      server: { signUpsOpen: false },
    } as never);
  });

  it('throws 403 with errorKey auth.register.signupsClosed when sign-ups are closed', async () => {
    const err = await registerHandler(registerRequest(), {
      scopes: [],
    } as AuthorizationData).catch((e) => e);

    expect(err).toMatchObject({ status: 403 });
    expect((err as { errorKey: string }).errorKey).toBe(
      'auth.register.signupsClosed',
    );
  });

  it('throws 403 with errorKey auth.register.inviteInactive for an unusable invite code', async () => {
    vi.mocked(config).mockResolvedValue({
      server: { signUpsOpen: true },
    } as never);
    vi.mocked(findInviteLinkBySlug).mockResolvedValue({
      active: false,
    } as never);

    const err = await registerHandler(
      registerRequest({ inviteCode: 'stale-invite' }),
      { scopes: [] } as AuthorizationData,
    ).catch((e) => e);

    expect(err).toMatchObject({ status: 403 });
    expect((err as { errorKey: string }).errorKey).toBe(
      'auth.register.inviteInactive',
    );
  });

  it('registers successfully when sign-ups are open', async () => {
    vi.mocked(config).mockResolvedValue({
      server: { signUpsOpen: true },
    } as never);
    vi.mocked(createAccount).mockResolvedValue({
      account: { id: 'a1' },
      profile: { id: 'p1' },
    } as never);
    vi.mocked(createSignedProfileAccessToken).mockResolvedValue({
      signedToken: 'tok',
    } as never);

    const res = await registerHandler(registerRequest(), {
      scopes: [],
    } as AuthorizationData);

    expect(res.success).toBe(true);
    expect(createAccount).toHaveBeenCalledTimes(1);
  });
});
