/**
 * Join-Jam affordance for signed-in attendees on the single event page
 * (issue #1815). The RN `FullEvent` previously rendered a Join/Start button
 * only for the host or a jam moderator, so an attendee on a *live* jam had no
 * way to join from this screen. This locks in the attendee button: it appears
 * only when the user is signed in, LiveKit is enabled, and the jam is active;
 * it is mutually exclusive with the host/moderator button; and pressing it
 * navigates to the JamSession (the same route CardEvent uses), leaving all
 * auth/capacity/moderation gating to JamSession -> JamRoom.
 *
 * FullEvent is a large composite, so every external import is mocked (node
 * jest env, no native modules) — mirroring MessageInThread.test.tsx. Only the
 * jam-section decision tree under test is exercised; the surrounding feed /
 * tabs / share UI render inert mocks.
 */
import { type ReactNode } from 'react';
import ReactTestRenderer from 'react-test-renderer';

// --- shared mutable state read by the module mocks (mock* = hoisting-safe) --
let mockJamState: { active: boolean } | undefined;
let mockProfile: { id: string; displayName?: string; handle?: string } | null =
  { id: 'u-1', displayName: 'Att', handle: 'att' };
let mockCanManageRsvps = false;
let mockCanModerateJam = false;
const mockNavigate = jest.fn();
const mockClient = { posts: { exportRsvps: jest.fn() } };
const mockUseServerInfo = jest.fn(() => ({
  jams: { livekit: { enabled: true } },
}));
const mockUpdatePostAction = jest.fn(async () => ({}));

// --- react-native: host elements render as plain host tags ----------------
jest.mock('react-native', () => {
  const React = require('react');
  const make = (tag: string) => (props: { children?: ReactNode }) =>
    React.createElement(tag, null, props.children);
  // forwards props so the tappable Jam URL's a11y/press handlers are testable
  const makeTouchable = (tag: string) => (props: { children?: ReactNode }) =>
    React.createElement(tag, props, props.children);
  return {
    View: make('View'),
    Pressable: make('Pressable'),
    TouchableOpacity: makeTouchable('TouchableOpacity'),
    Image: make('Image'),
    Share: { share: jest.fn() },
  };
});

// --- i18n: resolve keys to their defaultValue -----------------------------
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? _key,
  }),
}));

// --- openpeeps context + server info --------------------------------------
// `useEventDisplayTimeZone` is stubbed as a thin pass-through over these two
// mocked values, so the RN suite exercises the same contract as the real hook:
// profile settings -> community default -> event zone; no device-zone tier.
let mockProfileSettingsTimeZone: string | undefined = undefined;
const setProfileSettingsTimeZone = (timeZone?: string) => {
  mockProfileSettingsTimeZone = timeZone;
};
let mockCommunityDefaultTimeZone: string | undefined = undefined;
const setCommunityDefaultTimeZone = (timeZone?: string) => {
  mockCommunityDefaultTimeZone = timeZone;
};
jest.mock('@openpeepshq/react', () => {
  return {
    useOpenpeeps: () => ({
      currentProfile: mockProfile,
      openpeepsApi: {
        rsvpManageAction: () => ({}),
        useJamAttendance: () => ({ isSuccess: false, data: [] }),
        useJamState: () => ({ data: mockJamState }),
        usePostRecordings: () => ({ data: [] }),
        usePostContext: () => ({ data: undefined }),
        updatePostAction: () => mockUpdatePostAction,
      },
      client: mockClient,
    }),
    useServerInfo: mockUseServerInfo,
    // Pass-through over the mocked tiers, gated by Intl's own IANA check —
    // the ESM @openpeepshq/common dist cannot be required under the jest node
    // env, so this mirrors eventDisplayTimeZone's isIanaTimeZone gate only.
    useEventDisplayTimeZone: (eventTimeZone?: string | null) => {
      const isIana = (tz?: string | null): tz is string => {
        if (!tz) return false;
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      };
      return (
        (isIana(mockProfileSettingsTimeZone)
          ? mockProfileSettingsTimeZone
          : undefined) ??
        (isIana(mockCommunityDefaultTimeZone)
          ? mockCommunityDefaultTimeZone
          : undefined) ??
        (isIana(eventTimeZone) ? eventTimeZone : undefined)
      );
    },
  };
});

