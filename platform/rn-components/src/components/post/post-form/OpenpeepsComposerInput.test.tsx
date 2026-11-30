/**
 * Issue #2364: the RN `OpenpeepsComposerInput` no longer offers a
 * Markdown / Rich text toggle — it always renders the formatting toolbar
 * (the native "rich text" surface). This suite pins that routing: the
 * toolbar is present on first render, no mode toggle exists, and every
 * typed value still reaches the parent `onChange` unchanged.
 */
const React = require('react');
const ReactTestRenderer = require('react-test-renderer');

jest.mock('react-native', () => ({
  View: (props: Record<string, unknown>) =>
    React.createElement('View', props, props.children),
  Pressable: (props: Record<string, unknown>) =>
    React.createElement('Pressable', props, props.children),
  ScrollView: (props: Record<string, unknown>) =>
    React.createElement('ScrollView', null, props.children),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts: { defaultValue?: string } = {}) =>
      opts.defaultValue ?? key,
  }),
}));

jest.mock('@openpeepshq/react', () => ({
  useOpenpeeps: () => ({
    currentProfile: { id: 'me', roles: [] },
    openpeepsApi: { useSearchProfiles: () => ({ data: undefined }) },
  }),
}));
jest.mock('../../../lib/utils', () => ({
  cn: (...a: unknown[]) => a.filter(Boolean).join(' '),
  maxContentLength: 500,
}));
jest.mock('../../profile/Avatar', () => ({ ProfileAvatar: () => null }));
jest.mock('../../ui/textarea', () => ({
  Textarea: React.forwardRef(
    (props: Record<string, unknown>, _ref: React.Ref) =>
      React.createElement('Textarea', props)
  ),
}));
jest.mock('../../ui/themed-text', () => ({
  ThemedText: (props: { children?: unknown }) =>
    React.createElement('ThemedText', null, props.children),
}));

import { OpenpeepsComposerInput } from './OpenpeepsMarkdownInput';

type TestRendererInstance = {
  root: {
    findAll: (
      pred: (n: unknown) => boolean
    ) => Array<{ type?: unknown; props?: Record<string, unknown> }>;
  };
};

const renderComposer = (
  onChange: jest.Mock,
  extraProps: Record<string, unknown> = {}
) => {
  let tree: TestRendererInstance;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      React.createElement(OpenpeepsComposerInput, {
        value: '',
        onChange,
        testId: 'composer',
        ...extraProps,
      } as never)
    );
  });
  return (tree as TestRendererInstance).root;
};

const composerField = (root: TestRendererInstance['root']) => {
  // The component forwards `testId` to the Textarea as `testID`.
  return root.findAll(
    (n) =>
      (n as { type?: unknown }).type === 'Textarea' &&
      (n as { props?: Record<string, unknown> }).props?.testID === 'composer'
  )[0];
};

const typeInField = (root: TestRendererInstance['root'], text: string) => {
  const field = composerField(root);
  if (!field) throw new Error('markdown field not rendered');
  ReactTestRenderer.act(() => {
    (
      field as { props: { onChangeText: (t: string) => void } }
    ).props.onChangeText(text);
  });
};

// The toolbar buttons are the only `accessibilityRole="button"` elements in
// the composer tree (no other buttons exist anymore).
const toolbarButtons = (root: TestRendererInstance['root']) =>
  root
    .findAll(
      (n) => (n as { props?: unknown }).props?.accessibilityRole === 'button'
    )
    .filter((el) => el.type === 'Pressable');

describe('OpenpeepsComposerInput (RN)', () => {
  it('always renders the formatting toolbar, with no mode toggle', () => {
    const root = renderComposer(jest.fn());
    // The full toolbar (bold, italic, heading, list, quote, link, code).
    expect(toolbarButtons(root)).toHaveLength(7);
    // No mode toggle: nothing carries a `selected` accessibility state.
    expect(
      root.findAll((n) => (n as { props?: unknown }).props?.accessibilityState)
    ).toHaveLength(0);
  });

  it('pushes typed text to onChange unchanged', () => {
    const onChange = jest.fn();
    const root = renderComposer(onChange);
    typeInField(root, 'plain **text**');
    expect(onChange).toHaveBeenLastCalledWith('plain **text**');
  });

  it('enforces the hard cap with blockOverflow and leaves it off without', () => {
    // maxContentLength (the mocked default) is 500.
    const withBlock = composerField(
      renderComposer(jest.fn(), { blockOverflow: true })
    );
    expect(withBlock.props.maxLength).toBe(500);

    const withoutBlock = composerField(
      renderComposer(jest.fn(), { blockOverflow: false })
    );
    expect(withoutBlock.props.maxLength).toBeUndefined();
  });
});
