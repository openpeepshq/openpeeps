import type { MediaStorage } from '@openpeepshq/common/types';
import { communityConfig, config } from '../config';

import openpeepsStorage from './openpeeps';
import { ffprobe, runFfmpeg } from './ffmpeg';
import sharp from 'sharp';
import path, { join } from 'node:path';
import { tmpdir } from 'node:os';
import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  getTheme,
  randomString,
  VOICE_NOTE_MAX_SECONDS,
} from '@openpeepshq/common/lib';
import { logger } from '../log';
import { hub } from '../events';

let storagePromise: Promise<MediaStorage> | null = null;

const log = logger('app:media');

const previewMaxWidth = 700;

/**
 * Thrown when file content does not match its declared type (e.g. a text file
 * renamed to `.jpg`) or violates a media limit. The upload handler maps this
 * to HTTP 400 so the client gets a clear message instead of a 500. The
 * optional `errorKey` distinguishes the user-facing limit violations
 * (`validation.media.*`) from operator-facing probe failures, which have no
 * key and fall back to the generic upload-rules copy.
 */
export class MediaContentError extends Error {
  errorKey?: string;
  constructor(message: string, errorKey?: string) {
    super(message);
    this.name = 'MediaContentError';
    this.errorKey = errorKey;
  }
}

const initStorage = async () => {
  const {
    media: {
      storage: { params },
    },
  } = await config();
  hub.on('configUpdated', (namespace: string, name: string) => {
    if (namespace === 'openpeeps' && name === 'core') {
      storagePromise = null;
    }
  });
  return openpeepsStorage(params);
};

export const mediaStorage = () => {
  if (!storagePromise) {
    storagePromise = initStorage();
  }
  return storagePromise;
};

/**
 * A media source/output that lives on disk rather than in memory. The whole
 * processing pipeline passes these around so ffmpeg/sharp read and write files
 * directly — a multi-hundred-megabyte upload is never materialised as a
 * `Buffer`/`ArrayBuffer`. `mimetype` carries the type that the `File` used to.
 */
export interface MediaFile {
  path: string;
  mimetype: string;
}

const tempPathFor = (name: string): string =>
  join(tmpdir(), `media-${randomString(16)}${path.extname(name)}`);

/**
 * Stream a web `ReadableStream` to a temp file, preserving the original
 * extension so format-sniffing tools (ffmpeg, sharp) behave. Peak
 * memory is bounded by the write stream's highWaterMark, not the file size.
 */
export const writeStreamToTemp = async (
  stream: ReadableStream,
  name: string,
): Promise<string> => {
  const tempPath = tempPathFor(name);
  await pipeline(
    Readable.fromWeb(
      stream as unknown as import('node:stream/web').ReadableStream<Uint8Array>,
    ),
    createWriteStream(tempPath),
  );
  return tempPath;
};

/** Stream a stored object straight to a temp file (never fully buffered). */
export const writeStorageToTemp = async (
  storageId: string,
  name: string,
): Promise<string> => {
  const storage = await mediaStorage();
  const stream = await storage.getStream(storageId);
  if (!stream) {
    throw new Error(`Source file not found in storage: ${storageId}`);
  }
  return writeStreamToTemp(stream as unknown as ReadableStream, name);
};

/** Content-address and store a file by streaming it from disk. */
export const storeFromPath = (
  filePath: string,
): Promise<{ key: string; size: number }> =>
  mediaStorage().then((storage) =>
    storage.storeStream(
      Readable.toWeb(createReadStream(filePath)) as unknown as Parameters<
        MediaStorage['storeStream']
      >[0],
    ),
  );

/**
 * Normalizes any audio upload to MP4/AAC in a temp `.m4a` (a fresh path).
 * Browsers record webm/ogg, which iOS cannot decode; AAC-in-MP4 plays on
 * every client, so the uploaded format is never what ships.
 */
const transcodeAudio = async (inputPath: string): Promise<string> => {
  const tempOutputPath = join(tmpdir(), `output-${randomString(16)}.m4a`);
  try {
    await runFfmpeg(inputPath, tempOutputPath, [
      '-vn',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
    ]);
  } catch (error) {
    throw new Error(
      `Audio transcode failed: ${error instanceof Error ? error.message : error}`,
    );
  }
  return tempOutputPath;
};

