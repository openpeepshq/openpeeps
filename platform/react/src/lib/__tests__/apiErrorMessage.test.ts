import { SseError } from '@openpeepshq/fetch-client';
import i18next from 'i18next';
import { describe, expect, it } from 'vitest';
import { apiErrorKey, apiErrorMessage } from '../apiErrorMessage';

const DICT: Record<string, string> = {
  'error.pollClosed': 'This poll has ended.',
  'error.postCreateForbidden':
    "You don't have permission to create this kind of post here.",
  'groups.leave.lastOwnerError':
    'You are the last owner. Assign another owner before leaving.',
  'auth.login.invalidCredentials':
    "This email/password combination doesn't match a valid account.",
  'auth.register.missingCapabilities':
    "You don't have permission to create an account on this server.",
  'error.emailAlreadyTaken': 'That email is already in use.',
  'common.errors.unauthorized': 'Please log in to continue',
  'common.errors.forbidden': "You don't have permission to perform this action",
  'common.errors.notFound': 'Not found',
  'common.errors.serverError': 'Server error. Please try again later.',
  'common.errors.networkError': 'Network error. Please check your connection.',
  'common.errors.error': 'Error',
  // One key per `apiErrorKey` source position, so the precedence
  // test below can tell which position won.
  'chain.positionErrorKey': 'errorKey position won',
  'chain.positionKey': 'key position won',
  'chain.positionErrorKeyNested': 'error.key position won',
  'chain.positionErrorErrorKey': 'error.errorKey position won',
  'chain.positionErrorMessage': 'error.message position won',
  'chain.positionMessage': 'message position won',
  // Parameterized server key (413 oversize): the copy interpolates {{max}},
  // so the mapper must forward the wire `parameters` into `t()`.
  'validation.media.oversize':
    'File exceeds the maximum upload size of {{max}} MB.',
};

const i18n = i18next.createInstance();
i18n.init({
  resources: { en: { translation: DICT } },
  lng: 'en',
  fallbackLng: 'en',
  initImmediate: false,
});
const t = i18n.getFixedT('en');

describe('apiErrorKey', () => {
  it('extracts from the known error shapes', () => {
    expect(apiErrorKey({ message: 'boom' })).toBe('boom');
    expect(apiErrorKey({ key: 'some.key' })).toBe('some.key');
    expect(apiErrorKey({ errorKey: 'error.pollClosed' })).toBe(
      'error.pollClosed',
    );
    expect(apiErrorKey({ error: { key: 'some.key' } })).toBe('some.key');
    expect(apiErrorKey({ error: { errorKey: 'some.key' } })).toBe('some.key');
    expect(apiErrorKey({ error: { message: 'boom' } })).toBe('boom');
    expect(apiErrorKey(new Error('boom'))).toBe('boom');
    expect(apiErrorKey('boom')).toBe('boom');
    expect(apiErrorKey(null)).toBe('');
    expect(apiErrorKey({})).toBe('');
  });

  it('returns empty for non-string values in candidate positions', () => {
    // The guards are `typeof candidate === 'string'`. A truthy non-string
    // candidate (even with a string `message` further down the chain, since
    // `??` stops at the first defined position) must not leak into the
    // mapper as a raw message — it resolves to `''`.
    expect(apiErrorKey({ errorKey: 123 })).toBe('');
    expect(apiErrorKey({ key: 123, message: 'boom' })).toBe('');
    expect(apiErrorKey({ message: 42 })).toBe('');
    expect(apiErrorKey({ error: null })).toBe('');
    expect(apiErrorKey({ error: { message: 42 } })).toBe('');
    expect(apiErrorKey(undefined)).toBe('');
    expect(apiErrorKey(42)).toBe('');
  });
});

