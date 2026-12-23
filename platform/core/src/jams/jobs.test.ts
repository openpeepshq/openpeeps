import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const queue = {
    remove: vi.fn().mockResolvedValue(undefined),
    add: vi.fn().mockResolvedValue(undefined),
  };
  return {
    queue,
    queueAndWorker: vi.fn(
      () => [vi.fn(() => h.queue), vi.fn()] as const,
    ) as unknown as typeof import('../jobs').queueAndWorker,
  };
});

vi.mock('../jobs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../jobs')>()),
  queueAndWorker: (...args: unknown[]) => h.queueAndWorker(...args),
}));
// findPost / findActiveRecording are only used inside the worker processor
// (never by scheduleRecordingAutoStop). Mock them so loading ./jobs does not
// pull the whole posts barrel into the test.
vi.mock('../posts', () => ({
  findPost: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('./finders', () => ({
  findActiveRecording: vi.fn().mockResolvedValue(undefined),
}));

import { validateJobOptions } from '../testUtils/validateJobOptions';
import { scheduleRecordingAutoStop } from './jobs';

const JAM_ID = '01970000-0000-7000-8000-000000000001';
const RECORDING_ID = '01970000-0000-7000-8000-000000000002';

describe('scheduleRecordingAutoStop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.queue.remove.mockResolvedValue(undefined);
    h.queue.add.mockResolvedValue(undefined);
  });

  it('enqueues the delayed stop job on success', async () => {
    await scheduleRecordingAutoStop(JAM_ID, RECORDING_ID, 1000);

    expect(h.queue.add).toHaveBeenCalledWith(
      'stop',
      { jamPostId: JAM_ID, recordingId: RECORDING_ID },
      expect.objectContaining({
        jobId: `jam-recording-stop-${RECORDING_ID}`,
        delay: 1000,
      }),
    );
    expect(() =>
      validateJobOptions(h.queue.add.mock.calls[0][2]),
    ).not.toThrow();
  });

  it('swallows a Redis enqueue failure so a started recording is not failed', async () => {
    // The take is already live when this runs; a missed schedule only stops
    // enforcing the 2h cap, which is strictly better than a false
    // "recording failed" (issue #2345).
    h.queue.add.mockRejectedValueOnce(
      new Error('connect ECONNREFUSED 127.0.0.1:6379'),
    );

    await expect(
      scheduleRecordingAutoStop(JAM_ID, RECORDING_ID),
    ).resolves.toBeUndefined();
  });
});
