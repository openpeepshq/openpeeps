/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { PluginStoreCatalog } from '@openpeepshq/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  catalog: undefined as unknown,
  install: vi.fn(async (_source: object) => ({ success: true })),
}));

vi.mock('../../index', () => ({
  useT: () => (_key: string, options: { defaultValue: string }) =>
    options.defaultValue,
  useOpenpeeps: () => ({
    openpeepsApi: {
      admin: {
        usePluginStoreCatalog: () => ({ data: api.catalog }),
        installPluginAction: () => api.install,
      },
    },
  }),
}));

import { PluginStore } from './PluginStore';

const listing = (id: string, priceCents = 0) => ({
  id,
  title: id,
  description: '',
  category: 'general',
  priceCents,
  currency: 'usd',
  latest: { version: '1.2.0' },
});

let container: HTMLDivElement;
let root: Root;

const render = async (
  catalog: PluginStoreCatalog,
  onInstalled = () => undefined,
) => {
  api.catalog = catalog;
  await act(async () =>
    root.render(
      <PluginStore
        installedKeys={new Set(['peeps/installed'])}
        onInstalled={onInstalled}
      />,
    ),
  );
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  api.install.mockClear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('PluginStore', () => {
  it('stays hidden while no store is configured', async () => {
    await render({ enabled: false, installable: false, listings: [] });
    expect(container.innerHTML).toBe('');
  });

  it('installs the latest version and offers no install for an installed plugin', async () => {
    const onInstalled = vi.fn();
    await render(
      {
        enabled: true,
        installable: true,
        listings: [listing('peeps/greeter', 500), listing('peeps/installed')],
      },
      onInstalled,
    );
    expect(container.textContent).toContain('5.00 USD');

    const buttons = container.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    await act(async () => buttons[0]?.click());

    expect(api.install).toHaveBeenCalledWith({
      type: 'store',
      listing: 'peeps/greeter',
      version: '1.2.0',
    });
    expect(onInstalled).toHaveBeenCalled();
  });

  it('shows the listings but blocks installs without the public key', async () => {
    await render({
      enabled: true,
      installable: false,
      listings: [listing('peeps/greeter')],
    });
    expect(container.textContent).toContain('PLUGIN_STORE_PUBLIC_KEY');
    expect(container.querySelector('button')?.disabled).toBe(true);
  });

  it('shows why an install failed', async () => {
    api.install.mockRejectedValueOnce(new Error('Purchase it first'));
    await render({
      enabled: true,
      installable: true,
      listings: [listing('peeps/greeter')],
    });
    await act(async () => container.querySelector('button')?.click());
    expect(container.textContent).toContain('Purchase it first');
  });
});
