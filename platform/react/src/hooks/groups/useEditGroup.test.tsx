/**
 * Pins the editable-handle contract of `useEditGroup` (#2465): the `info`
 * section now validates the handle like creation does, and the duplicate /
 * reserved server conflicts surface as a handle field error instead of a
 * generic toast. Only the contexts the hook depends on are mocked; the
 * validation logic and navigation run for real.
 */
// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditGroup } from './useEditGroup';

const state = vi.hoisted(() => ({
  updateGroup: vi.fn(async () => ({ handle: 'new_handle' })),
  groupData: {
    id: '11111111-1111-1111-1111-111111111111',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    handle: 'old_handle',
    displayName: 'My Group',
    description: '',
    rules: '',
    capabilities: {},
    membersCount: 1,
  },
}));
const navigate = vi.hoisted(() => vi.fn());
const t = vi.hoisted(
  () =>
    (key: string, opts?: { defaultValue?: string }): string =>
      opts?.defaultValue ?? key,
);

vi.mock('../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: {
      useGroupByHandle: () => ({
        data: state.groupData,
        isLoading: false,
      }),
      updateGroupAction: () => state.updateGroup,
    },
  }),
}));
vi.mock('../../contexts/router', () => ({
  useNavigate: () => navigate,
}));
vi.mock('../../i18n/context', () => ({
  useT: () => t,
}));
vi.mock('../../components/layout/IdentityContext', () => ({
  useAuthData: () => ({}) as never,
}));
vi.mock('@openpeepshq/common/lib', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@openpeepshq/common/lib')>()),
  checkGroupCapabilities: vi.fn(() => ({ success: true })),
}));

type HookResult = ReturnType<typeof useEditGroup>;

let root: Root | undefined;
let captured: HookResult | undefined;

const mountHook = () => {
  const Probe = (): null => {
    captured = useEditGroup('old_handle', { section: 'info' });
    return null;
  };
  const el = document.createElement('div');
  const r = createRoot(el);
  act(() => {
    r.render(createElement(Probe));
  });
  root = r;
};

const setHandleAndSubmit = async (handle: string) => {
  act(() => {
    captured!.setGroupData((prev) => ({ ...prev!, handle }));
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
  state.updateGroup.mockReset();
  state.updateGroup.mockResolvedValue({ handle: 'new_handle' });
});

describe('useEditGroup editable handle (#2465)', () => {
  it('saves the edited handle and navigates to the new group handle', async () => {
    mountHook();

    await setHandleAndSubmit('new_handle');

    expect(state.updateGroup).toHaveBeenCalledWith(
      expect.objectContaining({ handle: 'new_handle' }),
      { id: state.groupData.id },
    );
    expect(navigate).toHaveBeenCalledWith({
      type: 'group',
      handle: 'new_handle',
    });
    expect(captured!.error).toBeNull();
    expect(captured!.fieldErrors).toEqual({});
  });

  it('rejects an invalid handle locally without calling the API', async () => {
    mountHook();

    await setHandleAndSubmit('not a handle');

    expect(state.updateGroup).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(captured!.fieldErrors.handle).toMatch(/1–16 characters/i);
  });

  it('rejects a reserved handle locally without calling the API', async () => {
    mountHook();

    await setHandleAndSubmit('admin');

    expect(state.updateGroup).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(captured!.fieldErrors.handle).toMatch(/reserved/i);
  });

  it('rejects an empty handle locally without calling the API', async () => {
    mountHook();

    await setHandleAndSubmit('');

    expect(state.updateGroup).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(captured!.fieldErrors.handle).not.toBe('');
  });

  it('maps the server duplicate-handle conflict to a handle field error', async () => {
    state.updateGroup.mockRejectedValue({ errorKey: 'groups.handleExists' });
    mountHook();

    await setHandleAndSubmit('new_handle');

    expect(navigate).not.toHaveBeenCalled();
    expect(captured!.fieldErrors.handle).toMatch(/already in use/i);
    expect(captured!.error).toMatch(/already in use/i);
  });

  it('maps the server reserved-handle rejection to a handle field error', async () => {
    state.updateGroup.mockRejectedValue({
      errorKey: 'Handle is reserved',
    });
    mountHook();

    await setHandleAndSubmit('new_handle');

    expect(navigate).not.toHaveBeenCalled();
    expect(captured!.fieldErrors.handle).toMatch(/reserved/i);
  });

  it('leaves the handle untouched when the saved handle is unchanged', async () => {
    state.updateGroup.mockResolvedValueOnce({ handle: 'old_handle' });
    mountHook();

    await setHandleAndSubmit('old_handle');

    expect(state.updateGroup).toHaveBeenCalledWith(
      expect.objectContaining({ handle: 'old_handle' }),
      { id: state.groupData.id },
    );
    expect(navigate).toHaveBeenCalledWith({
      type: 'group',
      handle: 'old_handle',
    });
  });
});
