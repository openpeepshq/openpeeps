import {
  AtSign,
  ChartColumnBig,
  Flag,
  Megaphone,
  MessageSquare,
  Repeat,
  Reply,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { profileName, groupName, AP_LIKE_REACTION } from '@openpeepshq/common';
import {
  isReportResolutionNotice,
  isRsvpCancelNotice,
  isWaitlistOfferNotice,
  rsvpCancelWhenLabels,
  waitlistClaimPath,
} from '@openpeepshq/common/lib';
import type {
  GroupWithMeta,
  PublicNotification,
  PublicPost,
} from '@openpeepshq/common/types';
import { useT } from '../../i18n';
import { UpdatingDate } from '@openpeepshq/react-ui';
import { NotificationWrapper } from './NotificationWrapper';
import { ConversationMessageBubble } from '../conversations/ConversationMessageBubble';
import { FeedPost } from '../post/FeedPost';
import { CardEvent } from '../post/types/event/CardEvent';
import { GroupAvatar } from '../groups/GroupAvatar';

const JAM_TYPES = new Set(['jamStarted', 'jamSpeaker', 'jamModerator']);

function MentionNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a
        href={`/posts/${notification.post?.id}`}
        className="block w-full px-4 py-2"
      >
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <AtSign className="size-4" />
          {t('notification.mention.text', {
            defaultValue: '{{profileName}} mentioned you',
            profileName: profileName(profile),
          })}
        </p>
        {notification.post ? <FeedPost post={notification.post} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function ReplyNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  const replyPost = (notification.data as { replyPost?: PublicPost })
    ?.replyPost;
  const target = replyPost ?? notification.post;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a href={`/posts/${target?.id}`} className="block w-full px-4 py-2">
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <Reply className="size-4" />
          {t('notification.reply.text', {
            defaultValue: '{{profileName}} replied to you',
            profileName: profileName(profile),
          })}
        </p>
        {target ? <FeedPost post={target} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function ReactionNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  // Render the stored reaction (parity with the RN Reaction notification);
  // fall back to the legacy plain like for old notifications without one.
  const reaction =
    (notification.data as { reaction?: string })?.reaction ?? AP_LIKE_REACTION;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a
        href={`/posts/${notification.post?.id}`}
        className="block w-full px-4 py-2"
      >
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <span>{reaction}</span>
          {t('notification.reaction.text', {
            defaultValue: '{{profileName}} reacted to your post',
            profileName: profileName(profile),
          })}
        </p>
        {notification.post ? <FeedPost post={notification.post} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function RepostNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a
        href={`/posts/${notification.post?.id}`}
        className="block w-full px-4 py-2"
      >
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <Repeat className="size-4" />
          {t('notification.repost.text', {
            defaultValue: '{{profileName}} reposted your post',
            profileName: profileName(profile),
          })}
        </p>
        {notification.post ? <FeedPost post={notification.post} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function FollowNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile;
  // A follow notification can arrive without a resolved sender profile (e.g.
  // the profile was deleted or hasn't been hydrated). Reading `profile.handle`
  // then threw and blanked the whole notifications page, so fall back to the
  // generic renderer which handles a missing sender gracefully.
  if (!profile) {
    return <GenericNotification notification={notification} />;
  }
  return (
    <NotificationWrapper profile={profile} seen={notification.seen}>
      <a href={`/@${profile.handle}`} className="block w-full px-4">
        <div className="flex items-center gap-1">
          <p className="text-base">
            {t('notification.follow.text', {
              defaultValue: '{{profileName}} followed you',
              profileName: profileName(profile),
            })}
          </p>
          <span className="text-muted-foreground ml-1 text-sm">
            <UpdatingDate date={notification.createdAt} />
          </span>
        </div>
      </a>
    </NotificationWrapper>
  );
}

function DirectMessageNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  const conversationStart = (
    notification.data as { conversationStart?: PublicPost }
  )?.conversationStart;
  return (
    <NotificationWrapper profile={profile} seen={notification.seen}>
      <a
        href={`/conversations/${conversationStart?.id ?? notification.post?.id}`}
        className="block w-full px-4"
      >
        <p className="flex items-center gap-2 text-sm font-semibold">
          <MessageSquare className="size-4" />
          {t('notification.directMessage.text', {
            defaultValue: '{{profileName}} sent you a message',
            profileName: profileName(profile),
          })}
        </p>
        {notification.post ? (
          <>
            <ConversationMessageBubble message={notification.post} />
            <div className="text-muted-foreground mt-2 text-xs">
              <UpdatingDate date={notification.post.createdAt} />
            </div>
          </>
        ) : null}
      </a>
    </NotificationWrapper>
  );
}

function AnnouncementNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a
        href={`/posts/${notification.post?.id}`}
        className="block w-full px-4 py-2"
      >
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <Megaphone className="size-4" />
          {t('notification.announcement.text', {
            defaultValue: '{{profileName}} made an announcement',
            profileName: profileName(profile),
          })}
        </p>
        {notification.post ? <FeedPost post={notification.post} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function PollVoteNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a
        href={`/posts/${notification.post?.id}`}
        className="block w-full px-4 py-2"
      >
        <p className="mb-2 text-sm font-semibold">
          {t('notification.pollVote.text', {
            defaultValue: '{{profileName}} voted on your poll',
            profileName: profileName(profile),
          })}
        </p>
        {notification.post ? <FeedPost post={notification.post} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function PollEndedNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile ?? notification.post?.profile;
  if (!profile) {
    return <GenericNotification notification={notification} />;
  }
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a
        href={`/posts/${notification.post?.id}`}
        className="block w-full px-4 py-2"
      >
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <ChartColumnBig className="size-4" />
          {t('notification.pollEnded.text', {
            defaultValue: 'A poll has ended. See the results.',
          })}
        </p>
        {notification.post ? <FeedPost post={notification.post} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function RsvpNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a
        href={`/posts/${notification.post?.id}`}
        className="block w-full px-4 py-2"
      >
        <p className="mb-2 text-sm font-semibold">
          {t('notification.rsvp.text', {
            defaultValue: '{{profileName}} responded to your event',
            profileName: profileName(profile),
          })}
        </p>
        {notification.post ? <FeedPost post={notification.post} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function RsvpCanceledNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  const post = notification.post;
  const event =
    post?.data?.type === 'event' ? post.data.name?.trim() : undefined;
  const notice = isRsvpCancelNotice(notification.data)
    ? notification.data
    : { occurrenceIds: [], series: false };
  const when = post ? rsvpCancelWhenLabels(post, notice) : undefined;
  const whenLabel = when?.series
    ? t('notification.rsvpCanceled.series', {
        defaultValue: 'All dates in the series',
      })
    : when?.labels.join(', ');
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a href={`/posts/${post?.id}`} className="block w-full px-4 py-2">
        <p className="mb-1 text-sm font-semibold">
          {t('notification.rsvpCanceled.text', {
            defaultValue:
              '{{profileName}} canceled their RSVP to {{eventName}}',
            profileName: profileName(profile),
            eventName:
              event ||
              t('notification.rsvpCanceled.eventFallback', {
                defaultValue: 'your event',
              }),
          })}
        </p>
        {whenLabel ? (
          <p className="text-muted-foreground mb-1 text-sm">{whenLabel}</p>
        ) : null}
        <p className="text-muted-foreground mb-2 text-xs">
          <UpdatingDate date={notification.createdAt} />
        </p>
        {post ? <FeedPost post={post} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function WaitlistOfferNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile ?? notification.post?.profile;
  const post = notification.post;
  const event =
    post?.data?.type === 'event' ? post.data.name?.trim() : undefined;
  const notice = isWaitlistOfferNotice(notification.data)
    ? notification.data
    : undefined;
  const href = post
    ? waitlistClaimPath(post.id, notice?.recurrenceId)
    : '/notifications';
  if (!profile) return null;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a href={href} className="block w-full px-4 py-2">
        <p className="mb-1 text-sm font-semibold">
          {t('notification.waitlistOffer.text', {
            defaultValue: 'A spot opened at {{eventName}}',
            eventName:
              event ||
              t('notification.waitlistOffer.eventFallback', {
                defaultValue: 'an event',
              }),
          })}
        </p>
        {notice?.offerExpiresAt ? (
          <p className="text-muted-foreground mb-2 text-sm">
            {t('notification.waitlistOffer.expires', {
              defaultValue: 'Claim it before {{until}}.',
              until: new Date(notice.offerExpiresAt).toLocaleString(),
            })}
          </p>
        ) : null}
        {post ? <FeedPost post={post} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function GroupAvatarThumb({ group }: { group: GroupWithMeta }) {
  return <GroupAvatar group={group} size={2.5} borderless />;
}

function NewGroupInvitationNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  const group = notification.group as GroupWithMeta;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <div className="w-full px-4 py-2">
        <div className="mb-2 flex items-center gap-4">
          <Users className="text-muted-foreground size-8" />
          <GroupAvatarThumb group={group} />
        </div>
        <p className="text-sm">
          {t('notification.newGroupInvitation.text', {
            defaultValue: 'You were invited to',
          })}{' '}
          <a href={`/groups/@${group.handle}`} className="font-semibold">
            {groupName(group)}
          </a>
          <span className="text-muted-foreground ml-2 text-xs">
            <UpdatingDate date={notification.createdAt} />
          </span>
        </p>
      </div>
    </NotificationWrapper>
  );
}

function NewGroupMemberNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  const group = notification.group as GroupWithMeta;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <div className="w-full px-4 py-2">
        <div className="mb-2 flex items-center gap-4">
          <Users className="text-muted-foreground size-8" />
          <GroupAvatarThumb group={group} />
        </div>
        <p className="text-sm">
          {t('notification.newGroupMember.text', {
            defaultValue: '{{profileName}} joined',
            profileName: profileName(profile),
          })}{' '}
          <a href={`/groups/@${group.handle}`} className="font-semibold">
            {groupName(group)}
          </a>
          <span className="text-muted-foreground ml-2 text-xs">
            <UpdatingDate date={notification.createdAt} />
          </span>
        </p>
      </div>
    </NotificationWrapper>
  );
}

function GroupMemberExitNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  const group = notification.group as GroupWithMeta;
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <div className="w-full px-4 py-2">
        <div className="mb-2 flex items-center gap-4">
          <Users className="text-muted-foreground size-8" />
          <GroupAvatarThumb group={group} />
        </div>
        <p className="text-sm">
          {t('notification.groupMemberExit.text', {
            defaultValue: '{{profileName}} left {{groupName}}',
            profileName: profileName(profile),
            groupName: groupName(group),
          })}
          <span className="text-muted-foreground ml-2 text-xs">
            <UpdatingDate date={notification.createdAt} />
          </span>
        </p>
      </div>
    </NotificationWrapper>
  );
}

function NewProfileNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile;
  if (!profile) {
    return <GenericNotification notification={notification} />;
  }
  const name = profileName(profile) || profile.handle;
  return (
    <NotificationWrapper profile={profile} seen={notification.seen}>
      <a href={`/@${profile.handle}`} className="block w-full px-4">
        <div className="flex items-center gap-1">
          <p className="text-base">
            {t('notification.newProfile.text', {
              defaultValue: '{{profileName}} joined the community',
              profileName: name,
            })}
          </p>
          <span className="text-muted-foreground ml-1 text-sm">
            <UpdatingDate date={notification.createdAt} />
          </span>
        </div>
      </a>
    </NotificationWrapper>
  );
}

function NewGroupPostNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  const post = notification.post;
  const group = (notification.group ?? post?.group) as
    | GroupWithMeta
    | undefined;
  if (!post || !group) {
    return <GenericNotification notification={notification} />;
  }
  return (
    <NotificationWrapper
      profile={profile}
      seen={notification.seen}
      showProfile={false}
    >
      <a href={`/posts/${post.id}`} className="block w-full px-4 py-2">
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <Users className="size-4" />
          {t(
            post.repost
              ? 'notification.newGroupPost.repostText'
              : 'notification.newGroupPost.text',
            {
              defaultValue: post.repost
                ? '{{profileName}} reposted a post in {{groupName}}'
                : 'New post in {{groupName}}',
              profileName: profileName(profile),
              groupName: groupName(group),
            },
          )}
        </p>
        <FeedPost post={post} inGroup />
      </a>
    </NotificationWrapper>
  );
}

function ReportResolvedNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  // No sender: a moderator resolved the report, so the row is a standalone
  // system notice rendered through the wrapper with `showProfile={false}`.
  const notice = isReportResolutionNotice(notification.data)
    ? notification.data
    : undefined;
  const actionTaken = notice?.actionTaken ?? false;
  return (
    <NotificationWrapper seen={notification.seen} showProfile={false}>
      <div className="px-4 py-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Flag className="size-4" />
          {t(
            actionTaken
              ? 'notification.reportResolved.actionTaken'
              : 'notification.reportResolved.reviewed',
            {
              defaultValue: actionTaken
                ? 'Action was taken on your report'
                : 'Your report was reviewed',
            },
          )}
        </p>
        <p className="text-muted-foreground mt-1 text-sm">
          <UpdatingDate date={notification.createdAt} />
        </p>
      </div>
    </NotificationWrapper>
  );
}

function ModeratorReportNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  // The sender is the reporter (reportCreated) or the moderator who acted
  // (reportReopened / reportClosed); the wrapper renders their avatar and
  // name, and the copy interpolates it (#146 round-3 review).
  const profile = notification.senderProfile!;
  const row =
    notification.type === 'reportCreated'
      ? {
          key: 'notification.reportCreated.text',
          default: '{{profileName}} made a moderation report',
        }
      : notification.type === 'reportReopened'
        ? {
            key: 'notification.reportReopened.text',
            default: '{{profileName}} re-opened a moderation report',
          }
        : {
            key: 'notification.reportClosed.text',
            default: '{{profileName}} closed a moderation report',
          };
  return (
    <NotificationWrapper profile={profile} seen={notification.seen} showProfile>
      <div className="px-4 py-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Flag className="size-4" />
          {t(row.key, {
            defaultValue: row.default,
            profileName: profileName(profile),
          })}
        </p>
        <p className="text-muted-foreground mt-1 text-sm">
          <UpdatingDate date={notification.createdAt} />
        </p>
      </div>
    </NotificationWrapper>
  );
}

function JamNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const profile = notification.senderProfile!;
  const name = profileName(profile);
  const eventName =
    notification.post?.data?.type === 'event'
      ? notification.post.data.name?.trim()
      : undefined;
  const message = t(
    notification.type === 'jamStarted'
      ? eventName
        ? 'notification.jamStarted.text'
        : 'notification.jamStarted.textNoEvent'
      : `notification.${notification.type}.text`,
    {
      defaultValue:
        notification.type === 'jamStarted'
          ? eventName
            ? '{{profileName}} started a jam: {{eventName}}'
            : '{{profileName}} started a jam'
          : `${name} — ${notification.type}`,
      profileName: name,
      groupName: notification.group?.displayName,
      eventName,
    },
  );
  const postId = notification.post?.id;
  const occurrence = notification.post?.occurrenceRecurrenceId;
  const href = postId
    ? `/posts/${postId}${
        occurrence ? `?occurrence=${encodeURIComponent(occurrence)}` : ''
      }`
    : `/posts/${postId}`;
  return (
    <NotificationWrapper
      profile={profile}
      group={notification.group}
      seen={notification.seen}
    >
      <a href={href} className="block w-full px-4 py-2">
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
          {message}
          <span className="text-muted-foreground text-xs font-normal">
            <UpdatingDate date={notification.createdAt} />
          </span>
        </p>
        {notification.post ? <CardEvent post={notification.post} /> : null}
      </a>
    </NotificationWrapper>
  );
}

function GenericNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  const t = useT();
  const sender = notification.senderProfile;
  if (!sender) {
    // Avoid `notification.*.text` here — those strings include {{profileName}}
    // and i18next leaves the placeholder when the var is omitted (#1245).
    return (
      <div className="text-muted-foreground border-b px-4 py-5 text-sm">
        {t(`settings.notifications.types.${notification.type}.label`, {
          defaultValue: notification.type,
        })}
      </div>
    );
  }
  const name = profileName(sender) || sender.handle;
  const message = t(`notification.${notification.type}.text`, {
    defaultValue: `${name} — ${notification.type}`,
    profileName: name,
    groupName: notification.group?.displayName,
  });
  return (
    <NotificationWrapper
      profile={sender}
      group={notification.group}
      seen={notification.seen}
    >
      {notification.post ? (
        <a
          href={`/posts/${notification.post.id}`}
          className="block w-full px-4"
        >
          <p className="text-base">{message}</p>
        </a>
      ) : (
        <a href={`/@${sender.handle}`} className="block w-full px-4">
          <p className="text-base">{message}</p>
        </a>
      )}
    </NotificationWrapper>
  );
}

const TYPED: Partial<
  Record<string, (props: { notification: PublicNotification }) => ReactNode>
> = {
  mention: MentionNotification,
  reply: ReplyNotification,
  reaction: ReactionNotification,
  repost: RepostNotification,
  follow: FollowNotification,
  directMessage: DirectMessageNotification,
  announcement: AnnouncementNotification,
  pollVote: PollVoteNotification,
  pollEnded: PollEndedNotification,
  rsvp: RsvpNotification,
  rsvpCanceled: RsvpCanceledNotification,
  waitlistOffer: WaitlistOfferNotification,
  groupAdded: NewGroupInvitationNotification,
  groupMemberJoined: NewGroupMemberNotification,
  groupMemberLeft: GroupMemberExitNotification,
  newProfile: NewProfileNotification,
  newGroupPost: NewGroupPostNotification,
  reportResolved: ReportResolvedNotification,
  reportCreated: ModeratorReportNotification,
  reportReopened: ModeratorReportNotification,
  reportClosed: ModeratorReportNotification,
};

export function TypedNotification({
  notification,
}: {
  notification: PublicNotification;
}) {
  if (JAM_TYPES.has(notification.type) && notification.post) {
    return <JamNotification notification={notification} />;
  }
  const Component = TYPED[notification.type];
  if (Component) return <Component notification={notification} />;
  return <GenericNotification notification={notification} />;
}
