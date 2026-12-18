import {
  Jam,
  PostWithMeta,
  PublicProfile,
  publicProfileSchema,
} from '@openpeepshq/common/types';
import {
  canModerateJam,
  canStartJam,
  countYesRsvps,
  getEffectiveRsvp,
  isBlockedPair,
  isEventOrganizer,
  jamRoomName,
  occurrenceForJamStart,
} from '@openpeepshq/common/lib';
import { authNeeded, forbidden, notFound } from '../errors';
import { config } from '../config';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import { hub } from '../events';
import {
  EGRESS_IDENTITY_PREFIX,
  JAM_ROOM_DEPARTURE_TIMEOUT_SEC,
  JAM_ROOM_EMPTY_TIMEOUT_SEC,
  RECORDER_IDENTITY_PREFIX,
  roomService,
} from './livekit';
import { localInstanceDomain } from './helpers';
import { createJamEvent } from './mutations';
import { uuidv7 } from 'uuidv7';
import { findProfile } from '../profiles';

const calculateSources = (jam: Jam, profile: PublicProfile) => {
  const sources: TrackSource[] = [TrackSource.MICROPHONE];
  if (jam.videoEnabled) {
    sources.push(
      TrackSource.CAMERA,
      TrackSource.SCREEN_SHARE,
      TrackSource.SCREEN_SHARE_AUDIO,
    );
  }
  if (jam.presenters?.includes(profile.id)) {
    sources.push(TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
  }
  return sources;
};

export const assertJamRsvpAllowed = (
  event: PostWithMeta,
  profile: PublicProfile,
  recurrenceId?: string,
) => {
  const eventData = event.data?.type === 'event' ? event.data : undefined;
  if (!eventData?.maxAttendees) {
    return;
  }

  // Organizers are not attendees — they never need to RSVP to get in (issue #383).
  if (canModerateJam(profile, event) || isEventOrganizer(profile, event)) {
    return;
  }

  if (getEffectiveRsvp(event, profile.id, recurrenceId)?.response === 'yes') {
    return;
  }

  if (countYesRsvps(event, recurrenceId) >= eventData.maxAttendees) {
    throw forbidden({ errorKey: 'error.eventAtCapacity' });
  }

  throw forbidden({ errorKey: 'error.jamRsvpRequired' });
};

export const createJamEgressToken = async (
  event: PostWithMeta,
  recurrenceId?: string,
  { recorder = false }: { recorder?: boolean } = {},
) => {
  const jamId = event.id;
  const roomName = jamRoomName(event.id, recurrenceId);
  const jam = event.data?.type === 'event' && event.data?.jam;
  if (!jam) {
    throw notFound({ errorKey: 'error.jamNotFound', parameters: { jamId } });
  }
  const { apiKey, apiSecret } = (await config()).jams.livekit;
  const accessToken = new AccessToken(apiKey, apiSecret, {
    // Recorder egress joins under the dedicated RECORDER_IDENTITY_PREFIX so
    // splitJamParticipants never counts it as an external observer
    // (issue #2499). Human observer links keep EGRESS_IDENTITY_PREFIX.
    identity: `${recorder ? RECORDER_IDENTITY_PREFIX : EGRESS_IDENTITY_PREFIX}${uuidv7()}`,
    metadata: JSON.stringify({
      observer: true,
    }),
  });
  accessToken.addGrant({
    room: roomName,
    hidden: true,
    roomJoin: true,
    roomRecord: true,
    canSubscribe: true,
  });

  return accessToken.toJwt();
};

export type CreateJamTokenOptions = {
  /** Participant is joining from another instance. */
  external?: boolean;
  recurrenceId?: string;
  /**
   * Automatic re-join after a dropped connection, as opposed to a participant
   * deliberately joining. A reconnect must never open the room: a moderator
   * whose client re-tokens into an ended jam would put it back on the live
   * list and notify the community all over again.
   */
  reconnect?: boolean;
};

export const createJamToken = async (
  event: PostWithMeta,
  profile: PublicProfile,
  {
    external = false,
    recurrenceId,
    reconnect = false,
  }: CreateJamTokenOptions = {},
) => {
  if (!profile.id) throw authNeeded({ errorKey: 'error.profileRequired' });

  const jamId = event.id;
  const roomName = jamRoomName(event.id, recurrenceId);
  const jam = event.data?.type === 'event' && event.data?.jam;
  const eventData = event.data?.type === 'event' ? event.data : undefined;
  // Recurring jams resolve the occurrence from the event schedule so a
  // re-opened occurrence is stamped with that occurrence (not whatever the
  // query param carried); one-off jams have no schedule, so the raw param —
  // the room key — stands in.
  const startedOccurrenceId =
    eventData && eventData.recurrence
      ? occurrenceForJamStart(eventData, { recurrenceId })?.recurrenceId
      : recurrenceId;

  if (!jam) {
    throw notFound({ errorKey: 'error.jamNotFound', parameters: { jamId } });
  }

  const joiner = await findProfile(profile.id);
  if (joiner && isBlockedPair(joiner, event.profile?.id)) {
    throw notFound({ errorKey: 'error.jamNotFound', parameters: { jamId } });
  }

  if (jam?.banned?.includes(profile.id)) {
    throw forbidden({ errorKey: 'error.jamBanned' });
  }

  assertJamRsvpAllowed(event, profile, recurrenceId);

  const rs = await roomService();

  if (rs === undefined) {
    throw forbidden({ errorKey: 'error.jamsUnavailable' });
  }

  let rooms;
  try {
    rooms = await rs.listRooms([roomName]);
  } catch {
    throw forbidden({ errorKey: 'error.jamsUnavailable' });
  }
  const jamOpen = rooms.length === 1;

  // A reconnect must never re-open an ended room (anyone who was in it), but a
  // deliberate start is allowed for a `jam.moderators` member or the event's
  // organizer / a co-organizer — even when not listed in `jam.moderators`
  // (issue #383).
  if (!jamOpen && (reconnect || !canStartJam(profile, event))) {
    throw forbidden({ errorKey: 'error.jamNotOpen' });
  }

  if (!jamOpen) {
    // Stamp community domain so Cockpit can attribute shared-SFU webhooks.
    const instanceDomain = await localInstanceDomain();
    if (instanceDomain) {
      try {
        await rs.createRoom({
          name: roomName,
          metadata: JSON.stringify({ instanceDomain }),
          emptyTimeout: JAM_ROOM_EMPTY_TIMEOUT_SEC,
          departureTimeout: JAM_ROOM_DEPARTURE_TIMEOUT_SEC,
        });
      } catch {
        // Concurrent open may have created the room already.
      }
    }
    createJamEvent({
      id: uuidv7(),
      jamId,
      type: 'start',
      profileId: profile.id,
      recurrenceId: startedOccurrenceId,
    });
  }

  const { apiKey, apiSecret } = (await config()).jams.livekit;
  const accessToken = new AccessToken(apiKey, apiSecret, {
    identity: profile.id,
    metadata: JSON.stringify({
      profile: publicProfileSchema.parse(profile),
      handRaised: undefined,
      external,
      observer: false,
    }),
  });
  accessToken.addGrant({
    room: roomName,
    roomJoin: true,
    roomAdmin: jam?.moderators.includes(profile.id),
    roomRecord: jam?.moderators.includes(profile.id),
    canPublish:
      jam?.type === 'video-call' || !!jam?.speakers?.includes(profile.id),
    canPublishSources: calculateSources(jam, profile),
    canPublishData: true,
    canSubscribe: true,
    canUpdateOwnMetadata: true,
  });

  if (!jamOpen) {
    // The same resolved occurrence the persisted start row carries. The one
    // difference: a one-off jam's raw room key is not an occurrence, so the
    // notification omits it for those (a recurring jam's resolution is the
    // identical value the start event was stamped with).
    hub.emit(
      'jamStarted',
      profile,
      event,
      eventData?.recurrence ? startedOccurrenceId : undefined,
    );
  }

  return accessToken.toJwt();
};
