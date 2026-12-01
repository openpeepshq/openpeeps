import { Download, EyeOff, MoreHorizontal, Share, Trash2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type {
  Event,
  JamRecording,
  PostDataUnion,
  PublicPost,
  PublicProfile,
} from '@openpeepshq/common/types';
import {
  buildThreads,
  canAccessJamRecordings,
  canManageEventRsvps,
  canEditPostOrEvent,
  canModerateJam,
  canStartJam,
  canViewJamAttendees,
  availableSpots,
  effectiveEventTimes,
  eventTimeZoneOptions,
  formatEventClockTime,
  formatEventRecurrence,
  getJamUrl,
  groupName,
  normalizeEventDataForSave,
  parseOccurrenceQuery,
  listRsvpOccurrences,
  profileName,
  rsvpExportFilename,
} from '@openpeepshq/common/lib';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogHeader,
  DialogTitle,
  LoadingSpinner,
  UpdatingDate,
} from '@openpeepshq/react-ui';
import { useOpenpeeps } from '../../../../contexts/openpeeps';
import { useT } from '../../../../i18n';
import { apiErrorMessage } from '../../../../lib/apiErrorMessage';
import { AccessDenied } from '../../../layout/AccessDenied';
import { useCurrentProfile } from '../../../layout/IdentityContext';
import { useToast } from '../../../layout/ToastProvider';
import { usePostViewRef } from '../../../../lib/postViewCounter';
import { useCreateNewConversation } from '../../../conversations';
import { Avatar, ProfileFromId, ProfileSelector } from '../../../profile';
import { OpenpeepsMarkdown } from '../../../markdown/OpenpeepsMarkdown';
import { ThreadedFeed } from '../../feed/threaded/ThreadedFeed';
import { ReplyBox } from '../../ReplyBox';
import { useServerInfo } from '../../../server-data';
import { useEventDisplayTimeZone } from '../../../../hooks/events/useEventDisplayTimeZone';
import { EventLocation } from '../../pieces/EventLocation';
import { EventMenu } from '../../pieces/EventMenu';
import { EventOccurrenceList } from '../../pieces/EventOccurrenceList';
import { EventRsvpButton } from '../../pieces/EventRsvpButton';
import { EventRsvpList } from '../../pieces/EventRsvpList';
import { ShareMenu } from '../../pieces/ShareMenu';
import { VideoPlayer } from '../../pieces/VideoPlayer';

export interface FullEventProps {
  post: PublicPost;
  /** Specific occurrence of a recurring event. */
  occurrence?: string;
}

type EventTab =
  | 'description'
  | 'replies'
  | 'rsvps'
  | 'attendees'
  | 'recordings'
  | 'coOrganizers';

