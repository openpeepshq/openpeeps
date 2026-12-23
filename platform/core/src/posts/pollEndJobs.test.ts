import { expect, it, vi } from 'vitest';
import { validateJobOptions } from '../testUtils/validateJobOptions';

const queue = vi.hoisted(() => ({
  remove: vi.fn(async () => undefined),
  add: vi.fn(),
}));

vi.mock('../jobs', () => ({ queueAndWorker: () => [() => queue, vi.fn()] }));
vi.mock('../events', () => ({ hub: {} }));
vi.mock('./finders', () => ({}));

import { schedulePollEnd } from './pollEndJobs';

it('schedules poll-end with options BullMQ accepts', async () => {
  const expiresAt = new Date(Date.now() + 60_000).toISOString();

  await schedulePollEnd('post-1', expiresAt);

  expect(queue.add).toHaveBeenCalledTimes(1);
  const [, data, opts] = queue.add.mock.calls[0];
  expect(data).toEqual({ postId: 'post-1', expiresAt });
  expect(() => validateJobOptions(opts)).not.toThrow();
});
