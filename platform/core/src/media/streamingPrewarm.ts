import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import type { MediaStream } from '@openpeepshq/common/types';
import { hub } from '../events';
import { findRecentCompletedJamRecordings } from '../jams/finders';
import { logger } from '../log';
import {
  buildStream,
  ensureStreamDir,
  getStoragePath,
  getStreamDir,
  getStreamStatus,
  parseLocalStorageUrl,
  recordStreamAccess,
} from './streaming';
import { mediaStreamingQueue } from './streamingJobs';

const log = logger('app:media:streamingPrewarm');

/**
 * Idempotent helper that ensures an HLS transcoding job exists for the given
 * `storageId`. Three cases:
 *
 * - If the stream is already on disk in any state (`ready`, `processing`, or
 *   `error`), returns the current status without enqueuing.
 * - Otherwise, creates the stream directory and enqueues a fresh transcoding
 *   job, defensively removing any stale BullMQ entry that would otherwise be
 *   silently deduplicated by `jobId`.
 *
 * Used by both the on-demand POST endpoint and the `postCreated`
 * pre-warm handler so the two paths share identical "is this stream really
 * being created right now?" semantics.
 */
export const ensureStreamingJob = async (
  storageId: string,
): Promise<MediaStream> => {
  // Refresh the last-access marker so the daily cleanup job doesn't evict a
  // stream that someone just expressed interest in. Fire-and-forget and
  // debounced; safe to call from many sites.
  void recordStreamAccess(storageId);

  const existing = await getStreamStatus(storageId);
  if (existing) {
    return { storageId, ...existing };
  }

  // Create the directory before enqueueing so any subsequent caller hitting
  // this code path immediately observes `processing` via `getStreamStatus`
  // rather than racing to enqueue a duplicate job.
  await ensureStreamDir(storageId);

  const queue = mediaStreamingQueue();
  const jobId = `stream:${storageId}`;
  // Adding a job whose id already exists is a silent no-op in BullMQ. If a
  // previous attempt failed and is being kept around for visibility (see the
  // `removeOnFail` config), the new add would be discarded and the directory
  // would stay stuck in `processing` forever. Removing first is idempotent —
  // a currently-locked (active) job rejects removal which is fine; that
  // means another worker is already on it and the directory check on the
  // next POST will report it as `processing`.
  await queue.remove(jobId).catch(() => undefined);
  await queue.add('transcode', { storageId }, { jobId });

  return (await buildStream(storageId)) ?? { storageId, status: 'processing' };
};

interface PrewarmableAttachment {
  type?: string;
  url?: string;
  status?: string;
}

interface PrewarmablePostShape {
  id?: string;
  data?: { attachments?: PrewarmableAttachment[] } & Record<string, unknown>;
}

interface PrewarmableJamRecordingShape {
  id?: string;
  attachment?: PrewarmableAttachment;
}

/**
 * Pre-warms HLS streams for any local-storage-hosted videos in the given
 * attachments. Federated videos and non-video attachments are silently
 * skipped.
 */
const prewarmVideoAttachments = async (
  attachments: PrewarmableAttachment[],
  context: string,
): Promise<void> => {
  for (const attachment of attachments) {
    if (!attachment || attachment.type !== 'video' || !attachment.url) {
      continue;
    }
    try {
      const storageId = await parseLocalStorageUrl(attachment.url);
      if (!storageId) {
        // Federated or otherwise non-local — nothing to pre-warm.
        continue;
      }
      const result = await ensureStreamingJob(storageId);
      log.info(
        `Prewarmed HLS for ${context} attachment ${storageId}: ${result.status}`,
      );
    } catch (e) {
      // A single bad attachment shouldn't block prewarming siblings.
      log.warn(
        `Failed to prewarm HLS for ${context} attachment ${
          attachment.url ?? '?'
        }: ${(e as Error).message}`,
      );
    }
  }
};

/**
 * Walks the attachments on a freshly-created post and pre-warms HLS streams
 * for any local-storage-hosted videos, so that by the time anyone tries to
 * play them the transcoded ladder is already (or nearly) ready.
 */