export function FullEvent({ post, occurrence }: FullEventProps) {
  const t = useT();
  const profile = useCurrentProfile();
  const serverInfo = useServerInfo();
  const livekitEnabled = serverInfo.jams.livekit.enabled;
  const occurrenceId = parseOccurrenceQuery(occurrence);
  const { openCreateConversation } = useCreateNewConversation();
  const postViewRef = usePostViewRef(post.id);
  const { openpeepsApi, client } = useOpenpeeps();
  const { error: toastError } = useToast();
  const event = post.data as Event;
  const contextQuery = openpeepsApi.usePostContext(post.id);
  const jamAttendeesQuery = openpeepsApi.useJamAttendance(post.id);
  const jamStateQuery = openpeepsApi.useJamState(post.id, occurrenceId);
  const jamState = event.jam ? jamStateQuery.data : undefined;
  const canViewRecordings = canAccessJamRecordings(profile, post);
  const recordingsQuery = openpeepsApi.usePostRecordings(
    post.id,
    !!event.jam && canViewRecordings,
  );
  const recordingsForbiddenMessage = t('error.jamRecordingForbidden', {
    defaultValue: "You don't have permission to view recordings for this jam.",
  });
  const [tab, setTab] = useState<EventTab>(
    event.content ? 'description' : 'replies',
  );
  const displayTz = useEventDisplayTimeZone(event.timeZone);

  const group = post.group;
  const iAmModerator = canModerateJam(profile, post);
  const canManageRsvps = canManageEventRsvps(profile, post);
  // Edit menu + live-jam "Join Jam" surface: primary organizer or
  // co-organizer. The server re-checks `core-posts-update` on the update call.
  const canEdit = canEditPostOrEvent(profile, post);
  const coOrganizerProfiles = post.coOrganizers ?? [];
  const isPrimaryOrganizer = post.profile?.id === profile?.id;
  // May open (start) the jam room: a `jam.moderators` member or the event's
  // organizer / a co-organizer (mirrors the server `createJamToken` gate).
  const canStart = canStartJam(profile, post);
  const isCoOrganizer =
    !!profile && coOrganizerProfiles.some((p) => p.id === profile.id);
  // Same authority as RSVP management: primary organizer, co-organizer, or a
  // role with core-posts-update. Server-side validation re-checks it.
  const canManageCoOrganizers = canManageRsvps;
  const [coOrganizerPickerOpen, setCoOrganizerPickerOpen] = useState(false);
  const [coOrganizerToRemove, setCoOrganizerToRemove] =
    useState<PublicProfile | null>(null);
  const updatePostAction = openpeepsApi.updatePostAction({ id: post.id });
  const setCoOrganizerList = useCallback(
    async (next: PublicProfile[]) => {
      try {
        await updatePostAction(
          normalizeEventDataForSave({
            ...event,
            coOrganizers: next.map((p) => p.id),
          }) as PostDataUnion,
        );
      } catch (err) {
        // Map the server's 422 errorKey (e.g. eventCoOrganizerInvisible) to
        // its translated copy instead of showing the raw wire message.
        toastError(apiErrorMessage(err, t));
      }
    },
    [event, t, toastError, updatePostAction],
  );
  const confirmRemoveCoOrganizer = useCallback(async () => {
    if (!coOrganizerToRemove || !profile) return;
    const next = coOrganizerProfiles.filter(
      (p) => p.id !== coOrganizerToRemove.id,
    );
    await setCoOrganizerList(next);
    setCoOrganizerToRemove(null);
  }, [coOrganizerProfiles, coOrganizerToRemove, profile, setCoOrganizerList]);
  const removingSelf = coOrganizerToRemove?.id === profile?.id;
  const removingName = coOrganizerToRemove
    ? profileName(coOrganizerToRemove)
    : '';
  const slotsLeft = availableSpots(post, occurrenceId) ?? null;
  const times = effectiveEventTimes(event, occurrenceId);
  const recurrenceLabel = event.recurrence
    ? formatEventRecurrence(event.recurrence, t, event.start)
    : '';
  const upcomingOccurrences = event.recurrence
    ? listRsvpOccurrences(event)
    : [];
  const jamLink = getJamUrl(post.id, undefined, occurrenceId);
  const rsvpManage = openpeepsApi.rsvpManageAction();
  const canExportAttendees = canViewJamAttendees(profile, post);

  const exportAttendees = useCallback(async () => {
    try {
      const csv = await client.jams.events.exportAttendance({ id: post.id });
      downloadCsv(csv, 'jam-attendees.csv');
    } catch {
      toastError(
        t('events.exportAttendeesError', {
          defaultValue: 'Failed to export attendees',
        }),
      );
    }
  }, [client, post.id, t, toastError]);

  const exportRsvps = useCallback(async () => {
    try {
      const csv = await client.posts.exportRsvps({
        id: post.id,
        occurrence: occurrenceId,
      });
      downloadCsv(csv, rsvpExportFilename(event.name, new Date()));
    } catch {
      toastError(
        t('events.exportRsvpsError', {
          defaultValue: 'Failed to export RSVPs',
        }),
      );
    }
  }, [client, event.name, occurrenceId, post.id, t, toastError]);

  const descendentThreads = useMemo(
    () =>
      (contextQuery.data && buildThreads(contextQuery.data.descendants)) || [],
    [contextQuery.data],
  );

  const eventScope = useMemo(() => {
    if (post.visibility === 'public')
      return t('events.public', { defaultValue: 'Public' });
    if (post.groupId && post.visibility === 'group')
      return t('events.group', { defaultValue: 'Group' });
    if (post.visibility === 'direct')
      return t('events.private', { defaultValue: 'Private' });
    return t('events.community', { defaultValue: 'Community' });
  }, [post, t]);

  const showJamAttendeesTab =
    !!event.jam && canExportAttendees && jamAttendeesQuery.isSuccess;

  return (
    <article ref={postViewRef} className="flex w-full flex-col gap-2 p-3">
      <span className="mb-3 block aspect-video w-full overflow-hidden rounded">
        <img
          src={event.image || '/img/event-default.png'}
          className="h-full w-full object-cover"
          alt={event.name ? `image for ${event.name}` : 'Event'}
        />
      </span>

      <div className="flex items-center justify-between">
        <div>
          <div className="flex gap-x-4">
            <span className="bg-surface-2 mb-3 inline-block rounded-lg px-3 py-1 text-sm">
              {eventScope}
            </span>
            {slotsLeft !== null ? (
              <span className="bg-surface-2 mb-3 inline-block rounded-lg px-3 py-1 text-sm">
                {slotsLeft <= 0
                  ? t('events.noSpotsAvailable', {
                      defaultValue: 'No spots available',
                    })
                  : t('events.slotsLeft', {
                      defaultValue: '{{count}} slots left',
                      count: slotsLeft,
                    })}
              </span>
            ) : null}
          </div>
          {post.groupId && group ? (
            <a
              href={`/groups/@${group.handle}`}
              className="text-muted-foreground block text-sm hover:underline"
            >
              {groupName(group)}
            </a>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <ShareMenu
            post={post}
            text={t('posts.footer.share', { defaultValue: 'Share' })}
            menuButton={<Share className="size-4" />}
          />
          {canEdit ? (
            <EventMenu
              post={post}
              occurrence={occurrenceId}
              menuButton={
                <span className="border-input flex size-10 items-center justify-center rounded-md border">
                  <MoreHorizontal className="size-4" />
                </span>
              }
            />
          ) : null}
        </div>
      </div>

      <h1 className="text-2xl font-bold">{event.name}</h1>

      <div className="mt-2 flex items-center gap-x-2">
        <Avatar profile={post.profile as PublicProfile} size={2} />
        <a
          href={`/@${post.profile.handle}`}
          className="hover:text-primary text-sm hover:underline"
        >
          {t('events.hostedBy', {
            defaultValue: 'Hosted by {{profileName}}',
            profileName: `${profileName(post.profile)}${isPrimaryOrganizer ? ' · You' : ''}`,
          })}
        </a>
      </div>

      {times.start ? (
        <EventWhenBlock
          iso={times.start}
          label={t('events.startDate', { defaultValue: 'Starts' })}
          timeZone={displayTz}
          inYourTimeZone={!!displayTz && displayTz !== event.timeZone}
        />
      ) : null}

      {times.end ? (
        <EventWhenBlock
          iso={times.end}
          label={t('events.endDate', { defaultValue: 'Ends' })}
          timeZone={displayTz}
          inYourTimeZone={!!displayTz && displayTz !== event.timeZone}
        />
      ) : null}

      <EventLocation post={post} preview={false} occurrence={occurrenceId} />
      {event.recurrence ? (
        <EventOccurrenceList
          post={post}
          postId={post.id}
          occurrences={upcomingOccurrences}
          currentOccurrenceId={occurrenceId}
          recurrenceLabel={recurrenceLabel}
          timeZone={displayTz}
        />
      ) : null}
      <EventRsvpButton
        post={post}
        recurrenceId={occurrenceId}
        jamActive={!!jamState?.active}
      />

      {/*
        The inactive (Start) state is gated on `canStart`: a `jam.moderators`
        member, or the event's organizer / a co-organizer — the same gate the
        server applies in `createJamToken`. A co-organizer is not auto-added to
        `jam.moderators`, but can still start the room (issue #383). The active
        (Join) state stays on `canEdit || iAmModerator`.
      */}
      {event.jam && (canEdit || iAmModerator) ? (
        livekitEnabled ? (
          jamState?.active ? (
            <Button variant="default" className="mt-2 w-full" action={jamLink}>
              {t('jam.join.submit', { defaultValue: 'Join Jam' })}
            </Button>
          ) : canStart ? (
            <Button variant="default" className="mt-2 w-full" action={jamLink}>
              {t('events.jam.start', { defaultValue: 'Start jam' })}
            </Button>
          ) : null
        ) : (
          <p role="status" className="text-destructive mt-2 text-sm">
            {t('jams.unavailable.message', {
              defaultValue:
                'Jams are unavailable because LiveKit is not connected.',
            })}
          </p>
        )
      ) : null}

      <nav
        aria-label={t('events.tabs.label', { defaultValue: 'Event sections' })}
        className="mt-4 flex flex-wrap gap-2 border-b"
      >
        {event.content ? (
          <TabButton
            active={tab === 'description'}
            onClick={() => setTab('description')}
          >
            {t('common.labels.description', { defaultValue: 'Description' })}
          </TabButton>
        ) : null}
        <TabButton active={tab === 'replies'} onClick={() => setTab('replies')}>
          {t('events.tabs.discussion', { defaultValue: 'Discussion' })}
        </TabButton>
        <TabButton active={tab === 'rsvps'} onClick={() => setTab('rsvps')}>
          {t('events.tabs.rsvps', { defaultValue: 'RSVPs' })}
        </TabButton>
        {showJamAttendeesTab ? (
          <TabButton
            active={tab === 'attendees'}
            onClick={() => setTab('attendees')}
          >
            {t('events.tabs.jamAttendees', { defaultValue: 'Jam attendees' })}
          </TabButton>
        ) : null}
        {event.jam ? (
          <TabButton
            active={tab === 'recordings'}
            onClick={() => setTab('recordings')}
          >
            {t('events.tabs.recordings', { defaultValue: 'Recordings' })}
          </TabButton>
        ) : null}
        {canManageCoOrganizers ? (
          <TabButton
            active={tab === 'coOrganizers'}
            onClick={() => setTab('coOrganizers')}
          >
            {t('events.coOrganizers.title', { defaultValue: 'Co-organizers' })}
          </TabButton>
        ) : null}
      </nav>

      {tab === 'description' && event.content ? (
        <OpenpeepsMarkdown source={event.content} mentions={post.mentions} />
      ) : null}

      {tab === 'replies' ? (
        <>
          <ReplyBox post={post} />
          {contextQuery.isLoading ? (
            <div className="text-muted-foreground py-4 text-sm">
              <LoadingSpinner />
            </div>
          ) : (
            descendentThreads.map((thread) => (
              <ThreadedFeed key={thread.id} thread={thread} />
            ))
          )}
        </>
      ) : null}

      {tab === 'rsvps' ? (
        <>
          {canManageRsvps ? (
            <div className="flex justify-end py-2">
              <Button variant="outline" compact action={exportRsvps}>
                <Download className="mr-1 h-4 w-4" />
                {t('events.exportRsvps', { defaultValue: 'Export RSVPs' })}
              </Button>
            </div>
          ) : null}
          <EventRsvpList
            post={post}
            occurrenceId={occurrenceId}
            occurrences={upcomingOccurrences}
            currentProfile={profile}
            canManageRsvps={canManageRsvps}
            onMessage={(target) =>
              openCreateConversation({
                profiles: [target],
                skipProfileSelection: true,
              })
            }
            onManage={(response, profileId, recurrenceId) =>
              rsvpManage({ response, recurrenceId }, { id: post.id, profileId })
            }
          />
        </>
      ) : null}

      {tab === 'attendees' && showJamAttendeesTab ? (
        <>
          <div className="flex justify-end py-2">
            <Button variant="outline" compact action={exportAttendees}>
              <Download className="mr-1 h-4 w-4" />
              {t('events.exportAttendees', {
                defaultValue: 'Export attendees',
              })}
            </Button>
          </div>
          {jamAttendeesQuery.data?.length ? (
            jamAttendeesQuery.data.map((attendee) => (
              <ProfileFromId
                key={attendee.id}
                profileId={attendee.profileId}
                action={<UpdatingDate date={attendee.createdAt} />}
              />
            ))
          ) : (
            <p className="text-muted-foreground py-4 text-sm">
              {t('events.noAttendees', { defaultValue: 'No attendees yet.' })}
            </p>
          )}
        </>
      ) : null}

      {tab === 'recordings' && event.jam ? (
        !canViewRecordings ? (
          <div
            role="status"
            className="flex flex-col items-center justify-center gap-2 py-6"
          >
            <EyeOff className="size-12" />
            <p className="text-center text-sm">{recordingsForbiddenMessage}</p>
          </div>
        ) : recordingsQuery.isLoading ? (
          <div className="text-muted-foreground py-4 text-sm">
            <LoadingSpinner />
          </div>
        ) : recordingsQuery.isError ? (
          <AccessDenied
            queries={[recordingsQuery]}
            message={recordingsForbiddenMessage}
          />
        ) : recordingsQuery.data?.length ? (
          recordingsQuery.data.map((recording) => (
            <JamRecordingItem
              key={recording.id}
              post={post}
              recording={recording}
              canManage={canViewRecordings}
            />
          ))
        ) : (
          <p className="text-muted-foreground py-4 text-sm">
            {t('events.noRecordings', { defaultValue: 'No recordings yet.' })}
          </p>
        )
      ) : null}

      {tab === 'coOrganizers' && canManageCoOrganizers ? (
        <div className="flex flex-col gap-3 py-2">
          <p className="text-muted-foreground text-sm">
            {t('events.coOrganizers.description', {
              defaultValue:
                'Profiles that can edit the event and manage RSVPs alongside you.',
            })}
          </p>
          <div className="flex justify-end">
            <Button
              variant="outline"
              compact
              action={() => setCoOrganizerPickerOpen(true)}
            >
              {t('events.coOrganizers.add', {
                defaultValue: 'Add co-organizer',
              })}
            </Button>
          </div>
          {coOrganizerProfiles.length ? (
            coOrganizerProfiles.map((coOrganizer) => (
              <div
                key={coOrganizer.id}
                className="flex items-center justify-between gap-2 border-border border-b py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Avatar profile={coOrganizer} size={2} />
                  <span className="truncate text-sm">
                    {profileName(coOrganizer)}
                  </span>
                </div>
                {isPrimaryOrganizer && coOrganizer.id !== profile?.id ? (
                  <Button
                    variant="outline"
                    compact
                    action={() => setCoOrganizerToRemove(coOrganizer)}
                  >
                    <Trash2 className="mr-1 h-4 w-4" />
                    {t('events.coOrganizers.remove', {
                      defaultValue: 'Remove',
                    })}
                  </Button>
                ) : null}
                {isCoOrganizer && coOrganizer.id === profile?.id ? (
                  <Button
                    variant="outline"
                    compact
                    action={() => setCoOrganizerToRemove(coOrganizer)}
                  >
                    {t('events.coOrganizers.leave', {
                      defaultValue: 'Step down',
                    })}
                  </Button>
                ) : null}
              </div>
            ))
          ) : (
            <p className="text-muted-foreground py-2 text-sm">
              {t('events.coOrganizers.empty', {
                defaultValue: 'No co-organizers yet.',
              })}
            </p>
          )}
        </div>
      ) : null}

      <ProfileSelector
        open={coOrganizerPickerOpen}
        onOpenChange={setCoOrganizerPickerOpen}
        mode="multiple"
        selectedProfiles={coOrganizerProfiles}
        // The server skips the caller when validating the list; keep the
        // picker honest with the same exclusion (pattern: groups/New.tsx).
        banlist={profile ? [profile] : []}
        // Deliberate: the list is NOT pre-filtered per event visibility (the
        // jam-moderator picker behaves the same). The server rejects a
        // candidate that cannot see the event — group membership for group
        // events, audience membership for direct events — with 422
        // eventCoOrganizerInvisible; pinned in platform/core
        // eventCollaborators.test.ts.
        filter={(candidate) => candidate.type !== 'federated'}
        onConfirm={async (selected) => {
          await setCoOrganizerList(selected);
          setCoOrganizerPickerOpen(false);
        }}
      />

      <Dialog
        open={coOrganizerToRemove != null}
        onOpenChange={(next) => !next && setCoOrganizerToRemove(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {removingSelf
                ? t('events.coOrganizers.leaveConfirm', {
                    defaultValue:
                      'Step down as a co-organizer? You will lose the right to edit this event and manage RSVPs.',
                  })
                : t('events.coOrganizers.removeConfirm', {
                    profile: removingName,
                    defaultValue:
                      'Remove {profile} as a co-organizer? They will lose the right to edit this event and manage RSVPs.',
                  })}
            </DialogTitle>
          </DialogHeader>
          <DialogActions
            cancelLabel={t('common.actions.cancel', { defaultValue: 'Cancel' })}
            onCancel={() => setCoOrganizerToRemove(null)}
            actionLabel={
              removingSelf
                ? t('events.coOrganizers.leaveConfirmAction', {
                    defaultValue: 'Step down',
                  })
                : t('events.coOrganizers.removeConfirmAction', {
                    defaultValue: 'Remove',
                  })
            }
            onAction={confirmRemoveCoOrganizer}
            actionVariant="destructive"
          />
        </DialogContent>
      </Dialog>

      <div className="h-[40vh]" />
    </article>
  );
}

function JamRecordingItem({
  post,
  recording,
  canManage,
}: {
  post: PublicPost;
  recording: JamRecording;
  canManage: boolean;
}) {
  const t = useT();
  const { success, error: toastError } = useToast();
  const { openpeepsApi } = useOpenpeeps();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const publishReply = openpeepsApi.publishRecordingReplyAction({
    id: post.id,
    recordingId: recording.id,
  });
  const deleteRecording = openpeepsApi.deleteRecordingAction({
    id: post.id,
    recordingId: recording.id,
  });

  const handleDelete = async () => {
    try {
      await deleteRecording();
      setConfirmOpen(false);
      success(
        t('events.deleteRecordingSuccess', {
          defaultValue: 'Recording deleted',
        }),
      );
    } catch {
      toastError(
        t('events.deleteRecordingError', {
          defaultValue: 'Failed to delete recording',
        }),
      );
    }
  };

  return (
    <div className="flex flex-col gap-2 py-4">
      <UpdatingDate date={recording.createdAt} />
      {recording.status === 'completed' && recording.attachment ? (
        <>
          <VideoPlayer
            attachment={recording.attachment}
            autoPlay={false}
            muted={false}
            className="aspect-video w-full rounded-md"
          />
          <a
            href={recording.attachment.url}
            download={recording.attachment.filename}
            className="text-primary inline-flex items-center gap-1 self-start text-sm hover:underline"
          >
            <Download className="h-4 w-4" />
            {t('events.downloadRecording', {
              defaultValue: 'Download recording',
            })}
          </a>
        </>
      ) : (
        <p className="text-muted-foreground text-sm">
          {recording.status === 'active'
            ? t('events.recordingInProgress', {
                defaultValue: 'Recording in progress…',
              })
            : t('events.recordingProcessing', {
                defaultValue: 'Processing recording…',
              })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {canManage &&
        recording.status === 'completed' &&
        recording.attachment ? (
          recording.replyPostId ? (
            <p className="text-muted-foreground text-sm">
              {t('events.recordingReplyPosted', {
                defaultValue: 'Posted to discussion',
              })}
            </p>
          ) : (
            <Button
              variant="outline"
              className="self-start"
              action={async () => {
                try {
                  await publishReply();
                  success(
                    t('events.postRecordingReplySuccess', {
                      defaultValue: 'Recording posted to discussion',
                    }),
                  );
                } catch {
                  toastError(
                    t('events.postRecordingReplyError', {
                      defaultValue: 'Failed to post recording to discussion',
                    }),
                  );
                }
              }}
            >
              {t('events.postRecordingReply', {
                defaultValue: 'Post to discussion',
              })}
            </Button>
          )
        ) : null}
        {canManage &&
        recording.status !== 'active' &&
        recording.status !== 'requested' ? (
          <>
            <Button
              variant="outline"
              className="self-start"
              action={() => setConfirmOpen(true)}
            >
              <Trash2 className="mr-1 h-4 w-4" />
              {t('events.deleteRecording', {
                defaultValue: 'Delete recording',
              })}
            </Button>
            <Dialog
              open={confirmOpen}
              onOpenChange={(next) => !next && setConfirmOpen(false)}
            >
              <DialogContent className="max-w-sm">
                <DialogHeader>
                  <DialogTitle>
                    {t('events.deleteRecording', {
                      defaultValue: 'Delete recording',
                    })}
                  </DialogTitle>
                </DialogHeader>
                <p className="text-sm">
                  {t('events.deleteRecordingConfirm', {
                    defaultValue: 'Delete this recording permanently?',
                  })}
                </p>
                <DialogActions
                  cancelLabel={t('common.actions.cancel', {
                    defaultValue: 'Cancel',
                  })}
                  onCancel={() => setConfirmOpen(false)}
                  actionLabel={t('common.actions.delete', {
                    defaultValue: 'Delete',
                  })}
                  onAction={handleDelete}
                  actionVariant="destructive"
                />
              </DialogContent>
            </Dialog>
          </>
        ) : null}
      </div>
    </div>
  );
}

function EventWhenBlock({
  iso,
  label,
  timeZone,
  inYourTimeZone,
}: {
  iso: string;
  label: string;
  timeZone?: string;
  inYourTimeZone?: boolean;
}) {
  const t = useT();
  const date = new Date(iso);
  const tz = eventTimeZoneOptions(timeZone);
  return (
    <div className="mt-4 flex gap-x-4">
      <div className="border-foreground/20 rounded-md border px-4 py-1">
        <p className="text-center text-sm">
          {date.toLocaleString(undefined, { month: 'short', ...tz })}
        </p>
        <p className="text-center text-lg font-semibold">
          {date.toLocaleString(undefined, { day: 'numeric', ...tz })}
        </p>
      </div>
      <div>
        <span className="text-muted-foreground text-sm">{label}</span>
        <p>
          {date.toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
            ...tz,
          })}
        </p>
        <p className="text-muted-foreground mt-2 text-sm">
          {formatEventClockTime(iso, { timeZone })}
          {tz.timeZone ? ` (${tz.timeZone})` : ''}
          {inYourTimeZone
            ? ` — ${t('events.inYourTimeZone', {
                defaultValue: 'in your time zone',
              })}`
            : ''}
        </p>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-4 py-2 text-sm ${active ? 'border-primary border-b-2 font-semibold' : 'text-muted-foreground hover:text-foreground'}`}
    >
      {children}
    </button>
  );
}

const downloadCsv = (csv: string, filename: string) => {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};
