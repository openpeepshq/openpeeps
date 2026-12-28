/** The reply page's image button (#2420). Every heavy import is mocked. */
import { type ReactNode } from 'react';
import ReactTestRenderer from 'react-test-renderer';

const React = require('react');

jest.mock('react-native', () => ({
  View: () => null,
  ActivityIndicator: () => null,
  TouchableWithoutFeedback: () => null,
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@openpeepshq/react', () => ({
  useOpenpeeps: () => ({
    currentProfile: { id: 'me', memberships: [] },
    openpeepsApi: {
      usePost: () => ({ data: undefined, isLoading: true }),
      createPostAction: () => jest.fn(),
    },
  }),
}));
jest.mock('@openpeepshq/common', () => ({
  visibleTextLength: () => 0,
  resolvePollOptionContents: () => [],
  pollOptionsWithinLimit: () => true,
  canSubmitPostContent: () => false,
}));
jest.mock('@react-navigation/native', () => ({}));
jest.mock('@react-navigation/native-stack', () => ({}));
jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: { show: jest.fn() },
}));
jest.mock('@gorhom/bottom-sheet', () => ({ BottomSheetModal: () => null }));
jest.mock('react-native-keyboard-aware-scroll-view', () => ({
  KeyboardAwareScrollView: () => null,
}));
jest.mock('react-hook-form', () => ({
  useForm: () => ({ reset: jest.fn() }),
}));
jest.mock('../../lib/post', () => ({
  hasProcessingAttachments: () => false,
}));
jest.mock('../../components/layout', () => ({
  HeaderActionButton: () => null,
  useSetPageHeader: jest.fn(),
}));
jest.mock('../../components/ui/themed-view', () => ({
  ThemedView: ({ children }: { children?: ReactNode }) =>
    React.createElement('View', null, children),
}));
jest.mock('../../components/ui/themed-text', () => ({
  ThemedText: () => null,
}));
jest.mock('../../components/ui/button', () => ({ Button: () => null }));

const mockPresentImagePicker = jest.fn();
jest.mock('../../components/custom/index', () => ({
  ImagePickerSheet: React.forwardRef((_props: unknown, ref: unknown) => {
    React.useImperativeHandle(ref, () => ({ present: mockPresentImagePicker }));
    return null;
  }),
  AudioPickerSheet: () => null,
  DocumentPickerSheet: () => null,
}));
jest.mock('../../components/post/index', () => ({ ReplyModal: () => null }));
jest.mock('../../components/post/CompactReplyParent', () => ({
  CompactReplyParent: () => null,
}));
jest.mock('../../components/post/post-form/PostForm', () => ({
  PostForm: () => null,
}));
jest.mock('../../components/post/post-form/PostTypeSwitcher', () => ({
  PostTypeSwitcher: () => null,
}));
jest.mock('../../components/post/post-form/Footer', () => ({
  Footer: (props: { onImagePress: () => void }) =>
    React.createElement('Footer', { onImagePress: props.onImagePress }),
}));

import { ReplyPost } from './Reply';

test('the image button opens the image sheet without a permission check (#2420)', () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <ReplyPost
        {...({ route: { params: { id: 'p1' } }, navigation: {} } as never)}
      />
    );
  });

  const footer = tree.root.find((node) => (node.type as unknown) === 'Footer');
  ReactTestRenderer.act(() => footer.props.onImagePress());

  // Synchronous on purpose: an awaited permission check would fail here.
  expect(mockPresentImagePicker).toHaveBeenCalledTimes(1);
});
