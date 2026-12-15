import { ensureAccount } from '#lib/auth';
import {
  type SuccessResponse,
  type UpdateAccountPasswordRequest,
} from '@openpeepshq/common/types';
import type { RequestEvent } from '@riddl/core';
import { forbidden, rethrowIfOpenpeepsError } from '#lib/errors';
import { ZOD_MESSAGE_CODES } from '@openpeepshq/common';
import { checkPassword, updateAccount } from '@openpeepshq/core/accounts';

export const updateCurrentAccountPasswordHandler = async (
  updateCurrentAccountRequest: UpdateAccountPasswordRequest,
  event: RequestEvent,
): Promise<SuccessResponse> => {
  const account = ensureAccount(event);

  if (
    updateCurrentAccountRequest.newPassword &&
    !(
      updateCurrentAccountRequest.oldPassword &&
      (await checkPassword(account, updateCurrentAccountRequest.oldPassword))
    )
  ) {
    // Not the login-credentials key: inside the change-password flow there is
    // no email field, so the login copy would read as a login failure. This
    // code says which field to fix.
    throw forbidden(ZOD_MESSAGE_CODES.currentPasswordIncorrect, {
      errorKey: ZOD_MESSAGE_CODES.currentPasswordIncorrect,
    });
  }

  await updateAccount({
    account,
    email: updateCurrentAccountRequest.email,
    password: updateCurrentAccountRequest.newPassword,
    emailValidated:
      updateCurrentAccountRequest.email &&
      account.email !== updateCurrentAccountRequest.email
        ? false
        : undefined,
  }).catch(rethrowIfOpenpeepsError);

  return {
    success: true,
  };
};