/**
 * Probes a file's duration in seconds via ffprobe. Throws `MediaContentError`
 * when the duration cannot be determined, so an unprobeable file fails closed
 * as a 400 in the sync upload path (the handler maps `MediaContentError` to
 * `badRequest`), not as an opaque 500.
 */
const probeAudioDuration = async (inputPath: string): Promise<number> => {
  const metadata = await ffprobe(inputPath).catch((err: unknown) => {
    throw new MediaContentError(
      `Could not probe audio duration: ${
        err instanceof Error ? err.message : err
      }`,
    );
  });
  // ffprobe emits `format.duration` as a string; coerce before comparing.
  const duration =
    metadata?.format?.duration != null ? Number(metadata.format.duration) : NaN;
  if (!Number.isFinite(duration)) {
    throw new MediaContentError(
      'Could not probe audio duration: no duration in metadata',
    );
  }
  return duration;
};

const transcodeVideo = async (
  inputPath: string,
  isLargeFile: boolean,
): Promise<string> => {
  const tempOutputPath = join(tmpdir(), `output-${randomString(16)}.mp4`);

  // Each pair is one `flag value` argv token — `runFfmpeg` passes the array
  // verbatim to the process (unlike the old fluent-ffmpeg, which split each
  // one-space string into two tokens), so the flag and value must be
  // separate elements.
  const baseOutput = [
    '-c:v',
    'h264', // Better for iOS hardware acceleration
    '-profile:v',
    'baseline', // Ensures maximum device compatibility
    '-level',
    '3.0', // Compatible with older iOS devices
    '-movflags',
    '+faststart', // Enables fast start for web playback
    '-pix_fmt',
    'yuv420p', // Required for iOS compatibility
    '-c:a',
    'aac', // AAC audio (iOS standard)
    '-b:a',
    '128k', // Audio bitrate
    '-tune',
    'zerolatency', // Optimized for web streaming with minimal latency
    '-keyint_min',
    '24', // Minimum "Group of Pictures"(GOP) size for better seeking
    '-g',
    '24', // Standard GOP size
  ];
  if (isLargeFile) {
    baseOutput.push('-max_muxing_queue_size', '9999'); // Helps with complex MOV files
  }
  await runFfmpeg(inputPath, tempOutputPath, [
    // `700x?` keeps the source aspect ratio at a 700px cap (matches the old
    // fluent-ffmpeg `.size(`${previewMaxWidth}x?`)`).
    '-vf',
    `scale=${previewMaxWidth}:trunc(ow/a/2)*2`,
    ...baseOutput,
  ]);
  return tempOutputPath;
};

/**
 * Returns the on-disk file to store for the attachment plus its final
 * filename. Videos and non-AAC audio are transcoded to temp files (fresh
 * paths); everything else is stored as-is (the returned `path` is the input).
 */
// Container + codec every client can decode: MP4/AAC is native on iOS and
// Android (react-native-sound) and playable by every browser. Browsers
// cannot record it directly, so webm/ogg uploads are normalized here. MP3
// (audio/mpeg) is normalized too: react-native-sound on iOS does not
// guarantee MP3 playback, so a picked MP3 would be silent on iOS even though
// it plays everywhere else.
export const transcodeIncomingMedia = async (
  type: string,
  inputPath: string,
  originalName: string,
  sourceMimetype: string,
): Promise<MediaFile & { filename: string }> => {
  if (type === 'video') {
    const { size } = await fs.stat(inputPath);
    const isLargeFile = size > 10 * 1024 * 1024;
    return {
      path: await transcodeVideo(inputPath, isLargeFile),
      filename: path.parse(originalName).name + '.mp4',
      mimetype: 'video/mp4',
    };
  }
  if (type === 'audio') {
    // The voice-note cap is a single source of truth in common; the server
    // enforces it too so a crafted upload cannot bypass the client cap.
    //
    // Boundary: `>` (not `>=`) — the recorders auto-stop at
    // `VOICE_NOTE_AUTO_STOP_SECONDS` (half a second under the cap) so an
    // honest take's probed duration lands strictly under 90 s, while a
    // genuinely-overshot or crafted upload (≥ 90.5 s) probes at/above it.
    // See the `VOICE_NOTE_MAX_SECONDS` docs.
    const duration = await probeAudioDuration(inputPath);
    if (duration > VOICE_NOTE_MAX_SECONDS) {
      throw new MediaContentError(
        `Audio exceeds the ${VOICE_NOTE_MAX_SECONDS}s voice-note limit.`,
        'validation.media.voiceNoteLimit',
      );
    }
    if (!['audio/mp4', 'audio/aac'].includes(sourceMimetype)) {
      return {
        path: await transcodeAudio(inputPath),
        filename: path.parse(originalName).name + '.m4a',
        mimetype: 'audio/mp4',
      };
    }
    // Pass-through trade-off (round-17 item 2): `audio/mp4` and `audio/aac`
    // are trusted by their reported/derived mimetype without re-probing
    // container semantics. A video file renamed to `.mp4` but reported as
    // `audio/mp4` would therefore be stored as an audio attachment with a
    // video payload. The realistic exposure is small — the RN picker filters
    // to audio and web's file input only accepts `audio/*` — so this is a
    // documented trade rather than a byte-level container check (which would
    // need full `mvhd`/`stsd` parsing, not just header sniffing).
  }
  return { path: inputPath, filename: originalName, mimetype: sourceMimetype };
};