export const prewarmPostStreams = async (rawPost: unknown): Promise<void> => {
  const post = rawPost as PrewarmablePostShape | undefined;
  const attachments = post?.data?.attachments;
  if (!attachments || attachments.length === 0) return;

  await prewarmVideoAttachments(attachments, `post ${post?.id ?? '?'}`);
};

/**
 * Pre-warms HLS for a completed jam recording's video attachment as soon as
 * the egress upload lands, so playback is ready before anyone opens the
 * recording post.
 */
export const prewarmJamRecordingStream = async (
  rawRecording: unknown,
): Promise<void> => {
  const recording = rawRecording as PrewarmableJamRecordingShape | undefined;
  const attachment = recording?.attachment;
  if (!attachment) return;

  await prewarmVideoAttachments(
    [attachment],
    `jam recording ${recording?.id ?? '?'}`,
  );
};

/**
 * Re-queues HLS pre-warm for stuck completed jam recordings.
 *
 * A `jamRecordingCompleted` once-job can be lost (worker down at emit time,
 * restart mid-transcode), leaving a recording stuck on "Preparing video…"
 * forever: the live handler already ran, so nothing ever replays it. On boot,
 * walk the newest completed recordings and replay the pre-warm:
 *
 * - No stream directory (lost event) → enqueue the transcode.
 * - Stale `processing` directory (worker died mid-transcode) → clear the
 *   partial output and enqueue a fresh transcode.
 * - `ready` / `error`, a live transcode, or a garbage-collected source file →
 *   left untouched.
 *
 * All enqueues funnel through the idempotent `ensureStreamingJob`, so
 * concurrently booting workers cannot double-enqueue. Only the clearing of
 * stale output happens outside it.
 */
export const reconcileJamRecordingStreams = async (
  limit = 100,
): Promise<void> => {
  let recordings;
  try {
    recordings = await findRecentCompletedJamRecordings(limit);
  } catch (e) {
    log.error(`Stream reconciliation scan failed: ${(e as Error).message}`);
    return;
  }
  for (const raw of recordings) {
    const recording = raw as PrewarmableJamRecordingShape;
    const attachment = recording?.attachment;
    if (!attachment || attachment.type !== 'video' || !attachment.url) {
      continue;
    }
    try {
      const storageId = await parseLocalStorageUrl(attachment.url);
      if (!storageId) {
        // Federated or otherwise non-local — nothing to reconcile.
        continue;
      }
      const status = (await getStreamStatus(storageId))?.status;
      if (status === 'ready' || status === 'error') continue;
      const job = await mediaStreamingQueue().getJob(`stream:${storageId}`);
      if (status === 'processing' && (await job?.isActive())) {
        continue; // a worker is transcoding this stream right now
      }
      if (!existsSync(await getStoragePath(storageId))) {
        continue; // source file garbage-collected — nothing to transcode
      }
      if (status === 'processing') {
        // Dead worker's partial output: start the replay from a clean slate.
        await rm(await getStreamDir(storageId), {
          recursive: true,
          force: true,
        });
      }
      const result = await ensureStreamingJob(storageId);
      log.info(
        `Reconciled jam recording ${recording.id ?? '?'} stream ` +
          `${storageId}: ${result.status}`,
      );
    } catch (e) {
      log.warn(
        `Failed to reconcile stream for jam recording ${
          recording?.id ?? '?'
        }: ${(e as Error).message}`,
      );
    }
  }
};

/**
 * Registers event handlers that pre-warm HLS streams for post videos and
 * completed jam recordings. Uses `hub.once` (BullMQ-backed) so the work
 * survives worker restarts.
 *
 * Should be invoked exactly once at worker boot.
 */
export const registerStreamingPrewarmHandlers = (): void => {
  hub.once('postCreated', (post) => prewarmPostStreams(post));
  hub.once('jamRecordingCompleted', (recording) =>
    prewarmJamRecordingStream(recording),
  );
};
