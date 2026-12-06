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

  it('normalizes a Riddl validation 400 dump to a generic, translatable body', async () => {
    const out = await normalizeErrorEdge(
      json({ message: 'Invalid body.\nbody.name: Required' }, 400),
    );
    const body = await parse(out);
    expect(body).toMatchObject({
      success: false,
      status: 400,
      message: 'Invalid request',
      errorKey: 'error.validation',
      key: 'error.validation',
    });
    // The raw zod dump must not leak.
    expect(JSON.stringify(body)).not.toContain('body.name');
  });

  it('maps a generic 500 to success:false with a non-internal message', async () => {
    const out = await normalizeErrorEdge(
      json({ message: 'Internal server error', status: 500 }, 500),
    );
    const body = await parse(out);
    expect(body).toMatchObject({ success: false, status: 500 });
    expect(typeof body.message).toBe('string');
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
