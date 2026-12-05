import type {
  AccessTokenRelationship,
  AccountWithMeta,
  AuthorizationData,
  Capabilities,
  CapabilitiesConfig,
  GroupRelationship,
  PostRelationship,
  ProfileRelationship,
  ProfileWithMeta,
  PublicPost,
  PublicPostInput,
  PublicProfile,
  PublicReport,
  ReportRelationship,
  Role,
  AccessTokenWithMeta,
  GroupWithMeta,
  Resource,
  Scope,
} from '../types';
import {
  calculateRequiredScope,
  scopeMatches,
  withPublicPostReadScopes,
  withPublicGroupReadScopes,
  withPublicProfileReadScopes,
} from './scopeHelpers';
import { viewerBlockedTarget, targetBlockedViewer } from './profileHelpers';

export const checkCapabilities = (
  neededCapabilities: string[],
  presentCapabilities: { add?: string[]; remove?: string[] } = {
    add: [],
    remove: [],
  },
) => {
  const containsCapability = (c: string, clist: string[]) =>
    !!clist?.find(
      (pc) => pc === c || (pc.includes('*') && c.startsWith(pc.split('*')[0])),
    );
  const missingCapabilities = neededCapabilities.filter(
    (c) =>
      containsCapability(c, presentCapabilities.remove ?? []) ||
      !containsCapability(c, presentCapabilities.add ?? []),
  );

  return {
    success: missingCapabilities.length === 0,
    missingCapabilities,
  };
};

export const mergeCapabilities = (
  capabilities?: Partial<Capabilities>[],
): Capabilities => {
  return {
    add: [...new Set(capabilities?.map((c) => c?.add || []).flat() ?? [])],
    remove: [
      ...new Set(capabilities?.map((c) => c?.remove || []).flat() ?? []),
    ],
  };
};

/** Order-independent equality check for two capability add/remove lists. */
export const capabilitySetsEqual = (
  a: string[] | undefined,
  b: string[] | undefined,
) => {
  const sa = new Set(a ?? []);
  const sb = new Set(b ?? []);
  if (sa.size !== sb.size) return false;
  return [...sa].every((value) => sb.has(value));
};

export const checkRoleCapabilities = (
  roles: Role[] = [],
  neededCapabilities: string[],
) =>
  checkCapabilities(
    neededCapabilities,
    mergeCapabilities(roles.map((r) => r.capabilities)),
  );

/** Instance roles gate group creation; pending and limited members lack it. */
export const canCreateGroup = (roles: Role[] = []) =>
  checkRoleCapabilities(roles, ['core-groups-create']).success;

/** Same gate as `POST /admin/posts/:postId/announce` (`core-posts-announce`). */
export const canAnnouncePosts = (roles: Role[] = []) =>
  checkRoleCapabilities(roles, ['core-posts-announce']).success;

/**
 * Claiming an *instance-scoped* article slug (a globally unique `/{slug}`
 * route) needs `core-posts-slug-instance` — held by owner/admin by default,
 * and grantable per the admin capability matrix. Capability-based so a role
 * is not keyed by name; the core write path (`applyArticleSlugPolicy`) and
 * the editor UI both check this.
 */
export const canUseInstanceScopedSlug = (roles: Role[] = []) =>
  checkRoleCapabilities(roles, ['core-posts-slug-instance']).success;

/**
 * Announcements notify the whole community, so composers offer them only for
 * community-wide visibility (public or local).
 */
export const isCommunityWideVisibility = (visibility?: string) =>
  visibility === 'public' || visibility === 'local';

/** Any of these matching `roles` shows the Administration row (submenu is separate UX). */
export const ADMIN_SIDEBAR_MENU_CAPABILITIES = [
  'admin',
  'core-roles-read',
  'core-logs-read',
  'core-accounts-list',
  'core-backups-read',
  'core-analytics-read',
  'core-inviteLinks-read',
  'core-maintenance-restart',
  'core-config-read',
  'core-customization-read',
] as const;

