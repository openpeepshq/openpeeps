import { promisify } from 'node:util';
import type { Server } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { fetchOn } from '../lib/__tests__/httpTest';

const state = vi.hoisted(() => ({
  oauthMounted: false,
  xrpcMounted: false,
}));

vi.mock('@openpeepshq/core/atproto', () => ({
  atprotoIsActive: vi.fn(),
  projectFollow: vi.fn(),
  projectLike: vi.fn(),
  projectProfile: vi.fn(),
  projectPublicNote: vi.fn(),
}));

vi.mock('@openpeepshq/core/events', () => ({
  hub: { on: vi.fn() },
}));

vi.mock('@openpeepshq/core/log', () => ({
  logger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  })),
}));

vi.mock('./wellKnown', () => ({
  mountWellKnown: (app: express.Express) => {
    app.get('/.well-known/did.json', (_req, res) =>
      res.status(200).json({ id: 'did:web:community.example' }),
    );
  },
}));
vi.mock('./oauth', () => ({
  mountOauth: vi.fn(() => {
    state.oauthMounted = true;
  }),
}));
vi.mock('./xrpc', () => ({
  atprotoXrpcRouter: vi.fn(() => {
    state.xrpcMounted = true;
    const router = express.Router();
    router.get('/com.atproto.server.describeServer', (_req, res) =>
      res.status(200).json({ availableUserDomains: ['.community.example'] }),
    );
    return router;
  }),
}));
vi.mock('./subscribe', () => ({
  attachSubscribeRepos: vi.fn(),
}));

import { atprotoIsActive } from '@openpeepshq/core/atproto';
import { attachSubscribeRepos, installAtproto } from './install';

const closeServer = (server: Server) => {
  server.closeAllConnections?.();
  return promisify(server.close.bind(server))();
};

const status = async (app: express.Express, path: string, method = 'GET') => {
  const server = app.listen(0);
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('no port');
  }
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method,
    });
    return response.status;
  } finally {
    await closeServer(server);
  }
};

describe('atproto install (active gate)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.oauthMounted = false;
    state.xrpcMounted = false;
  });

  it('does not mount oauth or xrpc when atproto.active is false', async () => {
    vi.mocked(atprotoIsActive).mockResolvedValue(false);
    const app = express();
    const result = await installAtproto(app);
    expect(result).toBeUndefined();
    expect(state.oauthMounted).toBe(false);
    expect(state.xrpcMounted).toBe(false);
    // No routes were mounted: both endpoints 404 at the app level.
    expect(await status(app, '/oauth/token', 'POST')).toBe(404);
    expect(
      await status(app, '/xrpc/com.atproto.repo.createRecord', 'POST'),
    ).toBe(404);
  });

  it('mounts oauth and xrpc when atproto.active is true', async () => {
    vi.mocked(atprotoIsActive).mockResolvedValue(true);
    const app = express();
    const result = await installAtproto(app);
    expect(state.oauthMounted).toBe(true);
    expect(state.xrpcMounted).toBe(true);
    // The subscribe attach function is only returned once the write
    // surface is mounted.
    expect(typeof result).toBe('function');
  });
});

describe('atproto install gating', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.oauthMounted = false;
    state.xrpcMounted = false;
  });

  it('does not mount when atproto.active is false', async () => {
    vi.mocked(atprotoIsActive).mockResolvedValue(false);

    const app = express();
    const result = await installAtproto(app);
    expect(result).toBeUndefined();

    // Nothing was mounted: the well-known and xrpc surfaces are absent.
    expect((await fetchOn(app, '/.well-known/did.json')).status).toBe(404);
    expect(
      (await fetchOn(app, '/xrpc/com.atproto.server.describeServer')).status,
    ).toBe(404);
  });

  it('mounts well-known before xrpc when active', async () => {
    vi.mocked(atprotoIsActive).mockResolvedValue(true);

    const app = express();
    const result = await installAtproto(app);
    expect(result).toBe(attachSubscribeRepos);

    // Both the well-known instance DID and the xrpc surface are reachable.
    expect((await fetchOn(app, '/.well-known/did.json')).status).toBe(200);
    expect(
      (await fetchOn(app, '/xrpc/com.atproto.server.describeServer')).status,
    ).toBe(200);
  });
});
