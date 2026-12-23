import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { JobsOptions } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateJobOptions } from '../testUtils/validateJobOptions';

const { addMock, getJobStateMock } = vi.hoisted(() => ({
  addMock: vi.fn(async (_name: string, _data: unknown, opts: JobsOptions) =>
    validateJobOptions(opts),
  ),
  getJobStateMock: vi.fn(async () => 'unknown'),
}));

// Local storage below `prefix` so parseLocalStorageUrl recognises the URLs.
process.env.MEDIA_STORAGE_PARAMS_PATH = join(tmpdir(), 'reconcile-media');
process.env.MEDIA_STORAGE_PARAMS_PREFIX = '/storage';
process.env.NETWORK_PORT = '5173';

vi.mock('./streamingJobs', () => ({
  mediaStreamingQueue: () => ({
    add: addMock,
    getJobState: getJobStateMock,
    remove: async () => undefined,
  }),
}));

vi.mock('../config', () => ({
  config: vi.fn(async () => ({
    server: { host: 'localhost:5173' },
    media: {
      storage: {
        driver: 'openpeeps',
        params: {
          host: undefined,
          prefix: '/storage',
          path: process.env.MEDIA_STORAGE_PARAMS_PATH,
        },
      },
    },
  })),
}));

vi.mock('../db', () => ({
  allpeepDb: vi.fn(async () => {
    throw new Error('db not mocked in this test');
  }),
}));

vi.mock('../server', () => ({
  serverRootUrl: vi.fn(async () => 'http://localhost:5173'),
}));

vi.mock('../jams/finders', () => ({
  findRecentCompletedJamRecordings: vi.fn(async () => recordings),
}));

import {
  ensureStreamingJob,
  reconcileJamRecordingStreams,
} from './streamingPrewarm';
import { getStreamDir, parseLocalStorageUrl } from './streaming';

const mediaRoot = process.env.MEDIA_STORAGE_PARAMS_PATH!;
const serverOrigin = 'http://localhost:5173';

const attachmentUrl = (storageId: string) =>
  `${serverOrigin}/storage/allpeep/${storageId}/source.mp4`;

let storageIdSeq = 0;
const newStorageId = () => `rec${String(++storageIdSeq).padStart(4, '0')}`;

const giveSourceFile = async (storageId: string) => {
  const dir = join(mediaRoot, 'allpeep');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(join(dir, storageId), 'fake video bytes');
};

const writeStreamDir = async (storageId: string) => {
  const streamDir = await getStreamDir(storageId);
  await fs.mkdir(streamDir, { recursive: true });
  return streamDir;
};

const recording = (storageId: string) => ({
  id: `jam-${storageId}`,
  attachment: {
    type: 'video',
    url: attachmentUrl(storageId),
    previewUrl: null,
    textUrl: null,
    filename: `${storageId}.mp4`,
    meta: {},
  },
});

let recordings: unknown[] = [];

beforeEach(async () => {
  vi.clearAllMocks();
  await fs.rm(mediaRoot, { recursive: true, force: true });
  recordings = [];
});

const local = (storageId: string) =>
  parseLocalStorageUrl(attachmentUrl(storageId));