// --- shared (pure) helpers -------------------------------------------------
jest.mock('@openpeepshq/common', () => ({
  buildThreads: (posts: unknown[]) => (Array.isArray(posts) ? posts : []),
}));
// Real source (issue #383) for the two jam/event predicates the mocks must NOT
// fake: `requireActual` bypasses the `@openpeepshq/common/lib` mock below and
// loads the real `postHelpers` so the tests exercise the actual implementation
// rather than a copy that would silently diverge. The ESM `dist` barrel can't be
// parsed under Jest's CJS runtime, so the source file is required. Loaded once
// (shared by both entries) so the deep relative path appears only once.
const realPostHelpers = jest.requireActual(
  '../../../../../../common/src/lib/postHelpers'
);
jest.mock('@openpeepshq/common/lib', () => ({
  availableSpots: () => null,
  canAccessJamRecordings: () => false,
  canModerateJam: () => mockCanModerateJam,
  canManageEventRsvps: () => mockCanManageRsvps,
  canViewJamAttendees: () => false,
  // Real predicate (issue #383): primary organizer or a co-organizer may edit
  // the event / start its jam.
  canEditPostOrEvent: realPostHelpers.canEditPostOrEvent,
  // Real predicate (issue #383): a `jam.moderators` member or the event's
  // organizer / a co-organizer may open the room — same as the web twin.
  canStartJam: realPostHelpers.canStartJam,
  normalizeEventDataForSave: (event?: unknown) => event,
  effectiveEventTimes: (event?: { start?: string }) =>
    event?.start ? { start: event.start } : {},
  eventTimeZoneOptions: (timeZone?: string | null) => {
    if (typeof timeZone !== 'string') return {};
    try {
      new Intl.DateTimeFormat('en-US', { timeZone });
      return { timeZone };
    } catch {
      return {};
    }
  },
  formatEventClockTime: () => '',
  formatEventRecurrence: () => '',
  listRsvpOccurrences: () => [],
  parseOccurrenceQuery: () => null,
  rsvpExportFilename: () => 'rsvp.csv',
}));

// --- navigation ------------------------------------------------------------
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: (...args: unknown[]) => mockNavigate(...args),
  }),
}));
jest.mock('@react-navigation/native-stack', () => ({}));

// --- native third-party modules (no native impl in node) ------------------
jest.mock('react-native-fs', () => ({ default: { CachesDirectoryPath: '' } }));
jest.mock('@react-native-clipboard/clipboard', () => ({
  __esModule: true,
  default: { setString: jest.fn(), getString: jest.fn() },
}));
jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: { show: jest.fn() },
}));
jest.mock('@gorhom/bottom-sheet', () => ({
  BottomSheetModal: () => null,
}));

// --- local modules (state stores, sheets, utils, constants) ---------------
jest.mock('../../../../stores/useNewConversationStore', () => ({
  useNewConversationStore: () => ({ setContt: jest.fn() }),
}));
jest.mock('../../../../hooks/use-controlled-sheet', () => ({
  useControlledSheet: () => ({ current: {} }),
}));
jest.mock('../../../../lib/utils', () => ({
  profileName: (p?: { displayName?: string; handle?: string }) =>
    p?.displayName ?? p?.handle ?? '',
  groupName: (g?: { name?: string }) => g?.name ?? '',
  truncateText: (s: string, n: number) => (s ? s.slice(0, n) : ''),
  canManageEventRsvps: () => mockCanManageRsvps,
}));
jest.mock('../../../../lib/constants', () => ({
  BASE_URL: 'https://openpeeps.org',
}));
jest.mock('../../../../lib/downloadFile', () => ({
  downloadDocument: jest.fn(),
}));

