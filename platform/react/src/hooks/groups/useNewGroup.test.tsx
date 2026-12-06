/**
 * Pins the `useNewGroup` success-toast contract (#1775, round-1 review item 1,
 * round-2 item 2): the shared hook reports a successful create to the caller
 * via an `onSuccess` callback — invoked *before* `navigate()` — rather than
 * firing a toast itself, because the hook is consumed by both the web page and
 * the RN screen and the RN app never mounts the web ToastProvider (it renders
 * its own native toasts). Firing the callback before `navigate()` matters:
 * navigation unmounts the group-creation page, so a post-navigation effect
 * would never run. Only the contexts the hook depends on are mocked;
 * validation, the `createGroup` call, and navigation run for real.
 */
// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNewGroup } from './useNewGroup';

const state = vi.hoisted(() => ({
  createGroup: vi.fn(async () => ({ handle: 'my_group' })),
}));
const navigate = vi.hoisted(() => vi.fn());
const onSuccess = vi.hoisted(() => vi.fn());
// The hook must never fire a toast itself (platform safety) — this spy pins
// that the success path stays toast-free inside the shared hook.
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
// The hook's success message comes from `t(key, { defaultValue })`, and the
// defaultValue equals the en locale copy — so return the defaultValue (the
// true user-facing string). Type-safe: no i18next typing to fight.
const t = vi.hoisted(
  () =>
    (key: string, opts?: { defaultValue?: string }): string =>
      opts?.defaultValue ?? key,
);

vi.mock('../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: { createGroupAction: () => state.createGroup },
  }),
}));
vi.mock('../../contexts/router', () => ({
  useNavigate: () => navigate,
  useHrefOf: () => vi.fn(() => ''),
}));
vi.mock('../../i18n/context', () => ({
  useT: () => t,
}));
vi.mock('../../components/layout/IdentityContext', () => ({
  useCurrentProfile: () =>
    ({
      id: 'me',
      handle: 'me',
      // `canCreateGroup` requires the `core-groups-create` capability.
      roles: [
        { key: 'creator', capabilities: { add: ['core-groups-create'] } },
      ],
    }) as never,
}));
vi.mock('../../components/server-data/context', () => ({
  useServerInfo: () => ({
    publicContent: true,
    communityConfig: { settings: {}, info: { name: 'Test' } },
  }),
}));

type HookResult = ReturnType<typeof useNewGroup>;

let root: Root | undefined;
let captured: HookResult | undefined;

const mountHook = (onSuccessArg?: (message: string) => void) => {
  const Probe = (): null => {
    captured = useNewGroup(onSuccessArg);
    return null;
  };
  const el = document.createElement('div');
  const r = createRoot(el);
  act(() => {
    r.render(createElement(Probe));
  });
  root = r;
};

const submitWith = async (displayName: string) => {
  // Two acts: the state update must render (refreshing the `submit`
  // closure's `groupData`) before the submit reads it.
  act(() => {
    captured!.setGroupData((prev) => ({
      ...prev,
      displayName,
      handle: '',
    }));
  });
  await act(async () => {
    await captured!.submit();
  });
};

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  captured = undefined;
  navigate.mockClear();
  onSuccess.mockClear();
  toast.success.mockClear();
  state.createGroup.mockReset();
  state.createGroup.mockResolvedValue({ handle: 'my_group' });
});

describe('useNewGroup success toast (#1775)', () => {
  it('reports the success message via onSuccess, before navigation, and does not toast itself', async () => {
    mountHook(onSuccess);

    await submitWith('My Group');

    expect(state.createGroup).toHaveBeenCalledWith(
      expect.objectContaining({ handle: 'my_group', members: [] }),
    );
    // The caller's toast callback fires with the exact user-facing copy ...
    expect(onSuccess).toHaveBeenCalledWith('Group created');
    // ... and *before* `navigate()`, since navigation unmounts the page: a
    // toast driven by a post-navigation effect would never run.
    expect(onSuccess.mock.invocationCallOrder[0]!).toBeLessThan(
      navigate.mock.invocationCallOrder[0]!,
    );
    expect(navigate).toHaveBeenCalledWith({
      type: 'group',
      handle: 'my_group',
    });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('does not call onSuccess or navigate when createGroup rejects', async () => {
    state.createGroup.mockRejectedValue(new Error('boom'));
    mountHook(onSuccess);

    await submitWith('My Group');

    expect(onSuccess).not.toHaveBeenCalled();
    expect(captured!.error).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });
});
