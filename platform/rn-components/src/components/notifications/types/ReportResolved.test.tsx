/**
 * RN render test for the `ReportResolved` outcome row (issue #1763, round-2
 * suggestion 2). Mirrors the web `TypedNotification.reportResolved.test.tsx`
 * on the native side so web/native parity stays pinned:
 *
 * - `type: 'reportResolved'` maps to `ReportResolved` in `NotificationItem`'s
 *   dispatcher,
 * - the action-taken key renders when `actionTaken: true`, the reviewed key
 *   when `actionTaken: false` (and for malformed data — no boolean flag),
 * - the unseen `DotIcon` appears only while `!notification.seen`.
 *
 * External modules are mocked (node jest env, no native modules); the marker
 * components forward a `data-icon` prop so the asserted icons/dot are readable
 * on the rendered tree.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { ReportResolved } from './ReportResolved';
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

jest.mock('@openpeepshq/common/lib', () => ({
  // The real `isReportResolutionNotice` (type-only import, no runtime deps),
  // so the malformed-data and placeholder-free cases run against production
  // logic rather than an inline copy.
  isReportResolutionNotice: jest.requireActual(
    '../../../../../common/src/lib/reportNotice'
  ).isReportResolutionNotice,
}));

// `NotificationWrapper` imports the profile/group avatars, which pull in the
// `@openpeepshq/react` source barrel; stub them so the wrapper (used by
// `ReportResolved`) loads without that graph. Neither renders with
// `showProfile={false}`.
jest.mock('../../profile/Avatar', () => ({ ProfileAvatar: () => null }));
jest.mock('../../groups/GroupAvatar', () => ({ GroupAvatar: () => null }));

// The `./types` barrel that `NotificationItem` imports pulls in every typed
// row (23 files) and their heavy transitive deps. Load only the real
// `ReportResolved` and stub the rest to null so the dispatcher map under test
// resolves to the real row without loading the whole graph.
jest.mock('../types', () => ({
  ...jest.requireActual('./ReportResolved'),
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
}));

jest.mock('../NotificationErrorBoundary', () => ({
  NotificationErrorBoundary: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('ErrorBoundary', null, children),
}));

// `NotificationItem` imports `NewGroupPost` by direct path (not through the
// `../types` barrel), so it must be stubbed separately to keep its heavy
// `@openpeepshq/react` -> `react-ui` (ESM dist) chain out of the node env.
jest.mock('./NewGroupPost', () => ({
  NewGroupPost: () => null,
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
}));

const notification = (data: unknown, seen = false) =>
  ({
    id: 'n-1',
    type: 'reportResolved',
    data,
    seen,
    createdAt: '2026-12-07T12:00:00.000Z',
  }) as never;

const renderRow = (data: unknown, seen = false) => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      React.createElement(ReportResolved, {
        notification: notification(data, seen),
      })
    );
  });
  return tree;
};

const unmount = (tree: ReactTestRenderer.ReactTestRenderer) => {
  ReactTestRenderer.act(() => tree.unmount());
};

const icons = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root.findAll((n) => n.type === 'span' && n.props['data-icon']);

describe('ReportResolved (RN row)', () => {
  it('maps type reportResolved to the ReportResolved row via NotificationItem', () => {
    let tree!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      tree = ReactTestRenderer.create(
        React.createElement(NotificationItem, {
          notification: notification({ actionTaken: true }),
        })
      );
    });
    // The dispatcher resolves `reportResolved` to the real row, which renders
    // its Flag marker and (unseen) Dot marker.
    expect(icons(tree).map((n) => n.props['data-icon'])).toEqual(
      expect.arrayContaining(['Flag', 'Dot'])
    );
    unmount(tree);
  });

  it('renders the action-taken key when actionTaken is true', () => {
    const tree = renderRow({ actionTaken: true });
    expect(tree.root.findAllByType('ThemedText').length).toBeGreaterThan(0);
    expect(
      JSON.stringify(tree.toJSON()).includes(
        'notification.reportResolved.actionTaken'
      )
    ).toBe(true);
    unmount(tree);
  });

  it('renders the reviewed key when actionTaken is false', () => {
    const tree = renderRow({ actionTaken: false });
    expect(
      JSON.stringify(tree.toJSON()).includes(
        'notification.reportResolved.reviewed'
      )
    ).toBe(true);
    unmount(tree);
  });

  it('falls back to the reviewed key for malformed notice data', () => {
    const tree = renderRow({});
    expect(
      JSON.stringify(tree.toJSON()).includes(
        'notification.reportResolved.reviewed'
      )
    ).toBe(true);
    unmount(tree);
  });

  it('renders the unseen dot only while the notification is unseen', () => {
    const unseen = renderRow({ actionTaken: true }, false);
    expect(icons(unseen).some((n) => n.props['data-icon'] === 'Dot')).toBe(
      true
    );
    unmount(unseen);

    const seen = renderRow({ actionTaken: true }, true);
    expect(icons(seen).some((n) => n.props['data-icon'] === 'Dot')).toBe(false);
    unmount(seen);
  });

  it('never renders an unresolved i18next placeholder', () => {
    // The notice wording is placeholder-free (no `{{profileName}}`); a
    // future key that regresses to a bare placeholder would render it
    // verbatim through the `t: (key) => key` mock, so this pins #1245.
    const tree = renderRow({ actionTaken: 'yes' });
    expect(JSON.stringify(tree.toJSON())).not.toContain('{{');
    unmount(tree);
  });
});