export const hasAdminSidebarAccess = (roles: Role[] = []) =>
  ADMIN_SIDEBAR_MENU_CAPABILITIES.some(
    (cap) => checkRoleCapabilities(roles, [cap]).success,
  );

export const isLocal = (profile: ProfileWithMeta) =>
  checkRoleCapabilities(profile.roles, ['core-local']).success;

/**
 * Returns `['local', 'none']` when the caller is "trusted local" — either a local
 * profile or an authenticated service — and `['none']` otherwise.
 */
export const localOrNone = (
  authData: AuthorizationData,
): ['local', 'none'] | ['none'] => {
  if (authData.service) {
    return ['local', 'none'];
  }
  if (authData.profile && isLocal(authData.profile)) {
    return ['local', 'none'];
  }
  return ['none'];
};

export const getGroupRelationships = (
  authData: AuthorizationData,
  group: GroupWithMeta,
): [GroupRelationship, ...GroupRelationship[]] => {
  const membershipRoles =
    authData.profile?.memberships.find((m) => m.group.id === group.id)?.roles ??
    [];

  if (authData.profile || authData.service) {
    return [...localOrNone(authData), ...membershipRoles] as [
      GroupRelationship,
      ...GroupRelationship[],
    ];
  }
  return ['none'];
};

export const getProfileRelationships = (
  authData: AuthorizationData,
  otherProfile: PublicProfile,
): ProfileRelationship[] => {
  const { profile } = authData;
  if (profile && profile.id === otherProfile?.id) {
    return ['self', ...localOrNone(authData)];
  }
  const relationships: ProfileRelationship[] = localOrNone(authData);
  if (profile?.followers.map((f) => f.id).includes(otherProfile?.id)) {
    relationships.push('followed-by');
  }
  if (profile?.following.map((f) => f.id).includes(otherProfile?.id)) {
    relationships.push('following');
  }
  if (viewerBlockedTarget(profile, otherProfile?.id)) {
    relationships.push('blocked');
  }
  if (targetBlockedViewer(profile, otherProfile?.id)) {
    relationships.push('blocked-by');
  }
  return relationships;
};

export const getPostRelationships = (
  authData: AuthorizationData,
  post: PublicPostInput,
): PostRelationship[] => {
  const { profile } = authData;
  const relationships: PostRelationship[] = [];

  if (['public', 'local'].includes(post.visibility)) {
    relationships.push(...localOrNone(authData));
  }

  if (profile && post.audience?.some((a) => a.id === profile.id)) {
    relationships.push('audience');
  }

  if (profile && post.mentions?.some((m) => m.profile.id === profile.id)) {
    relationships.push('mentioned');
  }

  if (
    profile &&
    post.entries?.some(
      (e) =>
        e.type === 'rsvp' &&
        e.profile.id === profile.id &&
        ['yes', 'tentative'].includes(e.data.response),
    )
  ) {
    relationships.push('attendee');
  }

  // Co-organizer ids are event data (stored on the post), so no read gate:
  // a co-organizer must already see the event; the write path enforces that.
  if (
    profile &&
    post.data?.type === 'event' &&
    post.data.coOrganizers?.includes(profile.id)
  ) {
    relationships.push('collaborator');
  }

  return relationships;
};

export const getReportRelationships = (
  authData: AuthorizationData,
  report: PublicReport,
): ReportRelationship[] => {
  const { profile } = authData;
  if (profile && report.reporterProfile.id === profile.id) {
    return [...localOrNone(authData), 'reporter'];
  }
  if (profile && report.reportedProfile.id === profile.id) {
    return [...localOrNone(authData), 'reported'];
  }
  return localOrNone(authData);
};

export const getAccessTokenRelationships = (
  authData: AuthorizationData,
  accessToken: AccessTokenWithMeta,
): AccessTokenRelationship[] => {
  const { profile } = authData;
  const relationships: AccessTokenRelationship[] = [...localOrNone(authData)];
  const ownerProfileId = accessToken.ownedBy?.id;
  if (ownerProfileId && profile?.id === ownerProfileId) {
    relationships.push('owner');
  }
  return relationships;
};

