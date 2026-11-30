/// <reference types="vite/client" />
import './loadServerEnv';
import './types';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { api, expressAdapter } from '@riddl/core';
import { logger } from '@openpeepshq/core/log';
import { mediaStorage } from '@openpeepshq/core/media';
import {
  recordSlowRequest,
  slowRequestMs,
} from '@openpeepshq/core/performance';
import {
  applyCommunitySentryTags,
  getCommunityHostname,
  Sentry,
} from '@openpeepshq/core/sentry';
import { installMcpEndpoints } from '@openpeepshq/mcp';
import { initializeServer } from '#lib/init';
import { corsMiddleware } from './lib/cors';
import { installDbBrowserProxy } from './lib/dbBrowserProxy';
import { installBackupsEndpoint } from './lib/backups';
import { installAccountExportDownloadEndpoint } from './lib/accounts-export-download';
import { installS3Endpoint } from './lib/s3';
import { installStreamingEndpoint } from './lib/streaming';
import { installOAuthEndpoints } from './lib/oauth';
import { installPwaEndpoint } from './lib/pwa';
import { installSeoEndpoint, spaMetaForRequest } from './lib/seoEndpoint';
import {
  decideSpaRequest,
  sendSpaHtml,
  slugCanonicalRedirect,
} from './lib/spaHtml';
import { communityConfig } from '@openpeepshq/core/config';
import { installFederation } from './federation';
import { installAtproto } from './atproto/install';
import {
  buildPluginRouters,
  pluginAssetsMiddleware,
  pluginRootRouter,
} from './lib/plugins';
import { setAppInstance, reloadPlugins } from './lib/pluginReload';

export { reloadPlugins };

const log = logger('server');
const requestLog = logger('server:request');

/**
 * `ip | "user-agent"` suffix for request log lines so crawler fetches
 * (Googlebot, Bingbot) are attributable from logs alone — the app sits
 * behind a TLS proxy, so the real client is only ever in X-Forwarded-For.
 * Both values are attacker-controlled: strip control characters (no log
 * forging) and cap the user-agent length.
 */
const clientLabel = (req: express.Request): string => {
  const fwd = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0].trim() || '-';
  const ua = (req.headers['user-agent'] ?? '-')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 120);
  return `${ip} | "${ua}"`;
};

const port = Number(process.env.PORT) || 5173;
const host = process.env.HOST || '0.0.0.0';

/**
 * Resolve where the React SPA's built assets live. Priority:
 *   1. `WEB_DIST_PATH` env var (production / Docker)
 *   2. `<repo>/platform/web/dist` relative to this source file (local dev)
 * If neither exists, static serving is silently skipped.
 */
const resolveWebDist = (): string | null => {
  const fromEnv = process.env.WEB_DIST_PATH;
  if (fromEnv) {
    const abs = path.isAbsolute(fromEnv)
      ? fromEnv
      : path.resolve(process.cwd(), fromEnv);
    return existsSync(abs) ? abs : null;
  }
  // platform/server/src/server.ts → ../../web/dist
  const fromSource = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../web/dist',
  );
  return existsSync(fromSource) ? fromSource : null;
};

const isApiRequest = (originalUrl: string): boolean =>
  originalUrl === '/openapi.json' ||
  originalUrl.startsWith('/openapi.json?') ||
  originalUrl.startsWith('/api/');

const isDbBrowserRequest = (originalUrl: string): boolean =>
  originalUrl === '/_db' ||
  originalUrl.startsWith('/_db/') ||
  originalUrl.startsWith('/_db?');

