import type { Request, Response, Router } from 'express';
import express from 'express';
import { parseFiniteNumber } from '@openpeepshq/common';
import { checkPassword, findByProfile } from '@openpeepshq/core/accounts';
import { config } from '@openpeepshq/core/config';
import { findProfile } from '@openpeepshq/core/profiles';
import {
  ATPROTO_ACCESS_SCOPE,
  createAtprotoTokens,
  describeRepo,
  getAuthorFeed,
  getFollowers,
  getFollows,
  getLatestCommit,
  getPostThread,
  getPostsByAtUris,
  getProfileView,
  getProfileViews,
  getRecord,
  getRelationships,
  getRepoCarStream,
  getRepoStatus,
  handleTxtRecord,
  listBlobsForDid,
  listRecords,
  listRepos,
  loadLocalAtprotoIdentity,
  readBlobBytes,
  requestRelayCrawl,
  verifyAtprotoRefresh,
} from '@openpeepshq/core/atproto';
import {
  authRequired,
  invalidRequest,
  methodNotImplemented,
  notFound,
} from './errors';
import { requireAtprotoSession } from './auth';
import {
  BlobError,
  createRecordForSession,
  deleteRecordForSession,
  MethodNotImplemented,
  putRecordForSession,
  uploadBlobForSession,
} from './writes';

// Upper bound on `uris` accepted by `app.bsky.feed.getPosts` — the lexicon
// itself caps the array at 100 items.
const LEXICON_MAX_GET_POSTS_URIS = 100;

const asString = (value: unknown) =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

const query = (req: Request, key: string) => asString(req.query[key]);

// Parse a numeric query param, falling back to `fallback` for missing or
// non-finite values (`?limit=abc` would otherwise yield NaN that survives
// the downstream `Math.min(n, 100)` clamp).
//
// Kept local to this router: the shared @openpeepshq/common parser stops
// the NaN, but the key/fallback selection is atproto-specific, so it is
// used only here. If a second router (or a non-atproto route) needs the
// same shape, extract this wrapper too.
const limitQuery = (req: Request, key: string, fallback: number) =>
  parseFiniteNumber(query(req, key), fallback);

