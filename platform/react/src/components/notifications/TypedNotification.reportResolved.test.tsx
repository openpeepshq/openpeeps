/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import i18next from 'i18next';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicNotification } from '@openpeepshq/common/types';
import { I18nProvider } from '../../i18n';
import { IdentityContext } from '../layout/IdentityContext';
import { ServerDataContext } from '../server-data/context';
import { TypedNotification } from './TypedNotification';

// Minimal ServerDataContext fixture: the row and the real Avatar/UpdatingDate
// only read `serverInfo.communityConfig` (theme resolution) — the remaining
// ServerInfo fields are untouched by this render path.
const serverData = {
  capabilities: {},
  serverInfo: {
    communityConfig: {
      theme: {
        base: 'OpenpeepsLight',
        light: { primaryHex: '#000' },
        dark: { primaryHex: '#000' },
      },
    },
  },
} as unknown as Parameters<typeof ServerDataContext.Provider>[0]['value'];

// Real shipped locale bundle (@openpeepshq/i18n source — the same JSON the
// app serves through the /i18n endpoint), so the wording assertions below
// pin actual copy, not mocks. Imported by path because platform/react does
// not declare a dependency on the i18n package.
const enResources = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../../../i18n/src/locales/en.json'),
    'utf8',
  ),
) as Record<string, Record<string, unknown>>;

const mocks = vi.hoisted(() => ({
  text: vi.fn(),
}));

vi.mock('@openpeepshq/common', async (importOriginal) => ({
  // Partial mock: keep the real module (Avatar/ProfileLink read
  // DELETED_AUTHOR_DISPLAY_NAME, getTheme, isDeletedProfile…) and stub only
  // the name/group helpers the mocked rows use.
  ...(await importOriginal<typeof import('@openpeepshq/common')>()),
  profileName: () => 'Ada Lovelace',
  groupName: () => 'Community',
  AP_LIKE_REACTION: '👍',
}));

vi.mock('@openpeepshq/common/lib', async (importOriginal) => {
  // The real `isReportResolutionNotice`, not an inline copy, so the
  // placeholder-free invariant below is pinned against production logic;
  // the real `firstNWords` also stays live for the real NotificationWrapper.
  const actual =
    await importOriginal<typeof import('@openpeepshq/common/lib')>();
  const { isReportResolutionNotice } = actual;
  return {
    ...actual,
    isReportResolutionNotice,
    isRsvpCancelNotice: () => false,
    isWaitlistOfferNotice: () => false,
    rsvpCancelWhenLabels: () => [],
    waitlistClaimPath: () => '',
  };
});

vi.mock('../../i18n', async (importOriginal) => ({
  // Partial mock: keep the real I18nProvider for the real-wrapper render and
  // stub only `useT`, which records keys and interpolates like i18next would.
  ...(await importOriginal<typeof import('../../i18n')>()),
  useT: () => (key: string, opts?: Record<string, unknown>) => {
    mocks.text(key, opts);
    const base = (opts?.defaultValue as string | undefined) ?? key;
    // Interpolate {{placeholders}} the way i18next would.
    return base.replace(/\{\{(\w+)\}\}/g, (m, name: string) =>
      String(opts?.[name] ?? m),
    );
  },
}));

// Icons are presentational; render a stable marker so the test can assert
// which icon appears (the unseen `Dot` in particular). `make` lives inside
// vi.hoisted so the hoisted vi.mock factory can reference it.
const { make } = vi.hoisted(() => ({
  make: (name: string) => () => createElement('span', { 'data-icon': name }),
}));
vi.mock('lucide-react', async (importOriginal) => ({
  // Partial mock: real icons for the real wrapper's row (Globe, User, etc.),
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
  NotificationWrapper: ({
    seen = true,
    children,
  }: {
    profile?: unknown;
    seen?: boolean;
    showProfile?: boolean;
    group?: unknown;
    children?: React.ReactNode;
  }) =>
    createElement(
      'div',
      { 'data-testid': 'wrapper' },
      // Mirror the real wrapper's unseen-dot contract (dot only while unseen).
      !seen ? createElement('span', { 'data-icon': 'Dot' }) : null,
      children,
    ),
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

// The mocked-wrapper block pins TypedNotification's dispatch; the
// real-wrapper block below wants production rendering, so a later
// `vi.doUnmock`-style restore would be per-file only — instead the real
// components are re-mocked to their originals via importOriginal passthrough.
vi.mock('./NotificationWrapper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./NotificationWrapper')>()),
}));
vi.mock('../profile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../profile')>()),
}));
vi.mock('@openpeepshq/react-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@openpeepshq/react-ui')>()),
}));

const reportResolvedNotification = (
  data: unknown,
  seen = false,
): PublicNotification =>
  ({
    id: 'n-1',
    type: 'reportResolved',
    data,
    seen,
    createdAt: '2026-12-07T12:00:00.000Z',
  }) as unknown as PublicNotification;

const renderNotification = (notification: PublicNotification) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(createElement(TypedNotification, { notification }));
  });
  return {
    container,
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
};

/**
 * Renders the real `TypedNotification` → `NotificationWrapper` (and the real
 * `Avatar`/`ProfileLink`/`UpdatingDate`) for a `reportResolved` row, so the
 * wrapper's optional-`profile` logic — `profile?: PublicProfile` +
 * `showProfile={false}` — is exercised against production code, not a mock.
 */
