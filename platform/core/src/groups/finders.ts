import { and, ne } from 'drizzle-orm';
import { allpeepDb } from '../db';
import { groupFilters } from '../db/pg/filters';
import { groups } from '../db/pg/schema/documents';
import { AuthorizationData, PublicProfile } from '@openpeepshq/common/types';
import { adminGroupsMapping, groupsMapping } from './mapping';
import { profilesMapping, membersRelation } from '../profiles/mapping';
import { canSeeGroupFilter } from './helpers';
import { sorts } from '../db/pg/queries';

export const findGroup = (id: string) =>
  allpeepDb().then((db) => groupsMapping.find(db.db, id));

export const findGroupByHandle = (handle: string) =>
  allpeepDb().then((db) =>
    groupsMapping.findOneBy(db.db, groupFilters.handle(handle)),
  );

/**
 * Whether a group holds this handle in any capitalization. Deleted groups keep
 * their handle. Pass `exceptId` so a group can recapitalize its own handle.
 */
export const existsGroupByHandle = async (
  handle: string,
  exceptId?: string,
): Promise<boolean> => {
  const { db } = await allpeepDb();
  const rows = await db
    .select({ id: groups.id })
    .from(groups)
    .where(
      and(
        groupFilters.handle(handle).where,
        exceptId ? ne(groups.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return rows.length > 0;
};

export const listGroups = (authData: AuthorizationData) =>
  allpeepDb().then((db) =>
    groupsMapping
      .filter(canSeeGroupFilter(authData.profile))
      .sort(sorts.lastPostAtDesc)
      .all(db.db),
  );

export const listGroupsByProfile = (profile: PublicProfile) =>
  allpeepDb().then(({ db }) =>
    profilesMapping.relationsFrom(profile, membersRelation).all(db),
  );

export const listAdminGroups = () =>
  allpeepDb().then((db) =>
    adminGroupsMapping.sort(sorts.lastPostAtDesc).all(db.db),
  );
