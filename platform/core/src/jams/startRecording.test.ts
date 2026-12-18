import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  let egressShouldFail: { error: Error | undefined } = { error: undefined };
  let roomSendDataFails = false;
  return {
    egress: egressShouldFail,
    set roomSendDataFails(fail: boolean) {
      roomSendDataFails = fail;
    },
    get roomSendDataFails() {
      return roomSendDataFails;
    },
    allpeepDb: vi.fn(),
    findActiveRecording: vi.fn().mockResolvedValue(undefined),
    cancelRecordingAutoStop: vi.fn().mockResolvedValue(undefined),
    scheduleRecordingAutoStop: vi.fn().mockResolvedValue(undefined),
    updateJamRecording: vi.fn(),
    createJamEvent: vi.fn().mockResolvedValue({}),
    roomService: vi.fn().mockResolvedValue(undefined),
    connectRecording: vi.fn(),
    startWebEgress: vi.fn(async () => ({ egressId: 'egress-1' })),
  };
});

vi.mock('livekit-server-sdk', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  EgressClient: class {
    async startWebEgress(url: string, output: unknown, options: unknown) {
      if (h.egress.error) {
        throw h.egress.error;
      }
      return h.startWebEgress(url, output, options);
    }
  },
  // Stub so startRecording's participant notification resolves without
  // constructing a real RoomServiceClient (which would reject the sendData
  // on the mock config) and so the auto-stop scheduling step is actually
  // reached by the test that targets it.
  RoomServiceClient: class {
    async sendData() {
      if (h.roomSendDataFails) {
        throw new Error('room closed');
      }
      return undefined;
    }
    async listRooms() {
      // The jam room is open for the RTMP gate (assertJamRoomOpen).
      return [{ name: 'room' }];
    }
  },
}));
vi.mock('../db', async (importOriginal) => ({
  ...(await importOriginal()),
  allpeepDb: h.allpeepDb,
}));
vi.mock('../config', () => ({
  config: vi.fn().mockResolvedValue({
    jams: {
      livekit: {
        url: 'https://livekit.test',
        apiKey: 'key',
        apiSecret: 'secret',
      },
    },
    secrets: { jwt: 'recorder-e2e-secret' },
  }),
}));
vi.mock('../server', () => ({
  serverRootUrl: vi.fn().mockResolvedValue('https://app.test'),
}));
vi.mock('../accessTokens/mutations', () => ({
  createAccessToken: (_p: unknown, data: unknown, id: string) =>
    Promise.resolve({ id, ...(data as object) }),
  revokeAccessToken: vi.fn(),
}));
vi.mock('./finders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./finders')>()),
  findActiveRecording: h.findActiveRecording,
  findActiveRtmpStream: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('./mutations', () => ({
  createJamEvent: h.createJamEvent,
  updateJamRecording: h.updateJamRecording,
}));
vi.mock('./jobs', () => ({
  cancelRecordingAutoStop: h.cancelRecordingAutoStop,
  scheduleRecordingAutoStop: h.scheduleRecordingAutoStop,
}));
vi.mock('./recording', () => ({
  finalizeJamRecording: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('./recordingUploadAuth', () => ({
  jamRecordingUploadSecret: vi.fn().mockResolvedValue('upload-secret'),
}));
vi.mock('./rtmp', () => ({
  rtmpStreamOutput: vi.fn(),
  rtmpWebEgressOptions: {},
}));
vi.mock('./helpers', () => ({
  connectRecording: h.connectRecording,
}));

import { decodeJwt } from 'jose';
import { startRecording, startRtmpStream } from './livekit';
import type { JamRecording } from '@openpeepshq/common/types';

const profile = { id: '01970000-0000-7000-8000-000000000001' } as never;
const jamPost = { id: '01970000-0000-7000-8000-000000000002' } as never;
const ACTIVE_ID = '01970000-0000-7000-8000-000000000003';

let active: JamRecording;

describe('startRecording', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // clearAllMocks wipes the hoisted default impl of the startWebEgress
    // spy; restore it so the non-URL tests keep behaving as before.
    h.startWebEgress.mockImplementation(async () => ({
      egressId: 'egress-1',
    }));
    h.egress.error = undefined;
    h.allpeepDb.mockResolvedValue({ db: {} });
    h.connectRecording.mockResolvedValue({
      id: ACTIVE_ID,
      status: 'requested',
    });
    active = {
      id: ACTIVE_ID,
      status: 'active',
      egressId: 'egress-1',
      createdAt: '2026-11-27T12:00:00.000Z',
      updatedAt: '2026-11-27T12:00:00.000Z',
    } as JamRecording;
    h.updateJamRecording.mockResolvedValue(active);
  });

  // Regression pin for the exact bug of issue #2499: the egress browser must
  // load the observer page with a jam-recorder-egress service token (the URL
  // the observer link carried is rewritten), so a helper swap back to the
  // human-observer token would fail these tests while the mocked-'svc' runs
  // stayed green.
  it('serves the egress browser a recorder-class token in the URL', async () => {
    await startRecording(profile, jamPost);

    expect(h.startWebEgress).toHaveBeenCalledTimes(1);
    const url = h.startWebEgress.mock.calls[0][0] as string;
    const token = new URL(url).searchParams.get('token') ?? '';
    const payload = decodeJwt(token) as {
      kind?: string;
      identities?: { service?: string };
    };
    expect(payload.kind).toBe('jam-recorder-egress');
    expect(payload.identities?.service).toBeTypeOf('string');
  });

  // The RTMP path builds its egress URL through the same helpers, so a
  // regression would only live in one leg if only one were pinned.
  it('serves the RTMP egress browser a recorder-class token in the URL', async () => {
    await startRtmpStream(profile, jamPost, 'rtmp://rtmp.test/live key');

    expect(h.startWebEgress).toHaveBeenCalledTimes(1);
    const url = h.startWebEgress.mock.calls[0][0] as string;
    const token = new URL(url).searchParams.get('token') ?? '';
    const payload = decodeJwt(token) as { kind?: string };
    expect(payload.kind).toBe('jam-recorder-egress');
  });

  // S2: the token rewrite must survive the occurrence tail — the URL keeps
  // `token=` first and only the occurrence param is appended after it, but a
  // regex swap gone greedy (or a re-encoded URL) would drop or duplicate it.
  it('keeps the occurrence tail when rewriting the egress token', async () => {
    await startRecording(profile, jamPost, 'rec-1');

    const url = h.startWebEgress.mock.calls[0][0] as string;
    const params = new URL(url).searchParams;
    const token = params.get('token') ?? '';
    const payload = decodeJwt(token) as { kind?: string };
    expect(payload.kind).toBe('jam-recorder-egress');
    expect(params.get('occurrence')).toBe('rec-1');
    expect(params.get('observer')).toBe('true');
    expect([...params.keys()].filter((k) => k === 'token')).toHaveLength(1);
  });

  it('throws when the recordStart event cannot be persisted, since the UI keys off it', async () => {
    h.createJamEvent.mockRejectedValueOnce(new Error('db unavailable'));

    await expect(startRecording(profile, jamPost)).rejects.toThrow(
      'db unavailable',
    );
    // The take is live on LiveKit, but no client can derive the recording
    // state without the persisted event, so the request must not succeed.
    expect(h.updateJamRecording).toHaveBeenCalledWith(
      ACTIVE_ID,
      expect.objectContaining({ status: 'active' }),
    );
    expect(h.scheduleRecordingAutoStop).not.toHaveBeenCalled();
  });

  it('still starts the take when the participant notification fails', async () => {
    // The RoomServiceClient is stubbed in the livekit-server-sdk mock; flag
    // its sendData to reject to exercise the notification-failure path.
    h.roomSendDataFails = true;
    try {
      const result = await startRecording(profile, jamPost);

      expect(result).toBe(active);
      // The trailing steps are independent best-effort: a dropped
      // notification must not skip the max-duration auto-stop.
      expect(h.scheduleRecordingAutoStop).toHaveBeenCalledTimes(1);
    } finally {
      h.roomSendDataFails = false;
    }
  });

  it('schedules the max-duration auto-stop after the take is live', async () => {
    const result = await startRecording(profile, jamPost);

    expect(result).toBe(active);
    expect(h.updateJamRecording).toHaveBeenCalledWith(
      ACTIVE_ID,
      expect.objectContaining({ egressId: 'egress-1', status: 'active' }),
    );
    // The notification resolved (stubbed RoomServiceClient, flag off), so the
    // auto-stop scheduling step is reached independently of the notification
    // — this is not the notification-failure path the previous test covers.
    // startRecording awaits scheduleRecordingAutoStop unguarded; the
    // enqueue-failure case is handled by scheduleRecordingAutoStop itself.
    expect(h.roomSendDataFails).toBe(false);
    expect(h.scheduleRecordingAutoStop).toHaveBeenCalledTimes(1);
  });

  it('throws when egress never starts, so a genuine failure still 500s', async () => {
    h.egress.error = new Error('LiveKit egress down');

    await expect(startRecording(profile, jamPost)).rejects.toThrow(
      'LiveKit egress down',
    );
    // Nothing after egress start may run — the take never went live.
    expect(h.updateJamRecording).not.toHaveBeenCalled();
    expect(h.scheduleRecordingAutoStop).not.toHaveBeenCalled();
  });
});
