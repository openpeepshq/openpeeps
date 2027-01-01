import type { FetchClient } from '@openpeepshq/fetch-client';
import type {
  ChronologicalInfiniteQueryParams,
  JamEvent,
  JamState,
  JamTokenResponse,
  JamWaitingRoomJoinEvent,
  PublicPost,
  MuteParticipantRequest,
  PublicProfile,
  RemoveParticipantRequest,
  SuccessResponse,
  SuccessFailureResponse,
  JamSpotlightRequest,
  JamRecording,
  JamObserverResponseData,
  JamRtmpStreamRequest,
  JamRtmpStreamResponse,
} from '@openpeepshq/common';
import { allpeepNoPayloadEndpoint, allpeepPayloadEndpoint } from './helpers';
import { noPayloadEventSource } from '@openpeepshq/fetch-client';

type OccurrenceQuery = { occurrence?: string };

export const jams = (
  rawClient: FetchClient,
  eventSource: ReturnType<typeof noPayloadEventSource>,
) => {
  return {
    list: allpeepNoPayloadEndpoint<PublicPost[], undefined, { live?: 'true' }>(
      rawClient,
      '/jams',
    ),
    state: allpeepNoPayloadEndpoint<JamState, { id: string }, OccurrenceQuery>(
      rawClient,
      '/jams/:id/state',
    ),
    close: allpeepNoPayloadEndpoint<
      SuccessResponse,
      { id: string },
      OccurrenceQuery
    >(rawClient, '/jams/:id/close', 'put'),
    token: allpeepNoPayloadEndpoint<
      JamTokenResponse,
      { id: string },
      OccurrenceQuery & { reconnect?: 'true' }
    >(rawClient, '/jams/:id/token'),
    // `SuccessFailureResponse`, not `SuccessResponse`: the endpoint answers
    // 200 with `{ success: false }` when LiveKit is not configured or the
    // track was not muted, so the success bit is data, not a status.
    muteParticipant: allpeepPayloadEndpoint<
      SuccessFailureResponse,
      MuteParticipantRequest,
      { id: string },
      OccurrenceQuery
    >(rawClient, '/jams/:id/mute-participant'),
    removeParticipant: allpeepPayloadEndpoint<
      SuccessResponse,
      RemoveParticipantRequest,
      { id: string },
      OccurrenceQuery
    >(rawClient, '/jams/:id/remove-participant'),
    spotlight: allpeepPayloadEndpoint<
      SuccessFailureResponse,
      JamSpotlightRequest,
      { id: string },
      OccurrenceQuery
    >(rawClient, '/jams/:id/spotlight'),
    liftBan: allpeepNoPayloadEndpoint<
      SuccessResponse,
      { id: string; profileId: string }
    >(rawClient, '/jams/:id/bans/:profileId', 'delete'),
    waitingRoom: {
      listen: eventSource<
        Record<string, PublicProfile>,
        { id: string },
        OccurrenceQuery
      >('/jams/:id/waiting-room'),
      join: eventSource<
        JamWaitingRoomJoinEvent,
        { id: string },
        OccurrenceQuery
      >('/jams/:id/waiting-room', 'post'),
      admit: allpeepNoPayloadEndpoint<
        SuccessResponse,
        { id: string; profileId: string },
        OccurrenceQuery
      >(rawClient, '/jams/:id/waiting-room/:profileId/admit', 'post'),
      reject: allpeepNoPayloadEndpoint<
        SuccessResponse,
        { id: string; profileId: string },
        OccurrenceQuery
      >(rawClient, '/jams/:id/waiting-room/:profileId/reject', 'post'),
    },
    events: {
      list: allpeepNoPayloadEndpoint<
        JamEvent[],
        { id: string },
        ChronologicalInfiniteQueryParams
      >(rawClient, '/jams/:id/events'),
      create: allpeepPayloadEndpoint<JamEvent, JamEvent, { id: string }>(
        rawClient,
        '/jams/:id/events',
      ),
      remove: allpeepNoPayloadEndpoint<
        SuccessResponse,
        { id: string; eventJamEventId: string },
        undefined
      >(rawClient, '/jams/:id/events/:eventJamEventId', 'delete'),
      attendance: allpeepNoPayloadEndpoint<JamEvent[], { id: string }>(
        rawClient,
        '/jams/:id/events/attendance',
      ),
      exportAttendance: async ({ id }: { id: string }) => {
        const response = await rawClient.get(
          `/jams/${id}/events/attendance/export`,
        );

        if (!response.ok) {
          throw { ...(await response.json()), status: response.status };
        }

        return response.text();
      },
    },
    recordings: {
      start: allpeepNoPayloadEndpoint<
        JamRecording,
        { id: string },
        OccurrenceQuery
      >(rawClient, '/jams/:id/recordings', 'post'),
      stop: allpeepNoPayloadEndpoint<
        JamRecording,
        { id: string },
        OccurrenceQuery
      >(rawClient, '/jams/:id/recordings/stop', 'put'),
      observerLink: allpeepNoPayloadEndpoint<
        JamObserverResponseData,
        { id: string },
        OccurrenceQuery
      >(rawClient, '/jams/:id/recordings/observer-link', 'get'),
    },
    streams: {
      get: allpeepNoPayloadEndpoint<JamRtmpStreamResponse, { id: string }>(
        rawClient,
        '/jams/:id/streams',
      ),
      start: allpeepPayloadEndpoint<
        JamRtmpStreamResponse,
        JamRtmpStreamRequest,
        { id: string }
      >(rawClient, '/jams/:id/streams', 'post'),
      stop: allpeepNoPayloadEndpoint<JamRtmpStreamResponse, { id: string }>(
        rawClient,
        '/jams/:id/streams/stop',
        'put',
      ),
    },
  };
};
