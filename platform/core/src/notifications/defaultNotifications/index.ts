import { pick } from '@openpeepshq/common/lib';
import { registerNotificationHandler } from '../handlers';
import { default as announcement } from './announcement';
import { default as directMessage } from './directMessage';
import { default as follow } from './follow';
import { default as jamModerator } from './jamModerator';
import { default as coOrganizerAdded } from './coOrganizerAdded';
import { default as coOrganizerRemoved } from './coOrganizerRemoved';

import { default as jamStarted } from './jamStarted';
import { default as newProfile } from './newProfile';
import { default as reaction } from './reaction';
import { default as reply } from './reply';
import { default as mention } from './mention';
import { default as repost } from './repost';
import { default as groupAdded } from './groupAdded';
import { default as groupMemberJoined } from './groupMemberJoined';
import { default as groupMemberLeft } from './groupMemberLeft';
import { default as pollVote } from './pollVote';
import { default as pollEnded } from './pollEnded';
import { default as newGroupPost } from './newGroupPost';
import { default as rsvp } from './rsvp';
import { default as rsvpCanceled } from './rsvpCanceled';
import { default as waitlistOffer } from './waitlistOffer';
import { default as reportResolved } from './reportResolved';
import { default as reportCreated } from './reportCreated';
import { default as reportReopened } from './reportReopened';
import { default as reportClosed } from './reportClosed';
import type {
  NotificationHandler,
  NotificationType,
} from '@openpeepshq/common/types';

const defaultNotificationsHandlers: NotificationHandler[] = [
  announcement,
  directMessage,
  follow,
  jamModerator,
  coOrganizerAdded,
  coOrganizerRemoved,
  // jamSpeaker,
  jamStarted,
  newProfile,
  reaction,
  repost,
  reply,
  mention,
  groupAdded,
  groupMemberJoined,
  groupMemberLeft,
  pollVote,
  pollEnded,
  newGroupPost,
  rsvp,
  rsvpCanceled,
  waitlistOffer,
  reportResolved,
  // Moderator-facing moderation notices (#146). The two `reportUpdated`
  // handlers each bind a transition-scoped handler
  // (`reportContext.reportUpdatedHandlerFor`) — `registerOnceHandler` does
  // not dedupe registrations, so a shared handler would run twice per
  // emission and notify every moderator twice.
  reportCreated,
  reportReopened,
  reportClosed,
];

export const defaultNotificationTypes: NotificationType[] =
  defaultNotificationsHandlers.map((handler) =>
    pick(handler, 'type', 'requiredCapabilities', 'defaultSettings'),
  );

export const registerDefaultNotifications = async () => {
  for (const handler of defaultNotificationsHandlers) {
    registerNotificationHandler(handler);
  }
};