const getConfigCapabilities = (
  object: 'post' | 'profile' | 'report' | 'accessToken',
  relationships: (
    | PostRelationship
    | ProfileRelationship
    | ReportRelationship
    | AccessTokenRelationship
  )[],
  config: CapabilitiesConfig,
): Capabilities =>
  mergeCapabilities(
    relationships.map((r) => {
      const group = config[object] as Partial<
        Record<string, Capabilities | undefined>
      >;
      return group[r] ?? { add: [], remove: [] };
    }),
  );

const getGroupRelationshipCapabilities = (
  authData: AuthorizationData,
  group?: GroupWithMeta | null,
): Capabilities =>
  mergeCapabilities(
    group
      ? getGroupRelationships(authData, group).map(
          (r) => group.capabilities?.[r] ?? { add: [], remove: [] },
        )
      : [],
  );

export const getGroupCapabilitiesByRoles = (
  roles: string[] | undefined | null,
  group?: GroupWithMeta | null,
) =>
  mergeCapabilities(
    (roles ?? []).map(
      (r) => group?.capabilities?.[r] ?? { add: [], remove: [] },
    ),
  );

// Per-group powers (add member, post in group, moderate, …) come from the
// caller's relationship to the group (edge roles plus none/local), never from
// their instance role. Instance roles only gate group *creation*
// (`core-groups-create`), checked separately at the creation entry points.
export const getGroupCapabilities = (
  authData: AuthorizationData,
  group?: GroupWithMeta | null,
): Capabilities => getGroupRelationshipCapabilities(authData, group);

const getRoleCapabilities = (profile?: ProfileWithMeta): Capabilities =>
  mergeCapabilities(profile?.roles.map((r) => r.capabilities) ?? []);

export const getProfileCapabilities = (
  authData: AuthorizationData,
  targetProfile: PublicProfile,
  config: CapabilitiesConfig,
): Capabilities =>
  getConfigCapabilities(
    'profile',
    getProfileRelationships(authData, targetProfile),
    config,
  );

const getPostVisibilityCapabilities = (
  post: PublicPost,
  profile: ProfileWithMeta | undefined,
) => {
  switch (post.visibility) {
    case 'public':
      return { add: ['core-posts-read'], remove: [] };
    case 'direct':
      return {};
    // Group posts derive their capabilities from the group relationship
    // (`getGroupCapabilities`) and the author's `self` relationship only —
    // never from instance roles. This keeps per-group powers consistent with
    // every other group check (see getGroupCapabilities); instance roles only
    // gate group creation.
    case 'group':
      return {};
    default:
      return getRoleCapabilities(profile);
  }
};

const getScopedPostReadCapabilities = (
  authData: AuthorizationData,
  neededCapabilities: string[],
  post: PublicPost,
): Capabilities => {
  if (
    authData.profile ||
    post.visibility !== 'local' ||
    neededCapabilities.length !== 1 ||
    neededCapabilities[0] !== 'core-posts-read' ||
    !scopeMatches({
      scopes: authData.scopes,
      requiredScope: {
        scopeLevel: 'admin',
        resource: { type: 'posts', id: post.id },
      },
    })
  ) {
    return { add: [], remove: [] };
  }
  return { add: ['core-posts-read'], remove: [] };
};

