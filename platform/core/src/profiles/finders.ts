import { and, ne, sql } from 'drizzle-orm';
import {
  Account,
  GroupMember,
  GroupWithMeta,
  Profile,
  ProfileWithMeta,
  Role,
} from '@openpeepshq/common/types';
import {
  accountProfileRelation,
  baseProfilesMapping,
  membersRelation,
  profileRoleRelation,
} from './mapping';
import { allpeepDb } from '../db';
import { profileFilters, type SqlFilter } from '../db/pg/filters';
import { profiles } from '../db/pg/schema/documents';
import {
  blockedPairIds,
  checkRoleCapabilities,
  getUniqueBy,
} from '@openpeepshq/common/lib';
import { rolesMapping } from '../roles/mapping';
import { findRolesByCapabilities } from '../roles/finders';
import { expandProfiles, followFinder } from './helpers';
import { accountsMapping } from '../accounts/mapping';
import { groupsMapping } from '../groups/mapping';
import { listGroups } from '../groups';
import { getProfile, getProfileByHandle } from './cache';

export const findProfile = (
  profileId: string,
): Promise<ProfileWithMeta | undefined> => getProfile(profileId);

export const findProfileByHandle = (
  handle: string,
): Promise<ProfileWithMeta | undefined> => getProfileByHandle(handle);

export {
  findProfileByHandleAndDomain,
  findProfileByUri,
} from '../federation/profiles';

/**
 * Whether a profile holds this handle in any capitalization. Deleted profiles
 * keep their handle. Unlike the cached `getProfileByHandle`, this always asks
 * the database, so a rename or signup is seen immediately. Pass `exceptId` so a
 * profile can recapitalize its own handle.
 */
export const existsProfileByHandle = async (
  handle: string,
  exceptId?: string,
): Promise<boolean> => {
  const { db } = await allpeepDb();
  const rows = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        sql`lower(${profiles.handle}) = lower(${handle})`,
        exceptId ? ne(profiles.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return rows.length > 0;
};

// Mirrors canSeeGroupFilter: member-directory viewers without
// core-profiles-read — including anonymous public-community visitors — only
// see profiles that have not opted out of the directory. It ands the same
// `profileFilters.discoverable()` SQL predicate defined in
// db/pg/filters/profiles.ts, so readers can jump straight to the predicate.
const directoryFilter = (viewer?: ProfileWithMeta): SqlFilter | undefined =>
  checkRoleCapabilities(viewer?.roles ?? [], ['core-profiles-read']).success
    ? undefined
    : profileFilters.discoverable();

export const listProfiles = (
  viewer?: ProfileWithMeta,
  options: { directoryView?: boolean } = {},
): Promise<ProfileWithMeta[]> =>
  allpeepDb()
    .then(({ db }) =>
      baseProfilesMapping
        .filter(profileFilters.notGuest())
        .filter(profileFilters.notIdIn(blockedPairIds(viewer)))
        .filter(options.directoryView ? directoryFilter(viewer) : undefined)
        .all(db),
    )
    .then(expandProfiles);

export const listProfilesByRole = (role: Role): Promise<ProfileWithMeta[]> =>
  allpeepDb()
    .then(({ db }) =>
      rolesMapping.relationsFrom(role, profileRoleRelation).all(db),
    )
    .then(expandProfiles);

export const listProfilesByAccount = (
  account: Account,
): Promise<ProfileWithMeta[]> =>
  allpeepDb()
    .then(({ db }) =>
      accountsMapping.relationsFrom(account, accountProfileRelation).all(db),
    )
    .then(expandProfiles);

export const listProfilesWithCapabilities = async (
  capabilities: string[],
): Promise<ProfileWithMeta[]> =>
  findRolesByCapabilities(capabilities)
    .then((roles) => Promise.all(roles.map((role) => listProfilesByRole(role))))
    .then((pp) => getUniqueBy(pp.flat(), (p) => p.id));

export const follows = (
  follower: Profile,
  followed: Profile,
): Promise<boolean> =>
  allpeepDb().then(({ db }) =>
    followFinder(db, follower, followed).then(Boolean),
  );

export const listGroupMembers = (
  group: GroupWithMeta,
): Promise<GroupMember[]> =>
  allpeepDb()
    .then(({ db }) =>
      groupsMapping.relationsFrom(group, membersRelation).all(db),
    )
    .then((members) =>
      Promise.all(
        members
          .filter((m) => m.profile?.id)
          .map(
            async (m): Promise<GroupMember> => ({
              ...m,
              profile: (await getProfile(m.profile.id))!,
            }),
          ),
      ),
    )
    .then((members) => members.filter((m) => !!m.profile));

export const listCommonGroups = async (
  profile1: ProfileWithMeta,
  profile2: ProfileWithMeta,
): Promise<GroupWithMeta[]> => {
  const groups = await listGroups({ profile: profile1, scopes: [] });

  const profile1GroupIds = new Set(
    profile1.memberships?.map((m) => m.group.id) || [],
  );
  const profile2GroupIds = new Set(
    profile2.memberships?.map((m) => m.group.id) || [],
  );

  return groups.filter(
    (group) => profile1GroupIds.has(group.id) && profile2GroupIds.has(group.id),
  );
};
