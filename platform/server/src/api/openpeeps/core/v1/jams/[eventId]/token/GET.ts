import { parseOccurrenceQuery } from '@openpeepshq/common/lib';
import { endpoint, z } from '#lib/endpoint';
import { config } from '@openpeepshq/core/config';
import { notFound, forbidden, rethrowIfOpenpeepsError } from '#lib/errors';
import { canModerateJam, jamFromEvent } from '@openpeepshq/common/lib';
import {
  createJamToken,
  findJamEvent,
  createJamEgressToken,
  isAdmittedToJam,
} from '@openpeepshq/core/jams';
import {
  ensurePostCapabilities,
  ensureProfileOrGuest,
  serviceScopeMatches,
} from '#lib/auth';
import { jamTokenResponseSchema } from '@openpeepshq/common/types';

export const Param = z.object({
  eventId: z.string(),
});

export const Query = z.object({
  occurrence: z.string().optional(),
  /** Automatic re-join; never opens a room that has since been closed. */
  reconnect: z.enum(['true', 'false']).optional(),
});

export const Output = jamTokenResponseSchema;

export const Error = {
  404: notFound(),
  403: forbidden(),
};

export const apiEndpoint = endpoint({ Param, Query, Output, Error }).handle(
  async (param, event) => {
    const { jams } = await config();
    const recurrenceId = parseOccurrenceQuery(param.occurrence);

    const jamEvent = await findJamEvent(param.eventId);
    if (!jamEvent) {
      throw notFound(`Post with id ${param.eventId}`);
    }

    // Machine egress sessions authenticate with a service token whose signed
    // `kind` claim selects the identity class, so a human cannot upgrade to a
    // recorder identity by editing URL parameters (issue #2499). Recorder
    // egress (`jam-recorder-egress`, minted by startRecording/startRtmpStream)
    // gets the dedicated RECORDER_IDENTITY_PREFIX identity that
    // splitJamParticipants never counts as an external observer; observer
    // links keep the human EGRESS_IDENTITY_PREFIX identity — including
    // kind-less service tokens minted before the claim existed. Any other
    // service-token kind falls through to the profile path, which rejects it
    // (no profile identity), as on main.
    const kind = event.context.authorization?.kind;
    const serviceMatch = serviceScopeMatches({
      authorization: event.context.authorization,
      scopeLevel: undefined,
      resource: { type: 'jams', id: param.eventId },
    });
    if (serviceMatch && kind === 'jam-recorder-egress') {
      return {
        success: true,
        token: await createJamEgressToken(jamEvent, recurrenceId, {
          recorder: true,
        }).catch(rethrowIfOpenpeepsError),
        livekitUrl: jams.livekit.url,
      };
    }
    if (serviceMatch && (kind === undefined || kind === 'jam-egress')) {
      return {
        success: true,
        token: await createJamEgressToken(jamEvent, recurrenceId, {
          recorder: false,
        }).catch(rethrowIfOpenpeepsError),
        livekitUrl: jams.livekit.url,
      };
    }

    await ensurePostCapabilities(event, jamEvent, ['core-posts-read']);

    const jam = jamFromEvent(jamEvent);

    if (!jam) {
      throw notFound(`Jam with id ${param.eventId}`);
    }

    const currentProfile = await ensureProfileOrGuest(event, 'read', {
      type: 'jams',
      id: jamEvent.id,
    });

    if (jam.waitingRoom && !canModerateJam(currentProfile, jamEvent)) {
      // Previously admitted guests may re-token after mobile idle / reconnect
      // without going through the waiting room again.
      const admitted = await isAdmittedToJam(
        jamEvent,
        currentProfile.id,
        recurrenceId,
      );
      if (!admitted) {
        throw forbidden();
      }
    }

    const token = await createJamToken(jamEvent, currentProfile, {
      recurrenceId,
      reconnect: param.reconnect === 'true',
    }).catch(rethrowIfOpenpeepsError);

    return { success: true, token, livekitUrl: jams.livekit.url };
  },
);
