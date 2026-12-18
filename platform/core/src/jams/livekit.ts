import {
  JamRecording,
  JamRecordingWithMeta,
  JamState,
  PostWithMeta,
  ProfileWithMeta,
} from '@openpeepshq/common/types';
import { jamRoomName } from '@openpeepshq/common/lib';
import { config } from '../config';
import {
  DataPacket_Kind,
  EgressClient,
  EncodedFileOutput,
  EncodedFileType,
  EncodingOptionsPreset,
  RoomServiceClient,
} from 'livekit-server-sdk';
import { connectRecording } from './helpers';
import { allpeepDb } from '../db';
import { serverRootUrl } from '../server';
import { uuidv7 } from 'uuidv7';
import { createJamEvent, updateJamRecording } from './mutations';
import {
  findActiveRecording,
  findActiveRtmpStream,
  listJamStarts,
} from './finders';
import { cancelRecordingAutoStop, scheduleRecordingAutoStop } from './jobs';
import { finalizeJamRecording } from './recording';
import { jamRecordingUploadSecret } from './recordingUploadAuth';
import { createSignedServiceToken } from '../accessTokens/tokens';
import { unprocessableRequest } from '../errors';
import { logger } from '../log';
import { rtmpStreamOutput, rtmpWebEgressOptions } from './rtmp';

const encoder = new TextEncoder();
const log = logger('app:jams:livekit');

/** Seconds a new room stays open before anyone joins. */
export const JAM_ROOM_EMPTY_TIMEOUT_SEC = 5 * 60;
/** Seconds a room stays open after the last participant leaves. */
export const JAM_ROOM_DEPARTURE_TIMEOUT_SEC = 60;

/**
 * LiveKit closes rooms with no participants via emptyTimeout (host still
 * connecting after Start) and departureTimeout (reconnect). Those rooms must
 * not be deleted here. Reclaim only when a non-human participant (egress) is
 * holding the room open — they count toward `numParticipants`, so LiveKit
 * will not time the room out.
 */
export const shouldReclaimJamRoom = (
  numParticipants: number,
  humanCount: number,
) => humanCount === 0 && numParticipants > 0;

export const roomService = async () => {
  const { url, apiKey, apiSecret } = (await config()).jams.livekit;
  if (!url || !apiKey || !apiSecret) {
    return undefined;
  }

  return new RoomServiceClient(url, apiKey, apiSecret);
};

/** Human observer-link identities are minted only by createJamEgressToken(). */
export const EGRESS_IDENTITY_PREFIX = 'EG_';

/** Recording/RTMP web egress identities are minted only by
 * getRecorderEgressToken() -> jam token endpoint ->
 * createJamEgressToken(..., { recorder: true }). */
export const RECORDER_IDENTITY_PREFIX = 'EGR_';

export const isEgressIdentity = (identity: string) =>
  identity.startsWith(EGRESS_IDENTITY_PREFIX);

export const isRecorderIdentity = (identity: string) =>
  identity.startsWith(RECORDER_IDENTITY_PREFIX);

/**
 * Split LiveKit participant identities into humans and hidden external
 * observer sessions. Recording/RTMP egress joins with an `EGR_` identity
 * (issue #2499): it is not a human and not an observer, so it lands in
 * neither bucket — it still counts toward `numParticipants`, which keeps
 * `shouldReclaimJamRoom` able to reclaim egress-only rooms.
 */
export const splitJamParticipants = (identities: string[]) => {
  const humans: string[] = [];
  let observers = 0;
  for (const identity of identities) {
    if (isEgressIdentity(identity)) {
      observers += 1;
    } else if (!isRecorderIdentity(identity)) {
      humans.push(identity);
    }
  }
  return { humans, observers };
};

const listParticipantIdentities = async (jamId: string) => {
  const rs = await roomService();
  if (rs === undefined) {
    return [];
  }
  return (await rs.listParticipants(jamId)).map((p) => p.identity);
};