export const createPreview = async (
  inputPath: string,
  mimetype: string,
  originalName: string,
): Promise<MediaFile> => {
  switch (mimetype.split('/')[0]) {
    case 'image':
      return createImagePreview(inputPath, mimetype, originalName);
    case 'audio':
      return createAudioPreview(inputPath);
    case 'video':
      return createVideoPreview(inputPath);
    default:
      if (originalName.endsWith('.mkv')) {
        return createVideoPreview(inputPath);
      }
      return createFilePreview(inputPath, mimetype, originalName);
  }
};

/**
 * HEVC-coded HEIF variants. sharp's prebuilt libvips cannot decode these
 * (AVIF, which shares the container, is handled natively).
 */
const HEIF_MIMETYPES = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
]);

const isHeifFamily = (mimetype: string, originalName: string): boolean =>
  HEIF_MIMETYPES.has(mimetype) || /\.hei[cf]$/i.test(originalName);

/**
 * Decode a HEIC/HEIF image to PNG with ImageMagick. Prefers the ImageMagick 7
 * `magick` binary and falls back to the ImageMagick 6 `convert` (Debian/Ubuntu
 * ship only the latter). `-auto-orient` bakes EXIF rotation into the PNG so
 * the later sharp step cannot lose orientation with the pixel data.
 */
const decodeWithImageMagick = async (inputPath: string): Promise<string> => {
  const outputPath = tempPathFor('decode.png');
  const args = [inputPath, '-auto-orient', outputPath];
  await new Promise<void>((resolve, reject) => {
    const run = (bin: string) => {
      const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      proc.stderr?.setEncoding('utf8');
      proc.stderr?.on('data', (chunk: string) => {
        stderr += chunk;
      });
      proc.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT' && bin === 'magick') {
          run('convert');
          return;
        }
        reject(
          err.code === 'ENOENT'
            ? new Error('ImageMagick binary not found')
            : err,
        );
      });
      proc.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(
            new Error(`ImageMagick ${bin} failed (exit ${code}): ${stderr}`),
          );
        }
      });
    };
    run('magick');
  });
  return outputPath;
};

/**
 * Render an image to a WebP thumbnail via sharp. sharp's prebuilt libvips
 * bundles libheif for AVIF but ships without the HEVC codecs iPhone photos
 * use, so HEVC-coded HEIC inputs are first decoded with ImageMagick (when
 * installed with its heic delegate; see decodeWithImageMagick). Without it the
 * sharp call below rejects them with MediaContentError, preserving the
 * reject-uploads-we-cannot-process behaviour.
 */
