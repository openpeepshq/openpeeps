import { Profile, ProfileWithMeta } from '@openpeepshq/common/types';
import { createCache } from 'cache-manager';
import { allpeepDb } from '../db';
import { profileFilters } from '../db/pg/filters';
import { config } from '../config';
import { profilesMapping, publicProfilesMapping } from './mapping';
import { loadBlockIds } from './blocks';

export const profilesCache = createCache({
  ttl: 60 * 60 * 1000,
  refreshThreshold: 60 * 1000,
});

export const publicProfilesCache = createCache({
  ttl: 60 * 60 * 1000,
  refreshThreshold: 60 * 1000,
});

export const clearProfileCache = async (
  profile: Pick<Profile, 'id' | 'handle'>,
): Promise<void> => {
  await Promise.all([
    profilesCache.del(profile.id),
    profilesCache.del(profile.handle),
    publicProfilesCache.del(profile.id),
    publicProfilesCache.del(`all:${profile.id}`),
  ]);
};

const withEmptyFollowGraphs = (profile: ProfileWithMeta): ProfileWithMeta => ({
  ...profile,
  roles: profile.roles ?? [],
  followers: [],
  following: [],
  controllers: profile.controllers ?? [],
  memberships: profile.memberships ?? [],
  profileStats: profile.profileStats ?? {
    followersCount: 0,
    followingCount: 0,
  },
  blockingIds: profile.blockingIds ?? [],
  blockedByIds: profile.blockedByIds ?? [],
});

const withBlockIds = async (
  profile: ProfileWithMeta | undefined,
): Promise<ProfileWithMeta | undefined> => {
  if (!profile) return undefined;
  const { db } = await allpeepDb();
  const { blockingIds, blockedByIds } = await loadBlockIds(db, profile.id);
  return { ...profile, blockingIds, blockedByIds };
};

export const getProfile = async (
  id: string,
  ignoreSoftDelete = false,
): Promise<ProfileWithMeta | undefined> =>
  profilesCache.wrap(id, () =>
    allpeepDb()
      .then(({ db }) =>
        ignoreSoftDelete
          ? profilesMapping.ignoreSoftDelete().find(db, id)
          : profilesMapping.find(db, id),
      )
      .then(withBlockIds),
  );

/** Lean profile for post/feed hydrate — no followers/following trees. */
export const getPublicProfile = async (
  id: string,
  ignoreSoftDelete = false,
): Promise<ProfileWithMeta | undefined> => {
  const profile = await publicProfilesCache.wrap(
    `${ignoreSoftDelete ? 'all:' : ''}${id}`,
    () =>
      allpeepDb().then(({ db }) =>
        ignoreSoftDelete
          ? publicProfilesMapping.ignoreSoftDelete().find(db, id)
          : publicProfilesMapping.find(db, id),
      ),
  );
  return profile ? withEmptyFollowGraphs(profile) : undefined;
};

/**
 * Local handle lookup only — federated paths must use uri or (handle, domain).
 *
 * The exact spelling wins, because profiles created before handles became
 * case-insensitive may differ only by capitalization. Other spellings are not
 * cached: `clearProfileCache` only knows the stored one.
 */
export const getProfileByHandle = async (
  handle: string,
): Promise<ProfileWithMeta | undefined> =>
  (await profilesCache.wrap(handle, () =>
    allpeepDb()
      .then(({ db }) => profilesMapping.findOneBy(db, { matches: { handle } }))
      .then(withBlockIds),
  )) ??
  allpeepDb()
    .then(({ db }) =>
      profilesMapping
        .sort([['createdAt', 'ASC']])
        .findOneBy(db, profileFilters.localHandle(handle)),
    )
    .then(withBlockIds);

/** Local handle lookup scoped to the instance's default domain. */
export const getLocalProfileByHandle = async (
  handle: string,
): Promise<ProfileWithMeta | undefined> => {
  const { activityPub } = await config();
  return allpeepDb()
    .then(({ db }) =>
      profilesMapping.findOneBy(db, {
        matches: {
          handle,
          type: 'local',
          activityPub: { domain: activityPub.defaultDomain },
        },
      }),
    )
    .then(withBlockIds);
};

export const getProfiles = async (ids: string[]): Promise<ProfileWithMeta[]> =>
  profilesCache
    .mget<ProfileWithMeta>(ids)
    .then((profiles) =>
      Promise.all(
        profiles.map(async (p, index) => p || (await getProfile(ids[index]))),
      ),
    )
    .then((profiles) => profiles.filter((p) => !!p));