export const atprotoXrpcRouter = (): Router => {
  const router = express.Router();
  router.use((req, res, next) => {
    if (req.path === '/com.atproto.repo.uploadBlob') {
      next();
      return;
    }
    express.json()(req, res, next);
  });

  router.get('/com.atproto.server.describeServer', async (_req, res) => {
    const domain = (await config()).atproto.handleDomain;
    res.json({
      availableUserDomains: [`.${domain}`],
      inviteCodeRequired: false,
    });
  });

  router.get('/com.atproto.identity.resolveHandle', async (req, res) => {
    const handle = query(req, 'handle');
    if (!handle) {
      invalidRequest(res, 'handle required');
      return;
    }
    const identity = await loadLocalAtprotoIdentity(handle);
    if (!identity) {
      notFound(res, 'Unknown handle');
      return;
    }
    res.json({ did: identity.did });
  });

  router.get('/com.atproto.repo.describeRepo', async (req, res) => {
    const repo = query(req, 'repo');
    if (!repo) {
      invalidRequest(res, 'repo required');
      return;
    }
    const described = await describeRepo(repo);
    if (!described) {
      notFound(res, 'Unknown repo');
      return;
    }
    res.json(described);
  });

  router.get('/com.atproto.repo.getRecord', async (req, res) => {
    const repo = query(req, 'repo');
    const collection = query(req, 'collection');
    const rkey = query(req, 'rkey');
    if (!repo || !collection || !rkey) {
      invalidRequest(res, 'repo, collection, and rkey required');
      return;
    }
    const record = await getRecord(repo, collection, rkey);
    if (!record) {
      notFound(res, 'Unknown record');
      return;
    }
    res.json(record);
  });

  router.get('/com.atproto.repo.listRecords', async (req, res) => {
    const repo = query(req, 'repo');
    const collection = query(req, 'collection');
    if (!repo || !collection) {
      invalidRequest(res, 'repo and collection required');
      return;
    }
    const limit = limitQuery(req, 'limit', 50);
    res.json(await listRecords(repo, collection, limit, query(req, 'cursor')));
  });

  router.get('/com.atproto.sync.getLatestCommit', async (req, res) => {
    const did = query(req, 'did');
    if (!did) {
      invalidRequest(res, 'did required');
      return;
    }
    const commit = await getLatestCommit(did);
    if (!commit) {
      notFound(res, 'Unknown repo');
      return;
    }
    res.json(commit);
  });

  router.get('/com.atproto.sync.getRepoStatus', async (req, res) => {
    const did = query(req, 'did');
    if (!did) {
      invalidRequest(res, 'did required');
      return;
    }
    const status = await getRepoStatus(did);
    if (!status) {
      notFound(res, 'Unknown repo');
      return;
    }
    res.json(status);
  });

  router.get('/com.atproto.sync.getRecord', async (req, res) => {
    const did = query(req, 'did');
    const collection = query(req, 'collection');
    const rkey = query(req, 'rkey');
    if (!did || !collection || !rkey) {
      invalidRequest(res, 'did, collection, and rkey required');
      return;
    }
    const record = await getRecord(did, collection, rkey);
    if (!record) {
      notFound(res, 'Unknown record');
      return;
    }
    res.json(record);
  });

  router.get('/com.atproto.sync.getRepo', async (req, res) => {
    const did = query(req, 'did');
    if (!did) {
      invalidRequest(res, 'did required');
      return;
    }
    const since = query(req, 'since');
    const snapshot = await getRepoCarStream(did, since);
    if (!snapshot) {
      notFound(res, 'Unknown repo');
      return;
    }
    res.setHeader('content-type', 'application/vnd.ipld.car');
    res.send(Buffer.from(snapshot.car));
  });

  router.post('/com.atproto.sync.requestCrawl', async (req, res) => {
    const claims = await requireAtprotoSession(req, res);
    if (!claims) return;
    const hostname = asString(req.body?.hostname);
    try {
      res.json(await requestRelayCrawl(hostname));
    } catch (error: unknown) {
      invalidRequest(
        res,
        error instanceof Error ? error.message : 'requestCrawl failed',
      );
    }
  });

  router.get('/com.atproto.identity.getHandleTxt', async (req, res) => {
    const handle = query(req, 'handle');
    if (!handle) {
      invalidRequest(res, 'handle required');
      return;
    }
    const identity = await loadLocalAtprotoIdentity(handle);
    if (!identity) {
      notFound(res, 'Unknown handle');
      return;
    }
    res.json({
      name: `_atproto.${identity.atHandle}`,
      value: handleTxtRecord(identity.did),
    });
  });

  router.get('/com.atproto.sync.listRepos', async (req, res) => {
    res.json(
      await listRepos(limitQuery(req, 'limit', 50), query(req, 'cursor')),
    );
  });

  router.get('/com.atproto.sync.listBlobs', async (req, res) => {
    const did = query(req, 'did');
    if (!did) {
      invalidRequest(res, 'did required');
      return;
    }
    const cids = await listBlobsForDid(did);
    res.json({ cids: cids.map((row) => row.cid) });
  });

  router.get('/com.atproto.sync.getBlob', async (req, res) => {
    const cid = query(req, 'cid');
    if (!cid) {
      invalidRequest(res, 'cid required');
      return;
    }
    const blob = await readBlobBytes(cid);
    if (!blob) {
      notFound(res, 'Unknown blob');
      return;
    }
    res.setHeader('content-type', blob.mimeType ?? 'application/octet-stream');
    // Served bytes come from remote PDS blobs; harden the response so a
    // spoofed MIME type cannot turn into an active-content or download attack.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'attachment');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.send(Buffer.from(blob.bytes));
  });

  router.get('/app.bsky.actor.getProfile', async (req, res) => {
    const actor = query(req, 'actor');
    if (!actor) {
      invalidRequest(res, 'actor required');
      return;
    }
    const view = await getProfileView(actor);
    if (!view) {
      notFound(res, 'Unknown actor');
      return;
    }
    res.json(view);
  });

  router.get('/app.bsky.actor.getProfiles', async (req, res) => {
    const actors = req.query.actors;
    const list = Array.isArray(actors)
      ? actors.filter((value): value is string => typeof value === 'string')
      : typeof actors === 'string'
        ? [actors]
        : [];
    res.json({ profiles: await getProfileViews(list) });
  });

  router.get('/app.bsky.feed.getAuthorFeed', async (req, res) => {
    const actor = query(req, 'actor');
    if (!actor) {
      invalidRequest(res, 'actor required');
      return;
    }
    res.json(await getAuthorFeed(actor, limitQuery(req, 'limit', 50)));
  });

  // Cap the client-supplied list so an oversized request cannot fan out
  // unbounded lookups (see LEXICON_MAX_GET_POSTS_URIS).
  router.get('/app.bsky.feed.getPosts', async (req, res) => {
    const uris = req.query.uris;
    const list = Array.isArray(uris)
      ? uris.filter((value): value is string => typeof value === 'string')
      : typeof uris === 'string'
        ? [uris]
        : [];
    res.json(await getPostsByAtUris(list.slice(0, LEXICON_MAX_GET_POSTS_URIS)));
  });

  router.get('/app.bsky.feed.getPostThread', async (req, res) => {
    const uri = query(req, 'uri');
    if (!uri) {
      invalidRequest(res, 'uri required');
      return;
    }
    const thread = await getPostThread(uri);
    if (!thread) {
      notFound(res, 'Unknown thread');
      return;
    }
    res.json(thread);
  });

  router.get('/app.bsky.graph.getFollows', async (req, res) => {
    const actor = query(req, 'actor');
    if (!actor) {
      invalidRequest(res, 'actor required');
      return;
    }
    res.json(await getFollows(actor));
  });

  router.get('/app.bsky.graph.getFollowers', async (req, res) => {
    const actor = query(req, 'actor');
    if (!actor) {
      invalidRequest(res, 'actor required');
      return;
    }
    res.json(await getFollowers(actor));
  });

  router.get('/app.bsky.graph.getRelationships', async (req, res) => {
    const actor = query(req, 'actor');
    const others = req.query.others;
    const list = Array.isArray(others)
      ? others.filter((value): value is string => typeof value === 'string')
      : typeof others === 'string'
        ? [others]
        : [];
    if (!actor) {
      invalidRequest(res, 'actor required');
      return;
    }
    res.json(await getRelationships(actor, list));
  });

  // --- #2121 session/write surface (mounted so the #2121 slice keeps working) ---
  router.post('/com.atproto.server.createSession', async (req, res) => {
    const identifier = asString(req.body?.identifier);
    const password = asString(req.body?.password);
    if (!identifier || !password) {
      invalidRequest(res, 'identifier and password required');
      return;
    }
    const identity = await loadLocalAtprotoIdentity(identifier);
    if (!identity) {
      authRequired(res, 'Invalid identifier or password');
      return;
    }
    const profile = await findProfile(identity.id);
    if (!profile) {
      authRequired(res, 'Invalid identifier or password');
      return;
    }
    const accounts = await findByProfile(profile);
    const account = accounts[0];
    if (!account || !(await checkPassword(account, password))) {
      authRequired(res, 'Invalid identifier or password');
      return;
    }
    const tokens = await createAtprotoTokens({
      did: identity.did,
      profileId: identity.id,
      scope: ATPROTO_ACCESS_SCOPE,
    });
    res.json({
      did: identity.did,
      handle: identity.atHandle,
      active: true,
      accessJwt: tokens.accessJwt,
      refreshJwt: tokens.refreshJwt,
    });
  });

  router.post('/com.atproto.server.refreshSession', async (req, res) => {
    const parsed = req.headers.authorization?.split(' ')[1];
    const claims = parsed ? await verifyAtprotoRefresh(parsed) : undefined;
    if (!claims) {
      authRequired(res, 'Invalid refresh token');
      return;
    }
    const tokens = await createAtprotoTokens(claims);
    res.json({
      did: claims.did,
      active: true,
      accessJwt: tokens.accessJwt,
      refreshJwt: tokens.refreshJwt,
    });
  });

  router.get('/com.atproto.server.getSession', async (req, res) => {
    const claims = await requireAtprotoSession(req, res);
    if (!claims) return;
    const identity = await loadLocalAtprotoIdentity(claims.did);
    res.json({
      did: claims.did,
      handle: identity?.atHandle,
      active: true,
    });
  });

  router.post('/com.atproto.repo.createRecord', async (req, res) => {
    const claims = await requireAtprotoSession(req, res);
    if (!claims) return;
    const collection = asString(req.body?.collection);
    const record = req.body?.record as Record<string, unknown> | undefined;
    if (!collection || !record) {
      invalidRequest(res, 'collection and record required');
      return;
    }
    // The collection allowlist is enforced in createRecordForSession.
    try {
      const written = await createRecordForSession(claims, {
        collection,
        rkey: asString(req.body?.rkey),
        record,
      });
      res.json(written);
    } catch (error: unknown) {
      invalidRequest(
        res,
        error instanceof Error ? error.message : 'Create failed',
      );
    }
  });

  router.post('/com.atproto.repo.putRecord', (req, res) => {
    void handlePutRecord(req, res);
  });

  router.post('/com.atproto.repo.deleteRecord', async (req, res) => {
    const claims = await requireAtprotoSession(req, res);
    if (!claims) return;
    const collection = asString(req.body?.collection);
    const rkey = asString(req.body?.rkey);
    if (!collection || !rkey) {
      invalidRequest(res, 'collection and rkey required');
      return;
    }
    try {
      res.json(await deleteRecordForSession(claims, { collection, rkey }));
    } catch (error: unknown) {
      invalidRequest(
        res,
        error instanceof Error ? error.message : 'Delete failed',
      );
    }
  });

  router.post('/com.atproto.repo.applyWrites', async (req, res) => {
    const claims = await requireAtprotoSession(req, res);
    if (!claims) return;
    const writes = Array.isArray(req.body?.writes) ? req.body.writes : [];
    // Best-effort semantics (documented, per the plan): no transaction. Each
    // write is committed as it succeeds; when one fails the response carries
    // the committed subset plus `partial: true` so clients can reconcile,
    // instead of silently discarding results already on the repo.
    const results: unknown[] = [];
    try {
      for (const write of writes) {
        const type = String(write?.$type ?? '');
        if (type.endsWith('#create') || type.endsWith('#update')) {
          const input = {
            collection: String(write.collection),
            rkey: typeof write.rkey === 'string' ? write.rkey : undefined,
            record: write.value,
          };
          const written = input.rkey
            ? await putRecordForSession(claims, { ...input, rkey: input.rkey })
            : await createRecordForSession(claims, input);
          results.push(written);
        } else if (type.endsWith('#delete')) {
          results.push(
            await deleteRecordForSession(claims, {
              collection: String(write.collection),
              rkey: String(write.rkey),
            }),
          );
        }
      }
      res.json({ results });
    } catch (error: unknown) {
      if (error instanceof MethodNotImplemented) {
        methodNotImplemented(res, error.message);
        return;
      }
      if (results.length > 0) {
        res.status(200).json({ results, partial: true });
        return;
      }
      invalidRequest(
        res,
        error instanceof Error ? error.message : 'applyWrites failed',
      );
    }
  });

  router.post(
    '/com.atproto.repo.uploadBlob',
    (req, res, next) => {
      // Raw bytes (not JSON): the blob body is parsed here with the
      // configured size limit as a first gate, then re-checked in the
      // handler (and in `uploadBlobForSession`) so the limit is enforced
      // even if the parser's limit is relaxed. If `config()` rejects or the
      // limit is not a positive number we fall back to the schema's 20 MiB
      // default rather than applying no parser at all, which would let the
      // body parse as JSON.
      void config()
        .then(({ atproto }) => atproto.maxBlobBytes)
        .catch(() => undefined)
        .then((configured) =>
          express.raw({
            type: '*/*',
            limit:
              typeof configured === 'number' && configured > 0
                ? configured
                : 20 * 1024 * 1024,
          })(req, res, next),
        )
        .catch(next);
    },
    async (req, res) => {
      const claims = await requireAtprotoSession(req, res);
      if (!claims) return;
      const atproto = (await config()).atproto;
      const body = req.body;
      const bytes = Buffer.isBuffer(body)
        ? new Uint8Array(body)
        : new Uint8Array(body?.byteLength ?? 0);
      if (bytes.byteLength > atproto.maxBlobBytes) {
        invalidRequest(res, `Blob exceeds ${atproto.maxBlobBytes} bytes`);
        return;
      }
      try {
        const blob = await uploadBlobForSession(
          claims,
          bytes,
          req.headers['content-type'],
        );
        res.json({
          blob: {
            $type: 'blob',
            ref: { $link: blob.cid },
            mimeType: blob.mimeType,
            size: bytes.byteLength,
          },
        });
      } catch (error: unknown) {
        // BlobError is the configured-limit rejection (size/mime); any other
        // throw is the storage layer failing.
        if (error instanceof BlobError) {
          invalidRequest(res, error.message);
          return;
        }
        invalidRequest(
          res,
          error instanceof Error ? error.message : 'Upload failed',
        );
      }
    },
  );

  return router;
};

const handlePutRecord = async (req: Request, res: Response) => {
  const claims = await requireAtprotoSession(req, res);
  if (!claims) return;
  const collection = asString(req.body?.collection);
  const rkey = asString(req.body?.rkey);
  const record = req.body?.record as Record<string, unknown> | undefined;
  if (!collection || !rkey || !record) {
    invalidRequest(res, 'collection, rkey, and record required');
    return;
  }
  // The collection allowlist is enforced in putRecordForSession.
  try {
    res.json(await putRecordForSession(claims, { collection, rkey, record }));
  } catch (error: unknown) {
    if (error instanceof MethodNotImplemented) {
      methodNotImplemented(res, error.message);
      return;
    }
    invalidRequest(
      res,
      error instanceof Error ? error.message : 'Write failed',
    );
  }
};
