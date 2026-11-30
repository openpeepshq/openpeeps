/** @vitest-environment jsdom */
import { act, createElement, type ChangeEvent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OpenpeepsComposerInput } from './OpenpeepsComposerInput';

vi.mock('../../../i18n', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? key,
}));

// Issue #2364: the composer always renders the rich editor. The rich surface
// is stubbed as a textarea so the test can pin that it mounts and that
// value/onChange/maxLength/placeholder/testId/className are forwarded.
vi.mock('./OpenpeepsRichMarkdownInput', () => ({
  OpenpeepsRichMarkdownInput: (props: {
    value?: string;
    onChange?: (value: string) => void;
    maxLength?: number;
    placeholder?: string;
    testId?: string;
    className?: string;
    compact?: boolean;
  }) =>
    createElement('textarea', {
      'data-testid': 'rich-input',
      'data-max-length': props.maxLength,
      'data-compact': props.compact ? 'true' : 'false',
      placeholder: props.placeholder,
      'data-rich-id': props.testId,
      className: props.className,
      value: props.value,
      onChange: (e: ChangeEvent<HTMLTextAreaElement>) =>
        props.onChange?.(e.target.value),
    }),
}));

const setNativeValue = (field: HTMLTextAreaElement, value: string): void => {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype,
    'value',
  )?.set;
  setter?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('OpenpeepsComposerInput', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;
  let formState: { content: string };
  let onChangeCalls: string[];

  // Mirrors the real parent (e.g. the DM composer): it owns `content` and
  // passes the latest value back down on every re-render.
  const render = () => {
    act(() => {
      root?.render(
        createElement(OpenpeepsComposerInput, {
          value: formState.content,
          onChange: (v: string) => {
            formState.content = v;
            onChangeCalls.push(v);
          },
          testId: 'composer',
          placeholder: 'Write a message…',
          className: 'max-h-40',
        }),
      );
    });
  };

  const reRender = () => {
    act(() => {
      root?.render(
        createElement(OpenpeepsComposerInput, {
          value: formState.content,
          onChange: (v: string) => {
            formState.content = v;
            onChangeCalls.push(v);
          },
          testId: 'composer',
          placeholder: 'Write a message…',
          className: 'max-h-40',
        }),
      );
    });
  };

  const richField = () =>
    container!.querySelector<HTMLTextAreaElement>('[data-testid="rich-input"]');

  const type = (field: HTMLTextAreaElement, value: string) => {
    act(() => {
      setNativeValue(field, value);
    });
    reRender();
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    formState = { content: '' };
    onChangeCalls = [];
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

  it('renders the rich editor by default, with no mode toggle', () => {
    render();
    expect(richField()).not.toBeNull();
    // No Markdown / Rich text toggle buttons exist anymore.
    expect(container!.querySelectorAll('button')).toHaveLength(0);
  });

  it('forwards value, onChange, testId, placeholder, className and the 500 budget to the rich editor', () => {
    render();
    const rich = richField()!;
    expect(rich.dataset.maxLength).toBe('500'); // POST_MAX_VISIBLE_LENGTH
    expect(rich.dataset.compact).toBe('true');
    expect(rich.dataset.richId).toBe('composer');
    expect(rich.placeholder).toBe('Write a message…');
    expect(rich.className).toContain('max-h-40');

    type(rich, 'Hello **world**');
    expect(formState.content).toBe('Hello **world**');
    expect(onChangeCalls).toEqual(['Hello **world**']);
  });

  it('keeps a caller-supplied budget', () => {
    act(() => {
      root?.render(
        createElement(OpenpeepsComposerInput, {
          value: '',
          onChange: () => {},
          maxLength: 120,
        }),
      );
    });
    expect(richField()!.dataset.maxLength).toBe('120');
  });
});