export const listParticipantIds = async (jamId: string) => {
  const rs = await roomService();
  if (rs === undefined) {
    return [];
  }
  return (await rs.listParticipants(jamId))
    .map((p) => p.identity)
    .filter(
      (identity) =>
        !isEgressIdentity(identity) && !isRecorderIdentity(identity),
    );
};

const getJamEgressToken = async (jamId: string) =>
  createSignedServiceToken({
    scopes: [
      {
        resource: { type: 'jams', id: jamId },
      },
    ],
    name: 'jam-egress',
    expirationTime: '1d',
    kind: 'jam-egress',
  }).then((token) => token.signedToken);

/**
 * Service JWT for the recorder's browser session: the observer page stores
 * the `?token=` param and re-tokens through the jam token endpoint, whose
 * `kind === 'jam-recorder-egress'` branch mints the dedicated `EGR_` LiveKit
 * identity (issue #2499) instead of the human `EG_` observer identity.
 */
const getRecorderEgressToken = async (jamId: string) =>
  createSignedServiceToken({
    scopes: [
      {
        resource: { type: 'jams', id: jamId },
      },
    ],
    name: 'jam-recorder-egress',
    expirationTime: '1d',
    kind: 'jam-recorder-egress',
  }).then((token) => token.signedToken);

const isLoopbackHost = (hostname: string) =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

const assertEgressCanReachRecordingHost = async (recordingUrl: string) => {
  const { jams } = await config();
  if (!jams.livekit.url) {
    throw unprocessableRequest({
      errorKey: 'jamsRecordingEgressUnreachable',
      parameters: { recordingHost: new URL(recordingUrl).hostname },
    });
  }
  const recordingHost = new URL(recordingUrl).hostname;
  const livekitHost = new URL(jams.livekit.url).hostname;
  if (isLoopbackHost(recordingHost) && !isLoopbackHost(livekitHost)) {
    throw unprocessableRequest({
      errorKey: 'jamsRecordingEgressUnreachable',
      parameters: { recordingHost },
    });
  }
};

/**
 * Relative path for the observer view (full jam UI). Serves human observer
 * links; recording/RTMP web egress loads the same page via its own token.
 */
export const getJamObserverPath = async (
  jamId: string,
  recurrenceId?: string,
) => {
  const jamEgressToken = await getJamEgressToken(jamId);
  const occurrence = recurrenceId
    ? `&occurrence=${encodeURIComponent(recurrenceId)}`
    : '';
  return `/events/${jamId}/jam?observer=true&token=${jamEgressToken}${occurrence}`;
};

export const getJamRecordingUrl = async (
  jamId: string,
  recurrenceId?: string,
) => `${await serverRootUrl()}${await getJamObserverPath(jamId, recurrenceId)}`;

const getEgressClient = async () => {
  const { url, apiKey, apiSecret } = (await config()).jams.livekit;
  return new EgressClient(url, apiKey, apiSecret);
};

export const stopEgress = async (egressId: string) => {
  const egressClient = await getEgressClient();
  try {
    await egressClient.stopEgress(egressId);
  } catch {
    // LiveKit egress can time out or already be stopped/failed; the user-facing
    // stop action should not fail because of that.
  }
};