// --- ui primitives ---------------------------------------------------------
// Each factory is self-contained (React.createElement) because jest.mock
// factories run during hoisted import resolution, before top-level consts.
jest.mock('../../../ui/themed-text', () => {
  const React = require('react');
  return {
    ThemedText: (props: { children?: ReactNode }) =>
      React.createElement('Text', null, props.children),
  };
});
jest.mock('../../../ui/themed-view', () => {
  const React = require('react');
  return {
    ThemedView: (props: { children?: ReactNode }) =>
      React.createElement('View', null, props.children),
  };
});
jest.mock('../../../ui/button', () => {
  const React = require('react');
  // forwards props (incl. onPress/className) to a host View so the button is
  // findable, pressable, and carries the styling under test.
  return {
    Button: (props: {
      children?: ReactNode;
      className?: string;
      size?: string;
      onPress?: () => void;
    }) =>
      React.createElement(
        'View',
        {
          className: props.className,
          size: props.size,
          onPress: props.onPress,
        },
        props.children
      ),
  };
});
jest.mock('../../../ui/dropdown-menu', () => {
  const React = require('react');
  const V = (p: { children?: ReactNode }) =>
    React.createElement('View', null, p.children);
  return {
    DropdownMenu: V,
    DropdownMenuContent: V,
    DropdownMenuGroup: V,
    DropdownMenuTrigger: V,
    DropdownMenuItem: () => null,
  };
});
jest.mock('../../../ui/tabs', () => {
  const React = require('react');
  const V = (p: { children?: ReactNode }) =>
    React.createElement('View', null, p.children);
  return { Tabs: V, TabsList: V, TabsTrigger: V, TabsContent: V };
});

// --- sibling components (render inert) ------------------------------------
jest.mock('../../../profile/Avatar', () => ({ ProfileAvatar: () => null }));
jest.mock('../../../profile/ProfileFromId', () => ({
  ProfileFromId: () => null,
}));
jest.mock('../../../profile/index', () => ({
  ReportProfileOrPostModal: () => null,
}));
jest.mock('../../../custom/date/updating-date', () => ({
  UpdatingDate: () => null,
}));
jest.mock('../../../custom/modals/common', () => ({
  BaseSheet: () => null,
  SheetFooter: () => null,
}));
jest.mock('../../../profile/ProfileSelector', () => ({
  ProfileSelector: () => null,
}));
jest.mock('../../pieces/VideoPlayer', () => ({ VideoPlayer: () => null }));
jest.mock('../../pieces/EventOccurrenceList', () => ({
  EventOccurrenceList: () => null,
}));
jest.mock('../../pieces/EventRsvpList', () => ({
  EventRsvpList: () => null,
}));
jest.mock('../../../markdown/index', () => ({
  OpenpeepsMarkdown: () => null,
}));
jest.mock('../../../icons/index', () => ({
  MoreVerticalIcon: () => null,
  ShareIcon: () => null,
  DownloadIcon: () => null,
  Trash2Icon: () => null,
  MapPinIcon: () => null,
  LinkIcon: () => null,
  PhoneCallIcon: () => null,
  Link2Icon: () => null,
  SendIcon: () => null,
  PencilIcon: () => null,
  FlagIcon: () => null,
}));

// The components barrel (EventRsvpButton, ReplyBox, ShareMenu, useNewPostModal, ...)
jest.mock('../../index', () => ({
  EventMenu: () => null,
  EventRsvpButton: () => null,
  ReplyBox: () => null,
  ShareMenu: () => null,
  ThreadedFeed: () => null,
  useNewPostModal: () => ({ openNewPost: jest.fn() }),
}));

import Clipboard from '@react-native-clipboard/clipboard';
import Toast from 'react-native-toast-message';
import { FullEvent } from './FullEvent';

type TreeNode = {
  type: string;
  props?: Record<string, unknown>;
  children?: (string | TreeNode)[];
};

// A "Join Jam" button is the host View that carries the label AND forwards
// onPress (only Button does). Search deepest-first so the button itself — not
// an ancestor container that merely contains the label — is returned.
function joinButton(node: TreeNode): TreeNode | undefined {
  if (node.type !== 'View') return undefined;
  const kids = (node.children || []).filter(
    (c): c is TreeNode => typeof c !== 'string'
  );
  for (const c of kids) {
    const found = joinButton(c);
    if (found) return found;
  }
  if (typeof node.props?.onPress !== 'function') return undefined;
  return JSON.stringify(node.children || []).includes('Join Jam')
    ? node
    : undefined;
}

// The tappable Jam URL: the only TouchableOpacity exposed as a link.
function jamUrlLink(node: TreeNode): TreeNode | undefined {
  if (
    node.type === 'TouchableOpacity' &&
    node.props?.accessibilityRole === 'link'
  )
    return node;
  for (const c of node.children || []) {
    const found = typeof c === 'string' ? undefined : jamUrlLink(c);
    if (found) return found;
  }
  return undefined;
}

