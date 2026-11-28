import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ffprobe, runFfmpeg } from './ffmpeg';

/**
 * Direct unit tests for the ffmpeg/ffprobe spawn boundary.
 *
 * These pin the wrapper's own contract (what a resolved / rejected call
 * looks like) in isolation from the media pipeline, by mocking
 * `node:child_process`'s `spawn` and driving a fake process: a zero exit
 * resolves, a non-zero exit rejects with the stderr tail, a killed-by-signal
 * close rejects, a spawn `error` (ENOENT — the binary is missing) rejects,
 * and unparseable ffprobe JSON rejects. Without these, the contract is only
 * exercised in CI by the real pipeline (which self-skips where ffmpeg is
 * absent) or not at all.
 *
 * The mock spawns a fake process and schedules its terminal event on
 * `setImmediate`, so the wrapper attaches its `close` / `error` / `data`
 * handlers before any event fires (the same ordering guarantee real child
 * processes give).
 */

type Behavior = {
  stdout?: string;
  stderr?: string;
  close?: { code: number | null; signal?: NodeJS.Signals | null };
  error?: string;
};

type FakeProc = EventEmitter & {
  stdout: EventEmitter;
  stderr: EventEmitter;
};

const { spawnMock, setBehavior } = vi.hoisted(() => {
  let behavior: Behavior = {};
  const spawnMock = vi.fn((_bin: string, _args: string[]) => {
    const stdout = new EventEmitter();
    const stderr = new EventEmitter();
    const proc = new EventEmitter() as FakeProc;
    proc.stdout = stdout;
    proc.stderr = stderr;
    setImmediate(() => {
      if (behavior.stdout) stdout.emit('data', Buffer.from(behavior.stdout));
      if (behavior.stderr) stderr.emit('data', Buffer.from(behavior.stderr));
      if (behavior.error) proc.emit('error', new Error(behavior.error));
      else if (behavior.close)
        proc.emit('close', behavior.close.code, behavior.close.signal ?? null);
    });
    return proc;
  });
  const setBehavior = (b: Behavior) => {
    behavior = b;
  };
  return { spawnMock, setBehavior };
});

vi.mock('node:child_process', () => ({ spawn: spawnMock }));

describe('runFfmpeg / ffprobe spawn boundary', () => {
  const savedFfmpegPath = process.env.FFMPEG_PATH;
  const savedFfprobePath = process.env.FFPROBE_PATH;
  afterEach(() => {
    setBehavior({});
    spawnMock.mockClear();
    if (savedFfmpegPath === undefined) delete process.env.FFMPEG_PATH;
    else process.env.FFMPEG_PATH = savedFfmpegPath;
    if (savedFfprobePath === undefined) delete process.env.FFPROBE_PATH;
    else process.env.FFPROBE_PATH = savedFfprobePath;
  });

  it('resolves on a zero exit and passes the explicit argv through', async () => {
    setBehavior({ close: { code: 0 } });
    await expect(
      runFfmpeg('/tmp/in.mp4', '/tmp/out.m3u8', ['-f', 'hls']),
    ).resolves.toBeUndefined();
    const [bin, args] = spawnMock.mock.calls[0];
    expect(bin).toBe('ffmpeg');
    expect(args).toEqual([
      '-y',
      '-i',
      '/tmp/in.mp4',
      '-f',
      'hls',
      '/tmp/out.m3u8',
    ]);
  });

  it('rejects a non-zero exit with the stderr tail in the message', async () => {
    setBehavior({
      stderr: 'line1\nline2\nInvalid value for argument',
      close: { code: 1 },
    });
    await expect(
      runFfmpeg('/tmp/in.mp4', '/tmp/out.m4a', ['-vn']),
    ).rejects.toThrow(
      /ffmpeg exited with code 1[\s\S]*ffmpeg stderr \(tail\)[\s\S]*Invalid value for argument/,
    );
  });

  it('rejects when the process is killed by a signal', async () => {
    setBehavior({ close: { code: null, signal: 'SIGKILL' } });
    await expect(
      runFfmpeg('/tmp/in.mp4', '/tmp/out.m4a', ['-vn']),
    ).rejects.toThrow(/ffmpeg killed with signal SIGKILL/);
  });

  it('rejects when the binary cannot be started (ENOENT)', async () => {
    setBehavior({ error: 'spawn ffmpeg ENOENT' });
    await expect(
      runFfmpeg('/tmp/in.mp4', '/tmp/out.m4a', ['-vn']),
    ).rejects.toThrow(/ENOENT/);
  });

  it('honors the FFMPEG_PATH override for binary resolution', async () => {
    process.env.FFMPEG_PATH = '/opt/bin/ffmpeg';
    setBehavior({ close: { code: 0 } });
    await runFfmpeg('/tmp/in.mp4', '/tmp/out.m4a', ['-vn']);
    expect(spawnMock.mock.calls[0][0]).toBe('/opt/bin/ffmpeg');
  });

  it('ffprobe resolves with the parsed JSON on a zero exit', async () => {
    setBehavior({
      stdout: JSON.stringify({ format: { duration: '2.0' }, streams: [] }),
      close: { code: 0 },
    });
    const meta = await ffprobe('/tmp/in.mp4');
    expect(meta.format.duration).toBe('2.0');
    const [bin, args] = spawnMock.mock.calls[0];
    expect(bin).toBe('ffprobe');
    expect(args).toContain('-show_format');
    expect(args).toContain('-show_streams');
    expect(args).toContain('-print_format');
  });

  it('ffprobe rejects a non-zero exit with the stderr tail', async () => {
    setBehavior({
      stderr: 'No such file or directory',
      close: { code: 1 },
    });
    await expect(ffprobe('/tmp/missing.mp4')).rejects.toThrow(
      /ffprobe exited with code 1[\s\S]*No such file or directory/,
    );
  });

  it('ffprobe rejects unparseable output with the "no parseable JSON output" error', async () => {
    setBehavior({ stdout: 'this is not json', close: { code: 0 } });
    await expect(ffprobe('/tmp/in.mp4')).rejects.toThrow(
      /no parseable JSON output/,
    );
  });
});
