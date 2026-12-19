import { notificationsMapping } from './mapping';
import { allpeepDb } from '../db';
import { notificationFilters } from '../db/pg/filters';
import {
  DbNotification,
  ExpandedNotification,
  NotificationData,
  ProfileWithMeta,
  PublicProfile,
} from '@openpeepshq/common/types';
import {
  allowsGroupNotification,
  baseListNotifications,
  expandNotification,
  groupNotificationLevelFor,
  notificationSettings,
} from './helpers';
import { hub } from '../events';
import { findProfile } from '../profiles';
import { isBlockedPair } from '@openpeepshq/common/lib';
import { logger } from '../log';
import { findProfileSettings } from '../profileSettings';

const log = logger('openpeeps:notifications');

export const updateNotification = async (
  notification: ExpandedNotification | DbNotification,
  data: Partial<NotificationData>,
) => {
  const db = await allpeepDb().then((db) => db.db);
  return notificationsMapping.update(db, notification.id, data);
};

export const setNotificationRead = async (
  notification: ExpandedNotification | DbNotification,
) => updateNotification(notification, { read: true });
export const setNotificationSeen = async (
  notification: ExpandedNotification | DbNotification,
) => updateNotification(notification, { seen: true });

/**
 * Marks the profile's unseen notifications seen. When `excludeTypes` is
 * given, notifications of those types are skipped: hidden types are only
 * excluded from the feed view, so "mark all as seen" should not touch
 * notifications the user is not seeing.
 */
export const setAllSeen = async (
  profile: ProfileWithMeta,
  excludeTypes?: string[],
) =>
  allpeepDb()
    .then(({ db }) =>
      baseListNotifications(profile)
        .filter(notificationFilters.unseen())
        .filter(
          excludeTypes
            ? notificationFilters.typesNotIn(excludeTypes)
            : undefined,
        )
        .all(db),
    )
    .then((notifications) =>
      notifications.map((notification) => setNotificationSeen(notification)),
    );

export const maybeCreateNotification = async (
  profile: PublicProfile,
  data: Omit<NotificationData, 'profileId'>,
  opts?: { skipBlockPairCheck?: boolean },
) => {
  const type = data.type;

  const fullProfile = await findProfile(profile.id);

  if (!fullProfile) {
    log.error(`Profile ${profile.id} not found`);
    return;
  }
  // `skipBlockPairCheck` is for trust- and workflow-bound notices where the
  // sender/recipient block relationship must not suppress delivery — e.g.
  // moderator-facing moderation notices (#146), where a reporter who blocked
  // a moderator would otherwise silence the moderation queue. It does not
  // change the behavior of the default (block-pair-checked) notification
  // types.
  if (
    !opts?.skipBlockPairCheck &&
    data.fromProfileId &&
    isBlockedPair(fullProfile, data.fromProfileId)
  ) {
    return;
  }
  const profileSettings = await findProfileSettings(profile.id);
  if (!profileSettings) {
    log.error(`profileSettings ${profile.id} not found`);
    return;
  }
  const followsAuthor = (fullProfile.following ?? []).some(
    (followed) => followed.id === data.fromProfileId,
  );
  if (
    !allowsGroupNotification({
      level: groupNotificationLevelFor(profileSettings, data.groupId),
      type,
      followsAuthor,
    })
  ) {
    return;
  }
  const settings = notificationSettings(profileSettings, type);

  if (settings.create) {
    const notificationData: NotificationData = {
      ...data,
      profileId: profile.id,
    } as NotificationData;

    const notification = await allpeepDb().then(({ db }) =>
      notificationsMapping.create(db, notificationData),
    );
    const expandedNotification = await expandNotification(notification);
    await hub.emit('notificationCreated', expandedNotification);
  }
};
