/**
 * RN render test for the three moderator-notice rows (issue #146), mirroring
 * the `ReportResolved` row test from #1763 so web/native parity stays pinned:
 *
 * - `reportCreated` / `reportReopened` / `reportClosed` map to their typed
 *   rows in `NotificationItem`'s dispatcher,
 * - each row calls `t` with its own `notification.report*.text` key AND the
 *   `profileName` interpolation param, and renders the interpolated copy —
 *   a missing param leaks the literal `{{profileName}}` into the feed
 *   (round-3 review findings 1 and 4),
 * - the sender profile reaches `NotificationWrapper` so the avatar/name
 *   column has data,
 * - the unseen `DotIcon` appears only while `!notification.seen`.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { NotificationItem } from '../NotificationItem';

jest.mock('react-native', () => {
  const React = require('react');
  const make = (tag: string) => (props: { children?: React.ReactNode }) =>
    React.createElement(tag, props, props.children);
  return {
    View: make('View'),
    Text: make('Text'),
    Pressable: make('Pressable'),
  };
});

// Recorder + locale fixture for the rows under test. `t` stands in for the
// real locales (mirrors the en.json copy) and records every call so tests
// can pin the key + the `profileName` interpolation param — the old
// key-echo stub passed whether or not the row passed params (round-3 review
// findings 1 and 4).
const mockT = jest.fn((key: string, opts?: Record<string, unknown>) => {
  const copy =
    (
      {
        'notification.reportCreated.text':
          '{{profileName}} made a moderation report',
        'notification.reportReopened.text':
          '{{profileName}} re-opened a moderation report',
        'notification.reportClosed.text':
          '{{profileName}} closed a moderation report',
      } as Record<string, string>
    )[key] ?? key;
  return copy.replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
    String(opts?.[name] ?? _m)
  );
});
const mockWrapperProfiles: unknown[] = [];

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: mockT }),
}));

jest.mock('@openpeepshq/common/lib', () => ({
  // The real `isModeratorReportNotice` (type-only import, no runtime deps),
  // so the rows run against production logic rather than an inline copy
  // (same pattern as the ReportResolved test from #1763). `profileName` is a
  // real value the rows import from this same barrel (round-5), so the mock
  // must provide it too — a bare guard-only factory makes the import
  // `undefined` and every render throws (round-6 review finding 3).
  isModeratorReportNotice: jest.requireActual(
    '../../../../../common/src/lib/moderatorReportNotice'
  ).isModeratorReportNotice,
  profileName: jest.requireActual(
    '../../../../../common/src/lib/profileHelpers'
  ).profileName,
}));

jest.mock('react-native-config', () => ({}));

jest.mock('../../ui/themed-view', () => ({
  ThemedView: (props: { children?: React.ReactNode }) =>
    React.createElement('ThemedView', null, props.children),
}));

jest.mock('../../ui/themed-text', () => ({
  ThemedText: (props: { children?: React.ReactNode }) =>
    React.createElement('ThemedText', null, props.children),
}));

jest.mock('../../icons/index', () => ({
  // The wrapper renders its own `DotIcon` (unseen marker) — it must survive
  // the stub for the unseen-dot assertions to mean anything.
  FlagIcon: () => React.createElement('span', { 'data-icon': 'Flag' }),
  DotIcon: () => React.createElement('span', { 'data-icon': 'Dot' }),
  UsersIcon: () => React.createElement('span', { 'data-icon': 'Users' }),
  UserIcon: () => React.createElement('span', { 'data-icon': 'User' }),
}));

jest.mock('../../custom/date/updating-date', () => ({
  UpdatingDate: () => null,
}));

jest.mock('../../profile/Avatar', () => ({ ProfileAvatar: () => null }));
jest.mock('../../groups/GroupAvatar', () => ({ GroupAvatar: () => null }));

jest.mock('../NotificationWrapper', () => ({
  // Hook-free fake that records the `profile` prop (round-3 review finding 1:
  // the rows must pass the sender so the avatar/name column renders). It
  // mirrors the real wrapper's unseen-dot contract: `DotIcon` only while
  // `!seen` (see NotificationWrapper.tsx).
  NotificationWrapper: (props: {
    profile?: unknown;
    seen?: boolean;
    showProfile?: boolean;
    children?: React.ReactNode;
  }) => {
    mockWrapperProfiles.push(props.profile);
    const R = require('react');
    const { DotIcon } = require('../../icons/index');
    return R.createElement(
      'Wrapper',
      null,
      props.children,
      !props.seen ? R.createElement(DotIcon, {}) : null
    );
  },
}));

jest.mock('../types', () => ({
  ...jest.requireActual('./ReportCreated'),
  ...jest.requireActual('./ReportReopened'),
  ...jest.requireActual('./ReportClosed'),
  Announcement: () => null,
  CoOrganizerAdded: () => null,
  CoOrganizerRemoved: () => null,
  DirectMessage: () => null,
  Follow: () => null,
  GroupMemberExit: () => null,
  JamModerator: () => null,
  JamSpeaker: () => null,
  JamStarted: () => null,
  NewGroupInvitation: () => null,
  NewGroupMember: () => null,
  NewProfile: () => null,
  PollVote: () => null,
  PollEnded: () => null,
  Reply: () => null,
  Mention: () => null,
  Repost: () => null,
  Reaction: () => null,
  Rsvp: () => null,
  RsvpCanceled: () => null,
  WaitlistOffer: () => null,
  ReportResolved: () => null,
}));

jest.mock('../NotificationErrorBoundary', () => ({
  NotificationErrorBoundary: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('ErrorBoundary', null, children),
}));

jest.mock('./NewGroupPost', () => ({
  NewGroupPost: () => null,
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
}));

const notification = (type: string, seen = false, senderProfile?: unknown) =>
  ({
    id: 'n-1',
    type,
    senderProfile: senderProfile ?? {
      id: 'sender-1',
      handle: 'ada',
      displayName: 'Ada Lovelace',
    },
    data: { reportedHandle: 'reported-one' },
    seen,
    createdAt: '2026-12-13T12:00:00.000Z',
  }) as never;

const renderRow = (type: string, seen = false) => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      React.createElement(NotificationItem, {
        notification: notification(type, seen),
      })
    );
  });
  return tree;
};

const textOf = (tree: ReactTestRenderer.ReactTestRenderer) =>
  JSON.stringify(tree.toJSON());

describe('moderator report notice rows (RN)', () => {
  beforeEach(() => {
    mockT.mockClear();
    mockWrapperProfiles.length = 0;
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
    'maps %s to its typed row with interpolated sender copy',
    (type, key, copy) => {
      const tree = renderRow(type);
      // The exact `t` call is pinned (key + profileName param) so a missing
      // interpolation param — which leaks the literal `{{profileName}}` into
      // the feed — cannot pass silently (round-3 review findings 1 and 4).
      expect(mockT).toHaveBeenCalledWith(key, { profileName: 'Ada Lovelace' });
      expect(textOf(tree)).toContain(copy);
      expect(textOf(tree)).not.toContain('{{profileName}}');
      // The sender profile reaches the wrapper so the avatar/name column
      // renders (round-3 review finding 1).
      expect(mockWrapperProfiles).toContainEqual({
        id: 'sender-1',
        handle: 'ada',
        displayName: 'Ada Lovelace',
      });
      expect(
        tree.root
          .findAll((n) => n.type === 'span' && n.props['data-icon'])
          .map((n) => n.props['data-icon'])
      ).toEqual(expect.arrayContaining(['Flag']));
    }
  );

  it.each(['reportCreated', 'reportReopened', 'reportClosed'])(
    'shows the unseen dot only while unseen (%s)',
    (type) => {
      const icons = (tree: ReactTestRenderer.ReactTestRenderer) =>
        tree.root
          .findAll((n) => n.type === 'span' && n.props['data-icon'])
          .map((n) => n.props['data-icon']);
      expect(icons(renderRow(type, true))).not.toContain('Dot');
      expect(icons(renderRow(type, false))).toContain('Dot');
    }
  );
});
