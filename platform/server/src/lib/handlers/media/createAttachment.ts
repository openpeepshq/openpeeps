import type { RequestEvent } from '@riddl/core';
import { ensureLocalProfile } from '#lib/auth';
import { badRequest, payloadTooLarge } from '#lib/errors';
import {
  type MediaAttachment,
  type MediaStorageRequest,
  getAttachmentType,
  mediaUploadLimitBytes,
} from '@openpeepshq/common';
import { config } from '@openpeepshq/core/config';
import {
  mediaProcessingQueue,
  mediaStorage,
  MediaContentError,
  runProcessing,
  SYNC_PROCESSING_LIMIT,
} from '@openpeepshq/core/media';
import { createMediaAttachment } from '@openpeepshq/core/mediaAttachments';

export const createMediaAttachmentHandler = async (
  mediaStorageRequest: MediaStorageRequest,
  event: RequestEvent,
): Promise<MediaAttachment | Response> => {
  await ensureLocalProfile(event);
  const storage = await mediaStorage();

  const { description, focus, file, thumbnail, usage } = mediaStorageRequest;
  const { media } = await config();
  const maxBytes = mediaUploadLimitBytes(media.maxUploadMb);
  if (file.size > maxBytes || (thumbnail && thumbnail.size > maxBytes)) {
    throw payloadTooLarge(
      `File exceeds the maximum upload size of ${media.maxUploadMb} MB`,
      {
        errorKey: 'validation.media.oversize',
        parameters: { max: media.maxUploadMb },
      },
    );
  }

  let focusMeta: { x: number; y: number } | undefined;
  if (focus) {
    const [x, y] = focus.split(',').map(Number);
    focusMeta = { x, y };
  }

  const type = getAttachmentType(file);

  // Stream the upload straight to disk via the storage backend instead of
  // first materialising the whole payload as an ArrayBuffer in memory. The
  // streamed `size` is authoritative — riddl 0.2.4 streams multipart file
  // parts to temp files on disk, so `file.stream()` carries the real bytes.
  const { key: fileStorageKey, size } = await storage.storeStream(
    file.stream() as unknown as Parameters<typeof storage.storeStream>[0],
  );

  const normalizedFilename = encodeURIComponent(file.name);
  const url = storage.getPath(fileStorageKey, normalizedFilename);

  const attachment = await createMediaAttachment({
    url,
    previewUrl: null,
    textUrl: null,
    filename: file.name,
    type,
    meta: {
      usage,
      ...(focusMeta ? { focus: focusMeta } : {}),
      mimetype: file.type,
      size,
    },
    description,
    status: 'processing',
  });

  if (size < SYNC_PROCESSING_LIMIT) {
    try {
      return await runProcessing({
        mediaAttachmentId: attachment.id,
        sourceStorageKey: fileStorageKey,
        thumbnail,
      });
    } catch (error) {
      if (error instanceof MediaContentError) {
        // User-facing limit violations carry their own `validation.media.*`
        // key (unsupported image, voice-note limit). Probe failures have no
        // key — their messages are operator diagnostics — and deliberately
        // collapse onto the generic upload-rules copy.
        throw badRequest(error.message, {
          errorKey: error.errorKey ?? 'validation.media.content',
        });
      }
      throw error;
    }
  }

  await mediaProcessingQueue().add('process', {
    mediaAttachmentId: attachment.id,
    fileStorageKey,
    filename: file.name,
    mimetype: file.type,
  });

  return new Response(JSON.stringify(attachment), {
    status: 202,
    headers: {
      'Content-Type': 'application/json',
    },
  });
};
