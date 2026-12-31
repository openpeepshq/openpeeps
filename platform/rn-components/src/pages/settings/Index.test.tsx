/**
 * The settings menu scrolls (issue #2421): its entries do not fit on a small
 * phone, so the last ones were unreachable in a plain `View`.
 */

const React = require('react');
const ReactTestRenderer = require('react-test-renderer');

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  ScrollView: (props: Record<string, unknown>) =>
    React.createElement('ScrollView', null, props.children),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
}));
jest.mock('@openpeepshq/react', () => ({
  useCurrentProfile: () => ({ handle: 'alice' }),
}));
jest.mock('../../components/layout', () => ({ useSetPageHeader: jest.fn() }));
jest.mock('../../components/ui/themed-view', () => ({
  ThemedView: (props: Record<string, unknown>) =>
    React.createElement('ThemedView', null, props.children),
}));
jest.mock('../../components/configuration/index', () => ({
  ConfigMenuButton: (props: Record<string, unknown>) =>
    React.createElement('ConfigMenuButton', props),
}));

import { Settings } from './Index';

test('every entry, including the calendar feed, is inside the scroll view', () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<Settings {...({} as never)} />);
  });
  const entriesIn = (node: ReactTestRenderer.ReactTestInstance) =>
    node
      .findAll((n) => (n.type as unknown) === 'ConfigMenuButton')
      .map((n) => n.props.translationPrefix);
  const scrolled = entriesIn(
    tree.root.find((n) => (n.type as unknown) === 'ScrollView')
  );
  expect(scrolled).toEqual(entriesIn(tree.root));
  expect(scrolled).toContain('settings.calendarFeed');
  ReactTestRenderer.act(() => tree.unmount());
});
