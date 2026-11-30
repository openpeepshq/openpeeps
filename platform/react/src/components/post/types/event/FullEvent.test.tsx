/** @vitest-environment jsdom */
/**
 * Co-organizer management tab on the single web event page (issue #383,
 * review S1). The web `FullEvent` exposes a "Co-organizers" tab to anyone who
 * can manage RSVPs (primary organizer, co-organizer, or an update-capable
 * role), listing the current co-organizers with a Remove (primary organizer)
 * or Step down (the co-organizer themselves) action, plus the Add control.
 *
 * Web twin of the RN coverage
 * (platform/rn-components/src/components/post/types/event/FullEvent.test.tsx,
 * tests 18-21). The gating uses the real `canManageEventRsvps` from
 * `@openpeepshq/common/lib` (not a boolean stand-in, so the fixtures must
 * genuinely qualify the viewer as an RSVP manager); every other external
 * import is mocked so the co-organizer decision tree is what gets exercised.
 *
 * Rendering goes through `react-dom/client` in the jsdom environment: the
 * tab content is only mounted once the "Co-organizers" tab is active, so each
 * manager test clicks the tab first, then asserts the revealed rows/controls.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// --- shared mutable state read by the module mocks (mock* = hoisting-safe) --
let mockProfile: {
  id: string;
  displayName?: string;
  handle?: string;
} | null = { id: 'u-1', displayName: 'Att', handle: 'att' };
let mockUpdatePostAction: () => Promise<unknown> = async () => ({});
let mockToastError: ((message: string) => void) | null = null;
// Jam liveness, read by the `useJamState` mock (jam CTA tests below).
let mockJamState: { active: boolean } | undefined;

// --- openpeeps context + server info --------------------------------------
vi.mock('../../../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: {
      usePostContext: () => ({ data: undefined, isLoading: false }),
      useJamAttendance: () => ({ isSuccess: false, data: [] }),
      useJamState: () => ({ data: mockJamState }),
      usePostRecordings: () => ({ data: [] }),
      rsvpManageAction: () => () => Promise.resolve({}),
      updatePostAction: () => mockUpdatePostAction,
    },
    client: { posts: { exportRsvps: async () => '' } },
  }),
}));

vi.mock('../../../../i18n', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    // One real translation so the S4 test can prove the toast shows the
    // translated copy (not the raw wire message / the key fallback).
    key === 'error.eventCoOrganizerInvisible'
      ? 'This profile cannot see this event.'
      : (opts?.defaultValue ?? key),
}));

vi.mock('../../../layout/IdentityContext', () => ({
  useCurrentProfile: () => mockProfile,
}));

vi.mock('../../../server-data', () => ({
  useServerInfo: () => ({
    jams: { livekit: { enabled: true } },
  }),
}));

vi.mock('../../../../lib/postViewCounter', () => ({
  usePostViewRef: () => (el: unknown) => el,
}));

vi.mock('../../../layout/ToastProvider', () => ({
  useToast: () => ({
    success: () => {},
    error: (message: string) => mockToastError?.(message),
  }),
}));

vi.mock('../../../conversations', () => ({
  useCreateNewConversation: () => ({
    openCreateConversation: () => {},
  }),
}));

vi.mock('../../../markdown/OpenpeepsMarkdown', () => ({
  OpenpeepsMarkdown: () => null,
}));

vi.mock('../../feed/threaded/ThreadedFeed', () => ({
  ThreadedFeed: () => null,
}));
vi.mock('../../ReplyBox', () => ({ ReplyBox: () => null }));

vi.mock('../../../../hooks/events/useEventDisplayTimeZone', () => ({
  useEventDisplayTimeZone: () => undefined,
}));

// --- sibling pieces (render inert) ----------------------------------------
vi.mock('../../pieces/EventLocation', () => ({ EventLocation: () => null }));
// Spy: records each rendered `post` so the co-organizer menu-visibility
// contract (EventMenu rendered only when `canEditPostOrEvent` is true) can be
// asserted directly (round-12 review suggestion #5).
const mockEventMenuPosts: unknown[] = [];
vi.mock('../../pieces/EventMenu', () => ({
  EventMenu: (props: { post?: unknown }) => {
    mockEventMenuPosts.push(props.post);
    return null;
  },
}));
vi.mock('../../pieces/EventOccurrenceList', () => ({
  EventOccurrenceList: () => null,
}));
vi.mock('../../pieces/EventRsvpButton', () => ({
  EventRsvpButton: () => null,
}));
vi.mock('../../pieces/EventRsvpList', () => ({ EventRsvpList: () => null }));
vi.mock('../../pieces/ShareMenu', () => ({ ShareMenu: () => null }));
vi.mock('../../pieces/VideoPlayer', () => ({ VideoPlayer: () => null }));

// --- profile / ui primitives ----------------------------------------------
vi.mock('../../../profile', async () => {
  const React = await import('react');
  const Inert = () => null;
  // Reachable stand-in: when open, renders a confirm button that selects a
  // fixed candidate and fires `onConfirm`, so the co-organizer save path
  // (setCoOrganizerList) can be exercised.
  const ProfileSelector = (props: {
    open: boolean;
    onConfirm?: (selected: unknown) => void;
  }) =>
    props.open
      ? React.createElement(
          'button',
          {
            type: 'button',
            onClick: () =>
              props.onConfirm?.([
                { id: 'candidate-1', displayName: 'Candidate', handle: 'cand' },
              ]),
          },
          'Confirm co-organizer pick',
        )
      : null;
  return {
    Avatar: Inert,
    ProfileFromId: Inert,
    ProfileSelector,
  };
});

vi.mock('../../../layout/AccessDenied', () => ({
  AccessDenied: () => null,
}));

// The co-organizer rows and the Add control use the real `Button`; render it
// as a native control that forwards `action` (function) / `href` (string) and
// children so the controls are findable and their text is assertable. The
// remove/step-down confirmation `Dialog` is out of scope for these four
// assertions, so it and its subparts render nothing — otherwise the confirm
// copy ("Step down as a co-organizer?") would always sit in the tree and
// poison the Remove-vs-Step-down assertions.
vi.mock('@openpeepshq/react-ui', async () => {
  const React = await import('react');
  const Button = (props: {
    children?: React.ReactNode;
    className?: string;
    action?: string | (() => unknown);
    variant?: string;
    compact?: boolean;
  }) => {
    if (typeof props.action === 'string')
      return React.createElement('a', { href: props.action }, props.children);
    return React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          const a = props.action;
          if (typeof a === 'function') void a();
        },
      },
      props.children,
    );
  };
  const Inert = () => null;
  return {
    Button,
    Dialog: Inert,
    DialogActions: Inert,
    DialogContent: Inert,
    DialogHeader: Inert,
    DialogTitle: Inert,
    LoadingSpinner: Inert,
    UpdatingDate: Inert,
  };
});

vi.mock('lucide-react', () => {
  const Inert = () => null;
  return {
    Download: Inert,
    EyeOff: Inert,
    MoreHorizontal: Inert,
    Share: Inert,
    Trash2: Inert,
  };
});

// The gating under test uses the real `canManageEventRsvps` (and the other
// pure post helpers) from common; importOriginal keeps them real so no
// boolean stand-in can mask a regression in the RSVP-management contract.
vi.mock('@openpeepshq/common/lib', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@openpeepshq/common/lib')>();
  return actual;
});

import { FullEvent } from './FullEvent';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const BASE_POST = {
  id: 'post-1',
  profile: { id: 'owner-1', displayName: 'Owner', handle: 'owner' },
  visibility: 'public',
  data: {
    type: 'event',
    name: 'Meetup',
    // `image` set so the header uses a remote URI instead of a local asset.
    image: 'https://openpeeps.org/img/pic.svg',
  },
};

// A manager who is neither the owner nor the listed co-organizer: a jam
// moderator. `canManageEventRsvps` returns true via `canModerateJam`, so this
// is the "rsvp manager" of the RN twin — the co-organizer tab is visible.
const managerPost = {
  ...BASE_POST,
  coOrganizers: [{ id: 'co-1', displayName: 'Co One', handle: 'coone' }],
  data: {
    ...BASE_POST.data,
    coOrganizers: ['co-1'],
    jam: { moderators: ['u-1'] },
  },
};

// A plain attendee: not owner, not co-organizer, no moderator role.
const attendeePost = {
  ...BASE_POST,
  coOrganizers: [{ id: 'co-1', displayName: 'Co One', handle: 'coone' }],
  data: { ...BASE_POST.data, coOrganizers: ['co-1'] },
};

// The primary organizer views a co-organizer that is not themselves.
const ownerPost = {
  ...BASE_POST,
  coOrganizers: [{ id: 'co-1', displayName: 'Co One', handle: 'coone' }],
  data: { ...BASE_POST.data, coOrganizers: ['co-1'] },
};

// The co-organizer 'u-1' views their own row (owner is someone else).
const selfCoOrganizerPost = {
  ...BASE_POST,
  coOrganizers: [{ id: 'u-1', displayName: 'Me', handle: 'me' }],
  data: { ...BASE_POST.data, coOrganizers: ['u-1'] },
};

// --- jam CTA fixtures (web twin of RN 6b-6f, issue #383) ------------------
// A plain jam event (no co-organizers, no jam moderators).
const jamPost = {
  ...BASE_POST,
  data: { ...BASE_POST.data, jam: true },
};
// The viewer 'u-1' is a co-organizer (not the owner, not a jam moderator).
const coOrganizerJamPost = {
  ...BASE_POST,
  coOrganizers: [{ id: 'u-1', displayName: 'Me', handle: 'me' }],
  data: { ...BASE_POST.data, jam: true, coOrganizers: ['u-1'] },
};
// The viewer 'u-1' is a jam moderator (not the owner, not a co-organizer).
const moderatorJamPost = {
  ...BASE_POST,
  data: { ...BASE_POST.data, jam: { moderators: ['u-1'] } },
};
// The viewer 'u-1' is the primary organizer of the jam event.
const ownerJamPost = {
  ...BASE_POST,
  data: { ...BASE_POST.data, jam: true },
  profile: { id: 'u-1', displayName: 'Me', handle: 'me' },
};

let container: HTMLDivElement;
let root: Root;

function render(post: unknown) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(<FullEvent post={post as never} />);
  });
  return container;
}

function findControl(el: HTMLElement, text: string) {
  return [
    ...el.querySelectorAll<HTMLButtonElement | HTMLAnchorElement>('button, a'),
  ].find((node) => node.textContent?.trim() === text);
}

/** Click the "Co-organizers" tab so its (lazy) content mounts. */
function openCoOrganizerTab(el: HTMLElement) {
  const tab = findControl(el, 'Co-organizers');
  expect(tab, 'Co-organizers tab button should be present').toBeTruthy();
  act(() => {
    (tab as HTMLElement).click();
  });
}

