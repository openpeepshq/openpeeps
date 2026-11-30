/** @vitest-environment jsdom */
/**
 * Web pin for the last-owner leave guard (issue #1994, Phase 2·D): the guard
 * must surface its error through the app's toast stack (the near-action rule),
 * not a blocking `window.alert`, and only non-last owners get the exit modal.
 * The real `ToastProvider` runs so the rendered error region is the actual
 * user-visible feedback; only the app environment (API, router, auth, i18n)
 * and the react-ui popup chrome are stubbed.
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../layout/ToastProvider';
import { GroupOptionsMenu } from './GroupOptionsMenu';
import { lookup } from '../../test/i18nLookup';

// Mutable member roster the API mock reads at render time. `countGroupOwners`
// counts owners, so a second owner member is what flips `isLastOwner` off for
// the same current profile.
const membersRef = vi.hoisted(() => ({
  members: [] as { roles?: string[] | null }[],
}));

// Popup chrome: render items directly (no Radix open state) so the action
// buttons are clickable; Toast mirrors the real role so the provider's
// rendered feedback is asserted on the real user-visible region.
vi.mock('@openpeepshq/react-ui', () => ({
  PopupMenu: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  PopupMenuButton: ({ action, text }: { action: () => void; text?: string }) =>
    createElement('button', { type: 'button', onClick: action }, text),
  Toast: ({ children, variant }: { children?: ReactNode; variant?: string }) =>
    createElement(
      'div',
      { role: variant === 'error' ? 'alert' : 'status' },
      children,
    ),
}));

vi.mock('../../i18n', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    lookup(key) ?? opts?.defaultValue ?? key,
}));
vi.mock('../../contexts/router', () => ({
  useNavigate: () => () => undefined,
}));
vi.mock('../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: {
      useGroupMembers: () => ({ data: membersRef.members }),
      markGroupPostsSeenAction: () => () => Promise.resolve({}),
    },
    queryClient: {},
    client: {},
  }),
}));
vi.mock('../../lib/unseenCountsOptimistic', () => ({
  markGroupPostsRead: async () => {},
}));
vi.mock('../layout/IdentityContext', () => ({
  useAuthData: () => [],
  useCurrentProfile: () => ({
    id: 'me',
    memberships: [{ group: { id: 'g1' }, roles: ['owner'] }],
  }),
}));
vi.mock('./AddGroupMemberModal', () => ({
  AddGroupMemberModal: () =>
    createElement('div', { 'data-testid': 'add-member-modal' }),
}));
vi.mock('./ConfirmGroupExitModal', () => ({
  ConfirmGroupExitModal: () =>
    createElement('div', { 'data-testid': 'confirm-exit-modal' }),
}));
vi.mock('./DeleteGroupModal', () => ({
  DeleteGroupModal: () =>
    createElement('div', { 'data-testid': 'delete-group-modal' }),
}));

// The current profile holds an owner edge; `countGroupOwners(membersRef)` is
// what then decides the guard, so the roster is the single variable.
const group = {
  id: 'g1',
  handle: 'team',
  data: { type: 'group' },
} as never;

const findLeaveButton = (container: HTMLDivElement) =>
  Array.from(container.querySelectorAll('button')).find(
    (b) => b.textContent === lookup('groups.actions.leaveGroup')!,
  );

describe('GroupOptionsMenu last-owner leave guard', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  const mount = () => {
    const el = document.createElement('div');
    container = el;
    document.body.appendChild(el);
    act(() => {
      root = createRoot(el);
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(GroupOptionsMenu, { group }),
        ),
      );
    });
  };

  beforeEach(() => {
    membersRef.members = [];
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
  });

  it('shows the last-owner error as a toast and does not open the exit modal', () => {
    // Single owner (the current profile): guard fires, no exit modal.
    mount();

    act(() => {
      findLeaveButton(container as HTMLDivElement)?.click();
    });

    // No `window.alert` in the path: the error surfaces through the real
    // ToastProvider as an `alert`-role region carrying the localized copy.
    const errorCopy = lookup('groups.leave.lastOwnerError')!;
    const regions = container?.querySelectorAll('[role="alert"]') ?? [];
    expect(
      Array.from(regions).some((el) =>
        (el.textContent ?? '').includes(errorCopy),
      ),
    ).toBe(true);

    // The guard returns before opening the leave confirmation.
    expect(
      container?.querySelector('[data-testid="confirm-exit-modal"]'),
    ).toBeNull();
  });

  it('opens the exit modal for a non-last owner instead of toasting', () => {
    // A second owner exists, so the current profile is not the last one.
    membersRef.members = [{ roles: ['owner'] }, { roles: ['owner'] }];
    mount();

    act(() => {
      findLeaveButton(container as HTMLDivElement)?.click();
    });

    expect(
      container?.querySelector('[data-testid="confirm-exit-modal"]'),
    ).not.toBeNull();
    // No error toast on the happy path.
    expect(
      Array.from(container?.querySelectorAll('[role="alert"]') ?? []).some(
        (el) =>
          (el.textContent ?? '').includes(
            lookup('groups.leave.lastOwnerError')!,
          ),
      ),
    ).toBe(false);
  });
});
