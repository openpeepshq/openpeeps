/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { useCurrentProfileSettings } = vi.hoisted(() => ({
  useCurrentProfileSettings: vi.fn(),
}));

vi.mock('./IdentityContext', () => ({ useCurrentProfileSettings }));

vi.mock('../server-data', () => {
  const colors = { primaryHex: '#336699', secondaryHex: '#993366' };
  const serverInfo = {
    communityConfig: {
      theme: { base: 'OpenpeepsLight', light: colors, dark: colors },
    },
  };
  return { useServerInfo: () => serverInfo };
});

import { OpenpeepsThemeProvider } from './OpenpeepsThemeProvider';

const STORAGE_KEY = 'openpeeps:base-theme';

/** Runs the real boot script, so the page and the provider cannot drift. */
const runBootScript = () => {
  const html = readFileSync(
    resolve(import.meta.dirname, '../../../../web/index.html'),
    'utf8',
  );
  const script = new DOMParser()
    .parseFromString(html, 'text/html')
    .querySelector('script:not([src]):not([type])')?.textContent;
  if (!script) throw new Error('index.html has no inline boot script');
  new Function(script)();
};

describe('OpenpeepsThemeProvider base theme for the next page load', () => {
  let root: Root;

  const render = (profileSettings?: { theme: string }) => {
    useCurrentProfileSettings.mockReturnValue(profileSettings);
    act(() => {
      root.render(createElement(OpenpeepsThemeProvider));
    });
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    vi.restoreAllMocks();
  });

  it('stores the resolved theme of a signed-in user and follows changes', () => {
    render({ theme: 'dark' });
    expect(localStorage.getItem(STORAGE_KEY)).toBe('OpenpeepsDark');
    render({ theme: 'light' });
    expect(localStorage.getItem(STORAGE_KEY)).toBe('OpenpeepsLight');
  });

  it('forgets the theme after signing out', () => {
    render({ theme: 'dark' });
    render(undefined);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('starts the next page load in the stored theme', () => {
    render({ theme: 'dark' });
    document.body.setAttribute('data-theme', 'OpenpeepsLight');

    runBootScript();

    expect(document.body.getAttribute('data-theme')).toBe('OpenpeepsDark');
  });

  it.each([null, 'something-else'])(
    'starts in the community theme when %s is stored',
    (stored) => {
      if (stored) localStorage.setItem(STORAGE_KEY, stored);
      document.body.setAttribute('data-theme', 'OpenpeepsLight');

      runBootScript();

      expect(document.body.getAttribute('data-theme')).toBe('OpenpeepsLight');
    },
  );

  it('still applies the theme when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render({ theme: 'dark' });
    expect(document.body.getAttribute('data-theme')).toBe('OpenpeepsDark');
  });
});
