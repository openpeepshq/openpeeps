/**
 * Wiring test for the camera tile: a remote camera renders through
 * `RemoteVideoView` with the tile's `useFirstFrameRecovery` wired to its
 * `onDimensionsChange`, so a first mid-Jam camera publish that never puts a
 * frame on screen is re-subscribed (#1808). Local cameras keep LiveKit's
 * mirrored `VideoTrack` and are never re-subscribed.
 *
 * The real `JamCallParticipant` and the real `useFirstFrameRecovery` run;
 * only the module surfaces the test cannot load under jest are stubbed
 * (react-native, `@livekit/react-native`, `livekit-client`, the native video
 * view, `@openpeepshq/react`, i18n, toast, `react-native-sound`, icons,
 * dropdown/button UI, connection and theme hooks, avatar). The `.wav` asset
 * in the overlay needs an explicit mock because jest cannot require audio
 * files.
 */

const React = require('react');
const ReactTestRenderer = require('react-test-renderer');
const {
  FIRST_FRAME_TIMEOUT_MS,
  RESUBSCRIBE_GAP_MS,
} = require('./useFirstFrameRecovery');

jest.mock('react-native-sound', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    setVolume: jest.fn(),
    play: jest.fn(),
    release: jest.fn(),
  })),
}));

jest.mock(
  '../../assets/audio/click-notification.wav',
  () => 'click-notification.wav',
  { virtual: true }
);

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Pressable: (props: {
    accessibilityLabel?: string;
    onPress?: () => void;
    children?: unknown;
  }) =>
    React.createElement(
      'Pressable',
      {
        accessibilityLabel: props.accessibilityLabel,
        onPress: props.onPress,
      },
      props.children
    ),
  StyleSheet: {
    absoluteFill: { position: 'absolute', inset: 0 },
    create: (o: Record<string, unknown>) => o,
  },
  View: (props: { style?: unknown; className?: string; children?: unknown }) =>
    React.createElement('View', null, props.children),
}));

jest.mock('@livekit/react-native', () => ({
  VideoTrack: ({ mirror }: { mirror: boolean }) =>
    React.createElement('VideoTrack', { mirror }),
  isTrackReference: (ref: { publication?: unknown }) => !!ref.publication,
  useIsSpeaking: () => false,
  useRoomContext: () => ({ localParticipant: {} }),
}));

jest.mock('livekit-client', () => ({
  // The tile narrows with `instanceof`; a fake with `setSubscribed` is remote.
  RemoteTrackPublication: {
    [Symbol.hasInstance]: (value: { setSubscribed?: unknown }) =>
      typeof value?.setSubscribed === 'function',
  },
}));

jest.mock('./RemoteVideoView', () => ({
  RemoteVideoView: (props: { onDimensionsChange: unknown }) =>
    React.createElement('RemoteVideoView', props),
}));

jest.mock('@openpeepshq/react', () => ({
  useCurrentProfile: () => ({ id: 'me' }),
  participantTileProfile: () => null,
  useJamContext: () => ({ jam: { moderators: ['me'] } }),
  useJamEventsContext: () => ({
    ownReactions: [],
    reactionsForParticipant: () => [],
  }),
  useJamParticipantMute: () => jest.fn(async () => undefined),
  useJamParticipantRemove: () => jest.fn(async () => undefined),
  useRaisedHands: () => new Set(),
}));

// The real shipped locale, so the "block" copy assertions pin the value the
// user actually sees — a renamed `jams.participantMenu.blockFromJam` key or a
// reworded `jams.participants.blockConfirm` value breaks here (round-2 #1).
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      const loc = jest.requireActual('../../../../i18n/src/locales/en.json');
      const resolved = key
        .split('.')
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown> | undefined)?.[part],
          loc
        );
      if (typeof resolved === 'string') return resolved;
      return String(key).replace(/\{\{(\w+)\}\}/g, (_m: string, n: string) =>
        String(opts?.[n] ?? '')
      );
    },
  }),
}));

jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: { show: jest.fn() },
}));

jest.mock('../icons/index', () => {
  const icon = (name: string) => () => React.createElement(name);
  return {
    AudioLinesIcon: icon('AudioLinesIcon'),
    BanIcon: icon('BanIcon'),
    EllipsisIcon: icon('EllipsisIcon'),
    HandIcon: icon('HandIcon'),
    MicIcon: icon('MicIcon'),
    MicOffIcon: icon('MicOffIcon'),
    PinIcon: icon('PinIcon'),
    WifiOffIcon: icon('WifiOffIcon'),
  };
});

jest.mock('../ui/dropdown-menu', () => ({
  DropdownMenu: (props: { children?: unknown }) =>
    React.createElement('DropdownMenu', null, props.children),
  DropdownMenuContent: (props: { children?: unknown }) =>
    React.createElement('DropdownMenuContent', null, props.children),
  DropdownMenuGroup: (props: { children?: unknown }) =>
    React.createElement('DropdownMenuGroup', null, props.children),
  DropdownMenuItem: (props: { children?: unknown; onPress?: () => void }) =>
    React.createElement(
      'DropdownMenuItem',
      { onPress: props.onPress },
      props.children
    ),
  DropdownMenuTrigger: (props: { children?: unknown }) =>
    React.createElement('DropdownMenuTrigger', null, props.children),
}));

jest.mock('../ui/themed-text', () => ({
  ThemedText: (props: { children?: unknown; className?: string }) =>
    React.createElement(
      'ThemedText',
      { className: props.className },
      props.children
    ),
}));

jest.mock('../ui/button', () => ({
  Button: (props: { children?: unknown; accessibilityLabel?: string }) =>
    React.createElement(
      'Button',
      { accessibilityLabel: props.accessibilityLabel },
      props.children
    ),
}));

