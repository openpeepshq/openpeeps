/**
 * Regression tests for the RN account export flow (issue #237 round-8
 * review S1/S3). The page hands the shared `useAccountExport` hook an
 * external `downloadDocument` step; a failed, expired, or handed-off-failed
 * export must not be silent on RN — the hook's `status` has to surface as a
 * toast, and the handoff must receive the resolved download URL.
 *
 * The hook under test is the real react-package implementation (required
 * directly in the `@openpeepshq/react` mock, so the ESM-only transitive deps
 * of the react barrel stay out of Jest's runtime).
 */

const React = require('react');
const ReactTestRenderer = require('react-test-renderer');

// Fake export job client. The status queue mirrors the react-package test:
// each poll pops the next payload, the last repeats when exhausted.
const start = jest.fn(async () => ({ data: { jobId: 'job-1' } }));
const status = jest.fn();
const downloadUrl = jest.fn(async () => 'https://x/export?token=tok');
const statusResults: Array<Record<string, unknown>> = [];
const downloadDocument = jest.fn();
const toastShow = jest.fn();
// Self-delete flow fakes (issue #1766 danger zone).
const deleteAccountMock = jest.fn();
const logoutMock = jest.fn();
// Result of the FCM cleanup helper in the self-delete tests.
let pushCleanupResult = 'ok';

jest.mock('react-native', () => ({
  View: (props: { children?: unknown }) =>
    React.createElement('View', null, props.children),
  ActivityIndicator: () => null,
  // `Modal` renders its children only when `visible` so the danger-zone
  // dialog is testable; `Pressable` passes through `onPress`/`testID`.
  Modal: (props: { visible?: boolean; children?: unknown }) =>
    props.visible ? React.createElement('Modal', null, props.children) : null,
  Pressable: (props: Record<string, unknown>) =>
    React.createElement('Pressable', props),
  // `TextInput` is what the mocked `Input` renders; pass through the props
  // the self-delete flow reads (`value`, `onChangeText`, `testID`).
  TextInput: (props: Record<string, unknown>) =>
    React.createElement('TextInput', props),
  Linking: {
    canOpenURL: jest.fn(async () => true),
    openURL: jest.fn(async () => undefined),
  },
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, string>) => {
      const template = (opts?.defaultValue ?? key) as string;
      // Interpolate `{{var}}` tokens the way the real i18n runtime does.
      return template.replace(/{{\s*(\w+)\s*}}/g, (_m, v: string) =>
        String(opts?.[v] ?? '')
      );
    },
  }),
}));

jest.mock('react-native-keyboard-aware-scroll-view', () => ({
  KeyboardAwareScrollView: (props: { children?: unknown }) =>
    React.createElement('KeyboardAwareScrollView', null, props.children),
}));

jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: { show: toastShow },
}));

jest.mock('@openpeepshq/react', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: {
      useCurrentAccount: () => ({ data: undefined }),
      logoutAction: () => logoutMock,
      updateCurrentAccountAction: jest.fn(),
      validationEmailAction: jest.fn(),
      deleteCurrentAccountAction: () => deleteAccountMock,
    },
    queryClient: { invalidateQueries: jest.fn() },
    client: {
      accounts: {
        current: {
          export: {
            start: () => start(),
            status: (opts: unknown) => {
              status(opts);
              const next = statusResults.shift() ?? statusResults[0];
              return Promise.resolve(next ? { data: next } : undefined);
            },
            downloadUrl: (token: string) => downloadUrl(token),
          },
        },
      },
    },
  }),
  // Real hook, straight from the react package source.
  useAccountExport:
    require('../../../../react/src/hooks/settings/useAccountExport')
      .useAccountExport,
}));

jest.mock('@openpeepshq/common', () => ({
  Account: 'Account',
}));

jest.mock('react-hook-form', () => ({
  useForm: () => ({
    getValues: () => ({
      email: 'a@b.c',
      oldPassword: '',
      newPassword: undefined,
      confirmPassword: undefined,
    }),
    setValue: jest.fn(),
    control: {},
  }),
}));

