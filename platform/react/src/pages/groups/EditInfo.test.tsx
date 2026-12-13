/**
 * Render-level pin for the issue's actual UX (#2465, review round-2 item 4):
 * the group edit-info screen renders the handle field, so the handle can be
 * changed when editing. Renders the real `GroupForm` inside the real screen;
 * only the network-own hook is mocked.
 */
// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n/I18nProvider';
import { EditGroupInfo } from './EditInfo';

const state = vi.hoisted(() => ({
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
  setGroupData: vi.fn(),
  submit: vi.fn(async () => undefined),
}));

vi.mock('../../index', async () => {
  const { useSetPageHeader } = await import('../../stores/pageHeader');
  return {
    useT: () => (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
    useSetPageHeader,
  };
});

vi.mock('../../hooks', () => ({
  useEditGroup: () => ({
    groupQuery: { isLoading: false, data: state.groupData },
    groupData: state.groupData,
    setGroupData: state.setGroupData,
    submitting: false,
    error: null,
    clearError: () => undefined,
    fieldErrors: {},
    canEdit: true,
    canEditCapabilities: true,
    submit: state.submit,
  }),
}));

vi.mock('react-router-dom', () => ({
  useParams: () => ({ handle: 'old_handle' }),
  Navigate: () => null,
}));

vi.mock('../../components/server-data/context', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../components/server-data/context')
    >();
  return {
    ...actual,
    useServerInfo: () =>
      ({ publicContent: false, registrationAllowed: false }) as never,
  };
});

vi.mock('../../contexts/openpeeps', () => ({
  useOpenpeeps: () =>
    ({
      openpeepsApi: {
        useMediaUpload: () => ({ upload: async () => '' }),
      },
    }) as never,
}));

describe('EditGroupInfo renders the editable handle field (#2465)', () => {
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

  it('shows the handle input with the loaded group handle in edit mode', () => {
    // Minimal i18n instance stand-in: I18nProvider only reads `t` and wires
    // its lifecycle listeners off the instance.
    const i18nStub = {
      isInitialized: true,
      language: 'en',
      t: (key: string, opts?: { defaultValue?: string }) =>
        opts?.defaultValue ?? key,
      on: () => undefined,
      off: () => undefined,
      changeLanguage: () => Promise.resolve(undefined),
    } as never;
    act(() => {
      root!.render(
        createElement(I18nProvider, {
          instance: i18nStub,
          children: createElement(EditGroupInfo),
        }),
      );
    });

    const handleInput = container!.querySelector<HTMLInputElement>(
      '[data-testid="groups-handle-input"]',
    );
    expect(handleInput).not.toBeNull();
    expect(handleInput!.value).toBe('old_handle');
  });
});