describe('reconcileJamRecordingStreams', () => {
  it('enqueues a transcode for a completed recording whose stream was never created', async () => {
    const storageId = newStorageId();
    await giveSourceFile(storageId);
    expect(await local(storageId)).toBe(storageId);
    recordings = [recording(storageId)];

    await reconcileJamRecordingStreams();

    expect(addMock).toHaveBeenCalledTimes(1);
    expect(addMock.mock.calls[0][1]).toEqual({ storageId });
    expect(await getStreamDir(storageId)).toBeDefined();
  });

  it('re-queues a stale processing stream', async () => {
    const storageId = newStorageId();
    await giveSourceFile(storageId);
    await writeStreamDir(storageId);
    recordings = [recording(storageId)];

    await reconcileJamRecordingStreams();

    expect(addMock).toHaveBeenCalledTimes(1);
  });

  it('leaves ready and error streams untouched', async () => {
    const storageId = newStorageId();
    await giveSourceFile(storageId);
    const streamDir = await writeStreamDir(storageId);
    await fs.writeFile(join(streamDir, 'hls.m3u8'), '#EXTM3U\n');
    const errorId = newStorageId();
    const errorStreamDir = await writeStreamDir(errorId);
    await fs.writeFile(join(errorStreamDir, 'errors.log'), 'boom');
    recordings = [recording(storageId), recording(errorId)];

    await reconcileJamRecordingStreams();

    expect(addMock).not.toHaveBeenCalled();
  });

  it('skips recordings whose source file was garbage-collected', async () => {
    const storageId = newStorageId();
    recordings = [recording(storageId)];

    await reconcileJamRecordingStreams();

    expect(addMock).not.toHaveBeenCalled();
    expect(await getStreamStatusQuiet(storageId)).toBeNull();
  });

  it('skips non-video, non-local and missing attachments', async () => {
    const imageRecording = {
      id: 'jam-image',
      attachment: {
        type: 'image',
        url: `${serverOrigin}/storage/allpeep/pic1/source.png`,
        previewUrl: null,
        textUrl: null,
        filename: 'pic1.png',
        meta: {},
      },
    };
    const federatedRecording = {
      id: 'jam-federated',
      attachment: {
        type: 'video',
        url: 'https://remote.example/storage/allpeep/vid1/source.mp4',
        previewUrl: null,
        textUrl: null,
        filename: 'vid1.mp4',
        meta: {},
      },
    };
    recordings = [
      imageRecording,
      federatedRecording,
      { id: 'jam-noattachment' },
      { id: 'jam-nourl', attachment: { type: 'video' } },
    ];

    await reconcileJamRecordingStreams();

    expect(addMock).not.toHaveBeenCalled();
  });

  it('keeps reconciling siblings when one recording throws', async () => {
    const failingId = newStorageId();
    const goodId = newStorageId();
    await giveSourceFile(failingId);
    await writeStreamDir(failingId);
    await giveSourceFile(goodId);
    getJobStateMock.mockRejectedValueOnce(new Error('redis down'));
    recordings = [recording(failingId), recording(goodId)];

    await reconcileJamRecordingStreams();

    expect(addMock).toHaveBeenCalledTimes(1);
    expect(addMock.mock.calls[0][1]).toEqual({ storageId: goodId });
  });

  it('survives a scan failure without throwing', async () => {
    const { findRecentCompletedJamRecordings } = await import(
      '../jams/finders'
    );
    (
      findRecentCompletedJamRecordings as ReturnType<typeof vi.fn>
    ).mockRejectedValueOnce(new Error('db down'));

    await expect(reconcileJamRecordingStreams()).resolves.toBeUndefined();
    expect(addMock).not.toHaveBeenCalled();
  });

  it('parses local storage ids the way the live handler does', async () => {
    expect(await local('abc123')).toBe('abc123');
    expect(
      await parseLocalStorageUrl('https://remote.example/storage/allpeep/x/f'),
    ).toBeNull();
    expect(await parseLocalStorageUrl('not a url')).toBeNull();
  });
});

describe('ensureStreamingJob', () => {
  it('creates and enqueues a missing stream', async () => {
    const storageId = newStorageId();

    const result = await ensureStreamingJob(storageId);

    expect(result.status).toBe('processing');
    expect(addMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['unknown', 1],
    ['failed', 1],
    ['waiting', 0],
    ['active', 0],
  ])(
    'with a processing stream whose job is %s, enqueues %i job(s)',
    async (state, enqueued) => {
      const storageId = newStorageId();
      await writeStreamDir(storageId);
      getJobStateMock.mockResolvedValueOnce(state);

      const result = await ensureStreamingJob(storageId);

      expect(result.status).toBe('processing');
      expect(addMock).toHaveBeenCalledTimes(enqueued);
    },
  );
});

const getStreamStatusQuiet = async (storageId: string) => {
  const { getStreamStatus } = await import('./streaming');
  return getStreamStatus(storageId);
};