jest.mock('../../lib/downloadFile', () => ({
  downloadDocument,
}));

jest.mock('../../lib/push-notifications', () => ({
  unregisterPushForLogout: jest.fn(async () => pushCleanupResult),
}));

jest.mock('../../components/ui/themed-view', () => ({
  ThemedView: (props: { children?: unknown }) =>
    React.createElement('ThemedView', null, props.children),
}));

jest.mock('../../components/ui/themed-text', () => ({
  ThemedText: (props: { children?: unknown }) =>
    React.createElement('ThemedText', null, props.children),
}));

jest.mock('../../components/ui/form', () => ({
  Form: (props: { children?: unknown }) =>
    React.createElement('Form', null, props.children),
  FormField: (props: {
    render?: (p: { field: { value: string } }) => unknown;
  }) => (props.render ? props.render({ field: { value: '' } }) : null),
  FormInput: () => null,
}));

jest.mock('../../components/ui/button', () => ({
  Button: (props: Record<string, unknown>) =>
    React.createElement('Button', props),
}));

// The danger-zone dialog uses the raw `Input`/`Label` UI primitives. Mock them
// directly (rather than letting Jest resolve the real modules, whose
// transitive `@openpeepshq/common/lib` ESM import ts-jest cannot parse) and
// pass through the props the self-delete flow reads.
jest.mock('../../components/ui/input', () => ({
  Input: (props: Record<string, unknown>) =>
    React.createElement('Input', props),
}));

jest.mock('../../components/ui/label', () => ({
  Label: (props: { children?: unknown }) =>
    React.createElement('Label', null, props.children),
}));

jest.mock('../../components/layout', () => ({
  HeaderActionButton: () => null,
  useSetPageHeader: () => undefined,
}));

import { AccountSettings } from './Account';

type Instance = {
  type?: unknown;
  props?: Record<string, unknown>;
  children?: Array<unknown>;
};

let tree: ReturnType<typeof ReactTestRenderer.create> | undefined;

const renderPage = () => {
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      React.createElement(AccountSettings, { navigation: {} } as never)
    );
  });
};

const advance = async (ms: number) => {
  await ReactTestRenderer.act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

const toasts = () =>
  toastShow.mock.calls.map((c: Array<Record<string, unknown>>) => c[0]);

const textCount = (text: string) =>
  tree!.root.findAll(
    (node: Instance) =>
      node.type === 'ThemedText' && node.children?.includes(text)
  ).length;

// The export button (not the email-verify one): the Button whose subtree
// carries the idle "Download" label.
const downloadButton = (): Instance => {
  const buttons = tree!.root.findAll(
    (node: Instance) =>
      node.type === 'Button' && typeof node.props?.onPress === 'function'
  ) as Array<
    Instance & {
      findAll: (pred: (n: Instance) => boolean) => Instance[];
    }
  >;
  const btn = buttons.find(
    (b) =>
      b.findAll(
        (n: Instance) =>
          n.type === 'ThemedText' && n.children?.includes('Download')
      ).length > 0
  );
  if (!btn) throw new Error('download button not found');
  return btn;
};

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  start.mockClear();
  status.mockClear();
  downloadUrl.mockClear().mockResolvedValue('https://x/export?token=tok');
  statusResults.length = 0;
  downloadDocument.mockClear();
  toastShow.mockClear();
  deleteAccountMock.mockClear();
  logoutMock.mockClear();
  pushCleanupResult = 'ok';
  tree = undefined;
});

afterEach(() => {
  if (tree) {
    ReactTestRenderer.act(() => {
      tree!.unmount();
    });
    tree = undefined;
  }
  jest.useRealTimers();
});

