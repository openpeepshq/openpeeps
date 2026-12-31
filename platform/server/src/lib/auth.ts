import {
  profileWithMetaSchema,
  type AccessTokenWithMeta,
  type AccountWithMeta,
  type Authorization,
  type GroupWithMeta,
  type PostWithMeta,
  type ProfileWithMeta,
  type PublicProfile,
  type ReportWithMeta,
  type Resource,
  type Scope,
  type ScopeLevel,
} from '@openpeepshq/common/types';

import { findProfile } from '@openpeepshq/core/profiles';
import { findAccount } from '@openpeepshq/core/accounts';
import type { RequestEvent } from '@riddl/core';
import { authNeeded, forbidden } from './errors';
import {
  canModerateJam,
  checkAccessTokenCapabilities,
  checkGroupCapabilities,
  checkPostCapabilities,
  checkProfileCapabilities,
  checkReportCapabilities,
  checkRoleCapabilities,
  scopeMatches as commonScopeMatches,
} from '@openpeepshq/common/lib';
import { capabilitiesConfig, config } from '@openpeepshq/core/config';
import { checkSubscription } from '@openpeepshq/core/stripe';

export const loadCurrentProfile = async (
  authorization: Authorization,
): Promise<ProfileWithMeta | undefined> => {
  const id = authorization.identities.profile;
  if (id) {
    const profile = await findProfile(id);
    if (profile && !profile.deletedAt) {
      const parsedProfileResult = profileWithMetaSchema.safeParse(profile);
      if (parsedProfileResult.success) {
        return parsedProfileResult.data as ProfileWithMeta;
      }
      console.error('Invalid profile', parsedProfileResult.error);
    }
  }

  return undefined;
};

export const loadCurrentAccount = async (
  authorization: Authorization,
): Promise<AccountWithMeta | undefined> => {
  const id = authorization.identities.account;
  if (id) {
    const account = await findAccount(id);
    if (account && !account.deletedAt) {
      return account;
    }
  }
  return undefined;
};

export const ensureAccount = (event: RequestEvent) => {
  if (!event.context.currentAccount) {
    throw authNeeded();
  }
  return event.context.currentAccount;
};

/**
 * Client IP for audit entries. The app sits behind a single TLS proxy, so the
 * real client is the first entry of `X-Forwarded-For` (the proxy appends the
 * hop it sees, leaving the originating client first) (see `server.ts`). Only
 * that first entry is used; later entries are the proxy chain, not the client.
 * Returns `undefined` when the header is absent.
 */
export const clientIp = (event: RequestEvent): string | undefined => {
  const fwd = event.request.headers.get('x-forwarded-for');
  const ip = fwd?.split(',')[0]?.trim();
  return ip || undefined;
};

export const ensureRoleCapabilities = async (
  event: RequestEvent,
  capabilities: string[],
) => {
  const profile = await ensureLocalProfile(event);

  const { success } = checkRoleCapabilities(profile.roles, capabilities);

  if (!success) {
    throw forbidden();
  }

  return profile;
};

export const ensureGroupCapabilities = async (
  event: RequestEvent,
  capabilities: string[],
  group: GroupWithMeta,
) => {
  await ensureAccess(event);

  const { success, missingCapabilities, missingScope } = checkGroupCapabilities(
    event.context.authData,
    capabilities,
    group,
  );

  if (!success) {
    const scopeHint = missingScope
      ? ` (missing scope ${missingScope.scopeLevel}:${missingScope.resource.type})`
      : '';
    throw forbidden(
      `Missing capabilities: ${missingCapabilities.join(', ')}${scopeHint}`,
    );
  }
};

// What anyone may do in a public jam, including guests whose pass only covers
// the jam. Everything else (edit, delete, moderate) needs the real check.
const PUBLIC_JAM_CAPABILITIES = [
  'core-posts-read',
  'core-posts-reply',
  'core-posts-react',
  'core-posts-rsvp',
  'core-posts-vote',
];