const createImagePreview = async (
  inputPath: string,
  mimetype: string,
  originalName: string,
): Promise<MediaFile> => {
  const outputPath = join(tmpdir(), `preview-${randomString(16)}.webp`);
  let decodePath = inputPath;
  if (isHeifFamily(mimetype, originalName)) {
    try {
      decodePath = await decodeWithImageMagick(inputPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn(
        `ImageMagick HEIC decode skipped for ${originalName}: ${message}`,
      );
    }
  }
  try {
    await sharp(decodePath)
      .rotate()
      .resize(previewMaxWidth)
      .webp({ quality: 80 })
      .toFile(outputPath);
  } catch {
    throw new MediaContentError(
      "This file isn't a supported image.",
      'validation.media.unsupportedImage',
    );
  } finally {
    if (decodePath !== inputPath) {
      await fs.rm(decodePath, { force: true }).catch(() => undefined);
    }
  }
  return { path: outputPath, mimetype: 'image/webp' };
};

const escapeXml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Rasterize page 1 of a PDF to PNG with poppler's pdftoppm. sharp's prebuilt
 * binaries ship without a PDF loader, so this is the actual rendering engine;
 * font selection goes through fontconfig (font-noto et al. in the image).
 */
const renderPdfWithPoppler = (
  inputPath: string,
  originalName: string,
): Promise<string> =>
  new Promise((resolve, reject) => {
    const prefix = join(tmpdir(), `pdf-${randomString(16)}`);
    const proc = spawn(
      'pdftoppm',
      [
        '-png',
        '-singlefile',
        '-r',
        '150',
        '-f',
        '1',
        '-l',
        '1',
        inputPath,
        prefix,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let stderr = '';
    proc.stderr?.setEncoding('utf8');
    proc.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
    });
    proc.on('error', (err: NodeJS.ErrnoException) => {
      reject(
        err.code === 'ENOENT' ? new Error('pdftoppm binary not found') : err,
      );
    });
    proc.on('close', (code) => {
      if (code === 0) {
        resolve(`${prefix}.png`);
      } else {
        reject(
          new Error(
            `pdftoppm failed for ${originalName} (exit ${code}): ${stderr}`,
          ),
        );
      }
    });
  });

/**
 * Render the first page of a PDF to a WebP thumbnail: try sharp (in case a
 * future build gains a PDF loader), then pdftoppm, then let the caller fall
 * back to the document card preview.
 */
const createPdfPreview = async (
  inputPath: string,
  originalName: string,
): Promise<MediaFile> => {
  const outputPath = join(tmpdir(), `preview-${randomString(16)}.webp`);
  let rendered = false;
  try {
    await sharp(inputPath, { density: 150, pages: 1 })
      .resize(previewMaxWidth)
      .webp({ quality: 80 })
      .toFile(outputPath);
    rendered = true;
  } catch {
    // sharp has no PDF loader here; render the page with poppler instead.
  }
  if (!rendered) {
    const pngPath = await renderPdfWithPoppler(inputPath, originalName);
    try {
      await sharp(pngPath)
        .resize(previewMaxWidth)
        .webp({ quality: 80 })
        .toFile(outputPath);
      rendered = true;
    } finally {
      await fs.rm(pngPath, { force: true }).catch(() => undefined);
    }
  }
  if (!rendered) {
    throw new Error(`PDF preview failed for ${originalName}`);
  }
  // A broken render may still produce a file: reject a blank (uniform,
  // near-white) page so callers fall back to the document card preview.
  // Solid-color pages are legitimate content and must pass.
  const stats = await sharp(outputPath).stats();
  const uniform = stats.channels.every((c) => c.stdev < 2);
  const nearWhite = stats.channels.every((c) => c.mean > 250);
  if (uniform && nearWhite) {
    throw new Error('PDF preview rendered to blank image');
  }
  return { path: outputPath, mimetype: 'image/webp' };
};

const OFFICE_DOC_EXTENSIONS = new Set([
  '.docx',
  '.doc',
  '.xlsx',
  '.xls',
  '.pptx',
  '.ppt',
  '.odt',
  '.ods',
  '.odp',
]);

const isOfficeDocument = (originalName: string): boolean =>
  OFFICE_DOC_EXTENSIONS.has(path.extname(originalName).toLowerCase());

/**
 * Convert an office document (docx/xlsx/pptx/etc.) to PDF using LibreOffice in
 * headless mode. Returns the path to the generated PDF inside a temp directory
 * the caller is responsible for cleaning up.
 */
const convertOfficeToPdf = async (
  inputPath: string,
  originalName: string,
): Promise<string> => {
  const outputDir = join(tmpdir(), `office-${randomString(16)}`);
  await fs.mkdir(outputDir, { recursive: true });
  const profileDir = join(outputDir, 'profile');

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(
      'libreoffice',
      [
        '--headless',
        // Per-invocation profile dir: concurrent conversions otherwise share
        // the default profile and collide (the processing worker runs at
        // concurrency 5 — platform/core/src/jobs/index.ts).
        `-env:UserInstallation=${pathToFileURL(profileDir)}`,
        '--norestore',
        '--convert-to',
        'pdf',
        '--outdir',
        outputDir,
        inputPath,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );

    let stderr = '';
    proc.stderr?.setEncoding('utf8');
    proc.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
    });

    proc.on('error', (err: NodeJS.ErrnoException) => {
      reject(
        err.code === 'ENOENT' ? new Error('libreoffice binary not found') : err,
      );
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(`libreoffice conversion failed (exit ${code}): ${stderr}`),
        );
      }
    });
  }).finally(() => fs.rm(profileDir, { recursive: true, force: true }));

  const files = await fs.readdir(outputDir);
  const pdfFile = files.find((f) => f.endsWith('.pdf'));
  if (!pdfFile) {
    throw new Error(`libreoffice did not produce a PDF for ${originalName}`);
  }
  return join(outputDir, pdfFile);
};

