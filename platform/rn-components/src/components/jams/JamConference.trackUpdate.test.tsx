/**
 * Regression test for #1808 (mid-Jam remote camera renders a blank tile on
 * React Native until the viewer rejoins).
 *
 * Root cause: `useTracks` (from `@livekit/components-react`) derives its list
 * from `trackReferencesObservable`, which re-emits only on a fixed room-event
 * set that omits `TrackSubscribed` / `TrackUnsubscribed` / `TrackMuted` /
 * `TrackUnmuted`. Enabling a remote camera mid-session mutates the publication
 * in place (`publication.track` is set, `publication.isMuted` is cleared) and
 * emits exactly those four events, so without the `updateOnlyOn` override the
 * `useTracks` state keeps its stale placeholder and the tile never flips to
 * video.
 *
 * This test pins the fix at the source: both in-call `useTracks` consumers —
 * the participant layout and the observer grid — must request those four
 * events so the track references recompute (and re-emit) when a remote camera
 * is (un)subscribed or (un)muted. The real `JamConference` runs against the
 * real `livekit-client` constants; the surrounding Jam surface is stubbed.
 */
import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { RoomEvent, Track } from 'livekit-client';

// The four events the fix adds. Kept as the assertion target so a rename or
// drop is caught even if the call sites move.
const MID_SESSION_EVENTS = [
  RoomEvent.TrackSubscribed,
  RoomEvent.TrackUnsubscribed,
  RoomEvent.TrackMuted,
  RoomEvent.TrackUnmuted,
] as const;

type UseTracksCall = {
  sources: unknown;
  options?: { onlySubscribed?: boolean; updateOnlyOn?: readonly string[] };
};

let useObserver = false;
const useTracksCalls: UseTracksCall[] = [];

// Real `RoomEvent` / `Track` are kept (via requireActual in the livekit-client
// mock below) so the constants the components pass match the ones asserted on.
jest.mock('react-native', () => {
  const passthrough = (name: string) => (props: { children?: unknown }) =>
    React.createElement(name, null, props.children);
  return { View: passthrough('View') };
});

jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('livekit-client', () => {
  const actual = jest.requireActual('livekit-client');
  return { ...actual };
});

// `useTracks` is the unit under test: capture what each consumer requests.
jest.mock('@livekit/react-native', () => ({
  isTrackReference: (track: unknown) =>
    !!track &&
    typeof track === 'object' &&
    'publication' in track &&
    (track as { publication?: unknown }).publication !== undefined,
  useTracks: (sources: unknown, options?: UseTracksCall['options']) => {
    useTracksCalls.push({ sources, options });
    return [];
  },
  useRoomContext: () => ({}),
  useRemoteParticipants: () => [],
  AudioSession: {
    selectAudioOutput: jest.fn().mockResolvedValue(undefined),
    setAppleAudioConfiguration: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('@openpeepshq/react', () => ({
  JamEventsProvider: ({ children }: { children: unknown }) =>
    React.createElement('JamEventsProvider', null, children),
  useJamObserver: () => useObserver,
  useDropLateAudio: () => undefined,
  useJamContext: () => ({ jamEvent: { name: 'Test Jam' } }),
  useJamLocalSettings: () => [{}, jest.fn()],
}));

jest.mock('@openpeepshq/common', () => ({
  truncateText: (text: string) => text,
}));

jest.mock('../../hooks/index', () => ({
  useWindowSize: () => ({
    windowWidth: 400,
    windowHeight: 800,
    isMediumScreenOrLarger: false,
  }),
}));

jest.mock('../ui/themed-text', () => ({
  ThemedText: ({ children }: { children?: unknown }) =>
    React.createElement('ThemedText', null, children),
}));

// Leaf UI is stubbed so only the two useTracks consumers in the real
// JamConference / JamParticipantConference run.
const leaf = () => null;
jest.mock('./JamVideoLayout', () => ({ JamVideoLayout: leaf }));
jest.mock('./JamObserverShell', () => ({
  JamObserverShell: ({ children }: { children: unknown }) =>
    React.createElement('JamObserverShell', null, children),
}));
jest.mock('./JamChatDrawer', () => ({ JamChatDrawer: leaf }));
jest.mock('./JamDetailsDrawer', () => ({ JamDetailsDrawer: leaf }));
jest.mock('./JamPeopleDrawer', () => ({ JamPeopleDrawer: leaf }));
jest.mock('./JamDesktopFooter', () => ({ JamDesktopFooter: leaf }));
jest.mock('./JamFooter', () => ({
  JamFooter: leaf,
  useThemedToastConfig: () => ({}),
}));
jest.mock('./JamRoomIndicators', () => ({
  JamNetworkQuality: leaf,
  JamObserverBanner: leaf,
  JamRecordingIndicator: leaf,
  JamsBannerStack: ({ children }: { children: unknown }) =>
    React.createElement('JamsBannerStack', null, children),
}));

const { JamConference } = require('./JamConference');

const renderConference = (observer: boolean) => {
  useObserver = observer;
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(JamConference));
  });
  return () => {
    act(() => {
      renderer.unmount();
    });
  };
};

describe('JamConference useTracks mid-session events (#1808)', () => {
  beforeEach(() => {
    useTracksCalls.length = 0;
  });

  const expectMidSessionEvents = () => {
    // Exactly one useTracks consumer is mounted per mode.
    expect(useTracksCalls).toHaveLength(1);
    const updateOnlyOn = useTracksCalls[0]!.options?.updateOnlyOn;
    expect(updateOnlyOn).toBeDefined();
    for (const event of MID_SESSION_EVENTS) {
      expect(updateOnlyOn).toContain(event);
    }
  };

  it('participant layout re-reads tracks on remote camera (un)subscribe / (un)mute', () => {
    const unmount = renderConference(false);
    expectMidSessionEvents();
    // The participant list keeps camera placeholders so the tile exists to
    // flip to video (onlySubscribed is false).
    expect(useTracksCalls[0]!.options?.onlySubscribed).toBe(false);
    unmount();
  });

  it('observer grid re-reads tracks on remote camera (un)subscribe / (un)mute', () => {
    const unmount = renderConference(true);
    expectMidSessionEvents();
    unmount();
  });

  it('keeps the Camera source selected (placeholder + screen share)', () => {
    const unmount = renderConference(false);
    const sources = useTracksCalls[0]!.sources as Array<{
      source: Track.Source;
      withPlaceholder: boolean;
    }>;
    expect(sources).toContainEqual(
      expect.objectContaining({ source: Track.Source.Camera })
    );
    unmount();
  });
});
