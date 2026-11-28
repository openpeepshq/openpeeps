import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { pickVariants, probeSource, runHls } from './streamingJobs';

/**
 * End-to-end HLS encode test: the rewritten explicit-argv `runHls` is driven
 * by a real `ffmpeg` encode of a small generated video, then the produced
 * master playlist / segments are ffprobe-verified to prove the invocation is
 * not just accepted but actually produces a decodable HLS ladder.
 *
 * The mocked unit suite (`streamingJobs` is exercised only through the worker
 * elsewhere) cannot catch a broken HLS argv — most subtly the value of
 * `-var_stream_map`, which carries an embedded space and must reach ffmpeg as
 * a single token. Before the fluent-ffmpeg removal, that quirk was hidden by
 * fluent's space-splitting heuristic.
 *
 * `ffmpeg`/`ffprobe` are not installed in the unit-test image
 * (node:24-alpine), so the case skips there — the same guard the audio
 * pipeline's `transcodeAudio.integration.test.ts` uses. It runs for real
 * wherever the binaries are present (dev machines, the app image), which is
 * where the real pipeline matters.
 */

const hasFfmpeg = (): Promise<boolean> =>
  new Promise((resolve) => {
    execFile('ffmpeg', ['-version'], (error) => resolve(!error));
  });

const hasFfprobe = (): Promise<boolean> =>
  new Promise((resolve) => {
    execFile('ffprobe', ['-version'], (error) => resolve(!error));
  });

/** A tiny 320x180, 2-second source: color bars + a 440 Hz sine tone. */
const createHlsSource = async (dir: string): Promise<string> => {
  const input = path.join(dir, 'src.mp4');
  await new Promise<void>((resolve, reject) => {
    execFile(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=red:s=320x180:d=2:r=10',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-preset',
        'veryfast',
        '-c:a',
        'aac',
        '-shortest',
        input,
      ],
      (error) => (error ? reject(error) : resolve()),
    );
  });
  return input;
};

/** Recursively collect the `.m3u8` file paths under `dir`. */
const listM3u8 = async (dir: string): Promise<string[]> => {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listM3u8(full)));
    else if (entry.name.endsWith('.m3u8')) out.push(full);
  }
  return out;
};

describe('runHls — real ffmpeg pipeline (integration)', () => {
  const cleanupPaths: string[] = [];
  afterAll(async () => {
    await Promise.all(
      cleanupPaths.map((p) =>
        rm(p, { recursive: true, force: true }).catch(() => undefined),
      ),
    );
  });

  it('produces a master playlist whose variants each ffprobe as valid HLS', async () => {
    if (!(await hasFfmpeg()) || !(await hasFfprobe())) return; // skip without the binaries
    const dir = await mkdtemp(path.join(tmpdir(), 'op-hls-'));
    cleanupPaths.push(dir);
    const streamDir = path.join(dir, 'hls');
    const input = await createHlsSource(dir);

    const source = await probeSource(input);
    const variants = pickVariants(source);
    expect(variants.length).toBeGreaterThanOrEqual(1);

    await runHls(input, streamDir, source, variants);

    // `runHls` resolves only when ffmpeg exits 0 — a broken argv (most
    // subtly `-var_stream_map`, whose value carries an embedded space and must
    // reach ffmpeg as one token) makes ffmpeg fail the encode outright, so
    // reaching here proves the explicit argv is valid. Now prove it produced
    // real, decodable output rather than an empty success.

    // The master playlist: `-master_pl_name` is a relative name with a
    // multi-output encode, so walk the tree and find it by signature rather
    // than assuming a fixed path.
    const m3u8Files = await listM3u8(streamDir);
    const masters = m3u8Files.filter((f) => f.includes('EXT-X-STREAM-INF'));
    expect(masters.length).toBe(1);
    const master = await readFile(masters[0], 'utf8');
    expect(master).toContain('#EXTM3U');
    expect(master).toContain('#EXT-X-STREAM-INF');

    // Each variant gets a deterministic playlist; prove it is a real ladder
    // with at least one segment and ffprobes cleanly.
    for (let i = 0; i < variants.length; i++) {
      const variantPlaylist = path.join(streamDir, `v${i}`, 'stream.m3u8');
      const body = await readFile(variantPlaylist, 'utf8');
      expect(body).toContain('#EXTM3U');
      expect(body).toContain('#EXTINF');
      const segments = body.split('\n').filter((l) => l.startsWith('segment_'));
      expect(segments.length).toBeGreaterThanOrEqual(1);

      await new Promise<void>((resolve, reject) =>
        execFile('ffprobe', [variantPlaylist], (error) =>
          error ? reject(error) : resolve(),
        ),
      );
    }
  });
});
