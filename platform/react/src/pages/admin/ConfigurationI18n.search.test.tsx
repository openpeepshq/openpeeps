/** @vitest-environment jsdom */
/**
 * Consumer-pin for the admin i18n screen's key search filter (issue #2463
 * review, PR #2481).
 *
 * The behavioral contract: a >=3 char query renders only the matching
 * branches of the merged tree (parents of matches preserved, non-matching
 * subtrees pruned), and filtering is view-only — an edit made while a
 * filter is active lands on the full unfiltered overrides that save sends.
 * The real `AdminConfigurationI18n`/`NamespaceEditor`/`filterTree` code path
 * runs; only the transport and the react-ui widgets are stubbed. If
 * `filterTree` ever stops pruning (or an edit starts writing through the
 * filtered tree), the deliberately scattered merged tree below leaks into
 * the rendered titles or the save payload and these tests fail.
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Cloned react-ui helpers (module-scope imports would be cross-package
// source imports, which the package tsconfig rejects). deepGet/deepSet are
// react-ui's undefined-safe tree walkers — common's naive
// `path.reduce((o, i) => o[i])` throws on the merged tree.
const { deepGet, deepSet } = vi.hoisted(() => ({
  deepGet: (obj: unknown, path: (string | number | symbol)[]): unknown =>
    path.reduce<unknown>(
      (o, key) =>
        o && typeof o === 'object'
          ? (o as Record<string | number | symbol, unknown>)[key]
          : undefined,
      obj,
    ),
  deepSet: function deepSet<T>(
    obj: T,
    path: string | (string | number)[],
    val: unknown,
  ): T {
    const keys = Array.isArray(path)
      ? path
      : path
          .replace(/(\w)\[/g, '$1.[')
          .split('.')
          .map((k) =>
            k.includes('[') ? parseInt(k.substring(1, k.length - 1), 10) : k,
          );
    let sub: unknown = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i] as string | number;
      if (
        !(typeof sub === 'object' && sub !== null) ||
        !(key in (sub as Record<string | number, unknown>))
      ) {
        (sub as Record<string | number, unknown>)[key] =
          typeof keys[i + 1] === 'number' ? [] : {};
      }
      sub = (sub as Record<string | number, unknown>)[key];
    }
    (sub as Record<string | number, unknown>)[
      keys[keys.length - 1] as string | number
    ] = val;
    return obj;
  },
}));

const fake = vi.hoisted(() => ({
  // Scattered on purpose: non-matching siblings and nested keys around the
  // one `common/configuration/i18n` leaf the queries target.
  merged: {
    en: {
      zebra: { yankee: 'Z-y', alpha: 'Z-a' },
      mango: 'Mango',
      common: { configuration: { i18n: 'I18n', jam: 'Jam' } },
      alpha: { xray: 'A-x' },
    },
  },
  defaults: { en: {} },
  // Existing overrides outside the filtered view: the save-integrity test
  // proves an edit made while filtered keeps these in the payload.
  overrides: { en: { mango: 'Mango!', zebra: { yankee: 'Z-y!' } } },
  saved: null as unknown,
}));

vi.mock('@openpeepshq/react-ui', () => ({
  // The ExpandableBox stub renders its title so the rendered branch order
  // is assertable; Input/Button forward their props so typing and clicking
  // reach the page handlers.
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
  // `ref` must be dropped: React 19 warns when a mock receives a ref object
  // as a plain prop, and every Input here is uncontrolled for the test.
  Input: ({ ref: _ref, ...props }: Record<string, unknown>) =>
    createElement('input', props),
  Button: ({
    action,
    children,
  }: {
    action?: () => void;
    children?: ReactNode;
  }) => createElement('button', { onClick: action }, children),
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
        updateI18nAction: () => async (payload: unknown) => {
          fake.saved = payload;
        },
      },
    },
  }),
}));

import { AdminConfigurationI18n } from './ConfigurationI18n';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const setInputValue = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set;
  if (!setter || !(input instanceof HTMLInputElement)) {
    throw new Error(
      `search-input setter unavailable: tag=${(input as unknown as Element | null)?.tagName}`,
    );
  }
  setter.call(input, value);
  act(() => {
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const searchTitles = (container: HTMLDivElement) =>
  Array.from(container.querySelectorAll('[data-testid="eb-title"]')).map(
    (el) => el.textContent,
  );

const typeQuery = (container: HTMLDivElement, value: string) => {
  const input = container.querySelector(
    '[data-testid="i18n-search-input"]',
  ) as HTMLInputElement | null;
  if (!input) {
    throw new Error(`search input not rendered for query: ${value}`);
  }
  setInputValue(input, value);
};

describe('admin i18n screen key search filter (issue #2463)', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    fake.saved = null;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it('renders the full tree for short queries (>=3 char guard)', async () => {
    act(() => {
      root.render(createElement(AdminConfigurationI18n));
    });
    const full = searchTitles(container);

    typeQuery(container, 'ab');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    // 1-2 char queries must not filter, not even after the debounce delay.
    expect(searchTitles(container)).toEqual(full);
    expect(full).toContain('mango');
  });

  it('renders only matching branches and recovers on clear', async () => {
    act(() => {
      root.render(createElement(AdminConfigurationI18n));
    });
    expect(searchTitles(container)).toContain('mango');

    typeQuery(container, 'i18n');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    // Only the common > configuration > i18n branch survives; zebra, mango,
    // alpha and the jam sibling are pruned.
    expect(searchTitles(container)).toEqual([
      'AllPeeP Core',
      'common',
      'configuration',
      'i18n',
    ]);

    typeQuery(container, '');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(searchTitles(container)).toContain('mango');
  });

  it('saves the full unfiltered tree for an edit made while filtered', async () => {
    act(() => {
      root.render(createElement(AdminConfigurationI18n));
    });
    typeQuery(container, 'i18n');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    // The only visible leaf input is the filtered-in i18n one; LeafEditor
    // writes into the full unfiltered overrides regardless of the view.
    const leafInput = container.querySelector(
      'input:not([data-testid="i18n-search-input"])',
    ) as HTMLInputElement;
    setInputValue(leafInput, 'Custom!');

    const save = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Save',
    ) as HTMLButtonElement;
    act(() => {
      save.click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const saved = fake.saved as Record<string, Record<string, unknown>>;
    const en = saved.en as Record<string, unknown> | undefined;
    expect(en).toBeDefined();
    expect(en?.['common']).toEqual({
      configuration: { i18n: 'Custom!' },
    });
    // Overrides outside the filtered view stay in the payload: filtering
    // dropped nothing.
    expect(en?.['mango']).toBe('Mango!');
    expect(en?.['zebra']).toEqual({ yankee: 'Z-y!' });
  });
});