export const startRecording = async (
  profile: ProfileWithMeta,
  jamPost: PostWithMeta,
  recurrenceId?: string,
): Promise<JamRecording> => {
  const jamId = jamPost.id;
  const roomName = jamRoomName(jamPost.id, recurrenceId);
  const recordingId = uuidv7();

  // A leftover `active` row may still be uploading after stop. Finalize it so
  // Complete can succeed, and stop its egress so this start is the only live
  // take.
  const staleRecording = await findActiveRecording(jamPost);
  if (staleRecording) {
    await cancelRecordingAutoStop(staleRecording.id);
    if (staleRecording.egressId) {
      void stopEgress(staleRecording.egressId);
    }
    await finalizeJamRecording(staleRecording.id);
  }

  let recording = (await allpeepDb().then(({ db }) =>
    connectRecording(db, profile, jamPost, {
      id: recordingId,
      status: 'requested',
    }),
  )) as JamRecording;
  // Prefer the persisted edge id in case insert paths ever diverge.
  const persistedRecordingId = recording.id;

  const egressClient = await getEgressClient();
  const outputFilename = `${persistedRecordingId}.mp4`;
  const recordingUrl = await getJamRecordingUrl(jamId, recurrenceId);
  await assertEgressCanReachRecordingHost(recordingUrl);

  const uploadSecret = await jamRecordingUploadSecret(persistedRecordingId);
  // Swap the observer-link token for the recorder-class service token: the
  // egress browser re-tokens through the jam token endpoint, which mints the
  // EGR_ LiveKit identity only for `jam-recorder-egress` tokens (issue #2499).
  const egressToken = await getRecorderEgressToken(jamId);
  const recordingUrlWithToken = recordingUrl.replace(
    /([?&])token=[^&]*/,
    `$1token=${egressToken}`,
  );
  const egressInfo = await egressClient.startWebEgress(
    recordingUrlWithToken,
    new EncodedFileOutput({
      output: {
        case: 's3',
        value: {
          endpoint: `${await serverRootUrl()}/s3`,
          bucket: 'allpeep-recordings',
          accessKey: persistedRecordingId,
          secret: uploadSecret,
          sessionToken: persistedRecordingId,
          forcePathStyle: true,
        },
      },
      filepath: outputFilename,
      fileType: EncodedFileType.MP4,
    }),
    {
      encodingOptions: EncodingOptionsPreset.H264_1080P_30,
    },
  );

  recording = (await updateJamRecording(persistedRecordingId, {
    egressId: egressInfo.egressId,
    status: 'active',
  })) as JamRecording;

  // Durable state the UI keys off: without a persisted recordStart event the
  // recording would read as "not recording" after a reload (issue #2345), so
  // this stays on the strict path — a genuine failure here still 500s.
  const jamEvent = await createJamEvent({
    id: uuidv7(),
    jamId,
    type: 'recordStart',
    profileId: profile.id,
    recurrenceId,
  });

  // The take is live from here: egress is running, the recording row is
  // active, and the recordStart event is persisted. The two trailing
  // steps are independent best-effort operations — a failure in one must
  // not turn a started recording into a 500 that makes the UI show
  // "Failed to start recording" (issue #2345), and it must not skip the
  // other. Each guards itself.
  try {
    await roomService().then(async (rs) =>
      rs?.sendData(
        roomName,
        encoder.encode(JSON.stringify(jamEvent)),
        DataPacket_Kind.LOSSY,
        {},
      ),
    );
  } catch (e) {
    log.warn(
      `Recording ${persistedRecordingId} started, but the participant ` +
        `notification failed: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  // BullMQ delayed job survives API/worker restarts (unlike setTimeout).
  // scheduleRecordingAutoStop swallows its own enqueue failures.
  await scheduleRecordingAutoStop(jamId, persistedRecordingId);

  return recording;
};

const assertLivekitConfigured = async () => {
  const { url, apiKey, apiSecret } = (await config()).jams.livekit;
  if (!url || !apiKey || !apiSecret) {
    throw unprocessableRequest({ errorKey: 'error.jamsUnavailable' });
  }
};

const assertJamRoomOpen = async (jamId: string) => {
  const rs = await roomService();
  if (rs === undefined) {
    throw unprocessableRequest({ errorKey: 'error.jamsUnavailable' });
  }
  const rooms = await rs.listRooms([jamId]);
  if (rooms.length !== 1) {
    throw unprocessableRequest({ errorKey: 'error.jamNotOpen' });
  }
};

const emitJamEvent = async (
  jamId: string,
  jamEvent: { id: string; jamId: string; type: string; profileId: string },
) => {
  await roomService().then(async (rs) =>
    rs?.sendData(
      jamId,
      encoder.encode(JSON.stringify(jamEvent)),
      DataPacket_Kind.LOSSY,
      {},
    ),
  );
};

export const startRtmpStream = async (
  profile: ProfileWithMeta,
  jamPost: PostWithMeta,
  rtmpUrl: string,
  destinationHost?: string,
): Promise<JamRecording> => {
  await assertLivekitConfigured();
  await assertJamRoomOpen(jamPost.id);

  await stopRtmpStream(jamPost);

  const jamId = jamPost.id;
  const recordingId = uuidv7();

  let recording = (await allpeepDb().then(({ db }) =>
    connectRecording(db, profile, jamPost, {
      id: recordingId,
      status: 'requested',
      kind: 'rtmp',
      destinationHost,
    }),
  )) as JamRecording;
  const persistedRecordingId = recording.id;

  const observerUrl = await getJamRecordingUrl(jamId);
  await assertEgressCanReachRecordingHost(observerUrl);

  const egressClient = await getEgressClient();
  // Same recorder-token swap as startRecording (issue #2499).
  const egressToken = await getRecorderEgressToken(jamId);
  const egressInfo = await egressClient.startWebEgress(
    observerUrl.replace(/([?&])token=[^&]*/, `$1token=${egressToken}`),
    rtmpStreamOutput(rtmpUrl),
    rtmpWebEgressOptions,
  );

  recording = (await updateJamRecording(persistedRecordingId, {
    egressId: egressInfo.egressId,
    status: 'active',
  })) as JamRecording;

  const jamEvent = await createJamEvent({
    id: uuidv7(),
    jamId,
    type: 'streamStart',
    profileId: profile.id,
  });
  await emitJamEvent(jamId, jamEvent);

  return recording;
};

export const stopRtmpStream = async (jamPost: PostWithMeta) => {
  const stream = await findActiveRtmpStream(jamPost);
  if (!stream) {
    return undefined;
  }

  if (stream.egressId) {
    void stopEgress(stream.egressId);
  }

  await updateJamRecording(stream.id, { status: 'completed' });

  const jamEvent = await createJamEvent({
    id: uuidv7(),
    jamId: jamPost.id,
    type: 'streamStop',
    profileId: stream.profile.id,
  });
  await emitJamEvent(jamPost.id, jamEvent);

  return { ...stream, status: 'completed' as const };
};

export const stopRecording = async (
  jamPost: PostWithMeta,
  recurrenceId?: string,
) => {
  const jamRecording = await findActiveRecording(jamPost);
  if (!jamRecording) {
    return undefined;
  }

  await cancelRecordingAutoStop(jamRecording.id);

  if (jamRecording.egressId) {
    // Don't block the API response on egress stop; LiveKit can take 15s+ and
    // may time out while the upload still completes in the background.
    void stopEgress(jamRecording.egressId);
  }

  // Emit `recordStop` immediately so the recording overlay clears, rather than
  // waiting for the egress upload to finish.
  const jamEvent = await createJamEvent({
    id: uuidv7(),
    jamId: jamPost.id,
    type: 'recordStop',
    profileId: jamRecording.profile.id,
    recurrenceId,
  });

  await roomService().then(async (rs) =>
    rs?.sendData(
      jamRoomName(jamPost.id, recurrenceId),
      encoder.encode(JSON.stringify(jamEvent)),
      DataPacket_Kind.LOSSY,
      {},
    ),
  );

  await finalizeJamRecording(jamRecording.id);
  return { ...jamRecording, status: 'finalizing' as const };
};

/**
 * Record the best-effort 'close' for a reclaimed (crashed) session so the
 * start…close duration is not left dangling.
 *
 * The room name does not carry the occurrence (`jamRoomName` collapses it), so
 * when the caller has no occurrence it is resolved from the jam's most recent
 * persisted 'start' — the start of the crashed session. `computeJamStats`
 * pairs a close with the start of the same occurrence, so a close written
 * without the occurrence would latch onto the wrong one (or none) for a
 * recurring series.
 */
export const writeReclaimClose = async (
  jam: PostWithMeta,
  recurrenceId?: string,
): Promise<void> => {
  const closeRecurrenceId =
    recurrenceId ?? (await listJamStarts(jam.id))[0]?.recurrenceId;
  await createJamEvent({
    id: uuidv7(),
    jamId: jam.id,
    type: 'close',
    profileId: 'system',
    recurrenceId: closeRecurrenceId,
  });
};

/**
 * Stops leftover egress, deletes an egress-only LiveKit room, and emits a
 * 'close' session event so an abandoned session (participants crashed before
 * closeJam ran) still gets a duration in analytics instead of hanging open.
 * Do not call this for a room with zero participants — that room is still
 * inside emptyTimeout or departureTimeout. Safe to call repeatedly; a session
 * with no matching 'start' simply records no duration.
 */
export const reclaimOrphanJamRoom = async (
  jam: PostWithMeta,
  roomName = jam.id,
  recurrenceId?: string,
) => {
  try {
    await stopRecording(jam);
  } catch (e) {
    log.warn(
      `Failed to stop recording while reclaiming jam ${jam.id}: ${(e as Error).message}`,
    );
  }
  try {
    await stopRtmpStream(jam);
  } catch (e) {
    log.warn(
      `Failed to stop RTMP stream while reclaiming jam ${jam.id}: ${(e as Error).message}`,
    );
  }
  try {
    const rs = await roomService();
    await rs?.deleteRoom(roomName);
  } catch (e) {
    log.warn(
      `Failed to delete orphan jam room ${roomName}: ${(e as Error).message}`,
    );
  }
  // Best-effort: a crashed session still records a close so the start…close
  // duration is not left dangling. Never fail the reclaim on this.
  try {
    await writeReclaimClose(jam, recurrenceId);
  } catch (e) {
    log.warn(
      `Failed to record close for reclaimed jam ${jam.id}: ${(e as Error).message}`,
    );
  }
};

export const finishRecording = async (jamRecording: JamRecordingWithMeta) => {
  const jamEvent = await createJamEvent({
    id: uuidv7(),
    jamId: jamRecording.post.id,
    type: 'recordStop',
    profileId: jamRecording.profile.id,
  });

  await roomService().then(async (rs) =>
    rs?.sendData(
      jamRoomName(jamRecording.post.id),
      encoder.encode(JSON.stringify(jamEvent)),
      DataPacket_Kind.LOSSY,
      {},
    ),
  );
};

export const jamState = async (
  jam: PostWithMeta,
  hideParticipants?: boolean,
  recurrenceId?: string,
): Promise<JamState> => {
  const inactive: JamState = { participants: [], active: false, observers: 0 };
  const rs = await roomService();
  const roomName = jamRoomName(jam.id, recurrenceId);
  if (rs === undefined) {
    return inactive;
  }
  try {
    const room = await rs
      .listRooms([roomName])
      .then((rooms) => rooms.find((r) => r.name === roomName));
    if (!room) {
      return inactive;
    }
    // No one has joined yet, or the last person just left. Leave the room
    // for LiveKit's empty/departure timeout so a host on "Connecting" is
    // not kicked back to the lobby.
    if (!room.numParticipants) {
      return inactive;
    }
    const identities = await listParticipantIdentities(roomName);
    const { humans, observers } = splitJamParticipants(identities);
    if (shouldReclaimJamRoom(room.numParticipants, humans.length)) {
      void reclaimOrphanJamRoom(jam, roomName, recurrenceId);
      return inactive;
    }
    return {
      participants: hideParticipants ? [] : humans,
      active: true,
      observers,
    };
  } catch (e) {
    log.warn(
      `Failed to read jam state for ${roomName}: ${(e as Error).message}`,
    );
    return inactive;
  }
};
