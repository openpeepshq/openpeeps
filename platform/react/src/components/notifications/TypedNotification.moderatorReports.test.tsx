/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicNotification } from '@openpeepshq/common/types';
import { TypedNotification } from './TypedNotification';

vi.mock('@openpeepshq/common', async (importOriginal) => ({
  // Partial mock: keep the real module (Avatar/ProfileLink read
  // DELETED_AUTHOR_DISPLAY_NAME, getTheme, isDeletedProfile…) and stub only
  // the name/group helpers the rows use.
  ...(await importOriginal<typeof import('@openpeepshq/common')>()),
  profileName: () => 'Ada Lovelace',
  groupName: () => 'Community',
  AP_LIKE_REACTION: '👍',
}));

vi.mock('@openpeepshq/common/lib', async (importOriginal) => {
  // The real guard stays live so the malformed-data case runs production
  // logic; the other notice helpers are stubbed for the shared wrapper.
  const actual =
    await importOriginal<typeof import('@openpeepshq/common/lib')>();
  return {
    ...actual,
    isRsvpCancelNotice: () => false,
    isWaitlistOfferNotice: () => false,
    rsvpCancelWhenLabels: () => [],
    waitlistClaimPath: () => '',
  };
});

vi.mock('../../i18n', async (importOriginal) => ({
  // TypedNotification reads its copy through `useT`; echo the default (or the
  // key) with interpolation, and record every call so assertions can pin the
  // key and the interpolation params the row passes (round-3 review finding
  // 4: the old echo-only stub passed whether or not `t` got `{profileName}`).
  ...(await importOriginal<typeof import('../../i18n')>()),
  useT: () => (key: string, opts?: Record<string, unknown>) => {
    tCalls.push([key, opts]);
    const base = (opts?.defaultValue as string | undefined) ?? key;
    return base.replace(/\{\{(\w+)\}\}/g, (m, name: string) =>
      String(opts?.[name] ?? m),
    );
  },
}));

// Icons are presentational; render a stable marker so the test can assert
// which icon appears (the unseen `Dot` in particular).
const { make, tCalls, wrapperProfiles } = vi.hoisted(() => ({
  make: (name: string) => () => createElement('span', { 'data-icon': name }),
  tCalls: [] as Array<[string, Record<string, unknown> | undefined]>,
  wrapperProfiles: [] as unknown[],
}));
vi.mock('lucide-react', async (importOriginal) => ({
  // data-icon stubs for the icons the assertions look for.
  ...(await importOriginal<typeof import('lucide-react')>()),
  AtSign: make('AtSign'),
  ChartColumnBig: make('ChartColumnBig'),
  Dot: make('Dot'),
  Flag: make('Flag'),
  Megaphone: make('Megaphone'),
  MessageSquare: make('MessageSquare'),
  Repeat: make('Repeat'),
  Reply: make('Reply'),
  Users: make('Users'),
}));

vi.mock('./NotificationWrapper', () => ({
  // Typed rows render inside this wrapper; a hook-free fake keeps the mocked
  // dispatch block independent of provider wiring (mirrors the mocked-wrapper
  // half of TypedNotification.reportResolved.test.tsx). The profile prop is
  // recorded so tests can pin that the sender identity is passed (round-3
  // review finding 1).
  NotificationWrapper: ({
    seen = true,
    profile,
    children,
  }: {
    profile?: unknown;
    seen?: boolean;
    showProfile?: boolean;
    group?: unknown;
    children?: React.ReactNode;
  }) => {
    wrapperProfiles.push(profile);
    return createElement(
      'div',
      { 'data-testid': 'wrapper' },
      // Mirror the real wrapper's unseen-dot contract (dot only while unseen).
      !seen ? createElement('span', { 'data-icon': 'Dot' }) : null,
      children,
    );
  },
}));

vi.mock('../conversations/ConversationMessageBubble', () => ({
  ConversationMessageBubble: () => null,
}));

vi.mock('../post/FeedPost', () => ({
  FeedPost: () => null,
}));

