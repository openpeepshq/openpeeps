/** @vitest-environment jsdom */
/**
 * Pins `useHasPluginComponents`, the predicate a host uses to decide whether a
 * plugin has taken one of its slots over — today the web sidebar asking
 * whether `plugins.navigation.main.replace` is filled before it renders the
 * core main-menu links.
 *
 * Registration goes through `window.__OPENPEEPS_PLUGINS__.registerComponent`,
 * the same entry point a plugin asset calls, so this exercises the real queue
 * → controller → provider-state path rather than a stub. The no-provider case
 * is the React Native one: `usePluginRegistry` throws there, which is why this
 * hook exists at all, so a regression that reuses it would show up here.
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  PluginRegistryProvider,
  useHasPluginComponents,
} from './PluginRegistryProvider';

const SLOT = 'plugins.navigation.main.replace';
const OTHER_SLOT = 'plugins.navigation.main.top';

const Probe = ({ slot, seen }: { slot: string; seen: boolean[] }) => {
  seen.push(useHasPluginComponents(slot));
  return null;
};

describe('useHasPluginComponents', () => {
  let container: HTMLDivElement;
  let root: Root;
  let seen: boolean[];

  const render = (node: ReactNode) => {
    act(() => {
      root.render(node);
    });
  };

  const registerInto = (slot: string, key: string) => {
    act(() => {
      window.__OPENPEEPS_PLUGINS__?.registerComponent(slot, key, () => null);
    });
  };

  const latest = () => seen[seen.length - 1];

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    seen = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('reports false without a provider instead of throwing', () => {
    render(createElement(Probe, { slot: SLOT, seen }));

    expect(latest()).toBe(false);
  });

  it('reports false while the slot is empty', () => {
    render(
      createElement(
        PluginRegistryProvider,
        null,
        createElement(Probe, { slot: SLOT, seen }),
      ),
    );

    expect(latest()).toBe(false);
  });

  it('reports true once a plugin registers for the slot', () => {
    render(
      createElement(
        PluginRegistryProvider,
        null,
        createElement(Probe, { slot: SLOT, seen }),
      ),
    );
    expect(latest()).toBe(false);

    registerInto(SLOT, 'test/replacement');

    expect(latest()).toBe(true);
  });

  it('ignores a plugin registered for a different slot', () => {
    render(
      createElement(
        PluginRegistryProvider,
        null,
        createElement(Probe, { slot: SLOT, seen }),
      ),
    );

    registerInto(OTHER_SLOT, 'test/top');

    expect(latest()).toBe(false);
  });
});