const BASE_POST = {
  id: 'post-1',
  profile: { id: 'owner-1', displayName: 'Owner' },
  visibility: 'public',
  // `image` set so the header uses a remote URI instead of require()ing a
  // local placeholder PNG (jest's node env cannot parse binary assets).
  data: {
    type: 'event',
    name: 'Meetup',
    jam: true,
    image: 'https://openpeeps.org/img/pic.svg',
  },
};

function render(
  post: unknown,
  occurrence?: string
): ReactTestRenderer.ReactTestRenderer {
  mockNavigate.mockClear();
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <FullEvent post={post as never} occurrence={occurrence} />
    );
  });
  return tree;
}

beforeEach(() => {
  mockJamState = undefined;
  mockProfile = { id: 'u-1', displayName: 'Att', handle: 'att' };
  mockProfileSettingsTimeZone = undefined;
  mockCommunityDefaultTimeZone = undefined;
  mockCanManageRsvps = false;
  mockCanModerateJam = false;
  mockUpdatePostAction.mockClear();
  mockUseServerInfo.mockReset();
  mockUseServerInfo.mockReturnValue({ jams: { livekit: { enabled: true } } });
});

test('1. signed-in attendee, live jam, livekit on -> Join Jam button navigates to JamSession', () => {
  mockJamState = { active: true };
  const tree = render(BASE_POST, 'occ-1');
  const json = JSON.stringify(tree.toJSON());
  expect(json).toContain('Join Jam');
  expect(json).not.toContain('Start jam'); // attendee never sees the host block
  const button = joinButton(tree.toJSON() as unknown as TreeNode);
  expect(button).toBeDefined();
  // Pressing it navigates to the jam session with the occurrence (CardEvent parity).
  ReactTestRenderer.act(() => {
    (button!.props?.onPress as () => void)();
  });
  expect(mockNavigate).toHaveBeenCalledWith('JamSession', {
    jamId: 'post-1',
    occurrence: 'occ-1',
  });
  // Button styling matches the host button on this screen (review suggestion #2):
  // full width, default size — not the inline `size="sm"` of CardEvent.
  expect(button!.props?.className).toBe('mt-2 w-full');
  expect(button!.props?.size).toBeUndefined();
  tree.unmount();
});

test('2. signed out (no profile) -> no Join Jam button', () => {
  mockJamState = { active: true };
  mockProfile = null;
  const tree = render(BASE_POST);
  const json = JSON.stringify(tree.toJSON());
  expect(json).not.toContain('Join Jam');
  tree.unmount();
});

test('3. jam not started (jamState inactive) -> no Join Jam button for attendee', () => {
  mockJamState = { active: false };
  const tree = render(BASE_POST);
  const json = JSON.stringify(tree.toJSON());
  expect(json).not.toContain('Join Jam');
  expect(json).not.toContain('Start jam'); // attendee, not host
  tree.unmount();
});

test('4. jam ended -> no Join Jam button (ended jam reports inactive state)', () => {
  mockJamState = { active: false };
  const tree = render(BASE_POST);
  const json = JSON.stringify(tree.toJSON());
  expect(json).not.toContain('Join Jam');
  tree.unmount();
});

test('5. livekit disabled on server -> no Join Jam button', () => {
  mockJamState = { active: true };
  mockUseServerInfo.mockReturnValue({ jams: { livekit: { enabled: false } } });
  const tree = render(BASE_POST);
  const json = JSON.stringify(tree.toJSON());
  expect(json).not.toContain('Join Jam');
  tree.unmount();
});

test('6. host, live jam -> host Join Jam shown (single; attendee block gated off)', () => {
  mockJamState = { active: true };
  // Host: currentProfile.id === post.profile.id
  const hostPost = { ...BASE_POST, profile: { id: 'u-1', displayName: 'Me' } };
  const tree = render(hostPost);
  const json = JSON.stringify(tree.toJSON());
  expect(json).toContain('Join Jam');
  const button = joinButton(tree.toJSON() as unknown as TreeNode);
  expect(button).toBeDefined();
  // Only the host button renders; the attendee block is mutually exclusive.
  expect(json.match(/Join Jam/g)).toHaveLength(1);
  expect(button!.props?.className).toBe('mt-2 w-full');
  tree.unmount();
});

