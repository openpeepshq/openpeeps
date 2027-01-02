/** @vitest-environment jsdom */
/**
 * Copy pin for the moderator participant menu (issue #2574 round-2 suggestion
 * 1). The web `JamCallParticipant` offers a moderator-only menu whose "block"
 * entry (title + text), the confirm dialog title/body and the destructive
 * action all resolve `jams.participantMenu.blockFromJam` /
 * `jams.participants.blockConfirm`. There was no render test for it, so a
 * rename or value drift on either key would pass vacuously. `useT` resolves
 * against the shipped `en.json` and the `react-ui` primitives are thin
 * passthroughs, so the rendered copy is the real user-facing value — asserting
 * it against `en.json` pins it.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JamCallParticipant } from './JamCallParticipant';

// The real shipped locale, so the rendered copy pins the value the user
// actually sees — a renamed `jams.participantMenu.blockFromJam` key breaks here.
const en = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../../../i18n/src/locales/en.json'),
    'utf8',
  ),
) as Record<string, unknown>;

const lookup = (key: string): string | undefined => {
  let cur: unknown = en;
  for (const part of key.split('.')) {
    cur =
      cur && typeof cur === 'object'
        ? (cur as Record<string, unknown>)[part]
        : undefined;
  }
  return typeof cur === 'string' ? cur : undefined;
};

// Resolved once so the assertions read the shipped value, not a literal.
const blockFromJam = lookup('jams.participantMenu.blockFromJam')!;
const blockConfirm = lookup('jams.participants.blockConfirm')!;

vi.mock('../../i18n', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    lookup(key) ?? opts?.defaultValue ?? key,
}));

vi.mock('@livekit/components-react', async () => {
  const React = await import('react');
  return {
    TrackRefContext: React.createContext({}),
    VideoTrack: () => null,
    isTrackReference: () => false,
    useIsSpeaking: () => false,
    useRoomContext: () => ({}),
  };
});

vi.mock('lucide-react', () => {
  const Icon = () => null;
  return {
    AudioLines: Icon,
    Ban: Icon,
    Ellipsis: Icon,
    Hand: Icon,
    Mic: Icon,
    MicOff: Icon,
    Pin: Icon,
    WifiOff: Icon,
  };
});

// The block entry's `action` flips the confirm dialog open; the mock button
// invokes it on click so a test can drive the real handler (the Radix menu
// would only do so on a portal click).
vi.mock('@openpeepshq/react-ui', async () => {
  const React = await import('react');
  return {
    PopupMenu: (props: { children?: React.ReactNode }) =>
      React.createElement('div', { 'data-popup-menu': true }, props.children),
    PopupMenuButton: (props: {
      title?: string;
      text?: string;
      action?: unknown;
      icon?: unknown;
    }) =>
      React.createElement(
        'button',
        {
          type: 'button',
          title: props.title,
          'data-title': props.title,
          onClick: () =>
            typeof props.action === 'function' ? props.action() : undefined,
        },
        props.text ?? props.title ?? '',
      ),
    Dialog: (props: {
      open?: boolean;
      children?: React.ReactNode;
      onOpenChange?: (open: boolean) => void;
    }) =>
      props.open
        ? React.createElement('div', { 'data-dialog': 'open' }, props.children)
        : null,
    DialogContent: (props: { children?: React.ReactNode }) =>
      React.createElement('div', null, props.children),
    DialogHeader: (props: { children?: React.ReactNode }) =>
      React.createElement('div', null, props.children),
    DialogTitle: (props: { children?: React.ReactNode }) =>
      React.createElement('div', { 'data-dialog-title': true }, props.children),
    DialogActions: (props: {
      actionLabel?: string;
      cancelLabel?: string;
      onAction?: () => void;
      onCancel?: () => void;
    }) =>
      React.createElement('div', null, [
        React.createElement(
          'button',
          { type: 'button', 'data-dialog-action': 'cancel' },
          props.cancelLabel,
        ),
        React.createElement(
          'button',
          {
            type: 'button',
            'data-dialog-action': 'action',
            onClick: props.onAction,
          },
          props.actionLabel,
        ),
      ]),
  };
});

vi.mock('../../hooks/jams/useJamParticipant', () => ({
  useJamParticipantMute: () => async () => undefined,
  useJamParticipantRemove: () => async () => undefined,
}));

vi.mock('../layout/IdentityContext', () => ({
  useCurrentProfile: () => ({ id: 'me' }),
}));

vi.mock('../layout/ToastProvider', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

vi.mock('../profile', () => ({
  Avatar: () => null,
}));

vi.mock('./JamAnimatedEmoji', () => ({
  JamAnimatedEmoji: () => null,
}));

vi.mock('./JamContext', () => ({
  useJamContext: () => ({ jam: { moderators: ['me'] } }),
}));

vi.mock('./JamEventsContext', () => ({
  useJamEventsContext: () => ({
    ownReactions: [],
    reactionsForParticipant: () => [],
  }),
}));

vi.mock('./jamEventActions', () => ({
  participantTileProfile: () => ({
    id: 'remote-1',
    displayName: 'Remote Person',
    handle: 'remote',
  }),
}));

vi.mock('./useParticipantConnection', () => ({
  useConnectionLost: () => false,
}));

vi.mock('./useJamHands', () => ({
  useRaisedHands: () => new Set<string>(),
}));

const renderTile = () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root: Root | undefined;
  act(() => {
    root = createRoot(container);
    root.render(
      createElement(JamCallParticipant, {
        trackRef: {
          participant: {
            identity: 'remote',
            isLocal: false,
            isMicrophoneEnabled: true,
          },
          publication: { isMuted: false },
        } as never,
        size: 'size-40',
      }),
    );
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root?.unmount();
      });
      container.remove();
    },
  };
};

describe('JamCallParticipant moderator menu copy (web, #2574 round-2 #1)', () => {
  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('resolves the shipped blockFromJam value on the menu entry', () => {
    const { container, unmount } = renderTile();
    const blockEntry = container.querySelector(
      `button[data-title="${blockFromJam}"]`,
    ) as HTMLButtonElement | null;
    expect(blockEntry).not.toBeNull();
    // The menu entry renders the resolved value (not a raw key or defaultValue).
    expect(blockEntry!.textContent).toBe(blockFromJam);
    // The confirm dialog is closed until the entry is chosen.
    expect(container.querySelector('[data-dialog]')).toBeNull();
    unmount();
  });

  it('the confirm dialog shows blockFromJam title, blockConfirm body and blockFromJam action', () => {
    const { container, unmount } = renderTile();
    const blockEntry = container.querySelector(
      `button[data-title="${blockFromJam}"]`,
    ) as HTMLButtonElement | null;
    expect(blockEntry).not.toBeNull();
    act(() => {
      blockEntry!.click();
    });
    // Dialog is now open.
    expect(container.querySelector('[data-dialog="open"]')).not.toBeNull();
    // Title and destructive action resolve blockFromJam.
    expect(container.querySelector('[data-dialog-title]')?.textContent).toBe(
      blockFromJam,
    );
    expect(
      container.querySelector('[data-dialog-action="action"]')?.textContent,
    ).toBe(blockFromJam);
    // Body resolves blockConfirm — the pin that fails on a value drift.
    expect(container.textContent).toContain(blockConfirm);
    unmount();
  });
});
