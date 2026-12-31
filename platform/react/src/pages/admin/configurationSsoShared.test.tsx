import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../index', () => ({
  useOpenpeeps: vi.fn(),
  useT: () => (key: string) => key,
}));

import { emptyForm, SsoProviderFields } from './configurationSsoShared';

const render = (kind: 'google' | 'github' | 'oidc', patch: object = {}) =>
  renderToStaticMarkup(
    <SsoProviderFields
      form={{ ...emptyForm(kind), id: 'idp', ...patch }}
      onChange={() => undefined}
      lockId={false}
      host="peeps.example"
    />,
  );

const url =
  'https://peeps.example/api/openpeeps/core/v1/sso/oidc/idp/backchannel-logout';

describe('back-channel logout URI', () => {
  it('is shown when the provider has signing keys', () => {
    expect(render('google')).toContain(url);
    expect(render('oidc', { jwksUri: 'https://idp.example/jwks' })).toContain(
      url,
    );
  });

  it('is hidden without them, because logout tokens cannot be checked', () => {
    expect(render('github')).not.toContain(url);
    expect(render('oidc')).not.toContain(url);
  });
});
