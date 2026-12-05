import {
  deleteAccountRequestSchema,
  type DeleteAccountRequest,
  successResponseSchema,
  type SuccessResponse,
} from '@openpeepshq/common/types';
import type { RequestEvent } from '@riddl/core';
import { ensureAccount } from '#lib/auth';
import { auditAction } from '#lib/audit';
import { authNeeded, forbidden, notFound } from '#lib/errors';
import { checkPassword, deleteAccount } from '@openpeepshq/core/accounts';
import { deleteProfile, findProfile } from '@openpeepshq/core/profiles';

export const Input = deleteAccountRequestSchema;
export const Output = successResponseSchema;

export const Error = {
  401: authNeeded(),
  403: forbidden(),
  404: notFound(),
};

/**
 * Self-delete, strictly scoped to the authenticated account:
 * re-authenticate with the current password, then remove the account
 * (hard-delete: credentials, push subscriptions) and the profile the
 * session acts as (soft-delete). An account controls `profiles` via the
 * many-to-many `controls` edge, so only the current profile is removed —
 * profiles also controlled by other accounts keep working, and any other
 * profile of this account is left behind (the account no longer exists to
 * control it). The admin account delete removes no profile at all; posts
 * and DMs are kept in both cases (see #1764).
 */
export const deleteCurrentAccountHandler = async (
  body: DeleteAccountRequest,
  event: RequestEvent,
): Promise<SuccessResponse> => {
  const account = ensureAccount(event);

  const passwordOk = await checkPassword(account, body.password);
  if (!passwordOk) {
    throw forbidden('Invalid credentials');
  }

  const currentProfileId = event.context.currentProfile?.id;
  await deleteAccount(account);

  if (currentProfileId) {
    const profile = await findProfile(currentProfileId);
    if (profile) {
      await deleteProfile(profile.id);
    }
  }

  if (event.context.currentProfile) {
    void auditAction(event, event.context.currentProfile, {
      action: 'account.selfDelete',
      targetType: 'account',
      targetId: account.id,
      targetLabel: account.email,
    });
  }

  return { success: true };
};
