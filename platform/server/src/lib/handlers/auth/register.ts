import type {
  AuthorizationData,
  RegisterRequest,
  TokenResponse,
} from '@openpeepshq/common/types';
import { checkAccountCreateAuthorization } from '@openpeepshq/common/lib';
import { conflict, forbidden, internalError } from '#lib/errors';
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

export const registerHandler = async (
  registerRequest: RegisterRequest,
  authData: AuthorizationData = { scopes: [] },
): Promise<TokenResponse> => {
  const { handle, password, email, displayName, inviteCode, bot } =
    registerRequest;

  await assertHandleAllowed(handle);

  if (
    (await existsProfileByHandle(handle)) ||
    (await existsGroupByHandle(handle))
  ) {
    throw conflict('profiles.handleExists');
  }

  if (await existsAccountByEmail(email)) {
    throw conflict('error.emailAlreadyTaken');
  }

  const {
    server: { signUpsOpen },
  } = await config();

  const inviteLinkDetails =
    inviteCode && (await findInviteLinkBySlug(inviteCode));

  const inviteLinkUsable =
    !!inviteLinkDetails &&
    inviteLinkDetails.active &&
    new Date(inviteLinkDetails.expiresAt) > new Date() &&
    inviteLinkDetails.maxUses > 0 &&
    (inviteLinkDetails.redemptions?.length || 0) < inviteLinkDetails.maxUses;

  if (inviteCode && !inviteLinkUsable) {
    throw forbidden('auth.register.inviteInactive', {
      errorKey: 'auth.register.inviteInactive',
    });
  }

  const authResult = checkAccountCreateAuthorization(authData);
  // Service/owner tokens skip the validation email whether or not public
  // sign-ups are open. Closed sign-up still requires that authorization.
  const authorizedCreate = authResult.success;
  if (!signUpsOpen && !inviteCode && !authorizedCreate) {
    if (authData.service || authData.profile) {
      throw forbidden(
        authResult.missingScope
          ? 'auth.scope.not-authorized'
          : 'auth.register.missingCapabilities',
      );
    }
    throw forbidden('auth.register.signupsClosed', {
      errorKey: 'auth.register.signupsClosed',
    });
  }

  const markAsBot = bot === true && authResult.success;

  const { account, profile } = await createAccount({
    email,
    password,
    emailValidated: authorizedCreate,
    profile: {
      handle,
      displayName,
      ...(markAsBot ? { bot: true } : {}),
    },
    inviteCode,
  });

  const token = await createSignedProfileAccessToken({
    account,
    profile,
    name: 'register',
    expirationTime: '1w',
  }).then((accessToken) => accessToken.signedToken);

  if (!token) {
    throw internalError();
  }

  return {
    success: true,
    token,
  };
};