export const getPostCapabilities = (
  authData: AuthorizationData,
  post: PublicPost,
  config: CapabilitiesConfig,
): Capabilities => {
  // Drafts are visible to the creator only. The profile `self` relationship is
  // the single source that grants post caps to the author, so for a draft we
  // drop every other source (visibility, post relationships, group) to keep
  // the draft away from local users, audience, group members, etc. `isDraft`
  // is an explicit flag (default false), so a post that merely lacks
  // `publishedAt` is not mistaken for a draft. Pinned in
  // `capabilitiesHelpers.test.ts` ("grants draft post capabilities to the
  // author solely via the self relationship").
  if (post.isDraft === true) {
    return getConfigCapabilities(
      'profile',
      getProfileRelationships(authData, post.profile),
      config,
    );
  }
  return mergeCapabilities([
    getPostVisibilityCapabilities(post, authData.profile),
    getConfigCapabilities('post', getPostRelationships(authData, post), config),
    getConfigCapabilities(
      'profile',
      getProfileRelationships(authData, post.profile),
      config,
    ),
    getGroupCapabilities(authData, post.group),
  ]);
};

const getReportCapabilities = (
  authData: AuthorizationData,
  report: PublicReport,
  config: CapabilitiesConfig,
): Capabilities =>
  mergeCapabilities([
    getConfigCapabilities(
      'report',
      getReportRelationships(authData, report),
      config,
    ),
    getRoleCapabilities(authData.profile),
  ]);

const getAccessTokenCapabilities = (
  authData: AuthorizationData,
  accessToken: AccessTokenWithMeta,
  config: CapabilitiesConfig,
): Capabilities =>
  mergeCapabilities([
    getConfigCapabilities(
      'accessToken',
      getAccessTokenRelationships(authData, accessToken),
      config,
    ),
    getRoleCapabilities(authData.profile),
  ]);

const getAccountCapabilities = (
  authData: AuthorizationData,
  targetAccount: AccountWithMeta,
): Capabilities =>
  mergeCapabilities([
    authData.account?.id === targetAccount.id
      ? { add: ['core-accounts-update'], remove: [] }
      : { add: [], remove: [] },
    getRoleCapabilities(authData.profile),
  ]);

const checkCapabilitiesWithCalculatedScope = (
  capabilities: Capabilities,
  authData: AuthorizationData,
  neededCapabilities: string[],
  resource: Resource,
) => {
  const requiredScope = calculateRequiredScope({
    resource,
    requiredCapabilities: neededCapabilities,
  });
  return checkCapabilitiesWithExplicitScope(
    capabilities,
    authData,
    neededCapabilities,
    requiredScope,
  );
};

const checkCapabilitiesWithExplicitScope = (
  capabilities: Capabilities,
  authData: AuthorizationData,
  neededCapabilities: string[],
  requiredScope: Scope,
) => {
  const capabilitiesResult = checkCapabilities(
    neededCapabilities,
    capabilities,
  );
  const scopeResult = scopeMatches({ scopes: authData.scopes, requiredScope });
  return {
    success: capabilitiesResult.success && scopeResult,
    missingCapabilities: capabilitiesResult.missingCapabilities,
    missingScope: scopeResult ? undefined : requiredScope,
  };
};

export const checkGroupCapabilities = (
  authData: AuthorizationData,
  neededCapabilities: string[],
  group: GroupWithMeta,
) =>
  checkCapabilitiesWithCalculatedScope(
    getGroupCapabilities(authData, group),
    withPublicGroupReadScopes(authData, group, neededCapabilities),
    neededCapabilities,
    { type: 'groups', id: group.id },
  );

export const checkPostCapabilities = (
  authData: AuthorizationData,
  neededCapabilities: string[],
  post: PublicPost,
  config: CapabilitiesConfig,
) => {
  const capabilities = mergeCapabilities([
    getPostCapabilities(authData, post, config),
    getScopedPostReadCapabilities(authData, neededCapabilities, post),
  ]);

  return checkCapabilitiesWithCalculatedScope(
    capabilities,
    withPublicPostReadScopes(authData, post, neededCapabilities),
    neededCapabilities,
    { type: 'posts', id: post.id },
  );
};

export const checkProfileCapabilities = (
  authData: AuthorizationData,
  neededCapabilities: string[],
  targetProfile: PublicProfile,
  config: CapabilitiesConfig,
) =>
  checkCapabilitiesWithCalculatedScope(
    getProfileCapabilities(authData, targetProfile, config),
    withPublicProfileReadScopes(
      authData,
      targetProfile,
      neededCapabilities,
      config,
    ),
    neededCapabilities,
    { type: 'profiles', id: targetProfile.id },
  );

