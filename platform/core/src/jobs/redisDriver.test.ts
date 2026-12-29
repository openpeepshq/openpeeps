import { afterAll, beforeAll, expect, it, vi } from 'vitest';

beforeAll(() => {
  vi.stubEnv('REDIS_HOST', '127.0.0.1');
  vi.stubEnv('REDIS_PORT', '1');
  vi.resetModules();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

/**
 * BullMQ loads `ioredis` lazily as an optional peer. If it is missing from the
 * tree, queues still construct but every enqueue fails, and suites that mock
 * the queue layer cannot see it. Connecting to a closed port needs no Redis:
 * a refused connection proves that the driver loaded. Queue only: without the
 * driver a Worker retries in a tight loop and would hang the run.
 */
it('connects BullMQ queues through ioredis', async () => {
  const { getOrCreateQueue } = await import('./index');

  const error = await new Promise<Error>((resolve) => {
    getOrCreateQueue('driver-check').on('error', resolve);
  });

  expect(error).toMatchObject({ code: 'ECONNREFUSED' });
});