test('7. button is a pure navigation trigger — capacity gated in JamSession, not here', () => {
  mockJamState = { active: true };
  // FullEvent has no capacity/attendee model; JamSession → JamRoom owns that gate.
  // The button simply navigates regardless of room capacity.
  const tree = render(BASE_POST);
  const json = JSON.stringify(tree.toJSON());
  expect(json).toContain('Join Jam');
  const button = joinButton(tree.toJSON() as unknown as TreeNode);
  expect(button).toBeDefined();
  ReactTestRenderer.act(() => {
    (button!.props?.onPress as () => void)();
  });
  expect(mockNavigate).toHaveBeenCalledWith('JamSession', {
    jamId: 'post-1',
    occurrence: undefined,
  });
  tree.unmount();
});

// Issue #383: a co-organizer (not the post owner, not a moderator) has
// `core-posts-update` via the `collaborator` relationship, so the host-side
// Join jam button must surface to them on a live jam — the defect was that
// only the primary owner saw the host-side button. The inactive "Start jam"
// state is also surfaced: a co-organizer is a room opener, so `createJamToken`
// accepts them even though they are not in `jam.moderators` (post-merge
// rework of #383).
test('6b. co-organizer, jam not started -> Start jam shown (a co-organizer can open the room)', () => {
  mockJamState = { active: false };
  const coPost = {
    ...BASE_POST,
    data: { ...BASE_POST.data, coOrganizers: ['u-1'] },
  };
  const tree = render(coPost);
  const json = JSON.stringify(tree.toJSON());
  // Co-organizer sees Start (they can open the room) but not Join (not live).
  expect(json).toContain('Start jam');
  expect(json).not.toContain('Join Jam');
  tree.unmount();

  // The same event, but the viewer is *not* the co-organizer: no jam controls.
  const otherPost = {
    ...BASE_POST,
    data: { ...BASE_POST.data, coOrganizers: ['co-1'] },
  };
  const otherTree = render(otherPost);
  const otherJson = JSON.stringify(otherTree.toJSON());
  expect(otherJson).not.toContain('Start jam');
  expect(otherJson).not.toContain('Join Jam');
  otherTree.unmount();
});

test('6c. co-organizer, live jam -> exactly one Join Jam (host-side; attendee block gated off)', () => {
  mockJamState = { active: true };
  const coPost = {
    ...BASE_POST,
    data: { ...BASE_POST.data, coOrganizers: ['u-1'] },
  };
  const tree = render(coPost);
  const json = JSON.stringify(tree.toJSON());
  // The host-side block (canEdit) shows the Join Jam; the attendee block is
  // mutually exclusive via `!canEdit`, so exactly one CTA renders (round-12
  // review suggestion #2).
  expect(json).toContain('Join Jam');
  expect(json.match(/Join Jam/g)).toHaveLength(1);
  expect(json).not.toContain('Start jam');
  const button = joinButton(tree.toJSON() as unknown as TreeNode);
  expect(button).toBeDefined();
  tree.unmount();
});

test('6d. co-organizer, livekit disabled -> unavailable notice (no Start/Join button)', () => {
  mockJamState = { active: false };
  mockUseServerInfo.mockReturnValue({ jams: { livekit: { enabled: false } } });
  const coPost = {
    ...BASE_POST,
    data: { ...BASE_POST.data, coOrganizers: ['u-1'] },
  };
  const tree = render(coPost);
  const json = JSON.stringify(tree.toJSON());
  // canEdit is true, so the co-organizer still sees the host-side block, which
  // degrades to the LiveKit-unavailable notice when jams are off.
  expect(json).toContain('LiveKit is not connected');
  expect(json).not.toContain('Join Jam');
  expect(json).not.toContain('Start jam');
  tree.unmount();
});

