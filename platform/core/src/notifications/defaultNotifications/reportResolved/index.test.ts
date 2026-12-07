import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicProfile } from '@openpeepshq/common/types';

vi.mock('@openpeepshq/core/notifications', () => ({
  maybeCreateNotification: vi.fn(async () => undefined),
}));

import reportResolved from './index';
import { maybeCreateNotification } from '@openpeepshq/core/notifications';

const reporter: PublicProfile = { id: 'reporter-1' } as never;

describe('reportResolved handler', () => {
  beforeEach(() => {
    vi.mocked(maybeCreateNotification).mockReset().mockResolvedValue(undefined);
  });

  it('declares the reportResolved notification type on the reportResolved event', () => {
    expect(reportResolved.type).toBe('reportResolved');
    expect(reportResolved.event).toBe('reportResolved');
  });

  it('notifies the reporter with a neutral actionTaken flag', async () => {
    await reportResolved.eventHandler(reporter, { actionTaken: true });
    expect(maybeCreateNotification).toHaveBeenCalledTimes(1);
    expect(maybeCreateNotification).toHaveBeenCalledWith(reporter, {
      type: 'reportResolved',
      data: { actionTaken: true },
    });
  });

  it('keeps the neutral flag for a reviewed-no-action outcome', async () => {
    await reportResolved.eventHandler(reporter, { actionTaken: false });
    expect(maybeCreateNotification).toHaveBeenCalledWith(reporter, {
      type: 'reportResolved',
      data: { actionTaken: false },
    });
  });

  describe('pushRenderer', () => {
    const notification = (actionTaken: boolean) =>
      ({
        id: 'n-1',
        type: 'reportResolved',
        data: { actionTaken },
      }) as never;

    it('says action was taken for an action outcome', async () => {
      const { title, options } = await reportResolved.pushRenderer(
        notification(true),
      );
      expect(title).toMatch(/action/i);
      expect(options.body).toMatch(/action/i);
    });

    it('says the report was reviewed for a no-action outcome', async () => {
      const { title, options } = await reportResolved.pushRenderer(
        notification(false),
      );
      expect(title).toMatch(/reviewed/i);
      expect(options.body).toMatch(/no further action/i);
    });

    it('stays neutral (no moderator identity) for malformed data', async () => {
      const { title } = await reportResolved.pushRenderer({
        id: 'n-2',
        type: 'reportResolved',
        data: undefined,
      } as never);
      expect(title).toMatch(/reviewed/i);
    });
  });
});
