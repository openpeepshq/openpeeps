import { endpoint, z } from '#lib/endpoint';
import { forbidden, notFound } from '#lib/errors';
import { jamEventSchema } from '@openpeepshq/common/types';
import { ensureLocalProfile } from '#lib/auth';
import type { RequestEvent } from '@riddl/core';
import {
  findJamEvent,
  listAttendance,
  listParticipantIds,
} from '@openpeepshq/core/jams';
import { jamFromEvent } from '@openpeepshq/common/lib';

export const Output = jamEventSchema.array();
export const Param = z.object({
  eventId: z.string(),
});

export const Error = {
  403: forbidden(),
  404: notFound(),
};

export const apiEndpoint = endpoint({ Param, Output, Error }).handle(
  async (input, event: RequestEvent) => {
    const profile = await ensureLocalProfile(event);

    const jamEvent = await findJamEvent(input.eventId);

    if (!jamEvent) {
      throw notFound('Jam');
    }

    const jam = jamFromEvent(jamEvent);

    const jamParticipantIds = await listParticipantIds(input.eventId);

    const isJamModerator = jam?.moderators?.find(
      (moderatorId) => moderatorId === profile?.id,
    );
    const isJamSpeaker = jam?.speakers?.find(
      (speakerId) => speakerId === profile?.id,
    );
    const isJamParticipant = jamParticipantIds.includes(profile?.id);

    if (!isJamModerator && !isJamSpeaker && !isJamParticipant) {
      throw forbidden('You are not a participant in this jam', {
        errorKey: 'error.jamParticipantRequired',
      });
    }

    return listAttendance(input.eventId);
  },
);