vi.mock('../post/types/event/CardEvent', () => ({
  CardEvent: () => null,
}));

vi.mock('../groups/GroupAvatar', () => ({
  GroupAvatar: () => null,
}));

const moderatorNotification = (
  type: string,
  data: unknown,
  seen = false,
): PublicNotification =>
  ({
    id: 'n-1',
    type,
    senderProfile: {
      id: 'sender-1',
      handle: 'ada',
      displayName: 'Ada Lovelace',
    },
    data,
    seen,
    createdAt: '2026-12-13T12:00:00.000Z',
  }) as unknown as PublicNotification;

// The mocked-wrapper block pins TypedNotification's dispatch (which type maps
// to which row); the fake wrapper keeps the render hook-free, matching the
// mocked-wrapper half of TypedNotification.reportResolved.test.tsx.
const renderNotification = (notification: PublicNotification) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(createElement(TypedNotification, { notification }));
  });
  return { container, root };
};

const roots: Root[] = [];
const containers: HTMLElement[] = [];

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  for (const root of roots) act(() => root.unmount());
  roots.length = 0;
  for (const c of containers) c.remove();
  containers.length = 0;
});

describe('TypedNotification moderator report rows (issue #146)', () => {
  beforeEach(() => {
    tCalls.length = 0;
    wrapperProfiles.length = 0;
  });

  it.each([
    [
      'reportCreated',
      'notification.reportCreated.text',
      'Ada Lovelace made a moderation report',
    ],
    [
      'reportReopened',
      'notification.reportReopened.text',
      'Ada Lovelace re-opened a moderation report',
    ],
    [
      'reportClosed',
      'notification.reportClosed.text',
      'Ada Lovelace closed a moderation report',
    ],
  ])(
    'dispatches %s to a typed row with interpolated sender copy',
    (type, key, copy) => {
      const { container, root } = renderNotification(
        moderatorNotification(type, { reportedHandle: 'reported-one' }),
      );
      roots.push(root);
      containers.push(container);
      // Pin the exact `t` call: key + `profileName` param (reportCreated /
      // reportResolved add `defaultValue` for the legacy unsendered shape —
      // see ReportResolved). A missing param would leak the literal
      // `{{profileName}}` into the feed (round-3 review findings 1 and 4 —
      // the old echo-only stub passed either way).
      const reportCall = tCalls.find(([k]) => k === key);
      expect(reportCall?.[1]).toMatchObject({ profileName: 'Ada Lovelace' });
      expect(container.textContent).toContain(copy);
      expect(container.textContent).not.toContain('{{profileName}}');
      // The sender profile goes to the wrapper so the avatar/name column
      // renders (finding 1: the mocked wrapper previously rendered nothing).
      expect(wrapperProfiles).toContainEqual({
        id: 'sender-1',
        handle: 'ada',
        displayName: 'Ada Lovelace',
      });
    },
  );

  it.each(['reportCreated', 'reportReopened', 'reportClosed'])(
    'shows the unseen dot only while unseen (%s)',
    (type) => {
      const seen = renderNotification(moderatorNotification(type, {}, true));
      roots.push(seen.root);
      containers.push(seen.container);
      const unseen = renderNotification(moderatorNotification(type, {}, false));
      roots.push(unseen.root);
      containers.push(unseen.container);

      const icons = (el: HTMLElement) =>
        Array.from(el.querySelectorAll('[data-icon]')).map((n) =>
          n.getAttribute('data-icon'),
        );
      expect(icons(seen.container)).not.toContain('Dot');
      expect(icons(unseen.container)).toContain('Dot');
    },
  );

  it.each(['reportCreated', 'reportReopened', 'reportClosed'])(
    'renders the flag marker (%s)',
    (type) => {
      const { container, root } = renderNotification(
        moderatorNotification(type, {}),
      );
      roots.push(root);
      containers.push(container);
      expect(container.querySelector('[data-icon="Flag"]')).not.toBeNull();
    },
  );
});
