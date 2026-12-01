/**
 * #1995 (slice E), review round-1 suggestion 3 (RN). The RN auth screens must
 * route schema-borne validation codes through `localizingZodResolver` so a
 * field error shows localized copy — not the raw `validation.*` code.
 *
 * RN `RequestResetPassword` previously used the bare `zodResolver` while its
 * email schema now emits `validation.email.invalid`; on an invalid submit the
 * RN `FormMessage` would have rendered that raw code. This pins the screen's
 * resolver wiring: it must build the form resolver via `localizingZodResolver`
 * (the localizing wrapper), handing it the schema and a real translator — not
 * the bare `zodResolver`.
 *
 * The RN jest env cannot load the real `@openpeepshq/react` barrel (it
 * transitively imports the unbuilt `@openpeepshq/react-ui`), so both the
 * react and common entries are mocked; the spy `localizingZodResolver`
 * records the arguments the screen passes. RHF is mocked, mirroring the repo's
 * RN convention (EditProfileForm.test.tsx).
 */
const React = require('react');
const ReactTestRenderer = require('react-test-renderer');

// `mock`-prefixed: jest's babel-hoist allows mock factories to reference only
// variables starting with `mock`. A real translator keyed on the schema code.
const mockRealT = (key: string) =>
  key === 'validation.email.invalid' ? 'Enter a valid email address' : key;
const mockResolverCalls: { schema: unknown; t: (k: string) => string }[] = [];
const mockResetSchema = { __name: 'requestResetPasswordRequestSchema' };

jest.mock('react-native', () => ({
  View: (props: { children?: unknown }) =>
    React.createElement('View', props, props.children),
  ActivityIndicator: () => null,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: mockRealT }),
}));

jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: { show: jest.fn() },
}));

jest.mock('react-hook-form', () => ({
  useForm: () => ({
    control: undefined,
    formState: {},
    handleSubmit: () => () => {},
  }),
}));

jest.mock('@openpeepshq/common', () => ({
  requestResetPasswordRequestSchema: mockResetSchema,
}));

jest.mock('@openpeepshq/react', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: { requestResetPasswordAction: () => async () => {} },
  }),
  localizingZodResolver: jest.fn(
    (schema: unknown, t: (k: string) => string) => {
      mockResolverCalls.push({ schema, t });
      return async () => ({ values: {}, errors: {} });
    }
  ),
}));

jest.mock('../../components/ui/button', () => ({
  Button: (props: { onPress?: () => void; children?: unknown }) =>
    React.createElement('button', { onPress: props.onPress }, props.children),
}));

jest.mock('../../components/ui/themed-text', () => ({
  ThemedText: (props: { children?: unknown }) =>
    React.createElement('Text', props, props.children),
}));

jest.mock('../../components/ui/form', () => ({
  Form: (props: { children?: unknown }) =>
    React.createElement('Form', props, props.children),
  FormField: (props: { render?: (f: { field: unknown }) => unknown }) =>
    React.createElement(
      'FormField',
      null,
      props.render ? props.render({ field: {} }) : null
    ),
  FormInput: (props: { children?: unknown }) =>
    React.createElement('FormInput', props, props.children),
}));

jest.mock('../../components/icons/index', () => ({
  ArrowLeftIcon: () => null,
}));

import { RequestResetPassword } from './RequestResetPassword';

describe('RN RequestResetPassword field-validation resolver', () => {
  let tree: { unmount?: () => void } | undefined;

  beforeEach(() => {
    mockResolverCalls.length = 0;
  });

  afterEach(() => {
    ReactTestRenderer.act(() => {
      tree?.unmount?.();
    });
    tree = undefined;
  });

  it('builds the form resolver via localizingZodResolver (not the bare zodResolver)', () => {
    const { localizingZodResolver } = require('@openpeepshq/react');
    ReactTestRenderer.act(() => {
      tree = ReactTestRenderer.create(
        React.createElement(RequestResetPassword, {
          navigation: { navigate: jest.fn(), goBack: jest.fn() },
        })
      );
    });

    expect(localizingZodResolver).toHaveBeenCalledTimes(1);
    // It is handed the reset schema and a real translator — so a field error
    // renders localized copy, not the raw `validation.email.invalid` code.
    expect(mockResolverCalls[0].schema).toBe(mockResetSchema);
    expect(mockResolverCalls[0].t).toBe(mockRealT);
  });
});
