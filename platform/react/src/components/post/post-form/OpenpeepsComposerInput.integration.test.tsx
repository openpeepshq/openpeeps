/**
 * Issue #2364: `OpenpeepsComposerInput.test.tsx` stubs the rich surface, so it
 * proves prop forwarding but never that the *real* rich editor mounts
 * inside the composer. This suite keeps only the plain markdown textarea
 * mocked and lets the real `OpenpeepsRichMarkdownInput` (which the composer
 * now always renders) lazily load the real editor, then asserts the initial
 * markdown is parsed into the contenteditable, that the composer's own
 * `className` prop reaches the editing surface, and that no formatting-help
 * row is rendered above the editor.
 */
/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OpenpeepsComposerInput } from './OpenpeepsComposerInput';
// Warm vitest's module graph with the editor's whole dependency tree
// (mdxeditor, CodeMirror, …) before the test runs. `OpenpeepsRichMarkdownInput`
// loads it with `lazy(() => import('./RichMarkdownEditor'))`, so without this
// the on-demand chunk is transformed *during* the test (slow on cold CI
// runners). Importing the same module here makes that `import()` a cache hit
// that resolves in microtasks, so the wait below is a hang guard, not the
// mechanism.
import './RichMarkdownEditor';

const { useMediaUpload, useSearchProfiles } = vi.hoisted(() => ({
  useMediaUpload: vi.fn(),
  useSearchProfiles: vi.fn(),
}));

vi.mock('../../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: { useMediaUpload, useSearchProfiles },
  }),
}));

vi.mock('../../../i18n', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? key,
}));

vi.mock('../../../lib/canvasUtils', () => ({
  convertToWebpIfHeic: vi.fn(async (file: File) => file),
  normalizeSvgFile: vi.fn(async (file: File) => file),
}));

vi.mock('@openpeepshq/react-ui', () => ({
  // The real RichMarkdownEditor imports `cn` from here too; it just joins
  // class names, so a simple filter-join is enough for the test.
  cn: (...a: unknown[]) => a.filter(Boolean).join(' '),
}));

// The composer used to mount the plain markdown textarea in markdown mode;
// it now always renders the rich editor directly. (The dead
// `OpenpeepsMarkdownInput` component was removed in this change, so there is
// nothing to mock here any more.)

// mdxeditor + mdxeditor's gurx realm schedule on the microtask queue; the test
// polls (below) until the lazily-loaded editor has mounted.
describe('OpenpeepsComposerInput real rich surface', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  const render = (value: string, className?: string) => {
    act(() => {
      root!.render(
        createElement(OpenpeepsComposerInput, {
          value,
          onChange: () => {},
          className,
        }),
      );
    });
  };

  const waitForEditor = async (): Promise<HTMLElement> => {
    // Suspense (lazy import) + mdxeditor mount: `RichMarkdownEditor` is
    // loaded with `import()` inside `<Suspense>`, so its chunk resolves on
    // real I/O that pure microtask draining won't flush. Wait in bounded
    // real-time ticks, capping on both wall time and attempt count so a
    // regression fails instead of hanging.
    const deadline = Date.now() + 30000;
    for (let i = 0; i < 600; i++) {
      const editable =
        container!.querySelector<HTMLElement>('[contenteditable]');
      if (editable) return editable;
      if (Date.now() > deadline) break;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        // Also drain microtasks in case the chunk promise is already
        // resolved and only React's Suspense update is pending.
        for (let m = 0; m < 20; m++) await Promise.resolve();
      });
    }
    throw new Error('the real rich editor did not mount');
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    useMediaUpload.mockReturnValue({ upload: vi.fn() });
    useSearchProfiles.mockReturnValue({ data: { pages: [] } });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
  });

  it('mounts the real rich editor directly and parses the initial markdown', async () => {
    // `max-h-40` is the class the DM composer passes; it must travel all the
    // way from the composer prop to the editing surface (contenteditable).
    render('Hello **world**', 'max-h-40');

    const editable = await waitForEditor();
    // The carried-over markdown is parsed, not echoed: `**world**` renders
    // as a bold node, so the visible text is the rendered content.
    expect(editable.textContent).toBe('Hello world');
    const strong = editable.querySelector('strong');
    expect(strong, 'the bold run must render as a strong node').not.toBeNull();
    expect(strong!.textContent).toBe('world');
    // The composer's rich surface is compact, so the settled editing surface
    // must size to the compact height (min-h-24), not the full min-h-96.
    expect(editable.classList.contains('min-h-24')).toBe(true);
    expect(editable.classList.contains('min-h-96')).toBe(false);
    // The composer's own `className` prop reaches the editing surface, not
    // just the mocked rich input.
    expect(
      editable.classList.contains('max-h-40'),
      'the composer className must land on the contenteditable surface',
    ).toBe(true);
    // The formatting-help row was removed from `OpenpeepsRichMarkdownInput`
    // in this change (the editor toolbar already offers it). This is the only
    // suite that mounts the *real* rich input, so it is the place to pin that
    // removal: no "Formatting help" link may appear above the editor.
    const helpLink = [...container!.querySelectorAll('a')].find((a) =>
      (a.textContent ?? '').includes('Formatting help'),
    );
    expect(
      helpLink,
      'the formatting-help row must stay removed from the rich surface',
    ).toBeUndefined();
  }, 90000);
});
