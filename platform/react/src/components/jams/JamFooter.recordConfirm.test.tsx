/** @vitest-environment jsdom */
/**
 * Web pin for the stop-recording confirm gate (issue #1994, Phase 2·D):
 * while recording, the record button must open the in-app confirm dialog
 * (not `window.confirm`) and only stop on confirm — cancel performs no stop
 * request. The real `useFooterControls` promise-gate runs; only the shared
 * hook, livekit, and dialog chrome are stubbed.
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JamFooter } from './JamFooter';
import { lookup } from '../../test/i18nLookup';

const h = vi.hoisted(() => ({
  startRecording: vi.fn(async () => ({ id: 'rec-start' })),
  stopRecording: vi.fn(async () => ({ id: 'rec-stop' })),
  onSuccess: vi.fn(),
  onError: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('@livekit/components-react', () => ({
  useParticipants: () => [],
  useRoomContext: () => ({}),
  useTrackToggle: () => ({ enabled: false, toggle: async () => {} }),
}));
vi.mock('livekit-client', () => ({
  Track: { Source: { ScreenShare: 'screen-share' } },
}));
vi.mock('../../i18n', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    lookup(key) ?? opts?.defaultValue ?? key,
}));
vi.mock('../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    client: {},
    openpeepsApi: {
      startRecordingAction: () => h.startRecording,
      stopRecordingAction: () => h.stopRecording,
      useWaitingRoomStream: () => [],
    },
  }),
}));
vi.mock('../../push', () => ({
  subscribePushNotifications: () => Promise.resolve(),
}));
vi.mock('../server-data', () => ({
  useServerInfo: () => ({
    vapid: { publicKey: 'vapid' },
    jams: { livekit: { recordingEnabled: true } },
  }),
}));
vi.mock('../layout/ToastProvider', () => ({
  useToast: () => ({
    success: h.onSuccess,
    error: h.onError,
    info: h.showToast,
  }),
}));
vi.mock('./JamContext', () => ({
  useJamContext: () => ({ jamEvent: { name: 'Test Jam' } }),
}));
vi.mock('./JamDeviceSelectors', () => ({
  JamAudioOutputSelector: () => null,
  JamCameraSelector: () => null,
  JamMicSelector: () => null,
}));
vi.mock('./JamReactionMenu', () => ({
  JamReactionMenu: () => null,
}));
vi.mock('./JamToolbarButton', () => ({
  JamToolbarButton: ({
    action,
    title,
    disabled,
    children,
  }: {
    action?: () => void;
    title?: string;
    disabled?: boolean;
    children?: ReactNode;
  }) =>
    createElement(
      'button',
      { type: 'button', title, disabled, onClick: action },
      children,
    ),
}));
vi.mock('./LeaveCloseButton', () => ({
  LeaveCloseButton: () => null,
}));
vi.mock('../../hooks/jams/useJamFooterControls', () => ({
  useJamChatUnread: () => ({ hasNewMessages: false, clear: () => {} }),
  // Mirrors the shared hook's gate contract: while recording, `toggleRecording`
  // awaits `confirmStopRecording` (the component's in-app dialog gate) before
  // stopping — so the component's dialog wiring is what these cases pin.
  useJamFooterControls: (args: {
    confirmStopRecording: () => Promise<boolean>;
  }) => ({
    isModerator: true,
    isRecording: true,
    recordingLabel: 'Stop recording',
    recordingEnabled: true,
    handRaised: false,
    busy: false,
    participantCount: 1,
    waitingRoomCount: 0,
    sendReactionEmoji: () => {},
    toggleRecording: async () => {
      if (!(await args.confirmStopRecording())) return;
      h.stopRecording();
      h.onSuccess(lookup('jams.recording.stopped') ?? '');
    },
    raiseHand: () => {},
  }),
}));
vi.mock('@openpeepshq/react-ui', () => ({
  Blur: () => null,
  SquareStop: () => createElement('span', null, 'stop-icon'),
  Dialog: ({ children }: { children?: ReactNode }) =>
    createElement('div', { 'data-testid': 'stop-confirm-dialog' }, children),
  DialogContent: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  DialogHeader: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  DialogTitle: ({ children }: { children?: ReactNode }) =>
    createElement('h2', null, children),
  DialogActions: ({
    actionLabel,
    cancelLabel,
    onAction,
    onCancel,
  }: {
    actionLabel?: ReactNode;
    cancelLabel?: ReactNode;
    onAction: () => void;
    onCancel?: () => void;
  }) =>
    createElement(
      'div',
      null,
      createElement(
        'button',
        {
          type: 'button',
          'data-testid': 'stop-confirm-cancel',
          onClick: onCancel,
        },
        cancelLabel,
      ),
      createElement(
        'button',
        {
          type: 'button',
          'data-testid': 'stop-confirm-action',
          onClick: onAction,
        },
        actionLabel,
      ),
    ),
}));

const footerProps = {
  chatOpen: false,
  onToggleChat: () => {},
  peopleOpen: false,
  onTogglePeople: () => {},
  detailsOpen: false,
  onToggleDetails: () => {},
  speakerDeviceId: undefined,
  speakerEnabled: false,
  onSpeakerChange: () => {},
  onToggleSpeaker: () => {},
  blur: false,
  onToggleBlur: () => {},
};

// Two microtask ticks (not one) because the confirm gate is a chained
// promise: `toggleRecording` awaits `confirmStopRecording`, and resolving
// that promise schedules the continuation of the awaited body. With
// `IS_REACT_ACT_ENVIRONMENT` set, `act` then flushes the resulting
// state updates so assertions see the settled UI.
const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

describe('JamFooter stop-recording confirm gate', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  const mount = () => {
    const el = document.createElement('div');
    container = el;
    document.body.appendChild(el);
    act(() => {
      root = createRoot(el);
      root.render(createElement(JamFooter, footerProps));
    });
  };

  const recordButton = () =>
    Array.from(container?.querySelectorAll('button') ?? []).find(
      (b) => b.title === 'Stop recording',
    );

  beforeEach(() => {
    h.startRecording.mockClear();
    h.stopRecording.mockClear();
    h.onSuccess.mockClear();
    h.onError.mockClear();
    h.showToast.mockClear();
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
  });

  it('opens the in-app confirm dialog when stopping a recording', async () => {
    mount();

    act(() => {
      recordButton()?.click();
    });
    await flush();

    const dialog = container?.querySelector(
      '[data-testid="stop-confirm-dialog"]',
    );
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain(lookup('jams.recording.stopConfirm'));
    expect(h.stopRecording).not.toHaveBeenCalled();
  });

  it('cancel performs no stop request', async () => {
    mount();

    act(() => {
      recordButton()?.click();
    });
    await flush();

    act(() => {
      container
        ?.querySelector('[data-testid="stop-confirm-cancel"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();

    expect(h.stopRecording).not.toHaveBeenCalled();
    expect(
      container?.querySelector('[data-testid="stop-confirm-dialog"]'),
    ).toBeNull();
  });

  it('confirm stops the recording and closes the dialog', async () => {
    mount();

    act(() => {
      recordButton()?.click();
    });
    await flush();

    act(() => {
      container
        ?.querySelector('[data-testid="stop-confirm-action"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();

    expect(h.stopRecording).toHaveBeenCalledTimes(1);
    expect(
      container?.querySelector('[data-testid="stop-confirm-dialog"]'),
    ).toBeNull();
  });
});