describe('RN account export flow (issue #237 round-8 S1/S3)', () => {
  it('hands the resolved download URL to the external handler', async () => {
    statusResults.push(
      { state: 'building' },
      { state: 'ready', downloadToken: 'tok-1' }
    );
    downloadDocument.mockResolvedValue(true);
    renderPage();

    await ReactTestRenderer.act(async () => {
      await downloadButton().props!.onPress!();
    });

    await advance(2001); // first poll: building
    await advance(2001); // second poll: ready → hand off
    expect(downloadUrl).toHaveBeenCalledWith('tok-1');
    expect(downloadDocument).toHaveBeenCalledWith('https://x/export?token=tok');
    expect(toasts()).toHaveLength(0);
  });

  it('toasts when the export job fails (status error)', async () => {
    statusResults.push({ state: 'error', error: 'boom' });
    renderPage();

    await ReactTestRenderer.act(async () => {
      await downloadButton().props!.onPress!();
    });
    await advance(2001);

    expect(toasts()).toEqual([{ type: 'error', text1: 'Export failed: boom' }]);
  });

  it('toasts when the external download handoff fails', async () => {
    statusResults.push({ state: 'ready', downloadToken: 'tok-1' });
    downloadDocument.mockResolvedValue(false);
    renderPage();

    await ReactTestRenderer.act(async () => {
      await downloadButton().props!.onPress!();
    });
    await advance(2001);

    expect(downloadDocument).toHaveBeenCalled();
    expect(toasts()).toEqual([
      {
        type: 'error',
        text1:
          'Export failed: No app was found to download the file. Please try again.',
      },
    ]);
  });

  it('toasts when polling outlives the deadline without a result', async () => {
    // Only `building` is ever queued (450 = the polls inside the 15-minute
    // deadline at the 2 s cadence), so the loop runs until the deadline.
    statusResults.push(
      ...Array.from({ length: 450 }, () => ({ state: 'building' }))
    );
    renderPage();

    await ReactTestRenderer.act(async () => {
      await downloadButton().props!.onPress!();
    });
    // One jump past the 15-minute deadline (fake timers make it cheap).
    await advance(15 * 60 * 1000 + 1);

    expect(status).toHaveBeenCalledTimes(450);
    expect(toasts()).toEqual([
      {
        type: 'error',
        text1:
          'Export failed: The export did not finish in time. Please try again.',
      },
    ]);
    // The button is back to its idle label once polling stopped.
    expect(textCount('Preparing your export…')).toBe(0);
  });

  it('shows the preparing label while the export is running', async () => {
    statusResults.push(
      ...Array.from({ length: 450 }, () => ({ state: 'building' }))
    );
    renderPage();
    expect(textCount('Preparing your export…')).toBe(0);

    await ReactTestRenderer.act(async () => {
      await downloadButton().props!.onPress!();
    });
    expect(textCount('Preparing your export…')).toBe(1);
    await advance(15 * 60 * 1000 + 1); // let the deadline stop polling
    expect(textCount('Preparing your export…')).toBe(0);
  });
});