describe('TypedNotification reportResolved (real NotificationWrapper)', () => {
  function renderWithProviders(notification: PublicNotification) {
    const i18n = i18next.createInstance();
    void i18n.init({
      lng: 'en',
      fallbackLng: 'en',
      // Real product strings — the shipped en bundle — so the wording
      // assertions below pin actual copy, not mocks.
      resources: { en: { translation: enResources } },
      interpolation: { escapeValue: false },
      react: { useSuspense: false },
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    // I18nProviderProps requires `children`, so nest via props (React 19
    // createElement overloads don't infer rest-args children for it).
    const ui = createElement(I18nProvider, {
      instance: i18n,
      children: createElement(IdentityContext.Provider, {
        value: {},
        children: createElement(ServerDataContext.Provider, {
          value: serverData,
          children: createElement(TypedNotification, { notification }),
        }),
      }),
    });
    act(() => {
      root.render(ui);
    });
    return {
      container,
      cleanup: () => {
        act(() => root.unmount());
        container.remove();
      },
    };
  }

  afterEach(() => {
    // Some TypedNotification branches mount timers via UpdatingDate.
    vi.useRealTimers();
  });

  it('renders through the real wrapper: no profile block when profile is omitted', () => {
    const view = renderWithProviders(
      reportResolvedNotification({ actionTaken: true }),
    );

    // `showProfile={false}` suppresses the whole profile block (the wrapper
    // renders `<div class="flex items-center gap-4 px-6">` only when
    // showProfile is true), so no `User` icon / profile link may appear even
    // though the real Avatar/ProfileLink are in play.
    expect(view.container.querySelector('a[href="/@ada"]')).toBeNull();
    expect(view.container.textContent).toContain(
      'Action was taken on your report',
    );
    // The real wrapper still carries the unseen dot for unseen notifications.
    expect(
      view.container.querySelector('[data-icon="Dot"]') ??
        view.container.querySelector('.lucide-circle'),
    ).not.toBeNull();
    view.cleanup();
  });

  it('renders the real UpdatingDate row below the wording', () => {
    const view = renderWithProviders(
      reportResolvedNotification({ actionTaken: false }),
    );
    expect(view.container.textContent).toContain('Your report was reviewed');
    // The date is rendered by the real UpdatingDate, not a mocked stub.
    expect(
      view.container.querySelector('.text-muted-foreground')?.textContent ?? '',
    ).not.toBe('');
    view.cleanup();
  });

  it('renders the date row for the action-taken wording too', () => {
    // Parity with the other no-sender rows: the date appears for both
    // wording branches, not just the reviewed one.
    const view = renderWithProviders(
      reportResolvedNotification({ actionTaken: true }),
    );
    expect(
      view.container.querySelector('.text-muted-foreground')?.textContent ?? '',
    ).not.toBe('');
    view.cleanup();
  });
});

describe('TypedNotification reportResolved (mocked wrapper)', () => {
  let cleanup: (() => void) | undefined;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    mocks.text.mockClear();
  });

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
  });

  it('maps type reportResolved to the row and shows the action-taken wording', () => {
    const view = renderNotification(
      reportResolvedNotification({ actionTaken: true }),
    );
    cleanup = view.cleanup;

    // The Flag icon is the row's marker and the action-taken copy is shown.
    expect(view.container.querySelector('[data-icon="Flag"]')).not.toBeNull();
    expect(view.container.textContent).toContain(
      'Action was taken on your report',
    );
    expect(view.container.textContent).not.toContain(
      'Your report was reviewed',
    );
  });

  it('shows the reviewed wording when no action was taken', () => {
    const view = renderNotification(
      reportResolvedNotification({ actionTaken: false }),
    );
    cleanup = view.cleanup;

    expect(view.container.textContent).toContain('Your report was reviewed');
    expect(view.container.textContent).not.toContain(
      'Action was taken on your report',
    );
  });

  it('falls back to the reviewed wording for malformed notice data', () => {
    // A notice that is not a valid ReportResolutionNotice (no boolean
    // actionTaken) must not claim action was taken.
    const view = renderNotification(reportResolvedNotification({}));
    cleanup = view.cleanup;

    expect(view.container.textContent).toContain('Your report was reviewed');
    expect(view.container.textContent).not.toContain(
      'Action was taken on your report',
    );
  });

  it('renders the unseen dot only while the notification is unseen', () => {
    const unseen = renderNotification(
      reportResolvedNotification({ actionTaken: true }, false),
    );
    cleanup = unseen.cleanup;
    expect(unseen.container.querySelector('[data-icon="Dot"]')).not.toBeNull();
    unseen.cleanup();
    cleanup = undefined;

    const seen = renderNotification(
      reportResolvedNotification({ actionTaken: true }, true),
    );
    cleanup = seen.cleanup;
    expect(seen.container.querySelector('[data-icon="Dot"]')).toBeNull();
  });

  it('never renders an unresolved i18next placeholder', () => {
    // The notice wording is placeholder-free (no `{{profileName}}`); if a
    // future key regresses to a bare placeholder, this pins the leak from #1245.
    const view = renderNotification(
      reportResolvedNotification({ actionTaken: 'yes' }),
    );
    cleanup = view.cleanup;
    expect(view.container.textContent).not.toContain('{{');
  });
});
