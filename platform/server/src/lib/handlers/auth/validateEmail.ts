import type { SuccessResponse } from '@openpeepshq/common/types';
import { validateEmail } from '@openpeepshq/core/accounts';
import { badRequest } from '#lib/errors';

export const validateEmailHandler = async (input: {
  token: string;
}): Promise<SuccessResponse> => {
  const success = await validateEmail(input.token);
  if (!success) {
    throw badRequest('Invalid or expired validation token', {
      errorKey: 'auth.validateEmail.invalidToken',
    });
  }
  return { success: true };
};