export const ensurePostCapabilities = async (
  event: RequestEvent,
  post: PostWithMeta,
  capabilities: string[],
) => {
  if (
    post.type === 'event' &&
    post.data?.type === 'event' &&
    post.data?.jam &&
    post.visibility === 'public' &&
    capabilities.every((c) => PUBLIC_JAM_CAPABILITIES.includes(c))
  ) {
    return;
  }

  await ensureAccess(event);
  const { success, missingCapabilities } = checkPostCapabilities(
    event.context.authData,
    capabilities,
    post,
    await capabilitiesConfig(),
  );

  if (!success) {
    throw forbidden(`Missing capabilities: ${missingCapabilities.join(', ')}`);
  }
};

/**
 * Host-or-moderator gate for jam-moderation mutations. The host and
 * co-moderators (the `jam.moderators` array, via `canModerateJam`) are checked
 * directly first — mirroring the UI, which shows the moderation controls to
 * exactly that set; everyone else needs `core-posts-jam-moderate`.
 * `ensurePostCapabilities` alone would refuse co-moderators.
 */
export const ensureJamModeration = async (
  event: RequestEvent,
  jamEvent: PostWithMeta,
) => {
  const profile = event.context.authData.profile;
  if (
    (profile && jamEvent.profile.id === profile.id) ||
    canModerateJam(profile, jamEvent)
  ) {
    return;
  }

  await ensureAccess(event);
  const { success, missingCapabilities } = checkPostCapabilities(
    event.context.authData,
    ['core-posts-jam-moderate'],
    jamEvent,
    await capabilitiesConfig(),
  );

  if (!success) {
    throw forbidden(`Missing capabilities: ${missingCapabilities.join(', ')}`);
  }
};

export const ensureProfileCapabilities = async (
  event: RequestEvent,
  targetProfile: PublicProfile,
  capabilities: string[],
) => {
  await ensureAccess(event);
  const { success, missingCapabilities } = checkProfileCapabilities(
    event.context.authData,
    capabilities,
    targetProfile,
    await capabilitiesConfig(),
  );

  if (!success) {
    throw forbidden(`Missing capabilities: ${missingCapabilities.join(', ')}`);
  }
};

export const ensureReportCapabilities = async (
  event: RequestEvent,
  report: ReportWithMeta,
  capabilities: string[],
) => {
  await ensureAccess(event);
  const { success, missingCapabilities } = checkReportCapabilities(
    event.context.authData,
    capabilities,
    report,
    await capabilitiesConfig(),
  );

  if (!success) {
    throw forbidden(`Missing capabilities: ${missingCapabilities.join(', ')}`);
  }
};

export const ensureAccessTokenCapabilities = async (
  event: RequestEvent,
  accessToken: AccessTokenWithMeta,
  capabilities: string[],
) => {
  await ensureAccess(event);
  const { success, missingCapabilities } = checkAccessTokenCapabilities(
    event.context.authData,
    capabilities,
    accessToken,
    await capabilitiesConfig(),
  );

  if (!success) {
    throw forbidden(`Missing capabilities: ${missingCapabilities.join(', ')}`);
  }
};

const ensureProfileMaybe = async (
  event: RequestEvent,
  options: {
    publiclyAccessible: boolean;
    subscriptionRequired: boolean;
  } = { publiclyAccessible: false, subscriptionRequired: true },
) => {
  const { publiclyAccessible, subscriptionRequired } = options;
  const profile = event.context.currentProfile;
  const account = event.context.currentAccount;

  if (
    !(profile?.type === 'local') &&
    !isService(event.context.authorization) &&
    !publiclyAccessible
  ) {
    throw authNeeded('Valid profile needed');
  }

  if (
    profile?.type === 'local' &&
    subscriptionRequired &&
    !(await checkSubscription(profile, account))
  ) {
    throw forbidden('Subscription needed', {
      errorKey: 'error.subscriptionRequired',
    });
  }

  return profile;
};

export const ensureLocalProfile = async (
  event: RequestEvent,
  subscriptionRequired: boolean = true,
): Promise<ProfileWithMeta> =>
  (await ensureProfileMaybe(event, {
    publiclyAccessible: false,
    subscriptionRequired,
  }))!;

