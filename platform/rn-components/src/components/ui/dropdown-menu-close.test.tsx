/**
 * Pressing a menu item or beside the menu closes it (issue #2418). The portal mock renders
 * its children at the host, outside the menu's provider, like the real one: a
 * mock that renders them in place would hide the lost context.
 */

const React = require('react');
const ReactTestRenderer = require('react-test-renderer');

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => {
  const host = (tag: string) => (props: Record<string, unknown>) =>
    React.createElement(tag, props, props.children);
  return {
    Dimensions: { get: () => ({ width: 375, height: 812 }) },
    Pressable: host('Pressable'),
    ScrollView: host('ScrollView'),
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
    Text: host('Text'),
    View: ({ ref, ...props }: Record<string, unknown>) => {
      React.useImperativeHandle(ref, () => ({
        measureInWindow: (cb: (...layout: number[]) => void) =>
          cb(100, 100, 40, 40),
      }));
      return React.createElement('View', props, props.children);
    },
  };
});

jest.mock('./themed-view', () => ({
  ThemedView: (props: Record<string, unknown>) =>
    React.createElement('ThemedView', null, props.children),
}));

jest.mock('@rn-primitives/portal', () => {
  const portals = new Map<string, unknown>();
  let rerenderHost = () => {};
  return {
    Portal: ({ name, children }: { name: string; children?: unknown }) => {
      React.useEffect(() => {
        portals.set(name, children);
        rerenderHost();
      }, [name, children]);
      React.useEffect(
        () => () => {
          portals.delete(name);
          rerenderHost();
        },
        [name]
      );
      return null;
    },
    PortalHost: () => {
      rerenderHost = React.useReducer((n: number) => n + 1, 0)[1];
      return React.createElement(React.Fragment, null, ...portals.values());
    },
  };
});

import { StyleSheet } from 'react-native';
import { PortalHost } from '@rn-primitives/portal';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './dropdown-menu';

let tree: ReactTestRenderer.ReactTestRenderer;
// The portal mock is shared, so a menu left open would leak into the next test.
afterEach(() => ReactTestRenderer.act(() => tree.unmount()));

const openMenu = (closeOnPress?: boolean) => {
  const onPress = jest.fn();
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <>
        <DropdownMenu>
          <DropdownMenuTrigger>open</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onPress={onPress} closeOnPress={closeOnPress}>
              item
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <PortalHost />
      </>
    );
  });
  const pressables = (root: ReactTestRenderer.ReactTestInstance) =>
    root.findAll((n) => (n.type as unknown) === 'Pressable');
  const press = (target: ReactTestRenderer.ReactTestInstance) =>
    ReactTestRenderer.act(() => target.props.onPress());
  press(pressables(tree.root.findByType(DropdownMenuTrigger))[0]);
  return {
    onPress,
    pressItem: () =>
      press(pressables(tree.root.findByType(DropdownMenuItem))[0]),
    pressBackdrop: () =>
      press(
        pressables(tree.root).find(
          (n) => n.props.style === StyleSheet.absoluteFill
        )!
      ),
    openItems: () => tree.root.findAllByType(DropdownMenuItem).length,
  };
};

test('pressing an item runs its action and closes the menu', () => {
  const menu = openMenu();
  menu.pressItem();
  expect(menu.onPress).toHaveBeenCalledTimes(1);
  expect(menu.openItems()).toBe(0);
});

test('an item with closeOnPress={false} leaves the menu open', () => {
  const menu = openMenu(false);
  menu.pressItem();
  expect(menu.onPress).toHaveBeenCalledTimes(1);
  expect(menu.openItems()).toBe(1);
});

test('pressing beside the menu closes it without running an action', () => {
  const menu = openMenu();
  expect(menu.openItems()).toBe(1);
  menu.pressBackdrop();
  expect(menu.onPress).not.toHaveBeenCalled();
  expect(menu.openItems()).toBe(0);
});
