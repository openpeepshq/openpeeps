import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createPreview } from './index';

vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: vi.fn(),
}));

const PROFILE_ARG = '-env:UserInstallation=';

// LibreOffice is mocked: it creates its profile and exits with an error.
const profileDirs: string[] = [];
vi.mocked(spawn).mockImplementation(((_command: string, args: string[]) => {
  const url = args.find((arg) => arg.startsWith(PROFILE_ARG));
  const dir = fileURLToPath(url!.slice(PROFILE_ARG.length));
  mkdirSync(dir);
  profileDirs.push(dir);
  const proc = new EventEmitter();
  setImmediate(() => proc.emit('close', 1));
  return proc;
}) as unknown as typeof spawn);

const convert = () =>
  createPreview(
    '/nonexistent/deck.pptx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'deck.pptx',
  );

describe('office preview LibreOffice profile', () => {
  it('uses a temporary profile per conversion and removes it', async () => {
    const previews = await Promise.all([convert(), convert()]);
    await Promise.all(previews.map(({ path }) => rm(path, { force: true })));

    expect(new Set(profileDirs).size).toBe(2);
    expect(profileDirs.every((dir) => dir.startsWith(tmpdir()))).toBe(true);
    expect(profileDirs.filter(existsSync)).toEqual([]);
  });
});