test('6e. primary organizer, jam not started -> Start jam unchanged (pre-#383 behavior)', () => {
  mockJamState = { active: false };
  // Host: currentProfile.id === post.profile.id. The Start branch is gated on
  // `iAmModerator || isPrimaryOrganizer`, so the organizer keeps their
  // existing Start button (round-12 review: owner behavior unchanged).
  const hostPost = { ...BASE_POST, profile: { id: 'u-1', displayName: 'Me' } };
  const tree = render(hostPost);
  const json = JSON.stringify(tree.toJSON());
  expect(json).toContain('Start jam');
  expect(json).not.toContain('Join Jam');
  tree.unmount();
});

test('6f. jam moderator (not organizer), jam not started -> Start jam unchanged', () => {
  mockJamState = { active: false };
  mockCanModerateJam = true;
  // A jam moderator who is neither the organizer nor a co-organizer: their
  // Start button comes from `canStartJam` reading `jam.moderators` (real data
  // path, issue #383). `mockCanModerateJam` still drives the host-side block
  // and the Join/Start surface.
  const modPost = {
    ...BASE_POST,
    data: { ...BASE_POST.data, jam: { moderators: ['u-1'] } },
  };
  const tree = render(modPost);
  const json = JSON.stringify(tree.toJSON());
  expect(json).toContain('Start jam');
  expect(json).not.toContain('Join Jam');
  tree.unmount();
});

// Tappable Jam URL (issue #2063): the URL text on a jam event opens the
// in-app JamSession instead of being inert text.
describe('tappable Jam URL', () => {
  const link = (tree: ReactTestRenderer.ReactTestRenderer) =>
    jamUrlLink(tree.toJSON() as unknown as TreeNode);

  test('8. jam event -> URL renders as an accessible link with a tap target', () => {
    const tree = render(BASE_POST);
    const row = link(tree);
    expect(row).toBeDefined();
    expect(row!.props?.accessibilityLabel).toBe("Open this event's jam");
    expect(row!.props?.activeOpacity).toBe(0.7);
    expect(JSON.stringify(row!.children)).toContain('openpeeps.org/events');
    tree.unmount();
  });

  test('9. press forwards the occurrence, and omits it at the base view', () => {
    const occTree = render(BASE_POST, 'occ-1');
    ReactTestRenderer.act(() => {
      (link(occTree)!.props?.onPress as () => void)();
    });
    expect(mockNavigate).toHaveBeenCalledWith('JamSession', {
      jamId: 'post-1',
      occurrence: 'occ-1',
    });
    occTree.unmount();

    const baseTree = render(BASE_POST);
    ReactTestRenderer.act(() => {
      (link(baseTree)!.props?.onPress as () => void)();
    });
    expect(mockNavigate).toHaveBeenCalledWith('JamSession', {
      jamId: 'post-1',
      occurrence: undefined,
    });
    baseTree.unmount();
  });

  test('10. long-press copies the full web URL and confirms with a toast', () => {
    const tree = render(BASE_POST, 'occ-1');
    ReactTestRenderer.act(() => {
      (link(tree)!.props?.onLongPress as () => void)();
    });
    expect(Clipboard.setString).toHaveBeenCalledWith(
      'https://openpeeps.org/events/post-1/jam?occurrence=occ-1'
    );
    expect(Toast.show).toHaveBeenCalledWith({
      type: 'success',
      text1: 'Link copied to clipboard',
    });
    tree.unmount();
  });

  test('11. non-jam event -> no tappable Jam URL', () => {
    const tree = render({
      ...BASE_POST,
      data: { ...BASE_POST.data, jam: false },
    });
    expect(link(tree)).toBeUndefined();
    tree.unmount();
  });
});

