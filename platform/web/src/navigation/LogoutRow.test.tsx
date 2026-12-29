/** @vitest-environment jsdom */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LogoutRow } from './AppSideBarMenus';

const { logout, navigate, toastError } = vi.hoisted(() => ({
  logout: vi.fn(),
  navigate: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@openpeepshq/react', () => ({
  useSsoLogout: () => logout,
  useT: () => (key: string) => key,
}));
vi.mock('@openpeepshq/react/components', () => ({
  useToast: () => ({ error: toastError }),
  useSidebarNavClose: () => undefined,
  NavWithTooltip: (props: { children: ReactNode }) => props.children,
}));
vi.mock('./webNavigator', () => ({
  createWebNavigator: () => ({ hrefOf: () => '/auth/login' }),
}));
vi.mock('react-router-dom', () => ({
  NavLink: () => null,
  useLocation: () => ({ pathname: '/' }),
  useNavigate: () => navigate,
}));

describe('LogoutRow', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(createElement(LogoutRow)));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const click = () =>
    act(async () => container.querySelector('button')?.click());

  it('goes to the login page after a local logout', async () => {
    logout.mockResolvedValue({ pushCleanup: 'ok' });
    await click();
    expect(navigate).toHaveBeenCalledWith('/auth/login');
  });

  it('reports a failed push cleanup, also on the way to the provider', async () => {
    logout.mockResolvedValue({
      pushCleanup: 'failed',
      pushCleanupMessage: 'Push cleanup failed',
      redirectedTo: 'idp',
    });
    await click();
    expect(toastError).toHaveBeenCalledWith('Push cleanup failed');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not navigate when leaving for the identity provider', async () => {
    logout.mockResolvedValue({ pushCleanup: 'ok', redirectedTo: 'idp' });
    await click();
    expect(logout).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
  });
});
