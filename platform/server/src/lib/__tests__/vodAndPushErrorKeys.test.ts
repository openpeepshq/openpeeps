import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiEndpoint as vodPostEndpoint } from '../../api/openpeeps/core/v1/streaming/vod/POST';
import { apiEndpoint as pushDeleteEndpoint } from '../../api/openpeeps/core/v1/accounts/current/push-subscriptions/[pushSubscriptionId]/DELETE';
import { ensureAccount } from '#lib/auth';
import {
  ensureStreamingJob,
  parseLocalStorageUrl,
} from '@openpeepshq/core/media';
import {
  deletePushSubscription,
  findPushSubscription,
  listPushSubscriptionsByAccount,
} from '@openpeepshq/core/pushSubscriptions';

// Unit tests for the errorKey paths introduced in #2472 on the VOD POST and
// push-subscription DELETE routes: the 400/403 thrown here must carry their
// translation keys on the wire, not just the raw English message. The route
// logic runs unmocked; storage, queue, and push-subscription stores are
// mocked.

vi.mock('#lib/auth', () => ({
  ensureLocalProfile: vi.fn(async () => undefined),
  ensureAccount: vi.fn(),
}));
vi.mock('@openpeepshq/core/media', () => ({
  ensureStreamingJob: vi.fn(),
  parseLocalStorageUrl: vi.fn(),
}));
vi.mock('@openpeepshq/core/pushSubscriptions', () => ({
  listPushSubscriptionsByAccount: vi.fn(),
  findPushSubscription: vi.fn(),
  deletePushSubscription: vi.fn(),
}));

const event = { context: {} } as never;

describe('vod POST — errorKey paths (#2472)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(parseLocalStorageUrl).mockResolvedValue(null);
  });

  it('throws 400 with errorKey validation.vod.url for a non-storage url', async () => {
    const err = await vodPostEndpoint
      .handle({
        body: { url: 'https://cdn.example.com/video.mp4' },
        query: {},
        event,
      } as never)
      .catch((e: unknown) => e);

    expect(err).toMatchObject({ status: 400 });
    expect((err as { errorKey: string }).errorKey).toBe('validation.vod.url');
  });

  it('creates the streaming job for a storage url', async () => {
    vi.mocked(parseLocalStorageUrl).mockResolvedValue('storage-1');
    vi.mocked(ensureStreamingJob).mockResolvedValue({
      id: 'job1',
    } as never);

    const res = await vodPostEndpoint.handle({
      body: { url: '/media/storage-1/v.mp4' },
      query: {},
      event,
    } as never);

    expect(ensureStreamingJob).toHaveBeenCalledWith('storage-1');
    expect(res).toMatchObject({ id: 'job1' });
  });
});

describe('push-subscription DELETE — errorKey paths (#2472)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ensureAccount).mockReturnValue({ id: 'a1' } as never);
    vi.mocked(listPushSubscriptionsByAccount).mockResolvedValue([
      { id: 'sub1' },
    ] as never);
  });

  it('throws 403 with errorKey error.forbidden for another account subscription', async () => {
    vi.mocked(listPushSubscriptionsByAccount).mockResolvedValue([
      { id: 'sub-other' },
    ] as never);

    const err = await pushDeleteEndpoint
      .handle({
        param: { pushSubscriptionId: 'sub1' },
        query: {},
        event,
      } as never)
      .catch((e: unknown) => e);

    expect(err).toMatchObject({ status: 403 });
    expect((err as { errorKey: string }).errorKey).toBe('error.forbidden');
    expect(deletePushSubscription).not.toHaveBeenCalled();
  });

  it('deletes an owned subscription', async () => {
    vi.mocked(findPushSubscription).mockResolvedValue({ id: 'sub1' } as never);

    const res = await pushDeleteEndpoint.handle({
      param: { pushSubscriptionId: 'sub1' },
      query: {},
      event,
    } as never);

    expect(res).toEqual({ success: true });
    expect(deletePushSubscription).toHaveBeenCalledWith('sub1');
  });
});
