/**
 * RN render test for the three moderator-notice rows (issue #146), mirroring
 * the `ReportResolved` row test from #1763 so web/native parity stays pinned:
 *
 * - `reportCreated` / `reportReopened` / `reportClosed` map to their typed
 *   rows in `NotificationItem`'s dispatcher,
 * - each row renders its own `notification.report*.text` key (the type is
 *   visible on the rendered tree),
 * - the unseen `DotIcon` appears only while `!notification.seen`.
 *
 * The moderator rows render with the sender's avatar/name (`showProfile`), so
 * the avatar modules are stubbed like the #1763 test does — the graph behind
 * `NotificationWrapper` is not under test here.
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

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

jest.mock('../../ui/themed-view', () => ({
  ThemedView: (props: { children?: React.ReactNode }) =>
    React.createElement('ThemedView', null, props.children),
}));

jest.mock('../../ui/themed-text', () => ({
  ThemedText: (props: { children?: React.ReactNode }) =>
    React.createElement('ThemedText', null, props.children),
}));

jest.mock('../../icons/index', () => ({
  FlagIcon: () => React.createElement('span', { 'data-icon': 'Flag' }),
  DotIcon: () => React.createElement('span', { 'data-icon': 'Dot' }),
}));

jest.mock('../../custom/date/updating-date', () => ({
  UpdatingDate: () => null,
}));

jest.mock('../../profile/Avatar', () => ({ ProfileAvatar: () => null }));
jest.mock('../../groups/GroupAvatar', () => ({ GroupAvatar: () => null }));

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

const notification = (type: string, seen = false) =>
  ({
    id: 'n-1',
    type,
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
  it.each([
    ['reportCreated', 'notification.reportCreated.text'],
    ['reportReopened', 'notification.reportReopened.text'],
    ['reportClosed', 'notification.reportClosed.text'],
  ])('maps %s to its typed row with its own copy', (type, key) => {
    const tree = renderRow(type);
    expect(textOf(tree)).toContain(key);
    expect(
      tree.root
        .findAll((n) => n.type === 'span' && n.props['data-icon'])
        .map((n) => n.props['data-icon'])
    ).toEqual(expect.arrayContaining(['Flag']));
  });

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