const startServer = async () => {
  await initializeServer();

  const app = express();
  setAppInstance(app);

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // OAuth/OIDC protocol endpoints carry their own open CORS, so they are
  // registered ahead of the narrow API CORS below.
  installOAuthEndpoints(app);

  // Narrow API CORS (Riddl's default is `*`). See `lib/cors.ts` / CORS_ORIGINS.
  app.use('/api', corsMiddleware());

  // Keep community.hostname on the request isolation scope for Performance.
  app.use((_req, _res, next) => {
    applyCommunitySentryTags();
    next();
  });

  // MCP Streamable HTTP (`/mcp/community`, `/mcp/ops`). Must be registered
  // before the SPA catch-all. Disable with OPENPEEPS_MCP=0.
  if (installMcpEndpoints(app)) {
    log.info('MCP endpoints mounted at /mcp/community and /mcp/ops');
  }

  app.set('trust proxy', true);

  // Request-duration logger + slow-request ring buffer for admin diagnostics.
  app.use((req, _res, next) => {
    const start = Date.now();
    _res.on('finish', () => {
      const durationMs = Date.now() - start;
      const path = req.originalUrl.split('?')[0] ?? req.originalUrl;
      requestLog.info(
        `${req.method.padEnd(6)} | ${_res.statusCode.toString().padEnd(3)} | ${req.originalUrl} | ${durationMs}ms | ${clientLabel(req)}`,
      );
      if (durationMs >= slowRequestMs()) {
        requestLog.warn(
          { method: req.method, path, status: _res.statusCode, durationMs },
          'slow request',
        );
        recordSlowRequest({
          method: req.method,
          path,
          status: _res.statusCode,
          durationMs,
          hostname: getCommunityHostname(),
        });
      }
    });
    next();
  });

  // Eager glob: each route module is imported synchronously here so any
  // load-time errors surface during boot with a useful stack trace.
  // Only route-module filenames are matched (HTTP verbs + `middleware`), which
  // is exactly what @riddl/core registers. This deliberately excludes colocated
  // `*.test.ts` files: the Vite SSR build inlines every glob match, and a test
  // module's top-level `vi.mock()` throws outside a Vitest run, crashing boot.
  const eagerModules = import.meta.glob(
    './api/**/{GET,POST,PUT,DELETE,PATCH,OPTIONS,middleware}.ts',
    { eager: true },
  );
  log.info(`Loaded ${Object.keys(eagerModules).length} route module(s).`);

  const openpeepsApi = await api({
    routeModuleMap: Object.fromEntries(
      Object.entries(eagerModules).map(([path, mod]) => [
        path,
        () => Promise.resolve(mod),
      ]),
    ),
    cors: false,
    config: {
      openapi: '3.0.0',
      info: {
        title: 'OpenPeeps Community Server API',
        version: '1.0.0',
        description:
          'API for the OpenPeeps Community Server (Express + @riddl/core).',
      },
    },
    onInternalError: (error) => {
      if (error instanceof Error) {
        log.error(error.message, error.stack);
      } else {
        log.error(error);
      }
    },
  });

  // Note: authorization middleware is loaded by Riddl via `src/api/middleware.ts`
  // (Riddl auto-discovers files named `middleware.ts` at any folder level and
  // applies them to every route whose id starts with that folder). See
  // `src/lib/middleware/authorization.ts` for the implementation.

  // Register the OpenAPI JSON endpoint first — `app.use(...)` below is a
  // catch-all so anything registered after it would never fire. We call the
  // raw handler directly because `expressAdapter(...)` returns an
  // `express.Router()` designed for `app.use(...)` mounts, not a
  // single-path-bound handler.
  app.get('/openapi.json', async (req, res, next) => {
    try {
      const url = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const response = await openpeepsApi.openapi.handler(
        new Request(url, { method: req.method }),
      );
      res.status(response.status);
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(await response.text());
    } catch (err) {
      log.error('OpenAPI generation failed:', err);
      next(err);
    }
  });

  // Plugin-provided API routes are raw Express routers mounted before Riddl so
  // plugin namespaces win over the generic `/api/*` catch-all. They bypass
  // Riddl's auth/error-handling pipeline, so plugin authors must implement their
  // own authentication and capability checks. See platform/web/docs/development/plugins.md §3.
  //
  // Body parsers have to be applied here because Riddl's pipeline is not
  // invoked for these paths; without it `req.body` is undefined in plugin POST
  // handlers.
  app.use('/api/openpeeps/core/v1/plugins', express.json());
  app.use(
    '/api/openpeeps/core/v1/plugins',
    express.urlencoded({ extended: true }),
  );

  await buildPluginRouters();
  app.use('/api/openpeeps/core/v1/plugins', pluginRootRouter);

  // Mount Riddl at root, but only delegate `/api/*` requests to it so that
  // non-API URLs fall through to the SPA fallback below. Route-folder layout:
  // `src/api/openpeeps/...` → `/api/openpeeps/...`, `src/api/pwa/...` →
  // `/api/pwa/...`, etc.
  // Personal-data export downloads (`/api/openpeeps/core/v1/accounts/current/
  // export/download?token=`). Registered before the Riddl delegation below so
  // the zip streams straight to the client instead of going through the JSON
  // handler (see `lib/backups.ts`).
  installAccountExportDownloadEndpoint(app);

  const riddlHandler = expressAdapter(openpeepsApi.handler);
  app.use((req, res, next) => {
    if (req.originalUrl.startsWith('/api/')) {
      return riddlHandler(req, res, next);
    }
    next();
  });

  // Install ActivityPub federation AFTER the Riddl handler so Riddl's body
  // parser reads the request body before @fedify/express's integrateFederation
  // middleware consumes it (it eagerly converts req to a Web Stream for all
  // POST requests, which breaks Riddl's req.clone().json() when a Bearer token
  // triggers Fedify's OAuth path).
  await installFederation(app);

  // AT Protocol XRPC surface + subscribeRepos WS. Mounted after federation so
  // both protocol adapters sit behind the same Riddl-then-SPA ordering; the
  // returned hook needs the raw HTTP server for the WebSocket upgrade.
  const attachSubscribeRepos = await installAtproto(app);

  // Legacy /_db URLs redirect to /admin/db (Postgres admin instructions).
  installDbBrowserProxy(app);

  // S3-compatible endpoint LiveKit egress uploads jam recordings to
  // (`/s3/<bucket>/<filename>`). Must be registered before the SPA catch-all
  // so uploads don't fall through to `index.html`.
  installS3Endpoint(app);

  // HLS playlists/segments for VOD playback (`/media/streaming/<id>/<file>`).
  // Must be registered before the SPA catch-all so playlist requests aren't
  // served the React `index.html`.
  installStreamingEndpoint(app);

  // Database backup downloads (`/backups/<name>.zip`). Must be registered
  // before the SPA catch-all so large archives stream instead of returning
  // `index.html`.
  installBackupsEndpoint(app);

  // Community favicons, PWA manifest, and install icons (`/pwa/*`, `/favicon.ico`).
  // Must be registered before the SPA catch-all so browsers don't receive HTML.
  installPwaEndpoint(app);

  // Crawler files (`/robots.txt`, `/sitemap.xml`). Must be registered before the
  // SPA catch-all, which answers every unmatched GET with `index.html` and would
  // otherwise hand search engines HTML with a 200.
  installSeoEndpoint(app);

  // Serve plugin frontend assets (`/plugin-assets/<namespace>/<name>/...`).
  // Plugins ship their own UI bundles and reference them in their manifest.
  // Note: Express 5 / path-to-regexp v8 doesn't support `*` splats in the middle
  // of a pattern, so we use a regex matcher here.
  app.use(/^\/plugin-assets\/[^/]+\/[^/]+\/(.*)/, pluginAssetsMiddleware());

  // Serve locally-stored media at `/storage/<bucket>/<id>/<filename>`
  // (matches `mediaStorage().getPath` in `@openpeepshq/core/media/openpeeps`).
  // Without this, requests fall through to the SPA catch-all and the React
  // `index.html` is served as if the URL were a client-side route.
  app.get('/storage/:bucket/:id/:filename', async (req, res, next) => {
    const { bucket, id, filename } = req.params as {
      bucket: string;
      id: string;
      filename: string;
    };
    if (bucket !== 'allpeep' || !id) return next();

    try {
      const storage = await mediaStorage();
      const data = await storage.getData(id);
      const buffer = Buffer.from(data as ArrayBuffer);

      res.type(filename);
      res.set({
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Range, Accept, Content-Type',
      });
      // `?download=1`: the `download` attribute on <a> is ignored for
      // cross-origin URLs, so the disposition travels with the response
      // instead and works same-origin and cross-origin alike.
      if (req.query.download === '1') {
        const safeName = filename.replace(/["\\\r\n]/g, '_');
        res.set(
          'Content-Disposition',
          `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        );
      }
      res.send(buffer);
    } catch (err) {
      log.warn('storage: missing or unreadable id', {
        id,
        filename,
        err: String(err),
      });
      res.status(404).send('Not found');
    }
  });

  // Serve the React SPA built by `@openpeepshq/web`. The Docker image places it
  // under `/apat/platform/web/dist`; locally we resolve it from this file.
  const webDist = resolveWebDist();
  if (webDist) {
    log.info(`Serving SPA from ${webDist}`);
    // Registered before the static handler on purpose: static answers
    // `/index.html` verbatim, which would leak the unrendered `{{name}}`
    // placeholders, and scanner probes must not get a 200 community shell.
    app.use(async (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (
        isApiRequest(req.originalUrl) ||
        isDbBrowserRequest(req.originalUrl)
      ) {
        next();
        return;
      }
      const decision = decideSpaRequest(req.path);
      if (decision.action === 'redirect') {
        res.redirect(301, decision.to);
        return;
      }
      if (decision.action === 'reject') {
        res.status(404).type('text/plain').send('Not found');
        return;
      }
      // Slug URLs (`/{slug}`, `/{handle}/{slug}`) have no client-side route;
      // 301 a resolvable one to its canonical `/posts/:postId` so the URL
      // works in-app and crawlers get a canonical target (issue #2080).
      try {
        const config = await communityConfig();
        const slugTarget = await slugCanonicalRedirect(req.path, {
          indexProfiles: !!config.settings?.indexProfiles,
        });
        if (slugTarget) {
          res.redirect(301, slugTarget);
          return;
        }
      } catch (err) {
        // A slug lookup failure (e.g. DB not ready) must not break SPA
        // serving — fall through to the normal shell.
        log.warn('slug redirect lookup failed', err);
      }
      next();
    });
    app.use(
      express.static(webDist, {
        index: false,
        fallthrough: true,
        maxAge: '1h',
      }),
    );
    const indexHtml = path.join(webDist, 'index.html');
    app.get(/.*/, async (req, res, next) => {
      if (isApiRequest(req.originalUrl)) return next();
      if (isDbBrowserRequest(req.originalUrl)) return next();
      if (req.method !== 'GET') return next();
      // Render Mustache placeholders in index.html (community name, OG tags).
      // Per-page metadata is resolved outside the renderer, which stays free
      // of any data-layer dependency; the renderer derives `noindex` from the
      // route kind.
      const { meta } = await spaMetaForRequest(req);
      // Content routes always render: missing or unreadable pages go out as a
      // 200 shell tagged `noindex` so link previews and members keep working
      // while crawlers are told not to index (a private community 404s the
      // page a signed-in member is about to render is the bug this removed).
      void sendSpaHtml(indexHtml, req, res, meta);
    });
  } else {
    log.warn(
      'No SPA build found. Set WEB_DIST_PATH or run `pnpm --filter @openpeepshq/web build`.',
    );
  }

  // Sentry error handler must sit before other error handlers / final 404.
  Sentry.setupExpressErrorHandler(app);

  // Final fall-through: anything that wasn't an API route, an OpenAPI doc,
  // or a static asset gets a 404 here so misconfigured requests don't hang.
  app.use((req, res) => {
    res.status(404).send(`Not found: ${req.method} ${req.originalUrl}`);
  });

  const server = app.listen(port, host, () => {
    log.info(`Server listening on http://${host}:${port}`);
  });
  if (attachSubscribeRepos) attachSubscribeRepos(server);
};

process.on('unhandledRejection', (reason) => {
  log.error('Unhandled rejection during boot:', reason);
});
process.on('uncaughtException', (err) => {
  log.error('Uncaught exception during boot:', err);
});

startServer().catch((err) => {
  log.error('Failed to start server', err);
  // Defer exit so other pending route imports get a chance to surface their
  // actual cause first.
  setTimeout(() => process.exit(1), 1000);
});
