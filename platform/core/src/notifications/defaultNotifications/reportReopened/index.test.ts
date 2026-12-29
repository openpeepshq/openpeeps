import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@openpeepshq/core/notifications', () => ({
  maybeCreateNotification: vi.fn(async () => undefined),
}));
vi.mock('@openpeepshq/core/profiles', () => ({
  listProfilesWithCapabilities: vi.fn(async () => [{ id: 'mod-1' }]),
}));
vi.mock('../../../i18n', () => ({
  initI18nEmailContext: vi.fn(async () => ({
    i18n: {},
    t: (key: string, opts?: Record<string, string>) =>
      Object.entries(opts ?? {}).reduce(
        (text, [name, value]) => `${text} ${name}=${value}`,
        key,
      ),
  })),
}));
vi.mock('../../pushInvalidation', () => ({
  PUSH_INVALIDATE: { notifications: ['notifications'] },
}));

import reportReopened from './index';
import reportClosed from '../reportClosed';
import { maybeCreateNotification } from '@openpeepshq/core/notifications';
import { listProfilesWithCapabilities } from '@openpeepshq/core/profiles';

const notification = (over: Record<string, unknown> = {}) =>
  ({
    id: 'n-1',
    type: 'reportReopened',
    senderProfile: { handle: 'mod-one', displayName: 'Mod One' },
    data: {
      reportId: 'report-1',
      reportedHandle: 'spammer',
      comment: 'still spam',
    },
    ...over,
  }) as never;

describe('reportUpdated handlers (reportReopened / reportClosed)', () => {
  beforeEach(() => {
    vi.mocked(maybeCreateNotification).mockReset().mockResolvedValue(undefined);
    vi.mocked(listProfilesWithCapabilities).mockReset();
    vi.mocked(listProfilesWithCapabilities).mockResolvedValue([
      { id: 'mod-1' },
    ] as never);
  });

  it('listen on the reportUpdated event with transition-scoped handlers', () => {
    expect(reportReopened.event).toBe('reportUpdated');
    expect(reportClosed.event).toBe('reportUpdated');
    // Each module binds its own transition handler — `registerOnceHandler`
    // appends without deduping, so one shared handler on both modules would
    // run every emission twice and notify every moderator twice (#146
    // round-3). The registry → once-worker dispatch is pinned in
    // `../reportContext.registration.test.ts`.
    expect(reportReopened.eventHandler).not.toBe(reportClosed.eventHandler);
  });

  it('are default-on for in-app, push, and email', () => {
    for (const handler of [reportReopened, reportClosed]) {
      expect(handler.defaultSettings).toEqual({
        create: true,
        push: true,
        email: true,
      });
      expect(handler.requiredCapabilities).toEqual(['core-reports-read']);
    }
  });

  it('render the reopened push with subject and report deep link', async () => {
    const push = await reportReopened.pushRenderer(notification());
    expect(push.title).toContain('emails.reportReopened.subject');
    expect(push.title).toContain('reportedHandle=spammer');
    expect(push.options.body).toBe('still spam');
    expect(push.options.actions?.[0]?.action).toBe(
      'goto:/admin/moderation/reports/@spammer',
    );
    expect(push.options.actions?.[0]?.title).toBe('emails.reportReopened.cta');
  });

  it('render the closed push with moderator, resolution, and deep link', async () => {
    const push = await reportClosed.pushRenderer(
      notification({
        type: 'reportClosed',
        data: {
          reportId: 'report-1',
          reportedHandle: 'spammer',
          resolution: 'ban',
          comment: 'confirmed spam',
        },
      }),
    );
    expect(push.title).toContain('emails.reportClosed.subject');
    expect(push.title).toContain('moderatorName=Mod One');
    expect(push.title).toContain('reportedHandle=spammer');
    expect(push.options.body).toBe('confirmed spam');
    expect(push.options.actions?.[0]?.action).toBe(
      'goto:/admin/moderation/reports/@spammer',
    );
    expect(push.options.actions?.[0]?.title).toBe('emails.reportClosed.cta');
  });

  it('tolerate missing enrichment data (report deleted before render)', async () => {
    const push = await reportReopened.pushRenderer(
      notification({ data: { reportId: 'gone' } }),
    );
    expect(push.options.actions?.[0]?.action).toBe(
      'goto:/admin/moderation/reports/@',
    );
    expect(push.options.body).toBeUndefined();
  });
});
