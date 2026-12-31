import { decodeJwtPayloadUnverified } from '@openpeepshq/common';
import {
  type AccessToken,
  type Authorization,
  authorizationSchema,
} from '@openpeepshq/common/types';
import { allpeepDb } from '../db';
import { accessTokensMapping } from './mapping';
import { revokeAccessToken } from './mutations';

const authorizationOf = ({
  signedToken,
}: AccessToken): Authorization | undefined => {
  if (!signedToken) return undefined;
  try {
    return authorizationSchema.safeParse(
      decodeJwtPayloadUnverified(signedToken),
    ).data;
  } catch {
    return undefined;
  }
};

/**
 * Revokes the sessions a provider's logout token names and returns how many.
 * A `sid` ends that one session. Without a `sid` on either side, every session
 * of the `sub` ends: not all providers put `sid` in the `id_token`.
 */
export const revokeSsoSessions = async (
  provider: string,
  { sub, sid }: { sub?: string; sid?: string },
): Promise<number> => {
  const { db } = await allpeepDb();
  const sessions = (await accessTokensMapping.all(db)).filter((token) => {
    if (token.revokedAt) return false;
    const session = authorizationOf(token);
    if (session?.ssoProvider !== provider) return false;
    return sid && session.ssoSessionId
      ? session.ssoSessionId === sid
      : !!sub && session.ssoSubject === sub;
  });
  await Promise.all(sessions.map(({ id }) => revokeAccessToken(id)));
  return sessions.length;
};
