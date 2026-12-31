import { z } from 'zod';
import { accountWithMetaSchema, scopeSchema } from './models';
import { profileWithMetaSchema } from './internal';

export const authorizationSchema = z.object({
  identities: z.object({
    profile: z.string().optional(),
    account: z.string().optional(),
    service: z.string().optional(),
    /** OAuth client the token was delegated to (OpenPeeps as OIDC provider). */
    client: z.string().optional(),
  }),
  scopes: z.array(scopeSchema),
  /**
   * Machine-session class carried by service tokens (e.g. `jam-egress` for
   * observer links, `jam-recorder-egress` for recording/RTMP egress). Not
   * part of any access path: it only labels how the token may be used.
   */
  kind: z.string().optional(),
  /**
   * OIDC provider the session was signed in with, so logout can also end the
   * upstream session. Kept apart from `identities.client`, which marks tokens
   * delegated to an OAuth client and excludes them from session refresh.
   */
  ssoProvider: z.string().optional(),
  /** The provider's `sub` and `sid` for the sign-in; its logout tokens name them. */
  ssoSubject: z.string().optional(),
  ssoSessionId: z.string().optional(),
});
export type Authorization = z.infer<typeof authorizationSchema>;

export const authorizationDataSchema = z.object({
  profile: profileWithMetaSchema.optional(),
  account: accountWithMetaSchema.optional(),
  service: z.string().optional(),
  scopes: z.array(scopeSchema),
});

export type AuthorizationData = z.infer<typeof authorizationDataSchema>;
