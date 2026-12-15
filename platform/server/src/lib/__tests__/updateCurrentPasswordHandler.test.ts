import { describe, expect, it, vi, beforeEach } from 'vitest';
import { updateCurrentAccountPasswordHandler } from '#lib/handlers/accounts/updateCurrent';
import { checkPassword, updateAccount } from '@openpeepshq/core/accounts';
import { ensureAccount } from '#lib/auth';
import { ZOD_MESSAGE_CODES } from '@openpeepshq/common';
import type { AccountWithMeta } from '@openpeepshq/common/types';

// Unit-level test for the update current account password handler's error paths
// Tests that wrong current password returns the correct errorKey

vi.mock('@openpeepshq/core/accounts', () => ({
  checkPassword: vi.fn(),
  updateAccount: vi.fn(),
}));

vi.mock('#lib/auth', () => ({
  ensureAccount: vi.fn(),
}));

const account = {
  id: 'a1',
  createdAt: '2000-01-01T00:00:00.000Z',
  updatedAt: '2000-01-01T00:00:00.000Z',
  email: 'test@openpeeps.test',
  passwordHash: '$2b$12$irrelevant',
  profiles: [],
} as AccountWithMeta;

describe('updateCurrentAccountPasswordHandler — current password incorrect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ensureAccount).mockReturnValue(account);
    vi.mocked(checkPassword).mockResolvedValue(false);
    vi.mocked(updateAccount).mockResolvedValue(undefined as never);
  });

  it('throws 403 with errorKey validation.currentPassword.incorrect when old password is wrong', async () => {
    const err = await updateCurrentAccountPasswordHandler(
      { oldPassword: 'wrong', newPassword: 'newpass' } as never,
      {} as never,
    ).catch((e) => e);

    expect(err).toMatchObject({ status: 403 });
    expect((err as { errorKey: string }).errorKey).toBe(
      ZOD_MESSAGE_CODES.currentPasswordIncorrect,
    );
  });

  it('does not call updateAccount when old password is wrong', async () => {
    await updateCurrentAccountPasswordHandler(
      { oldPassword: 'wrong', newPassword: 'newpass' } as never,
      {} as never,
    ).catch(() => {});

    expect(updateAccount).not.toHaveBeenCalled();
  });
});