export const ensureAccess = async (
  event: RequestEvent,
  subscriptionRequired: boolean = true,
) => {
  // Jam (and other) guests are authenticated profiles; endpoint scopes still
  // gate what they can do after this identity check.
  if (event.context.currentProfile?.type === 'guest') {
    return event.context.currentProfile;
  }
  const coreConfig = await config();
  return ensureProfileMaybe(event, {
    publiclyAccessible: coreConfig.server.publicContent,
    subscriptionRequired,
  });
};

/** @deprecated Use `ensureAccess` — kept for existing server endpoints. */
export const ensureProfileOrPublicCommunity = ensureAccess;

const isService = (authorization?: Authorization) =>
  !!authorization?.identities.service;

export const serviceScopeMatches = ({
  authorization,
  scopeLevel,
  resource,
}: {
  authorization?: Authorization;
  scopeLevel?: ScopeLevel;
  resource: Resource;
}) =>
  !!authorization &&
  isService(authorization) &&
  commonScopeMatches({
    scopes: authorization.scopes,
    requiredScope: {
      scopeLevel,
      resource,
    },
  });

export const ensureProfileOrGuest = async (
  event: RequestEvent,
  scopeLevel?: ScopeLevel | string,
  resource?: Resource,
): Promise<ProfileWithMeta> => {
  const normalizedScope =
    typeof scopeLevel === 'string' ? (scopeLevel as ScopeLevel) : scopeLevel;

  if (
    event.context.currentProfile &&
    (event.context.currentProfile.type === 'local' ||
      (event.context.currentProfile.type === 'guest' &&
        (!normalizedScope ||
          !resource ||
          commonScopeMatches({
            scopes: event.context.authorization?.scopes,
            requiredScope: {
              scopeLevel: normalizedScope,
              resource,
            },
          }))))
  ) {
    return event.context.currentProfile;
  }

  throw authNeeded('Valid profile needed');
};

/**
 * Waiting-room join gate: requires a `local` or `guest` profile that holds a
 * jam-scoped read pass. A headerless (anonymous) request is rejected with the
 * standard 401 `authNeeded` shape plus a machine-readable `key`
 * (`error.jamGuestPassRequired`) so the client can distinguish "sign in /
 * create a guest pass" from other errors. Never mints a profile server-side.
 */
const jamReadScope = (resource: Resource): Scope => ({
  scopeLevel: 'read',
  resource,
});

export const requireGuestCapableProfile = async (
  event: RequestEvent,
  resource: Resource,
): Promise<ProfileWithMeta> => {
  const profile = event.context.currentProfile;
  if (
    profile &&
    (profile.type === 'local' ||
      (profile.type === 'guest' &&
        commonScopeMatches({
          scopes: event.context.authorization?.scopes,
          requiredScope: jamReadScope(resource),
        })))
  ) {
    return profile;
  }

  throw authNeeded(
    'A guest pass is required to join this jam',
    'error.jamGuestPassRequired',
  );
};

export const ensureScope = async (
  event: RequestEvent,
  scopeLevel: ScopeLevel | undefined,
  resource: Resource,
) => {
  if (
    !commonScopeMatches({
      scopes: event.context.authorization?.scopes,
      requiredScope: {
        scopeLevel,
        resource,
      },
    })
  ) {
    console.error(
      `[auth] Scope denied: ${scopeLevel ?? 'any'} on ${resource.type}:${resource.id}`,
      JSON.stringify(event.context.authorization),
    );
    throw forbidden('auth.scope.not-authorized', {
      errorKey: 'auth.scope.not-authorized',
    });
  }
};

/** Service tokens must identify as service before scope is checked. */
export const ensureServiceScope = async (
  event: RequestEvent,
  scopeLevel: ScopeLevel | undefined,
  resource: Resource,
) => {
  if (!isService(event.context.authorization)) {
    throw authNeeded('Service key needed');
  }
  await ensureScope(event, scopeLevel, resource);
};
