import { describe, expect, it, vi } from 'vitest';
import type { EmailGlobals, Json } from '@openpeepshq/common/types';

vi.mock('@openpeepshq/core/email', () => ({
  registerEmailRenderer: vi.fn(),
}));

import { registerEmailRenderer } from '@openpeepshq/core/email';
import { registerDefaultEmailTemplates } from '../../index';
import { reactEmailRenderer } from '../../renderer';
import reportResolvedTemplate from './index';

const globals = {
  communityConfig: {
    info: { name: 'Test Community', contactEmail: 'team@example.com' },
    theme: { light: { logoSmall: 'https://example.com/logo.png' } },
  },
  serverData: { rootUrl: 'https://example.com' },
  i18nContext: {
    i18n: {},
    t: (key: string, opts?: Record<string, string>) =>
      Object.entries(opts ?? {}).reduce(
        (text, [name, value]) => `${text} ${name}=${value}`,
        key,
      ),
  },
  timeZone: 'UTC',
} as unknown as EmailGlobals;

// No sender profile: a moderator resolved the report, so the recipient is the
// reporter and there is no second profile whose identity could leak into the
// wording.
const notification = (actionTaken?: boolean) =>
  ({
    id: 'notification-1',
    profileId: 'reporter',
    type: 'reportResolved',
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-10-01T10:00:00.000Z',
    recipientProfile: {
      id: 'reporter',
      handle: 'reporter',
      displayName: 'Reporter',
    },
    data: { actionTaken },
  }) as unknown as Record<string, Json>;

const render = (actionTaken?: boolean) =>
  reactEmailRenderer(reportResolvedTemplate)({
    to: 'reporter@example.com',
    template: 'notification-reportResolved',
    globals,
    locals: notification(actionTaken),
  });

describe('report outcome notification email', () => {
  it('registers the notification-reportResolved template id', () => {
    registerDefaultEmailTemplates();
    const ids = vi
      .mocked(registerEmailRenderer)
      .mock.calls.map(([templateId]) => templateId);
    expect(ids).toContain('notification-reportResolved');
  });

  it('uses the action-taken subject and body when action was taken', async () => {
    const { subject, html } = await render(true);
    expect(subject).toBe('emails.reportResolved.actionTakenTitle');
    expect(html).toContain('emails.reportResolved.actionTakenTitle');
    expect(html).toContain('emails.reportResolved.body');
    expect(html).not.toContain('emails.reportResolved.reviewedTitle');
  });

  it('uses the reviewed subject and body when no action was taken', async () => {
    const { subject, html } = await render(false);
    expect(subject).toBe('emails.reportResolved.reviewedTitle');
    expect(html).toContain('emails.reportResolved.reviewedTitle');
    expect(html).not.toContain('emails.reportResolved.actionTakenTitle');
  });

  it('falls back to the reviewed wording for malformed notice data', async () => {
    const { subject, html } = await render(undefined);
    expect(subject).toBe('emails.reportResolved.reviewedTitle');
    expect(html).not.toContain('emails.reportResolved.actionTakenTitle');
  });
});
