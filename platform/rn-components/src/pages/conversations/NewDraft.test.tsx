/** The image button of a new message opens the sheet directly (#2420). */
const React = require('react');
const ReactTestRenderer = require('react-test-renderer');

jest.mock('react-native', () => ({
  View: 'View',
  ScrollView: 'ScrollView',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  TouchableOpacity: 'TouchableOpacity',
  ActivityIndicator: 'ActivityIndicator',
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@gorhom/bottom-sheet', () => ({}));
jest.mock('@openpeepshq/common', () => ({}));
jest.mock('@openpeepshq/react', () => ({
  DM_MAX_ATTACHMENTS: 4,
  canSendDmMessage: () => false,
  useOpenpeeps: () => ({ currentProfile: { id: 'me', handle: 'me' } }),
  useCreateConversation: () => ({
    message: '',
    setMessage: jest.fn(),
    attachments: [],
    setAttachments: jest.fn(),
    send: jest.fn(),
    submitting: false,
  }),
}));
jest.mock('../../stores/useNewConversationStore', () => ({
  useNewConversationStore: () => ({
    members: [{ id: 'p1', handle: 'ada' }],
    clearMembers: jest.fn(),
    contnt: '',
    setContt: jest.fn(),
  }),
}));
jest.mock('../../components/layout', () => ({ useSetPageHeader: jest.fn() }));
jest.mock('../../components/ui/themed-view', () => ({
  ThemedView: 'ThemedView',
}));
jest.mock('../../components/ui/themed-text', () => ({
  ThemedText: 'ThemedText',
}));
jest.mock('../../components/ui/button', () => ({ Button: 'Button' }));
jest.mock('../../components/icons/index', () => ({
  ImageIcon: 'ImageIcon',
  SendHorizonalIcon: 'SendHorizonalIcon',
}));
jest.mock('../../components/post/post-form/ComposeAttachments', () => ({
  ComposeAttachments: 'ComposeAttachments',
}));
jest.mock('../../components/post/post-form/OpenpeepsMarkdownInput', () => ({
  OpenpeepsComposerInput: 'OpenpeepsComposerInput',
}));
jest.mock('../../lib/utils', () => ({ maxContentLength: 5000 }));
jest.mock('../../lib/post', () => ({ isAttachmentProcessing: () => false }));

const mockPresentImagePicker = jest.fn();
jest.mock('../../components/custom/index', () => ({
  ImagePickerSheet: React.forwardRef((_props: unknown, ref: unknown) => {
    React.useImperativeHandle(ref, () => ({ present: mockPresentImagePicker }));
    return null;
  }),
}));

import { DraftMessage } from './NewDraft';

it('opens the image sheet directly from the image button', () => {
  let tree: ReturnType<typeof ReactTestRenderer.create>;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      React.createElement(DraftMessage, { navigation: {} } as never)
    );
  });
  ReactTestRenderer.act(() => {
    tree.root.findByProps({ testID: 'conversation-add-image' }).props.onPress();
  });
  // Synchronous on purpose: an awaited permission check would fail here.
  expect(mockPresentImagePicker).toHaveBeenCalledTimes(1);
});
