import { describe, expect, it, vi } from 'vitest';
import type { EmailGlobals, Json } from '@openpeepshq/common/types';

vi.mock('@openpeepshq/core/email', () => ({
  registerEmailRenderer: vi.fn(),
}));

import { reactEmailRenderer } from '../../renderer';
import template from './index';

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

const notification = (withPost: boolean) =>
  ({
    id: 'notification-1',
    profileId: 'member',
    type: 'mention',
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-10-01T10:00:00.000Z',
    recipientProfile: {
      id: 'member',
      handle: 'member',
      displayName: 'Member',
    },
    senderProfile: { id: 'ada', handle: 'ada', displayName: 'Ada' },
    post: withPost
      ? {
          id: 'post-1',
          type: 'note',
          profile: { id: 'ada', handle: 'ada', displayName: 'Ada' },
          data: { type: 'note', content: 'Nice work, @member' },
        }
      : undefined,
  }) as unknown as Record<string, Json>;

const render = (withPost: boolean) =>
  reactEmailRenderer(template)({
    to: 'member@example.com',
    template: 'notification-mention',
    globals,
    locals: notification(withPost),
  });

describe('mention notification email', () => {
  it('uses the mention subject with sender and community', async () => {
    const { subject } = await render(true);

    expect(subject).toContain('emails.mention.subject');
    expect(subject).toContain('profileName=Ada');
    expect(subject).toContain('communityName=Test Community');
  });

  it('renders the mention body and the post CTA', async () => {
    const { html } = await render(true);

    expect(html).toContain('emails.mention.body');
    expect(html).toContain('profileName=Ada');
    expect(html).toContain('emails.mention.cta');
    // The post embed is present when a post is attached; the mention handle
    // renders as a profile link from the markdown.
    expect(html).toContain('Nice work,');
    expect(html).toContain('https://example.com/@member');
  });

  it('covers the base layout path (Html/Head/Body/Preview)', async () => {
    const { html } = await render(false);

    // BaseEmailLayout renders Html -> Head/Preview/Body; a major bump that
    // dropped any of those surfaces would drop these markers.
    expect(html).toContain('<html');
    expect(html).toContain('<head');
    // The preview text carries the mention body copy.
    expect(html).toContain('emails.mention.body');
    // BaseEmailLayout shows the community logo and the settings footer.
    expect(html).toContain('https://example.com/logo.png');
    expect(html).toContain('https://example.com/settings');
  });
});
