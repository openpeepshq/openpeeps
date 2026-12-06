/**
 * RN group-creation screen wiring (#1775, round-1 review item 3, round-2 item 2):
 * the shared `useNewGroup` hook reports a successful create to the caller via
 * its `onSuccess` callback, and the native screen must turn that into a native
 * success toast (`react-native-toast-message`). The screen wires the hook's
 * `onSuccess` to `Toast.show({ type: 'success' })` (it never mounts the web
 * ToastProvider, which is why the hook reports via a callback instead of
 * toasting itself — see the hook's comment). The hook's submit→`onSuccess`
 * link is pinned on the web side (useNewGroup.test.tsx); this test pins the
 * screen's `onSuccess`→native-toast wiring.
 */
import { type ReactNode } from 'react';

const React = require('react');
const ReactTestRenderer = require('react-test-renderer');

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// Native toast calls captured for assertion.
const toastShow: Array<{ type: string; text1: string }> = [];
// The `onSuccess` callback the screen hands to the hook — driving it in the
// test is equivalent to a successful submit, and lets us assert the screen
// wired it to the native toast.
let screenOnSuccess: ((message: string) => void) | undefined;

jest.mock('react-native', () => {
  const make = (tag: string) => (props: { children?: ReactNode }) =>
    React.createElement(tag, props);
  return { View: make('View'), Text: make('Text') };
});

jest.mock('react-native-keyboard-aware-scroll-view', () => ({
  KeyboardAwareScrollView: (props: { children?: ReactNode }) =>
    React.createElement('KeyboardAwareScrollView', null, props.children),
}));

jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: {
    show: (args: { type: string; text1: string }) => toastShow.push(args),
  },
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
  }),
}));

// Faithful to the real hook's success contract (see useNewGroup.test.tsx):
// the hook takes an `onSuccess` callback that the screen wires to its native
// toast; the mock captures it so the test can drive a successful submit.
jest.mock('@openpeepshq/react', () => ({
  useNewGroup: (onSuccess?: (message: string) => void) => {
    screenOnSuccess = onSuccess;
    return {
      groupData: {
        displayName: 'My Group',
        handle: '',
        description: '',
        rules: '',
        capabilities: [],
      },
      setGroupData: () => undefined,
      members: [],
      setMembers: () => undefined,
      submitting: false,
      error: null,
      clearError: () => undefined,
      fieldErrors: {},
      canCreate: true,
      submit: async () => undefined,
    };
  },
  useCurrentProfile: () => ({ id: 'me', handle: 'me' }),
}));

jest.mock('../../components/layout', () => ({
  useSetPageHeader: () => undefined,
  HeaderActionButton: (props: { children?: ReactNode }) =>
    React.createElement('HeaderActionButton', null, props.children),
}));

jest.mock('../../components/ui/themed-view', () => ({
  ThemedView: (props: { children?: ReactNode }) =>
    React.createElement('ThemedView', null, props.children),
}));

jest.mock('../../components/groups/index', () => ({
  GroupForm: () => React.createElement('div', { 'data-testid': 'group-form' }),
}));

jest.mock('../../components/profile/index', () => ({
  ProfilesInput: () =>
    React.createElement('div', { 'data-testid': 'profiles-input' }),
}));

jest.mock('../../components/ui/label', () => ({
  Label: (props: { children?: ReactNode }) =>
    React.createElement('label', null, props.children),
}));

const { NewGroup } = require('./New');

const navigation = { navigate: jest.fn(), setOptions: jest.fn() };

describe('RN NewGroup success toast (#1775)', () => {
  let renderer: ReturnType<typeof ReactTestRenderer.create> | undefined;

  beforeEach(() => {
    toastShow.length = 0;
    screenOnSuccess = undefined;
    navigation.navigate.mockClear();
  });

  afterEach(() => {
    ReactTestRenderer.act(() => {
      renderer?.unmount();
    });
    renderer = undefined;
  });

  it('wires the hook onSuccess callback to the native success toast', () => {
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(
        React.createElement(NewGroup, { navigation })
      );
    });

    // The screen handed the hook a callback; driving it (a successful submit)
    // must produce the native success toast with the exact user-facing copy.
    expect(typeof screenOnSuccess).toBe('function');

    ReactTestRenderer.act(() => {
      screenOnSuccess?.('Group created');
    });

    expect(toastShow).toEqual([{ type: 'success', text1: 'Group created' }]);
  });
});
