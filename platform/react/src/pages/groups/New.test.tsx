/**
 * Web group-creation page wiring (#1775, round-1 review item 2, round-2 item 2):
 * after a successful submit the page must show the "Group created" success
 * toast. The hook is mocked to fire the page's `onSuccess` callback (which the
 * page wires to the real web toast), and the real web `ToastProvider` renders,
 * so the assertion is on the toast the user actually sees. The hook's own
 * callback-before-navigation contract is unit-tested in `useNewGroup.test.tsx`.
 */
// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/layout/ToastProvider';
import { NewGroup } from './New';

// The page's success toast is the hook's `success` string (see
// useNewGroup.test.tsx for where it is produced); the mock supplies the
// en copy directly, so this `t` just needs to return the defaultValue.
const t = vi.hoisted(
  () =>
    (key: string, opts?: { defaultValue?: string }): string =>
      opts?.defaultValue ?? key,
);

vi.mock('../../index', async () => {
  const { useSetPageHeader } = await import('../../stores/pageHeader');
  return { useT: () => t, useSetPageHeader };
});

vi.mock('../../components', async (importOriginal) => {
  // Keep the real `useToast` (the point of the test) — import it from the
  // leaf module the barrel re-exports, not through the mocked barrel.
  const { useToast } = await import('../../components/layout/ToastProvider');
  void importOriginal;
  return {
    GroupForm: () => createElement('div', { 'data-testid': 'group-form' }),
    ProfilesInput: () =>
      createElement('div', { 'data-testid': 'profiles-input' }),
    useCurrentProfile: () =>
      ({
        id: 'me',
        handle: 'me',
        roles: [
          { key: 'creator', capabilities: { add: ['core-groups-create'] } },
        ],
      }) as never,
    useToast,
  };
});

vi.mock('../../hooks', () => ({
  useNewGroup: (onSuccess?: (message: string) => void) => ({
    // Faithful to the real hook's success contract: `submit` reports a
    // successful create to the caller via `onSuccess` (see
    // useNewGroup.test.tsx for the real hook), so the page's toast is fired
    // before navigation, not by a post-navigation effect.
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
    submit: async () => onSuccess?.('Group created'),
  }),
}));

vi.mock('react-router-dom', () => ({
  Navigate: () => null,
}));

describe('NewGroup page success toast (#1775)', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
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
  });

  it('shows the "Group created" toast after a successful submit', async () => {
    act(() => {
      root!.render(createElement(ToastProvider, null, createElement(NewGroup)));
    });
    expect(container!.textContent).not.toContain('Group created');

    const submit = container!.querySelector<HTMLButtonElement>(
      '[data-testid="groups-create-submit"]',
    );
    expect(submit).not.toBeNull();

    await act(async () => {
      submit!.click();
      await Promise.resolve();
    });

    // The toast is rendered by the real ToastProvider into the corner stack.
    expect(container!.textContent).toContain('Group created');
  });
});
