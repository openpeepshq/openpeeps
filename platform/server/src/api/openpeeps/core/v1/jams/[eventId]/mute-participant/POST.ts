import { parseOccurrenceQuery } from '@openpeepshq/common/lib';
import { endpoint, z } from '#lib/endpoint';
import { forbidden, notFound } from '#lib/errors';
import {
  muteParticipantRequestSchema,
  successFailureResponseSchema,
} from '@openpeepshq/common/types';
import { ensureJamModeration, ensureLocalProfile } from '#lib/auth';
import type { RequestEvent } from '@riddl/core';
import { findJamEvent, muteParticipant } from '@openpeepshq/core/jams';

export const Input = muteParticipantRequestSchema;
export const Output = successFailureResponseSchema;
export const Param = z.object({
  eventId: z.string(),
});

export const Query = z.object({
  occurrence: z.string().optional(),
});

export const Error = {
  404: notFound(),
  403: forbidden(),
};

export const apiEndpoint = endpoint({
  Input,
  Output,
  Error,
  Param,
  Query,
}).handle(async (input, event: RequestEvent) => {
  await ensureLocalProfile(event);
  const jamEvent = await findJamEvent(input.eventId);

  if (!jamEvent) {
    throw notFound(`Jam with id ${input.eventId}`);
  }

  // Moderation gate this block encodes (pinned by
  // mute-participant-POST.test.ts): only the host or a
  // `core-posts-jam-moderate` holder may mute. Keeping the same rule as
  // remove-participant/POST.ts in lockstep: weakening it — e.g. letting any
  // local member mute anyone — is a regression the 403 test there catches.
  await ensureJamModeration(event, jamEvent);

  return await muteParticipant(
    input.eventId,
    muteParticipantRequestSchema.parse({ ...input, jamId: input.eventId }),
    parseOccurrenceQuery(input.occurrence),
  );
});
