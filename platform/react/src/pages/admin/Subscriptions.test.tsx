/** @vitest-environment jsdom */
/**
 * Consumer-pin for the admin subscriptions page (issue #73 review round 2,
 * suggestions 10 and 11).
 *
 * The load-state contract: a failure of the subscriber-list query renders an
 * explicit error notice — never the "No subscribers" empty state, which would
 * make a Stripe outage look like an instance without subscribers. The date
 * contract: the period-end column is formatted with the active UI language.
 *
 * Only the transport is stubbed (the subscriber endpoint's response or
 * rejection); TanStack Query, the i18n provider, and the component itself run
 * for real.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const state = {
    listResult: { data: [] as unknown[] } as
      | { data: unknown[] }
      | { error: unknown },
    language: 'en',
  };
  const listEndpoint = Object.assign(
    async () => {
      if ('error' in state.listResult) throw state.listResult.error;
      // apiHook's throwError unwraps a `{ data }` envelope; a resolved
      // value without one is treated as an error response.
      return state.listResult;
    },
    {
      queryKey: () => ['admin', 'subscriptions', 'list'],
    },
  );
  const stubEndpoint = Object.assign(async () => ({ data: [] }), {
    queryKey: (...args: unknown[]) => ['stub', ...args],
  });
  const stubTree = (): unknown => {
    const handler: ProxyHandler<Record<string, unknown>> = {
      get: (target: Record<string, unknown>, prop: string) => {
        if (prop in target) return target[prop];
        const value =
          (stubEndpoint as unknown as Record<string, unknown>)[prop] ??
          stubTree();
        target[prop] = value;
        return value;
      },
    };
    return new Proxy<Record<string, unknown>>({}, handler);
  };
  const client = stubTree() as Record<string, unknown>;
  const admin = stubTree() as Record<string, unknown>;
  const subscriptions = stubTree() as Record<string, unknown>;
  subscriptions.list = listEndpoint;
  admin.subscriptions = subscriptions;
  client.admin = admin;
  // Stable i18n mock shared by every module that provides useT/useI18n.
  // The getter keeps `language` live so tests can flip it mid-flight.
  const fakeI18n = {
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
    i18n: {
      get language() {
        return fake.state.language;
      },
    },
  };
  const mockUseI18n = () => fakeI18n;
  const mockUseT = () => fakeI18n.t;
  return { state, client, mockUseI18n, mockUseT };
});

vi.mock('../../contexts/openpeeps', async () => {
  const { buildOpenpeepsApi } = await import('../../contexts/openpeeps/hooks');
  return {
    useT: fake.mockUseT,
    useI18n: fake.mockUseI18n,
    useOpenpeeps: () => ({
      openpeepsApi: buildOpenpeepsApi(
        fake.client as never,
        () => undefined,
        () => undefined,
      ),
      queryClient: new QueryClient(),
    }),
  };
});

vi.mock('../../components', () => ({
  Avatar: () => null,
}));

vi.mock('@openpeepshq/react-ui', () => ({
  Button: () => null,
  Input: () => null,
  LoadingSpinner: () => null,
  Dialog: () => null,
  DialogActions: () => null,
  DialogContent: () => null,
  DialogHeader: () => null,
  DialogTitle: () => null,
  // authHooks (via buildOpenpeepsApi) loads the real ToastProvider module,
  // which imports `Toast` from react-ui at module scope.
  Toast: () => null,
}));

vi.mock('../../index', async () => {
  const contexts = await import('../../contexts/openpeeps');
  return {
    useT: fake.mockUseT,
    useI18n: fake.mockUseI18n,
    useOpenpeeps: contexts.useOpenpeeps,
    useSetPageHeader: () => undefined,
    useServerInfo: () => ({
      payments: { stripe: { paidMembership: { enabled: true } } },
    }),
  };
});

import { AdminSubscriptions } from './Subscriptions';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const subscriber = {
  profile: {
    id: 'p1',
    handle: 'alice',
    displayName: 'Alice',
    createdAt: '2026-01-01T00:00:00Z',
  },
  stripeCustomerId: 'cus_1',
  subscription: {
    status: 'active',
    currentPeriodEnd: 1798761600,
    currentPeriodStart: 1796169600,
    cancelAtPeriodEnd: false,
    paymentMethod: { brand: 'visa', last4: '4242' },
  },
};

describe('AdminSubscriptions load states (issue #73 S10/S11)', () => {
  let root: Root;
  let container: HTMLDivElement;

  const render = () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    root = createRoot(container);
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <AdminSubscriptions />
        </QueryClientProvider>,
      );
    });
  };

  beforeEach(() => {
    fake.state.listResult = { data: [subscriber] };
    fake.state.language = 'en';
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('renders an error notice, not the empty state, when the list fails', async () => {
    fake.state.listResult = { error: new Error('stripe down') };
    render();
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
    });
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Failed to load the subscriber list.');
    expect(container.textContent).not.toContain('No subscribers');
  });

  it('formats the period-end date with the active UI language', async () => {
    render();
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(
        [...container.querySelectorAll('td')].some((td) =>
          /\d{1,2}\/\d{1,2}\/\d{4}/.test(td.textContent ?? ''),
        ),
      ).toBe(true);
    });
    const cells = [...container.querySelectorAll('td')].map(
      (td) => td.textContent ?? '',
    );
    expect(cells.some((text) => /\d{1,2}\/\d{1,2}\/\d{4}/.test(text))).toBe(
      true,
    );

    act(() => root.unmount());
    container.remove();

    fake.state.language = 'de';
    render();
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(
        [...container.querySelectorAll('td')].some((td) =>
          /\d{1,2}\.\d{1,2}\.\d{4}/.test(td.textContent ?? ''),
        ),
      ).toBe(true);
    });
  });
});