describe('apiErrorMessage', () => {
  it('resolves the candidate through the documented precedence chain', () => {
    // Each assertion drops the higher-priority positions so the one under
    // test is the first present in `apiErrorKey`'s `??` chain. A
    // reordering changes which key wins and breaks an assertion. The
    // expected value is the *translated copy* (not the key), so it proves
    // which position actually reached the mapper.
    const P = {
      errorKey: 'chain.positionErrorKey',
      key: 'chain.positionKey',
      error: {
        key: 'chain.positionErrorKeyNested',
        errorKey: 'chain.positionErrorErrorKey',
        message: 'chain.positionErrorMessage',
      },
      message: 'chain.positionMessage',
    };
    // errorKey (highest) beats everything below it.
    expect(apiErrorMessage(P, t)).toBe('errorKey position won');
    // key beats the nested error.* and the top-level message.
    expect(apiErrorMessage({ ...P, errorKey: undefined }, t)).toBe(
      'key position won',
    );
    // error.key beats error.errorKey / error.message / message.
    expect(
      apiErrorMessage({ ...P, errorKey: undefined, key: undefined }, t),
    ).toBe('error.key position won');
    expect(
      apiErrorMessage(
        {
          ...P,
          errorKey: undefined,
          key: undefined,
          error: { ...P.error, key: undefined },
        },
        t,
      ),
    ).toBe('error.errorKey position won');
    expect(
      apiErrorMessage(
        {
          ...P,
          errorKey: undefined,
          key: undefined,
          error: { ...P.error, key: undefined, errorKey: undefined },
        },
        t,
      ),
    ).toBe('error.message position won');
    // Only the top-level message is present.
    expect(
      apiErrorMessage(
        {
          errorKey: undefined,
          key: undefined,
          error: {
            ...P.error,
            key: undefined,
            errorKey: undefined,
            message: undefined,
          },
          message: 'chain.positionMessage',
        },
        t,
      ),
    ).toBe('message position won');
  });

  it('takes the top-level status over a nested error.status', () => {
    // `errorStatus` reads `record.status ?? record.error?.status`; the wire
    // body carries the authoritative code on the outside. A 404 on the
    // outside with a 500 nested must render the 404 copy, not the 500 copy.
    expect(apiErrorMessage({ status: 404, error: { status: 500 } }, t)).toBe(
      'Not found',
    );
    // No top-level status falls through to the nested one (sub-500 nested
    // statuses render the status copy; a nested 5xx *with* a message
    // passes through raw, like its top-level counterpart).
    expect(
      apiErrorMessage({ error: { status: 403, message: 'nope' } }, t),
    ).toBe("You don't have permission to perform this action");
  });

  it('pins the register 409 email-already-taken copy for the wire shape', () => {
    // `registerHandler` throws `conflict('error.emailAlreadyTaken')`; Riddl
    // serializes it to `{ status: 409, message: 'error.emailAlreadyTaken' }`.
    // The key must translate (it exists in the locale files), so the
    // register toast shows the localized "already in use" copy, not the
    // raw key or the generic 409 handling.
    expect(
      apiErrorMessage({ status: 409, message: 'error.emailAlreadyTaken' }, t),
    ).toBe('That email is already in use.');
  });

  it('pins the register 403 missing-capabilities copy for the wire shape', () => {
    // `registerHandler` throws
    // `forbidden('auth.register.missingCapabilities')`; Riddl serializes it
    // to `{ status: 403, message: 'auth.register.missingCapabilities' }`.
    // The key must translate (it exists in the locale files), so the
    // register toast shows the localized copy instead of the generic 403
    // "permission" message (review round 4, suggestion 3).
    expect(
      apiErrorMessage(
        { status: 403, message: 'auth.register.missingCapabilities' },
        t,
      ),
    ).toBe("You don't have permission to create an account on this server.");
  });

  it('translates server messages that are i18n keys, in any namespace', () => {
    expect(
      apiErrorMessage({ status: 409, message: 'error.pollClosed' }, t),
    ).toBe('This poll has ended.');
    expect(
      apiErrorMessage(
        { status: 409, message: 'groups.leave.lastOwnerError' },
        t,
      ),
    ).toBe('You are the last owner. Assign another owner before leaving.');
  });

  it('forwards wire parameters into t() for parameterized server keys', () => {
    // The server emits the 413 oversize rejection with
    // `{ errorKey: 'validation.media.oversize', parameters: { max } }` (see
    // `createAttachment.ts`). A mapper that drops the second `t()` argument
    // would degrade every 413 to the raw key or an un-interpolated template,
    // so the rendered copy is pinned here with the parameter applied.
    expect(
      apiErrorMessage(
        {
          status: 413,
          message: 'validation.media.oversize',
          errorKey: 'validation.media.oversize',
          parameters: { max: 25 },
        },
        t,
      ),
    ).toBe('File exceeds the maximum upload size of 25 MB.');
    // No parameters on the wire → the raw i18next `{{max}}` placeholder
    // stays visible, which is still better than the key itself.
    expect(
      apiErrorMessage({ status: 413, message: 'validation.media.oversize' }, t),
    ).toBe('File exceeds the maximum upload size of {{max}} MB.');
    // The SSE relay path: an `SseError` built from the same wire body must
    // carry `parameters` too (relayed by `buildSource`), so a rejection
    // reaching the mapper through an SSE stream renders the same
    // interpolated copy instead of the raw `{{max}}` placeholder.
    const sseOversize: SseError = {
      status: 413,
      key: 'validation.media.oversize',
      message: 'validation.media.oversize',
      parameters: { max: 25 },
    };
    expect(apiErrorMessage(sseOversize, t)).toBe(
      'File exceeds the maximum upload size of 25 MB.',
    );
  });

  it('passes through human-readable server messages', () => {
    expect(
      apiErrorMessage({ status: 422, message: 'Something specific' }, t),
    ).toBe('Something specific');
  });

  it('maps default HTTP messages to localized copy by status', () => {
    expect(
      apiErrorMessage({ status: 401, message: 'Authentication needed' }, t),
    ).toBe('Please log in to continue');
    expect(apiErrorMessage({ status: 403, message: 'Forbidden' }, t)).toBe(
      "You don't have permission to perform this action",
    );
    expect(apiErrorMessage({ status: 404, message: 'Not found' }, t)).toBe(
      'Not found',
    );
  });

  it('prefers the status copy over untranslated raw messages (sub-500 only)', () => {
    expect(apiErrorMessage({ status: 404, message: 'Post not found' }, t)).toBe(
      'Not found',
    );
  });

  it('passes message-bearing 5xx through raw (main waiting-room behavior)', () => {
    // 5xx with a human-readable message is shown as-is: the message is
    // already user copy (proxy/gateway text, SSE stream failures), and
    // main's jam waiting-room tests pin this passthrough (useJamPeople /
    // useJamFooterControls, via SSE #2311). A 5xx *without* a message still
    // maps to the generic server copy (below).
    expect(
      apiErrorMessage({ status: 500, message: 'Internal server error' }, t),
    ).toBe('Internal server error');
    expect(
      apiErrorMessage(
        { status: 500, message: 'Missing capabilities: core-posts-react' },
        t,
      ),
    ).toBe('Missing capabilities: core-posts-react');
    expect(apiErrorMessage({ status: 503, message: 'bad gateway' }, t)).toBe(
      'bad gateway',
    );
  });

  it('pins message-bearing 5xx passthrough for both resolver shapes', () => {
    // Regression pin for the seam that drifted in rounds 6/7: the deciding
    // case is an *unknown* message candidate carrying an HTTP status.
    // Exercised through both resolver shapes main actually produces:
    // a pass-through `t` (like `waitingRoomTMock`, which returns unknown
    // keys raw) and the full-dict `t` above. Reordering the
    // network/translate/status/return resolution so a 5xx re-enters the
    // status copy must fail here and in the jam waiting-room suites.
    // The case is fed as a fetch-client `SseError`, the shape the SSE
    // streams actually hand the mapper.
    const sseError: SseError = { status: 503, message: 'bad gateway' };
    const passthroughT = ((key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key) as typeof t;
    for (const resolveT of [t, passthroughT]) {
      expect(apiErrorMessage(sseError, resolveT)).toBe('bad gateway');
      expect(apiErrorMessage({ status: 500, message: 'boom' }, resolveT)).toBe(
        'boom',
      );
    }
  });

  it('uses a known wire key over the status copy', () => {
    expect(
      apiErrorMessage(
        { status: 404, message: 'Not found', key: 'error.pollClosed' },
        t,
      ),
    ).toBe('This poll has ended.');
  });

  it('maps forbidden/unauthenticated to localized copy when no specific key is present', () => {
    // A 403 whose message is the raw 'Forbidden' text (not a known i18n key)
    // falls back to the generic forbidden copy; the same for a 401.
    expect(apiErrorMessage({ status: 403, message: 'Forbidden' }, t)).toBe(
      "You don't have permission to perform this action",
    );
    expect(apiErrorMessage({ status: 401 }, t)).toBe(
      'Please log in to continue',
    );
    // A 404 with a raw message maps to the localized not-found copy.
    expect(apiErrorMessage({ status: 404 }, t)).toBe('Not found');
  });

  it('translates a specific forbidden key over the generic status copy', () => {
    // `throw forbidden('error.postCreateForbidden')` serialises to
    // { status: 403, message: 'error.postCreateForbidden' }. The key exists in
    // the locale files, so its specific copy beats the generic 403 copy.
    expect(
      apiErrorMessage({ status: 403, message: 'error.postCreateForbidden' }, t),
    ).toBe("You don't have permission to create this kind of post here.");
  });

  it('prefers an explicit key over a generic message for the same status', () => {
    // An error carrying both a raw 'Forbidden' message and a specific `key`
    // resolves the key (highest-priority candidate position) — the generic
    // message must not win just because it is also present.
    expect(
      apiErrorMessage(
        { status: 403, message: 'Forbidden', key: 'error.pollClosed' },
        t,
      ),
    ).toBe('This poll has ended.');
  });

  it('maps a 500 and a network TypeError to localized copy', () => {
    expect(apiErrorMessage({ status: 500 }, t)).toBe(
      'Server error. Please try again later.',
    );
    expect(apiErrorMessage(new TypeError('Failed to fetch'), t)).toBe(
      'Network error. Please check your connection.',
    );
  });

  it('passes through raw messages without a status', () => {
    expect(apiErrorMessage({ message: 'Custom server text' }, t)).toBe(
      'Custom server text',
    );
  });

  it('maps status codes without any message', () => {
    expect(apiErrorMessage({ status: 500 }, t)).toBe(
      'Server error. Please try again later.',
    );
    expect(apiErrorMessage({ status: 401 }, t)).toBe(
      'Please log in to continue',
    );
  });

  it('detects transport-level network failures', () => {
    expect(apiErrorMessage(new TypeError('Failed to fetch'), t)).toBe(
      'Network error. Please check your connection.',
    );
    expect(apiErrorMessage(new Error('NetworkRequestFailed'), t)).toBe(
      'Network error. Please check your connection.',
    );
    // React Native surfaces transport failures under its own wording.
    expect(apiErrorMessage(new Error('Network request failed'), t)).toBe(
      'Network error. Please check your connection.',
    );
    expect(
      apiErrorMessage(
        new Error('The Internet connection appears to be offline'),
        t,
      ),
    ).toBe('Network error. Please check your connection.');
  });

  it('falls back to the provided or default copy', () => {
    expect(apiErrorMessage({ status: 409 }, t, 'Failed to create group')).toBe(
      'Failed to create group',
    );
    expect(apiErrorMessage(new Error(''), t)).toBe('Error');
    expect(apiErrorMessage(undefined, t)).toBe('Error');
  });

  it('lets a caller fallback beat the generic status copy when the error has no message', () => {
    // The logout push-cleanup toast passes contextual copy; a bare 500
    // must not override it with the generic server error.
    // `__HTTP_ERROR__` is a caller convention, not a mapper feature: it is
    // set by the server on the thrown error (`platform/server/src/lib/
    // errors.ts`) and is present here only to pin the real wire shape. The
    // mapper does not read it — the assertion that matters is that an
    // *empty* candidate with a provided `fallback` beats the status copy.
    expect(
      apiErrorMessage(
        { error: { __HTTP_ERROR__: true, status: 500 } },
        t,
        'Could not remove push notifications for this device.',
      ),
    ).toBe('Could not remove push notifications for this device.');
    // Without a caller fallback, the status copy still applies.
    expect(apiErrorMessage({ error: { status: 500 } }, t)).toBe(
      'Server error. Please try again later.',
    );
  });

  it('translates a wire key even when the status has its own generic copy', () => {
    // Login with bad credentials: 401 + key. The key is specific, so it
    // wins over the generic "please log in" 401 copy.
    expect(
      apiErrorMessage(
        {
          status: 401,
          message: 'auth.login.invalidCredentials',
          key: 'auth.login.invalidCredentials',
        },
        t,
      ),
    ).toBe("This email/password combination doesn't match a valid account.");
  });

  it('pins the login invalid-credentials copy for the 401 message shape (no key)', () => {
    // The login 401 the server throws carries the i18n key as `message`
    // (Riddl serialises the httpError message into the body's `message`; the
    // `key` field is not always present). The key must beat the generic 401
    // "please log in" copy, otherwise the anti-enumeration login error would
    // read like a session expiry instead of the specific bad-credentials copy.
    expect(
      apiErrorMessage(
        { status: 401, message: 'auth.login.invalidCredentials' },
        t,
      ),
    ).toBe("This email/password combination doesn't match a valid account.");
    expect(
      apiErrorMessage(
        { status: 401, message: 'auth.login.invalidCredentials' },
        t,
      ),
    ).not.toBe('Please log in to continue');
  });
});

// Umbrella-plan A/B guardrail (#1916, plan §5): one test per wire shape
// through `apiErrorMessage`, so the mapper is pinned before *and* after the
// #1917 wire-contract transition.
const GUARDRAIL_DICT: Record<string, string> = {
  'error.pollClosed': 'This poll has ended.',
  'common.errors.unauthorized': 'Please log in to continue',
  'common.errors.forbidden': "You don't have permission to perform this action",
  'common.errors.notFound': 'Not found',
  'common.errors.serverError': 'Server error. Please try again later.',
  'common.errors.networkError': 'Network error. Please check your connection.',
  'common.errors.error': 'Error',
};

const guardrailI18n = i18next.createInstance();
guardrailI18n.init({
  resources: { en: { translation: GUARDRAIL_DICT } },
  lng: 'en',
  fallbackLng: 'en',
  initImmediate: false,
});
const guardrailT = guardrailI18n.getFixedT('en');

describe('apiErrorMessage wire shapes (A/B guardrail)', () => {
  it('a wire parameter named defaultValue cannot override the empty-guard', () => {
    // The mapper always translates-or-empty: `defaultValue: ''` must win over
    // any wire parameter of the same name, or a missing key would surface the
    // attacker-controlled parameter text instead of the status/candidate copy.
    // Spread order in the mapper puts the literal last (round-6 suggestion 5).
    expect(
      apiErrorMessage(
        {
          status: 400,
          errorKey: 'not.a.real.key',
          parameters: { defaultValue: 'spoofed copy' },
        },
        guardrailT,
      ),
    ).toBe('not.a.real.key');
  });

  it('key-only error body resolves through the key', () => {
    // Dominant server style: `conflict('groups.handleExists')` — the Riddl
    // body carries the i18n key with no `message` field at all.
    expect(
      apiErrorMessage({ status: 409, key: 'error.pollClosed' }, guardrailT),
    ).toBe('This poll has ended.');
  });

  it('key-carrying message (i18n key in message) translates', () => {
    // `fromOpenpeepsError` copies the key into `message`; pre-migration the
    // client rendered the untranslated dot-key verbatim.
    expect(
      apiErrorMessage({ status: 401, message: 'error.pollClosed' }, guardrailT),
    ).toBe('This poll has ended.');
  });

  it('plain-English message without a status passes through raw', () => {
    expect(apiErrorMessage({ message: 'Something specific' }, guardrailT)).toBe(
      'Something specific',
    );
  });

  it('plain-English message with a sub-500 status maps to the status copy', () => {
    expect(
      apiErrorMessage({ status: 404, message: 'Post not found' }, guardrailT),
    ).toBe('Not found');
  });

  it('nested error.key envelope resolves the key', () => {
    expect(
      apiErrorMessage({ error: { key: 'error.pollClosed' } }, guardrailT),
    ).toBe('This poll has ended.');
  });

  it('nested error.message envelope passes the message through', () => {
    expect(
      apiErrorMessage({ error: { message: 'Something specific' } }, guardrailT),
    ).toBe('Something specific');
  });

  it('Error instance uses its message', () => {
    expect(apiErrorMessage(new Error('Local failure'), guardrailT)).toBe(
      'Local failure',
    );
  });

  it('raw string error passes through', () => {
    expect(apiErrorMessage('Raw string failure', guardrailT)).toBe(
      'Raw string failure',
    );
  });

  it('transport-level network strings map to the network copy', () => {
    expect(apiErrorMessage(new TypeError('Failed to fetch'), guardrailT)).toBe(
      'Network error. Please check your connection.',
    );
    expect(apiErrorMessage(new Error('Load failed'), guardrailT)).toBe(
      'Network error. Please check your connection.',
    );
  });

  it('5xx without a message maps to the server copy', () => {
    expect(apiErrorMessage({ status: 500 }, guardrailT)).toBe(
      'Server error. Please try again later.',
    );
  });

  it('5xx with a message passes the message through raw', () => {
    expect(
      apiErrorMessage({ status: 503, message: 'bad gateway' }, guardrailT),
    ).toBe('bad gateway');
  });

  it('status-only bodies map to the localized status copy', () => {
    expect(apiErrorMessage({ status: 401 }, guardrailT)).toBe(
      'Please log in to continue',
    );
    expect(apiErrorMessage({ status: 403 }, guardrailT)).toBe(
      "You don't have permission to perform this action",
    );
  });

  it('empty error falls back to the generic copy or the caller fallback', () => {
    expect(apiErrorMessage(undefined, guardrailT)).toBe('Error');
    expect(apiErrorMessage({}, guardrailT)).toBe('Error');
    expect(
      apiErrorMessage({ status: 409 }, guardrailT, 'Failed to create group'),
    ).toBe('Failed to create group');
  });
});

describe('Phase 3 wire-contract back-compat', () => {
  // The server now normalizes every error body to
  //   { success: false, status, message, errorKey?, key? }
  // These pin that a Phase 2 client (this build) still resolves the *new*
  // body correctly, and that the old body shape (no `success`/`errorKey`)
  // keeps working — the same client build must work against both.

  it('resolves a new normalized body via errorKey (preferred)', () => {
    expect(
      apiErrorMessage(
        {
          success: false,
          status: 409,
          message: 'error.emailAlreadyTaken',
          errorKey: 'error.emailAlreadyTaken',
          key: 'error.emailAlreadyTaken',
        },
        t,
      ),
    ).toBe('That email is already in use.');
  });

  it('still resolves an old body that has `key` but no `errorKey`/`success`', () => {
    expect(
      apiErrorMessage(
        {
          status: 409,
          message: 'error.emailAlreadyTaken',
          key: 'error.emailAlreadyTaken',
        },
        t,
      ),
    ).toBe('That email is already in use.');
  });

  it('falls back to the status copy when the normalized body has no i18n key', () => {
    // A non-i18n-key message (e.g. a raw gateway 5xx) with a `status`:
    // the client maps the status to localized copy.
    expect(
      apiErrorMessage(
        {
          success: false,
          status: 404,
          message: 'Not found',
          errorKey: undefined,
        },
        t,
      ),
    ).toBe('Not found');
  });
});