const createDocumentCardPreview = async (
  originalName: string,
): Promise<MediaFile> => {
  const ext = (path.extname(originalName).replace('.', '') || 'FILE')
    .slice(0, 8)
    .toUpperCase();
  const base = path.parse(originalName).name.slice(0, 28);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="700">
  <rect width="700" height="700" fill="#f4f4f5"/>
  <rect x="160" y="80" width="380" height="480" rx="16" fill="#ffffff" stroke="#d4d4d8" stroke-width="4"/>
  <rect x="210" y="140" width="180" height="72" rx="8" fill="#18181b"/>
  <text x="300" y="188" text-anchor="middle" font-family="sans-serif" font-size="28" font-weight="700" fill="#ffffff">${escapeXml(ext)}</text>
  <text x="350" y="420" text-anchor="middle" font-family="sans-serif" font-size="28" fill="#18181b">${escapeXml(base)}</text>
</svg>`;
  const outputPath = join(tmpdir(), `preview-${randomString(16)}.webp`);
  await sharp(Buffer.from(svg)).webp({ quality: 80 }).toFile(outputPath);
  return { path: outputPath, mimetype: 'image/webp' };
};

const createFilePreview = async (
  inputPath: string,
  mimetype: string,
  originalName: string,
): Promise<MediaFile> => {
  const isPdf =
    mimetype === 'application/pdf' ||
    originalName.toLowerCase().endsWith('.pdf');
  if (isPdf) {
    try {
      return await createPdfPreview(inputPath, originalName);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn(`PDF preview failed for ${originalName}: ${message}`);
    }
  }

  if (isOfficeDocument(originalName)) {
    let pdfPath: string | undefined;
    try {
      pdfPath = await convertOfficeToPdf(inputPath, originalName);
      return await createPdfPreview(pdfPath, originalName);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn(
        `Office document preview failed for ${originalName}: ${message}`,
      );
    } finally {
      if (pdfPath) {
        await fs
          .rm(path.dirname(pdfPath), { recursive: true, force: true })
          .catch(() => undefined);
      }
    }
  }

  return createDocumentCardPreview(originalName);
};

interface VideoStreamInfo {
  width: number;
  height: number;
  duration: number;
}

const getVideoStreamInfo = async (
  filePath: string,
): Promise<VideoStreamInfo> => {
  const metadata = await ffprobe(filePath);
  const stream = metadata.streams.find((s) => s.codec_type === 'video');
  // ffprobe emits `format.duration` / `stream.duration` as strings; coerce
  // before use so a numeric duration never compares as a string.
  const duration =
    metadata.format.duration != null
      ? Number(metadata.format.duration)
      : stream?.duration != null
        ? Number(stream.duration)
        : NaN;
  if (!stream?.width || !stream?.height || !Number.isFinite(duration)) {
    throw new Error('Could not determine video stream info');
  }
  return { width: stream.width, height: stream.height, duration };
};

const waveformColor = (hex: string): string => {
  const bare = hex.replace('#', '');
  return /^[0-9a-fA-F]{6}$/.test(bare) ? `0x${bare}` : '0x15678a';
};

/**
 * Waveform still via ffmpeg. `audiowaveform` is not a project dependency and
 * is often missing locally; ffmpeg already is, because video processing uses it.
 */
const renderWaveform = async (
  inputPath: string,
  outputPath: string,
  color: string,
): Promise<void> => {
  const size = `${previewMaxWidth}x${previewMaxWidth}`;
  await runFfmpeg(inputPath, outputPath, [
    '-vn',
    '-filter_complex',
    `aformat=channel_layouts=mono,showwavespic=s=${size}:colors=${color}`,
    '-frames:v',
    '1',
    '-update',
    '1',
  ]);
};

const createAudioPreview = async (inputPath: string): Promise<MediaFile> => {
  const outputPath = join(tmpdir(), `preview-${randomString(16)}.png`);
  // The waveform color is cosmetic: an unreadable community config must not
  // block preview generation, so fall back to the default theme primary.
  let primaryHex = '#15678a';
  try {
    primaryHex = getTheme(await communityConfig()).primaryHex;
  } catch {
    // keep default
  }
  const color = waveformColor(primaryHex);
  try {
    await renderWaveform(inputPath, outputPath, color);
    return { path: outputPath, mimetype: 'image/png' };
  } catch (error) {
    await fs.unlink(outputPath).catch(() => {});
    throw new Error(`Error generating audio preview: ${error}`);
  }
};

/**
 * Build a still 3x3 WebP montage of the video. Nine frames are sampled
 * evenly across the duration and tiled at the source aspect ratio so the
 * final image's dimensions mirror the video. We emit a single still frame
 * (not animated WebP) because RN/iOS' built-in image decoder doesn't render
 * animated WebP without an extra native dep.
 */
const createVideoPreview = async (inputPath: string): Promise<MediaFile> => {
  const tempOutputPath = join(tmpdir(), `preview-${randomString(16)}.webp`);

  const cleanup = async () => {
    fs.unlink(tempOutputPath).catch(log.error);
  };

  let info: VideoStreamInfo;
  try {
    info = await getVideoStreamInfo(inputPath);
  } catch (e) {
    await cleanup();
    throw e;
  }

  const gridCols = 3;
  const gridRows = 3;
  const frameCount = gridCols * gridRows;

  // Cell size derived from source aspect ratio; cap the total montage at
  // `previewMaxWidth` so we don't generate huge thumbnails for 4K video.
  // libwebp wants even dimensions for its yuv420 pipeline.
  const targetWidth = Math.min(info.width, previewMaxWidth);
  const cellWidth = Math.max(2, Math.floor(targetWidth / gridCols / 2) * 2);
  const cellHeight = Math.max(
    2,
    Math.floor((cellWidth * info.height) / info.width / 2) * 2,
  );

  // Sample 9 evenly spaced frames across the full duration via the fps
  // filter. setpts resets PTS so `tile` collects the frames in order.
  const sampleRate = frameCount / Math.max(info.duration, 0.001);

  // The filter chain (fps → scale → pad → setpts → tile) and the webp output
  // options reproduce the old fluent-ffmpeg call (`noAudio().videoFilters(...)`
  // `.frames(1)` `outputOptions(['-c:v libwebp', '-lossless 0', '-q:v 80'])`).
  try {
    await runFfmpeg(inputPath, tempOutputPath, [
      '-an',
      '-vf',
      [
        `fps=${sampleRate}`,
        `scale=${cellWidth}:${cellHeight}:force_original_aspect_ratio=decrease`,
        `pad=${cellWidth}:${cellHeight}:(ow-iw)/2:(oh-ih)/2:color=black`,
        'setpts=N/TB',
        `tile=${gridCols}x${gridRows}`,
      ].join(','),
      '-vframes',
      '1',
      '-c:v',
      'libwebp',
      '-lossless',
      '0',
      '-q:v',
      '80',
    ]);
  } catch (error: unknown) {
    await cleanup();
    throw new Error(
      `FFmpeg error: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    const { size } = await fs.stat(tempOutputPath);
    if (!size) {
      throw new Error('Generated video preview is empty');
    }
    return { path: tempOutputPath, mimetype: 'image/webp' };
  } catch (error: unknown) {
    await cleanup();
    throw new Error(
      `Error handling output file: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
};

export * from './processing';
export * from './jobs';
export * from './streaming';
export * from './streamingJobs';
export * from './streamingCleanupJobs';
export * from './streamingPrewarm';
export * from './garbageCollection';
export * from './garbageCollectionJobs';
