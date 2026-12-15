import { describe, expect, it } from 'vitest';
import { normalizeErrorEdge } from '#lib/errorEdge';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const parse = async (res: Response) =>
  (await res.json()) as Record<string, unknown>;

describe('normalizeErrorEdge', () => {
  it('leaves successful (2xx) responses untouched', async () => {
    const res = json({ success: true, id: 1 }, 200);
    const out = await normalizeErrorEdge(res);
    expect(out).toBe(res);
    expect(await parse(out)).toEqual({ success: true, id: 1 });
  });

  it('adds success:false and preserves message for a thrown __HTTP_ERROR__', async () => {
    const out = await normalizeErrorEdge(
      json({ __HTTP_ERROR__: true, status: 403, message: 'Forbidden' }, 403),
    );
    expect(out.status).toBe(403);
    expect(out.headers.get('content-type')).toContain('application/json');
    const body = await parse(out);
    // __HTTP_ERROR__ must not leak onto the wire.
    expect(body).not.toHaveProperty('__HTTP_ERROR__');
    expect(body).toMatchObject({
      success: false,
      status: 403,
      message: 'Forbidden',
    });
  });

  it('keeps a legacy `key` as `errorKey` + `key` (back-compat) and drops nothing else', async () => {
    const out = await normalizeErrorEdge(
      json(
        {
          __HTTP_ERROR__: true,
          status: 409,
          message: 'error.emailAlreadyTaken',
          key: 'error.emailAlreadyTaken',
        },
        409,
      ),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 409,
      message: 'error.emailAlreadyTaken',
      errorKey: 'error.emailAlreadyTaken',
      key: 'error.emailAlreadyTaken',
    });
  });

  it('prefers `errorKey` over the legacy `key`', async () => {
    const out = await normalizeErrorEdge(
      json(
        {
          status: 401,
          message: 'Authentication needed',
          key: 'oldKey',
          errorKey: 'authNeeded',
        },
        401,
      ),
    );
    const body = await parse(out);
    expect(body.errorKey).toBe('authNeeded');
    expect(body.key).toBe('authNeeded');
  });

  it('normalizes a Riddl validation 400 dump to the translatable key (issue #2472)', async () => {
    const out = await normalizeErrorEdge(
      json({ message: 'Invalid body.\nbody.name: Required' }, 400),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 400,
      // The message carries the translation key, not the English fallback —
      // the client resolves `error.validation` through t().
      message: 'error.validation',
      errorKey: 'error.validation',
      key: 'error.validation',
    });
    // The raw zod dump must not leak.
    expect(JSON.stringify(body)).not.toContain('body.name');
  });

  it('keeps an explicit error.validation key as the message instead of the English fallback', async () => {
    // Handlers that throw badRequest(..., { errorKey: 'error.validation' })
    // must not have their key swapped for the generic English message.
    const out = await normalizeErrorEdge(
      json(
        {
          status: 400,
          message: 'A JSON body is required',
          errorKey: 'error.validation',
        },
        400,
      ),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 400,
      message: 'error.validation',
      errorKey: 'error.validation',
      key: 'error.validation',
    });
    expect(JSON.stringify(body)).not.toContain('A JSON body is required');
  });

  it('keeps a non-validation raw message when no key exists', async () => {
    const out = await normalizeErrorEdge(
      json({ status: 400, message: 'Slug already taken' }, 400),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 400,
      message: 'Slug already taken',
    });
    expect(body).not.toHaveProperty('errorKey');
  });

  it('passes a legacy dot-key message through verbatim (no key synthesis)', async () => {
    // Pre-existing throws like badRequest('auth.refresh.invalid-or-expired')
    // carry their key as the raw message with no `errorKey` field. The edge
    // must not re-synthesize a key from that shape: the message stays exactly
    // as thrown and resolves through the client's t() fallback, pinning the
    // boundary between "key as message" (legacy) and "message passthrough".
    const out = await normalizeErrorEdge(
      json({ status: 400, message: 'auth.refresh.invalid-or-expired' }, 400),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 400,
      message: 'auth.refresh.invalid-or-expired',
    });
    expect(body).not.toHaveProperty('errorKey');
    expect(body).not.toHaveProperty('key');
  });

  it('forwards parameters next to the key (no interpolation, raw JSON-safe values)', async () => {
    // `validation.media.oversize` is emitted with `{ max }` template values;
    // the client re-renders the copy with them (`t(key, parameters)`), so
    // they must survive the edge verbatim. No interpolation happens here —
    // the values pass through as JSON scalars/objects.
    const out = await normalizeErrorEdge(
      json(
        {
          status: 413,
          message: 'validation.media.oversize',
          errorKey: 'validation.media.oversize',
          parameters: { max: 25 },
        },
        413,
      ),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 413,
      message: 'validation.media.oversize',
      errorKey: 'validation.media.oversize',
      key: 'validation.media.oversize',
      parameters: { max: 25 },
    });
  });

  it('maps a generic 500 to success:false with a non-internal message', async () => {
    const out = await normalizeErrorEdge(
      json({ message: 'Internal server error', status: 500 }, 500),
    );
    const body = await parse(out);
    expect(body).toMatchObject({ success: false, status: 500 });
    expect(typeof body.message).toBe('string');
  });

  it('passes the operator-safe 500 message verbatim without emitting errorKey', async () => {
    // The only 5xx the platform throws bare is the top-level catch-all. Its
    // `internal server error` message is already the operator-safe status
    // copy, so the raw message passes through verbatim: no key is emitted
    // (generic 5xx copy is not a validation concept), and the message is
    // never an internal detail.
    const out = await normalizeErrorEdge(
      json({ message: 'Internal server error', status: 500 }, 500),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 500,
      message: 'Internal server error',
    });
    expect(body).not.toHaveProperty('errorKey');
  });

  it('keeps a sub-500 raw message when no key field exists (no generic rewrite)', async () => {
    // A forbidden() throw whose message is operator text and that carries no
    // `errorKey`/`key` keeps its message verbatim: sub-500 bodies are
    // handler-authored (403 role guards, 404 routes, 409 conflicts), so
    // their messages are already safe to show — and keyless dumps only
    // happen at 400, where the `error.validation` synthesis applies. The
    // message is never rewritten to `genericMessage(status)`: that would
    // mask the handler's operator copy (issue #2472 kept raw messages
    // flowing; only the validation dump is replaced).
    const out = await normalizeErrorEdge(
      json(
        { status: 403, message: 'any operator text the operator wrote' },
        403,
      ),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 403,
      message: 'any operator text the operator wrote',
    });
    expect(body).not.toHaveProperty('errorKey');
    expect(body).not.toHaveProperty('key');
  });

  it('drops parameters from the wire when the keyed body carries none', async () => {
    // The parameters-drop branch: a keyed body without a `parameters` field
    // (e.g. the invite-link PATCH rejection, which has no template values)
    // emits no `parameters` property at all — the client's `t(key)`
    // degradation covers the missing values, the wire stays clean.
    const out = await normalizeErrorEdge(
      json(
        {
          status: 400,
          message: 'validation.inviteLink.maxUsesBelowRedemptions',
          errorKey: 'validation.inviteLink.maxUsesBelowRedemptions',
        },
        400,
      ),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 400,
      message: 'validation.inviteLink.maxUsesBelowRedemptions',
      errorKey: 'validation.inviteLink.maxUsesBelowRedemptions',
    });
    expect(body).not.toHaveProperty('parameters');
  });

  it('keeps a message-carrying 5xx body message (gateway text, not a validation dump)', async () => {
    const out = await normalizeErrorEdge(
      json({ status: 502, message: 'Bad Gateway: upstream timed out' }, 502),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 502,
      message: 'Bad Gateway: upstream timed out',
    });
    // Not a validation dump and carries no key: nothing to map to.
    expect(body).not.toHaveProperty('errorKey');
    expect(body).not.toHaveProperty('key');
  });

  it('uses a generic fallback when an error body has no usable message', async () => {
    const out = await normalizeErrorEdge(json({ status: 418 }, 418));
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 418,
      message: 'Request failed',
    });
  });

  it('does not touch non-JSON (e.g. SSE / streaming) error bodies', async () => {
    const sse = new Response('streaming', {
      status: 500,
      headers: { 'content-type': 'text/event-stream' },
    });
    const out = await normalizeErrorEdge(sse);
    expect(out).toBe(sse);
  });

  it('passes through a non-JSON 4xx (e.g. a text/plain plugin 404) unchanged', async () => {
    const plain = new Response('Not found', {
      status: 404,
      headers: { 'content-type': 'text/plain' },
    });
    const out = await normalizeErrorEdge(plain);
    expect(out).toBe(plain);
  });

  it('recovers a generic message from an unparseable JSON-tagged body', async () => {
    const broken = new Response('{not json', {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
    const out = await normalizeErrorEdge(broken);
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 500,
      message: 'Internal server error',
    });
  });
});
