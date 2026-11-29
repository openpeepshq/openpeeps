import type {
  ExpandedNotification,
  NotificationHandler,
  PostWithMeta,
} from '@openpeepshq/common/types';
import { notificationAll } from '@openpeepshq/common/types';

import { findProfile } from '@openpeepshq/core/profiles';
import { maybeCreateNotification } from '@openpeepshq/core/notifications';
import { profileName } from '@openpeepshq/common/lib';
import { hub } from '../../../events';
import { initI18nEmailContext } from '../../../i18n';
import { PUSH_INVALIDATE } from '../../pushInvalidation';
import { coOrganizersRemovedToNotify } from './recipients';

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string')
    : [];

const notifyRemoved = async (
  post: PostWithMeta,
  previous: string[],
  actorId: string,
) => {
  const current =
    post.data?.type === 'event' ? (post.data.coOrganizers ?? []) : [];
  const ids = coOrganizersRemovedToNotify(previous, current, actorId);
  for (const profileId of ids) {
    const profile = await findProfile(profileId);
    if (!profile) continue;
    await maybeCreateNotification(profile, {
      type: 'coOrganizerRemoved',
      fromProfileId: post.profile.id,
      postId: post.id,
    });
  }
};

const createdHandler = async (postArg: unknown) => {
  // Nothing can be removed on create; kept so the handler registration shape
  // matches `coOrganizerAdded`. The creator is the actor on create.
  const post = postArg as PostWithMeta;
  await notifyRemoved(post, [], post.profile.id);
};

/**
 * 2nd arg = previous jam-moderator ids, 3rd arg = previous co-organizer ids,
 * 4th arg = the acting caller's id (the profile whose `updatePost` call made
 * the change) — excluded from notifications so a step-down does not notify
 * the co-organizer about their own removal.
 */
const updatedHandler = async (
  postArg: unknown,
  _previousJam: unknown,
  previousCoOrganizersArg: unknown,
  actorIdArg: unknown,
) => {
  await notifyRemoved(
    postArg as PostWithMeta,
    asStringArray(previousCoOrganizersArg),
    typeof actorIdArg === 'string' ? actorIdArg : '',
  );
};

// `postCreated` is registered by `registerNotificationHandler` (via the
// `event` field); `postUpdated` is registered here so removals can be diffed
// against the previous list. `hub.on` (not `hub.once`) is required:
// notifications must fire on every co-organizer change, and `hub.once` would
// unsubscribe after the first `postUpdated` since startup.
hub.on('postUpdated', updatedHandler);

const pushRenderer = async (notification: ExpandedNotification) => {
  const { t } = await initI18nEmailContext();
  return {
    title: `${profileName(notification.senderProfile!)} removed you as a co-organizer`,
    options: {
      body:
        notification.post?.data?.type === 'event'
          ? notification.post.data.name
          : undefined,
      actions: [
        {
          action: `goto:/posts/${notification.post?.id}`,
          title: t('emails.coOrganizerRemoved.cta'),
        },
      ],
    },
    invalidateQueries: [PUSH_INVALIDATE.posts],
  };
};

export default {
  event: 'postCreated',
  type: 'coOrganizerRemoved',
  eventHandler: createdHandler,
  pushRenderer,
  defaultSettings: notificationAll,
} satisfies NotificationHandler;
