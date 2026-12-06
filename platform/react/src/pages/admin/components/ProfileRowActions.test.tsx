/**
 * Edit Roles flow (#1775, round-1 review item 4): after a successful role
 * update the "Roles updated" toast must fire. The modal is rendered by
 * `ProfileRowActions` once the "Edit Roles" action is chosen; the test drives
 * that action through the mocked popup button, then submits through the
 * mocked DialogActions. The toast spy pins the exact message the user sees.
 */
// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileRowActions } from './ProfileRowActions';

// The toast message comes from `t(key, { defaultValue })`, and the
// defaultValue equals the en locale copy — so return the defaultValue (the
// true user-facing string).
const t = vi.hoisted(
  () =>
    (key: string, opts?: { defaultValue?: string }): string =>
      opts?.defaultValue ?? key,
);

const toastSuccess = vi.hoisted(() => vi.fn());
const updateRoles = vi.hoisted(() => vi.fn(async () => ({})));
const rolesList: Array<{ key: string; displayName: string }> = [
  { key: 'admin', displayName: 'Admin' },
  { key: 'creator', displayName: 'Creator' },
];

vi.mock('@openpeepshq/react-ui', () => ({
  PopupMenu: ({ children }: { children: ReactNode }) =>
    createElement('div', null, children),
  PopupMenuButton: ({
    title,
    text,
    action,
  }: {
    title?: string;
    text?: string;
    action?: () => void;
  }) =>
    createElement('button', { 'data-testid': title, onClick: action }, text),
  PopupSection: () => createElement('div'),
  PopupSeparator: () => createElement('div'),
  Dialog: ({ open, children }: { open?: boolean; children: ReactNode }) =>
    open ? createElement('div', { 'data-testid': 'dialog' }, children) : null,
  DialogContent: ({ children }: { children: ReactNode }) =>
    createElement('div', null, children),
  DialogHeader: ({ children }: { children: ReactNode }) =>
    createElement('div', null, children),
  DialogTitle: ({ children }: { children: ReactNode }) =>
    createElement('h2', null, children),
  Input: (props: { children?: ReactNode }) => createElement('input', props),
  Label: ({ children }: { children: ReactNode }) =>
    createElement('label', null, children),
  DialogActions: ({
    cancelLabel,
    actionLabel,
    onAction,
    onCancel,
    disabled,
  }: {
    cancelLabel?: ReactNode;
    actionLabel?: ReactNode;
    onAction?: () => void;
    onCancel?: () => void;
    disabled?: boolean;
  }) =>
    createElement(
      'div',
      null,
      onCancel != null
        ? createElement(
            'button',
            { 'data-testid': 'dialog-cancel', onClick: onCancel },
            cancelLabel,
          )
        : null,
      createElement(
        'button',
        { 'data-testid': 'dialog-action', onClick: onAction, disabled },
        actionLabel,
      ),
    ),
}));

vi.mock('../../../index', () => ({
  useT: () => t,
  useNavigate: () => vi.fn(),
  useOpenpeeps: () => ({
    openpeepsApi: {
      admin: {
        useRolesList: () => ({ data: rolesList }),
        updateProfileRolesAction: () => updateRoles,
      },
    },
  }),
}));

vi.mock('../../../lib/apiErrorMessage', () => ({
  apiErrorMessage: () => 'Something went wrong',
}));

vi.mock('../../../components/layout/ToastProvider', () => ({
  useToast: () => ({ success: toastSuccess }),
}));

// Minimal profile standing in for ProfileWithMeta; the modal reads
// `profile.roles` to seed the checkbox state and `profile.id` for the API.
const profile = {
  id: 'profile-1',
  roles: [],
  controllers: [{ id: 'account-1', emailValidated: true }],
  createdAt: '2026-01-01T00:00:00.000Z',
} as never;

describe('ProfileRowActions Edit Roles success toast (#1775)', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  const click = (testId: string) => {
    const el = container!.querySelector(`[data-testid="${testId}"]`);
    expect(el).not.toBeNull();
    act(() => {
      (el as HTMLButtonElement).click();
    });
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    toastSuccess.mockClear();
    updateRoles.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
    root = undefined;
    container = undefined;
  });

  it('fires the "Roles updated" toast after a successful role update', async () => {
    act(() => {
      root!.render(createElement(ProfileRowActions, { profile }));
    });
    expect(toastSuccess).not.toHaveBeenCalled();

    // Open the Edit Roles modal, then submit.
    click('Edit Roles');
    await act(async () => {
      (
        container!.querySelector<HTMLButtonElement>(
          '[data-testid="dialog-action"]',
        ) as HTMLButtonElement
      ).click();
      await Promise.resolve();
    });

    expect(updateRoles).toHaveBeenCalledWith({ roles: [] });
    expect(toastSuccess).toHaveBeenCalledWith('Roles updated');
  });
});