beforeEach(() => {
  mockProfile = { id: 'u-1', displayName: 'Att', handle: 'att' };
  mockUpdatePostAction = async () => ({});
  mockToastError = null;
  mockJamState = undefined;
  mockEventMenuPosts.length = 0;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('co-organizer tab (web twin of RN tests 18-21, issue #383)', () => {
  it('rsvp manager -> co-organizer tab lists the co-organizers with an add control', () => {
    // 'u-1' is a jam moderator: canManageEventRsvps is true, but 'u-1' is
    // neither the owner nor the listed co-organizer.
    mockProfile = { id: 'u-1', displayName: 'Att', handle: 'att' };
    const el = render(managerPost);
    openCoOrganizerTab(el);
    expect(findControl(el, 'Add co-organizer')).toBeTruthy();
    expect(el.textContent).toContain('Co One');
  });

  it('non-manager (plain attendee) -> no co-organizer tab', () => {
    mockProfile = { id: 'u-2', displayName: 'Plain', handle: 'plain' };
    const el = render(attendeePost);
    expect(findControl(el, 'Co-organizers')).toBeUndefined();
    expect(el.textContent).not.toContain('Co-organizers');
    expect(el.textContent).not.toContain('Co One');
  });

  it('primary organizer -> co-organizers get a Remove action, not Step down', () => {
    // currentProfile owns the event, so the listed co-organizer is someone
    // else: Remove, not Step down.
    mockProfile = { id: 'owner-1', displayName: 'Me', handle: 'me' };
    const el = render(ownerPost);
    openCoOrganizerTab(el);
    expect(findControl(el, 'Remove')).toBeTruthy();
    expect(findControl(el, 'Step down')).toBeUndefined();
  });

  it('co-organizer viewing their own row -> Step down, not Remove', () => {
    // 'u-1' is listed as a co-organizer (and is not the post owner).
    mockProfile = { id: 'u-1', displayName: 'Me', handle: 'me' };
    const el = render(selfCoOrganizerPost);
    openCoOrganizerTab(el);
    expect(findControl(el, 'Step down')).toBeTruthy();
    expect(findControl(el, 'Remove')).toBeUndefined();
  });
});

describe('co-organizer save error surfacing (issue #383, review S4)', () => {
  it('maps a server 422 errorKey to its translated copy in the error toast', async () => {
    // 'u-1' is a jam moderator: canManageEventRsvps is true, so the
    // Co-organizers tab + Add control are visible.
    mockProfile = { id: 'u-1', displayName: 'Att', handle: 'att' };
    const toasts: string[] = [];
    mockToastError = (m: string) => toasts.push(m);
    mockUpdatePostAction = async () =>
      Promise.reject({
        code: 422,
        errorKey: 'error.eventCoOrganizerInvisible',
        message:
          'This profile cannot be added because it cannot see this event',
      });

    const el = render(managerPost);
    openCoOrganizerTab(el);
    const add = findControl(el, 'Add co-organizer');
    expect(add, 'Add co-organizer control should be present').toBeTruthy();
    act(() => {
      (add as HTMLElement).click();
    });
    const confirm = findControl(el, 'Confirm co-organizer pick');
    expect(confirm, 'picker confirm should be reachable').toBeTruthy();
    act(() => {
      (confirm as HTMLElement).click();
    });
    // The save path is async (onConfirm -> setCoOrganizerList -> reject ->
    // toastError); drain the microtask queue with one macrotask so the toast
    // lands before we assert.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(toasts).toEqual(['This profile cannot see this event.']);
  });
});

describe('jam CTA gating (web twin of RN 6b-6f, issue #383, round-12 review #1/#4)', () => {
  it('co-organizer, jam not started -> no Start jam (a co-organizer cannot open the room)', () => {
    mockJamState = { active: false };
    const el = render(coOrganizerJamPost);
    // canEdit is true, so the host-side block renders, but the inactive state
    // is gated on `iAmModerator || isPrimaryOrganizer` — the co-organizer is
    // neither, so they see neither Start (no room-open authority) nor Join
    // (not live).
    expect(el.textContent).not.toContain('Start jam');
    expect(el.textContent).not.toContain('Join Jam');
  });

  it('co-organizer, live jam -> Join Jam shown', () => {
    mockJamState = { active: true };
    const el = render(coOrganizerJamPost);
    expect(el.textContent).toContain('Join Jam');
    expect(el.textContent).not.toContain('Start jam');
  });

  it('jam moderator, jam not started -> Start jam unchanged', () => {
    mockJamState = { active: false };
    const el = render(moderatorJamPost);
    expect(el.textContent).toContain('Start jam');
    expect(el.textContent).not.toContain('Join Jam');
  });

  it('primary organizer, jam not started -> Start jam unchanged (pre-#383)', () => {
    mockJamState = { active: false };
    const el = render(ownerJamPost);
    expect(el.textContent).toContain('Start jam');
    expect(el.textContent).not.toContain('Join Jam');
  });

  it('plain attendee, jam not started -> no Start jam', () => {
    mockJamState = { active: false };
    const el = render(jamPost);
    // canEdit and iAmModerator are both false for a plain attendee, so the
    // host-side block does not render at all.
    expect(el.textContent).not.toContain('Start jam');
    expect(el.textContent).not.toContain('Join Jam');
  });
});

describe('EventMenu visibility contract (issue #383, round-12 review #5)', () => {
  it('co-organizer -> EventMenu is rendered (canEditPostOrEvent is true)', () => {
    const el = render(coOrganizerJamPost);
    // The viewer 'u-1' is a co-organizer: `canEditPostOrEvent` is true, so the
    // Edit menu surfaces to them.
    expect(mockEventMenuPosts.length).toBeGreaterThanOrEqual(1);
    const seen = mockEventMenuPosts.find(
      (p) => (p as { id?: string })?.id === 'post-1',
    );
    expect(
      seen,
      'EventMenu should be rendered for the co-organizer',
    ).toBeTruthy();
    expect(el).toBeTruthy();
  });

  it('plain attendee -> EventMenu is not rendered (canEditPostOrEvent is false)', () => {
    render(jamPost);
    // 'u-1' is not the owner and not a co-organizer, so no Edit menu.
    const seen = mockEventMenuPosts.find(
      (p) => (p as { id?: string })?.id === 'post-1',
    );
    expect(seen).toBeUndefined();
  });
});
