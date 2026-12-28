import { describe, expect, it, vi } from 'vitest';
import {
  SERVER_INFO_BUCKET_MS,
  createStableLoader,
} from './stablePublicServerInfo';

describe('createStableLoader', () => {
  it('keeps a snapshot until the next bucket starts', async () => {
    const { get } = createStableLoader<string>();
    const load = vi
      .fn()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second');

    expect(await get(load, 0)).toBe('first');
    expect(await get(load, SERVER_INFO_BUCKET_MS - 1)).toBe('first');
    expect(await get(load, SERVER_INFO_BUCKET_MS)).toBe('second');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shares one load between concurrent callers', async () => {
    const { get } = createStableLoader<string>();
    const load = vi.fn().mockResolvedValue('value');

    await Promise.all([get(load, 0), get(load, 0)]);

    expect(load).toHaveBeenCalledTimes(1);
  });

  it('loads again after a reset within the same bucket', async () => {
    const { get, reset } = createStableLoader<string>();
    const load = vi
      .fn()
      .mockResolvedValueOnce('stale')
      .mockResolvedValueOnce('fresh');

    await get(load, 0);
    reset();

    expect(await get(load, 0)).toBe('fresh');
  });
});