// Display time zone (issue #2129): FullEvent resolves the viewer's zone via
// useEventDisplayTimeZone (profile settings -> community default -> event
// zone) and appends the "in your time zone" suffix whenever the resolved zone
// is a resolvable zone that differs from the event's own zone.
describe('event display time zone', () => {
  const timedPost = {
    ...BASE_POST,
    data: {
      ...BASE_POST.data,
      timeZone: 'America/New_York',
      start: '2026-06-15T14:30:00Z',
    },
  };

  test('12. profile settings time zone differing from the event zone -> suffix renders', () => {
    setProfileSettingsTimeZone('Europe/Berlin');
    const tree = render(timedPost);
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('in your time zone');
    expect(json).toContain('(Europe/Berlin)');
    tree.unmount();
  });

  test('13. display zone matching the event zone -> no suffix', () => {
    setProfileSettingsTimeZone('America/New_York');
    const tree = render(timedPost);
    const json = JSON.stringify(tree.toJSON());
    expect(json).not.toContain('in your time zone');
    tree.unmount();
  });

  test('14. no profile settings time zone -> falls back to event zone, no suffix', () => {
    setProfileSettingsTimeZone(undefined);
    const tree = render(timedPost);
    const json = JSON.stringify(tree.toJSON());
    expect(json).not.toContain('in your time zone');
    tree.unmount();
  });

  test('15. community default time zone used when the profile has none -> suffix renders', () => {
    setProfileSettingsTimeZone(undefined);
    setCommunityDefaultTimeZone('Europe/Berlin');
    const tree = render(timedPost);
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('in your time zone');
    expect(json).toContain('(Europe/Berlin)');
    tree.unmount();
  });

  test('16. unresolvable zones -> no suffix and no zone label', () => {
    setProfileSettingsTimeZone('Not/AZone');
    const tree = render({
      ...timedPost,
      data: { ...timedPost.data, timeZone: undefined },
    });
    const json = JSON.stringify(tree.toJSON());
    expect(json).not.toContain('in your time zone');
    expect(json).not.toContain('Not/AZone');
    tree.unmount();
  });

  test('17. invalid profile zone ignored, community default wins -> suffix renders', () => {
    setProfileSettingsTimeZone('Not/AZone');
    setCommunityDefaultTimeZone('Europe/Berlin');
    const tree = render(timedPost);
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('in your time zone');
    expect(json).toContain('(Europe/Berlin)');
    expect(json).not.toContain('Not/AZone');
    tree.unmount();
  });
});

// Co-organizer tab (issue #383, review S1): the RN screen must expose the
// same management surface as the web FullEvent — a "Co-organizers" tab for
// anyone who can manage RSVPs (primary organizer, co-organizer, or an
// update-capable role), listing the current co-organizers with a Remove /
// Step-down action, plus the Add control.
describe('co-organizer tab', () => {
  // The public post surface hydrates co-organizer UUIDs into full profiles at
  // `post.coOrganizers` (not `post.data.coOrganizers`, the raw `string[]`), so
  // the fixture mirrors that shape.
  const eventWithCoOrganizer = {
    ...BASE_POST,
    coOrganizers: [{ id: 'co-1', displayName: 'Co One', handle: 'coone' }],
    data: {
      ...BASE_POST.data,
      jam: false,
      coOrganizers: ['co-1'],
    },
  };

  test('18. rsvp manager -> co-organizer tab lists the co-organizers with an add control', () => {
    mockCanManageRsvps = true;
    const tree = render(eventWithCoOrganizer);
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Co-organizers');
    expect(json).toContain('Add co-organizer');
    expect(json).toContain('Co One');
    tree.unmount();
  });

  test('19. non-manager (plain attendee) -> no co-organizer tab', () => {
    mockCanManageRsvps = false;
    const tree = render(eventWithCoOrganizer);
    const json = JSON.stringify(tree.toJSON());
    expect(json).not.toContain('Co-organizers');
    expect(json).not.toContain('Co One');
    tree.unmount();
  });

  test('20. primary organizer -> co-organizers get a Remove action, not Step down', () => {
    mockCanManageRsvps = true;
    // currentProfile 'u-1' owns the event, so the listed co-organizer is
    // someone else: Remove, not Step down.
    const ownerPost = {
      ...eventWithCoOrganizer,
      profile: { id: 'u-1', displayName: 'Me' },
    } as never;
    const tree = render(ownerPost);
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Remove');
    expect(json).not.toContain('Step down');
    tree.unmount();
  });

  test('21. co-organizer viewing their own row -> Step down, not Remove', () => {
    mockCanManageRsvps = true;
    // 'u-1' is listed as a co-organizer (and not the post owner).
    const coPost = {
      ...eventWithCoOrganizer,
      profile: { id: 'owner-1', displayName: 'Owner' },
      coOrganizers: [{ id: 'u-1', displayName: 'Me', handle: 'me' }],
      data: { ...eventWithCoOrganizer.data, coOrganizers: ['u-1'] },
    } as never;
    const tree = render(coPost);
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Step down');
    expect(json).not.toContain('Remove');
    tree.unmount();
  });
});
