import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/auth', () => ({
  ensureLocalProfile: vi.fn(async () => ({ id: 'host-1' })),
  ensureJamModeration: vi.fn(async () => undefined),
}));

const { findJamEvent, muteParticipant } = vi.hoisted(() => ({
  findJamEvent: vi.fn(),
  muteParticipant: vi.fn(async () => ({ success: true })),
}));

vi.mock('@openpeepshq/core/jams', () => ({ findJamEvent, muteParticipant }));

import { ensureJamModeration } from '#lib/auth';
import { forbidden } from '#lib/errors';
import {
  apiEndpoint,
  Input,
  Output,
} from '../../api/openpeeps/core/v1/jams/[eventId]/mute-participant/POST';

const jamEvent = { id: 'jam-1' };
const body = {
  identity: '01970000-0000-7000-8000-000000000004',
  trackSid: 'TR_mic',
};

// Called without schema validation, as in remove-participant-POST.test.ts.
const call = () =>
  (apiEndpoint.handle as (args: Record<string, unknown>) => Promise<unknown>)({
    body,
    query: {},
    param: { eventId: 'jam-1' },
    event: {},
  });

describe('mute-participant endpoint (#2518)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findJamEvent.mockResolvedValue(jamEvent);
  });

  it('403s for a caller who may not moderate the jam', async () => {
    vi.mocked(ensureJamModeration).mockRejectedValueOnce(forbidden());
    await expect(call()).rejects.toMatchObject({ status: 403 });
    expect(muteParticipant).not.toHaveBeenCalled();
  });

  it('404s for an unknown jam', async () => {
    findJamEvent.mockResolvedValue(undefined);
    await expect(call()).rejects.toMatchObject({ status: 404 });
    expect(muteParticipant).not.toHaveBeenCalled();
  });

  it('mutes the track for a moderator', async () => {
    await expect(call()).resolves.toEqual({ success: true });
    expect(ensureJamModeration).toHaveBeenCalledWith(
      expect.anything(),
      jamEvent,
    );
    expect(muteParticipant).toHaveBeenCalledWith('jam-1', body, undefined);
  });

  // Current behavior, not the goal: the client shows this answer as a
  // successful mute. #2568 changes that.
  it('returns a failed mute as a normal answer', async () => {
    muteParticipant.mockResolvedValueOnce({ success: false });
    await expect(call()).resolves.toEqual({ success: false });
  });

  it('pins the request and response schemas against drift', () => {
    expect(Input.parse(body)).toEqual(body);
    expect(() => Input.parse({ ...body, identity: 'not-a-uuid' })).toThrow();
    expect(() => Input.parse({ identity: body.identity })).toThrow();
    expect(() => Output.parse({ success: true })).not.toThrow();
    expect(() => Output.parse({ ok: true })).toThrow();
  });
});