export const checkReportCapabilities = (
  authData: AuthorizationData,
  neededCapabilities: string[],
  report: PublicReport,
  config: CapabilitiesConfig,
) =>
  checkCapabilitiesWithCalculatedScope(
    getReportCapabilities(authData, report, config),
    authData,
    neededCapabilities,
    { type: 'reports', id: report.id },
  );

export const checkAccessTokenCapabilities = (
  authData: AuthorizationData,
  neededCapabilities: string[],
  accessToken: AccessTokenWithMeta,
  config: CapabilitiesConfig,
) =>
  checkCapabilitiesWithExplicitScope(
    getAccessTokenCapabilities(authData, accessToken, config),
    authData,
    neededCapabilities,
    { scopeLevel: 'admin', resource: { type: 'self' } },
  );

export const checkAccountCapabilities = (
  authData: AuthorizationData,
  neededCapabilities: string[],
  targetAccount: AccountWithMeta,
) =>
  checkCapabilitiesWithExplicitScope(
    getAccountCapabilities(authData, targetAccount),
    authData,
    neededCapabilities,
    { scopeLevel: 'admin', resource: { type: 'self' } },
  );

/** Capability required to create accounts when public sign-ups are closed. */
export const ACCOUNT_CREATE_CAPABILITY = 'core-accounts-create';

/**
 * Whether the caller may register a new account/profile while sign-ups are closed.
 * Profile tokens need the role capability; service tokens are treated as having it
 * and are gated by write scope on profiles (same as other create operations).
 */
export const checkAccountCreateAuthorization = (
  authData: AuthorizationData,
) => {
  const neededCapabilities = [ACCOUNT_CREATE_CAPABILITY];
  const capabilities = authData.service
    ? { add: neededCapabilities, remove: [] }
    : getRoleCapabilities(authData.profile);
  return checkCapabilitiesWithCalculatedScope(
    capabilities,
    authData,
    neededCapabilities,
    { type: 'profiles', id: '*' },
  );
};

/**
 * Capability keys for poll creation stored under the pre-rename name. Polls
 * are stored as post type `question`, so enforcement (canCreatePost in
 * postHelpers.ts) always checked `core-posts-create-question-*`; the Roles
 * page only listed `core-posts-create-poll-*` rows, making them inert. These
 * legacy keys are renamed to the enforced keys on boot (see
 * `setDefaultRoles`). The group-scoped `core-posts-create-poll` (no
 * visibility suffix) is a separate, correctly-named capability and is not
 * migrated.
 */
export const legacyPollCreateCapabilityRenames: Record<string, string> = {
  'core-posts-create-poll-local': 'core-posts-create-question-local',
  'core-posts-create-poll-public': 'core-posts-create-question-public',
  'core-posts-create-poll-direct': 'core-posts-create-question-direct',
  'core-posts-create-poll-private': 'core-posts-create-question-private',
};

/**
 * Returns `capabilities` with any legacy `core-posts-create-poll-*` capability
 * keys renamed to the enforced `core-posts-create-question-*` keys. Returns
 * `null` when nothing changed (no legacy keys present) so callers can skip a
 * no-op write.
 */
export const renameLegacyPollCreateCapabilities = (
  capabilities?: Capabilities,
): Capabilities | null => {
  if (!capabilities) return null;
  const { add = [], remove = [] } = capabilities;
  const hasLegacy =
    add.some((cap) => cap in legacyPollCreateCapabilityRenames) ||
    remove.some((cap) => cap in legacyPollCreateCapabilityRenames);
  if (!hasLegacy) return null;
  const rename = (list: string[]) =>
    list.map((cap) => legacyPollCreateCapabilityRenames[cap] ?? cap);
  return {
    add: [...new Set(rename(add))],
    remove: [...new Set(rename(remove))],
  };
};
