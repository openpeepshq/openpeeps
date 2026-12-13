/**
 * Pins the editable-handle parity of the native group form (#2465, review
 * round-2 item 1): the handle field renders in edit mode too, not only on
 * create — mirroring the web render-level assertion in
 * `platform/react/src/pages/groups/EditInfo.test.tsx`.
 */

const React = require('react');
const ReactTestRenderer = require('react-test-renderer');

jest.mock('react-native', () => ({
  View: (props: { children?: unknown }) => React.createElement('View', props),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
  }),
}));

jest.mock('@openpeepshq/react', () => ({
  useGroupTemplateSelection: () => ({
    showCapabilityMatrix: true,
    templateSelection: 'custom',
    templateOptions: [],
    templateDescription: '',
    onTemplateChange: () => undefined,
  }),
}));

jest.mock('../form/index', () => ({
  HeaderAvatarInput: () => null,
  RadioSelect: (props: { children?: unknown }) =>
    React.createElement('RadioSelect', props),
}));

jest.mock('./GroupCapabilityMatrix', () => ({
  GroupCapabilityMatrix: () => null,
}));

jest.mock('../ui/input', () => ({
  Input: (props: Record<string, unknown>) =>
    React.createElement('Input', props),
}));

jest.mock('../ui/label', () => ({
  Label: (props: { children?: unknown }) =>
    React.createElement('label', null, props.children),
}));

jest.mock('../ui/textarea', () => ({
  Textarea: (props: { value?: unknown }) =>
    React.createElement('textarea', { value: props.value }),
}));

jest.mock('../ui/themed-text', () => ({
  ThemedText: (props: { children?: unknown }) =>
    React.createElement('ThemedText', null, props.children),
}));

import type { GroupData } from '@openpeepshq/common';
import { GroupForm } from './GroupForm';

const groupData = {
  handle: 'old_handle',
  displayName: 'My Group',
  description: '',
  rules: '',
  capabilities: {},
} as unknown as GroupData;

const renderForm = (isEdit: boolean) => {
  let tree: ReturnType<typeof ReactTestRenderer.create>;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      React.createElement(GroupForm, {
        groupData,
        onChange: () => undefined,
        isEdit,
        sections: ['info'],
      })
    );
  });
  return tree!;
};

describe('RN GroupForm editable handle in edit mode (#2465)', () => {
  it('renders the handle input bound to the group handle when editing', () => {
    const tree = renderForm(true);
    const inputs = tree.root.findAll(
      (node: { type: unknown; props: { value?: unknown } }) =>
        node.type === 'Input' && node.props.value === 'old_handle'
    );
    expect(inputs).toHaveLength(1);
    expect(inputs[0].props.value).toBe('old_handle');
    expect(inputs[0].props.placeholder).toBe('my_group');
  });

  it('keeps rendering the handle field on create (no regression)', () => {
    const tree = renderForm(false);
    const inputs = tree.root.findAll(
      (node: { type: unknown; props: { value?: unknown } }) =>
        node.type === 'Input' && node.props.value === 'old_handle'
    );
    expect(inputs).toHaveLength(1);
    expect(inputs[0].props.value).toBe('old_handle');
  });
});
