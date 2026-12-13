/** @vitest-environment jsdom */
/**
 * Consumer-pin for the admin i18n screen's branch ordering (issue #2464
 * review S1).
 *
 * The behavioral contract is "the translation key tree's branches render
 * alphabetically at every level". The page sorts `Object.entries(current)`
 * in `NamespaceEditor`; this pins that consumer wiring: if the sort ever
 * reverts, the merged tree's insertion order (deliberately non-alphabetical
 * below) leaks into the rendered branch titles and this test fails.
 *
 * The real `AdminConfigurationI18n`/`NamespaceEditor` code path runs; only
 * the transport and the react-ui widgets are stubbed. `deepGet`/`deepSet`
 * are cloned into the `@openpeepshq/react-ui` mock so the page keeps using
 * real implementations (it imports them as values from the barrel), and the
 * `ExpandableBox` stub renders its `title` so the rendered branch-title
 * order is assertable A–Z.
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Cloned react-ui helpers (module-scope import would be a cross-package
// source import, which the package tsconfig rejects). deepGet is react-ui's
// undefined-safe reduce — common's naive `path.reduce((o, i) => o[i])`
// throws on the merged tree — and deepSet is common's (platform/common/src/
// lib/utils.ts), both intentionally untyped like their originals.
const { deepGet, deepSet } = vi.hoisted(() => ({
  deepGet: (obj: unknown, path: (string | number | symbol)[]): unknown =>
    path.reduce<unknown>(
      (o, key) =>
        o && typeof o === 'object'
          ? (o as Record<string | number | symbol, unknown>)[key]
          : undefined,
      obj,
    ),
  deepSet: <T,>(
    obj: T,
    path: string | (string | number)[],
    val: unknown,
  ): T => {
    const keys = Array.isArray(path)
      ? path
      : path
          .replace(/(\w)\[/g, '$1.[')
          .split('.')
          .map((k) =>
            k.includes('[') ? parseInt(k.substring(1, k.length - 1)) : k,
          );

    let subObject: unknown = obj;
    for (let i = 0; i < keys.length; i++) {
      const currentKey = keys[i];
      const nextKey = keys[i + 1];

      if (typeof nextKey !== 'undefined') {
        // @ts-expect-error deepset is not really typeable
        subObject[currentKey] = subObject[currentKey]
          ? // @ts-expect-error deepset is not really typeable
            subObject[currentKey]
          : // @ts-expect-error deepset is not really typeable
            isNaN(nextKey)
            ? {}
            : [];
      } else {
        // @ts-expect-error deepset is not really typeable
        subObject[currentKey] = val;
      }

      // @ts-expect-error deepset is not really typeable
      subObject = subObject[currentKey];
    }
    return obj;
  },
}));

const fake = vi.hoisted(() => ({
  // Non-alphabetical insertion order on purpose: branches and leaves mixed,
  // and out-of-order children inside the branches.
  merged: {
    en: {
      zebra: { yankee: 'Z-y', alpha: 'Z-a' },
      mango: 'Mango',
      alpha: { xray: 'A-x', bravo: 'A-b' },
    },
  },
  defaults: { en: {} },
  overrides: { en: {} },
}));

vi.mock('@openpeepshq/react-ui', () => ({
  // Null-component widget mocks (repo pattern, e.g. Members.test.tsx): the
  // page only needs them present. The branch titles come from NamespaceEditor
  // and are rendered verbatim in the DOM.
  ExpandableBox: ({
    title,
    children,
  }: {
    title?: ReactNode;
    children?: ReactNode;
  }) =>
    createElement(
      'div',
      { 'data-testid': 'expandable-box-stub' },
      createElement('div', { 'data-testid': 'eb-title' }, title),
      children,
    ),
  Button: () => null,
  Input: () => null,
  Label: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  Toast: () => null,
  deepGet,
  deepSet,
}));

vi.mock('../../index', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? key,
  useSetPageHeader: () => undefined,
  useOpenpeeps: () => ({
    openpeepsApi: {
      admin: {
        usei18n: () => ({
          isLoading: false,
          data: {
            defaults: fake.defaults,
            merged: fake.merged,
            overrides: fake.overrides,
          },
        }),
        updateI18nAction: () => async () => undefined,
      },
    },
  }),
}));

import { AdminConfigurationI18n } from './ConfigurationI18n';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('admin i18n screen branch ordering (issue #2464 S1)', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('renders branch titles alphabetically at every tree level', async () => {
    act(() => {
      root.render(createElement(AdminConfigurationI18n));
    });

    const titles = Array.from(
      container.querySelectorAll('[data-testid="eb-title"]'),
    ).map((el) => el.textContent);

    // Pre-order over the merged tree: root box, then every level sorted.
    expect(titles).toEqual([
      'AllPeeP Core',
      'alpha',
      'bravo',
      'xray',
      'mango',
      'zebra',
      'alpha',
      'yankee',
    ]);
  });
});