jest.mock('../../lib/utils', () => ({
  cn: (...classes: Array<string | false | undefined>) =>
    classes.filter(Boolean).join(' '),
}));

jest.mock('../profile/Avatar', () => ({
  ProfileAvatar: () => React.createElement('ProfileAvatar'),
}));

jest.mock('./useParticipantConnection', () => ({
  useConnectionLost: () => false,
}));

jest.mock('../../theme/useThemeOpacity', () => ({
  useThemeOpacity: () => ({
    background: () => ({ backgroundColor: 'rgba(0, 0, 0, 0.7)' }),
  }),
}));

const { JamCallParticipant } = require('./JamCallParticipant');

type Publication = {
  trackSid: string;
  isMuted: boolean;
  isEnabled: boolean;
  track?: object;
  setSubscribed?: jest.Mock;
};

const remotePublication = (overrides: Partial<Publication> = {}) => ({
  trackSid: 'track-1',
  isMuted: false,
  isEnabled: true,
  track: {},
  setSubscribed: jest.fn(),
  ...overrides,
});

const renderTile = (publication: Publication, isLocal = false) => {
  const trackRef = {
    participant: {
      identity: isLocal ? 'me' : 'remote',
      isLocal,
      isMicrophoneEnabled: true,
      connectionQuality: 1, // ConnectionQuality.Good
    },
    publication,
  } as never;
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      React.createElement(JamCallParticipant, {
        trackRef,
        size: 'size-full',
      })
    );
  });
  return tree;
};

const advance = (ms: number) =>
  ReactTestRenderer.act(() => {
    jest.advanceTimersByTime(ms);
  });

describe('JamCallParticipant camera tile wiring', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('re-subscribes a remote camera that puts no frame on screen', () => {
    const publication = remotePublication();
    const tree = renderTile(publication);
    expect(tree.root.findAllByType('VideoTrack')).toHaveLength(0);
    advance(FIRST_FRAME_TIMEOUT_MS + RESUBSCRIBE_GAP_MS);
    expect(publication.setSubscribed.mock.calls).toEqual([[false], [true]]);
    tree.unmount();
  });

  it('leaves a remote camera alone once a real frame renders', () => {
    const publication = remotePublication();
    const tree = renderTile(publication);
    ReactTestRenderer.act(() => {
      tree.root
        .findByType('RemoteVideoView')
        .props.onDimensionsChange({ nativeEvent: { width: 640, height: 480 } });
    });
    advance(FIRST_FRAME_TIMEOUT_MS * 4);
    expect(publication.setSubscribed).not.toHaveBeenCalled();
    tree.unmount();
  });

  it('re-subscribes an unmuted remote camera whose track never arrived', () => {
    const publication = remotePublication({ track: undefined });
    const tree = renderTile(publication);
    expect(tree.root.findAllByType('RemoteVideoView')).toHaveLength(0);
    advance(FIRST_FRAME_TIMEOUT_MS + RESUBSCRIBE_GAP_MS);
    expect(publication.setSubscribed.mock.calls).toEqual([[false], [true]]);
    tree.unmount();
  });

  it('never re-subscribes a muted camera', () => {
    const publication = remotePublication({ isMuted: true });
    const tree = renderTile(publication);
    advance(FIRST_FRAME_TIMEOUT_MS * 4);
    expect(publication.setSubscribed).not.toHaveBeenCalled();
    tree.unmount();
  });

  it("renders the local camera mirrored through LiveKit's VideoTrack", () => {
    const tree = renderTile(
      remotePublication({ setSubscribed: undefined }),
      true
    );
    expect(tree.root.findByType('VideoTrack').props.mirror).toBe(true);
    expect(tree.root.findAllByType('RemoteVideoView')).toHaveLength(0);
    expect(() => advance(FIRST_FRAME_TIMEOUT_MS * 4)).not.toThrow();
    tree.unmount();
  });

  // Round-2 #1: the "block from jam" confirm surface resolves against the
  // shipped `en.json`, so a renamed `jams.participantMenu.blockFromJam` key or
  // a reworded `jams.participants.blockConfirm` value fails here instead of
  // passing vacuously (the old identity `t` mock returned the raw key).
  it('block-from-jam confirm alert uses the shipped blockFromJam / blockConfirm values', () => {
    const en = jest.requireActual('../../../../i18n/src/locales/en.json');
    const get = (loc: unknown, key: string) =>
      key
        .split('.')
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown> | undefined)?.[part],
          loc
        );
    const blockFromJam = get(en, 'jams.participantMenu.blockFromJam');
    const blockConfirm = get(en, 'jams.participants.blockConfirm');
    expect(typeof blockFromJam).toBe('string');
    expect(typeof blockConfirm).toBe('string');

    const { Alert } = require('react-native') as {
      Alert: { alert: jest.Mock };
    };
    Alert.alert.mockClear();
    const tree = renderTile(remotePublication());
    // The moderator menu renders; find the "block" entry (BanIcon) and press it.
    const blockItem = tree.root.find(
      (node) => !!node.props.onPress && node.findAllByType('BanIcon').length > 0
    );
    ReactTestRenderer.act(() => {
      blockItem.props.onPress();
    });
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    const [title, body, buttons] = Alert.alert.mock.calls[0];
    expect(title).toBe(blockFromJam);
    expect(body).toBe(blockConfirm);
    // Cancel + destructive confirm, the confirm resolving blockFromJam.
    expect(buttons).toHaveLength(2);
    expect(buttons[0].text).toBe(get(en, 'common.actions.cancel'));
    expect(buttons[0].style).toBe('cancel');
    expect(buttons[1].text).toBe(blockFromJam);
    expect(buttons[1].style).toBe('destructive');
    tree.unmount();
  });
});