describe('RN account self-delete (issue #1766 danger zone)', () => {
  const byTestId = (id: string) =>
    tree!.root.find((node: Instance) => node.props?.testID === id) as Instance;

  const byText = (text: string) =>
    tree!.root.find(
      (node: Instance) =>
        node.type === 'ThemedText' && node.children?.includes(text)
    ) as Instance;

  // State-changing interactions must run inside `act` so the re-render is
  // flushed before the tree is queried again (the dialog opens on press).
  const tap = (id: string) =>
    ReactTestRenderer.act(() => {
      byTestId(id).props!.onPress!();
    });
  const typePassword = (value: string) =>
    ReactTestRenderer.act(() => {
      byTestId('settings-delete-password-input').props!.onChangeText!(value);
    });

  const confirmDisabled = () =>
    byTestId('settings-delete-confirm-button').props!.disabled;

  const openDeleteDialog = () => {
    tap('settings-delete-account-button');
    typePassword('password123');
    tap('settings-delete-confirm-checkbox');
  };

  // The confirm handler is fire-and-forget (`void handleDeleteAccount()`), so
  // flush the microtask queue for its await chain (delete -> FCM cleanup ->
  // logout) to settle before asserting.
  const flushPromises = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };

  it('gates the confirm action behind the password and acknowledgement', () => {
    deleteAccountMock.mockResolvedValue({ success: true });
    renderPage();

    // The danger zone is present on the account page.
    expect(byText('Delete my account')).toBeTruthy();

    tap('settings-delete-account-button');
    expect(confirmDisabled()).toBe(true); // no password yet
    typePassword('password123');
    expect(confirmDisabled()).toBe(true); // no acknowledgement yet
    tap('settings-delete-confirm-checkbox');
    expect(confirmDisabled()).toBe(false);

    // Cancel closes the dialog again.
    tap('settings-delete-cancel-button');
    expect(
      tree!.root.findAll(
        (n: Instance) => n.props?.testID === 'settings-delete-confirm-button'
      )
    ).toHaveLength(0);
  });

  it('deletes the account, then signs out (FCM cleanup + logout)', async () => {
    deleteAccountMock.mockResolvedValue({ success: true });
    renderPage();
    openDeleteDialog();

    await ReactTestRenderer.act(async () => {
      byTestId('settings-delete-confirm-button').props!.onPress!();
      await flushPromises();
    });

    expect(deleteAccountMock).toHaveBeenCalledTimes(1);
    expect(deleteAccountMock).toHaveBeenCalledWith({ password: 'password123' });
    expect(logoutMock).toHaveBeenCalled();
  });

  it('does not surface a spurious push-cleanup toast when cleanup fails (review round-2 S1)', async () => {
    // The FCM cleanup now runs *before* the destructive delete (while the
    // token and server row are still valid). If it still fails, the delete
    // should proceed and sign out — the account (and its push rows) are gone
    // after the delete anyway, so a "could not remove push notifications"
    // toast would be spurious on this path.
    pushCleanupResult = 'failed';
    deleteAccountMock.mockResolvedValue({ success: true });
    renderPage();
    openDeleteDialog();

    await ReactTestRenderer.act(async () => {
      byTestId('settings-delete-confirm-button').props!.onPress!();
      await flushPromises();
    });

    expect(deleteAccountMock).toHaveBeenCalledTimes(1);
    expect(logoutMock).toHaveBeenCalled();
    const pushCleanupToasts = toasts().filter(
      (c: Record<string, unknown>) =>
        c?.text1 === 'Could not remove push notifications for this device.' ||
        c?.text1 === 'settings.notifications.pushCleanupFailed'
    );
    expect(pushCleanupToasts).toHaveLength(0);
  });

  it('treats a post-delete logout failure as best-effort, not a delete error (review round-3 S1)', async () => {
    // The server hard-deletes the account (and its session) during the
    // delete, so the post-delete `logout()` can fail — that failure must be
    // swallowed, not surfaced as "Failed to delete account" (the delete
    // already succeeded and the app still signs out).
    deleteAccountMock.mockResolvedValue({ success: true });
    logoutMock.mockRejectedValue(new Error('session already gone'));
    renderPage();
    openDeleteDialog();

    await ReactTestRenderer.act(async () => {
      byTestId('settings-delete-confirm-button').props!.onPress!();
      await flushPromises();
    });

    expect(deleteAccountMock).toHaveBeenCalledTimes(1);
    expect(logoutMock).toHaveBeenCalled();
    expect(textCount('Failed to delete account')).toBe(0);
    // No error toasts at all on this path.
    expect(toasts()).toHaveLength(0);
  });

  it('surfaces the delete error and keeps the dialog open on failure', async () => {
    deleteAccountMock.mockRejectedValue(new Error('boom'));
    renderPage();
    tap('settings-delete-account-button');
    typePassword('wrong');
    tap('settings-delete-confirm-checkbox');

    await ReactTestRenderer.act(async () => {
      byTestId('settings-delete-confirm-button').props!.onPress!();
      await flushPromises();
    });

    expect(logoutMock).not.toHaveBeenCalled();
    // `deleteError` is `Failed to delete account: {{error}}` -> the message
    // renders correctly only if the `error` option is passed to `t`.
    expect(textCount('Failed to delete account: boom')).toBe(1);
    // The dialog stays open after a failed attempt.
    expect(byTestId('settings-delete-confirm-button')).toBeTruthy();
  });
});
