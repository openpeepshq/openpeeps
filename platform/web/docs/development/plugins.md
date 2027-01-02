# Plugin System

> Implementation guide and contract for OpenPeeps plugins.

Authoring guides: [Front end](/docs/development/plugins/frontend) (slots and bundles) and [Back end](/docs/development/plugins/backend) (server module: events, routes, config, locales).

> **⚠️ Important — plugin removal in git does not remove it from a deployment.** > `plugins/<namespace>/<name>/` plugins are scanned from the **host**
> directory bind-mounted at `PLUGINS_PATH` in production, not from the git
> repo or the built image. Renaming, moving, or deleting a plugin in git
> does **not** remove it from that host directory — it's operator-managed
> and persists across deploys and image rebuilds. See "Troubleshooting" in
> §9 (Deployment) if a plugin keeps loading after you removed or renamed it.

---

## 1. How Plugins Work

OpenPeeps ships with a lightweight plugin loader that runs at boot time.

### Where it lives

| File                                        | Role                                                                                                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `platform/core/src/plugins/index.ts`        | Plugin loader (`initializePlugins`, `getPlugins`, `getPluginModule`, `getPluginManifests`)                                                                   |
| `platform/core/src/plugins/helpers.ts`      | `enumeratePluginInfos` (filesystem scan), `enumerateReferencedPluginInfos` (root `package.json` refs), `sortByDependencies`                                  |
| `platform/common/src/types/plugins.ts`      | `Plugin`, `PluginManifest`, `PluginInfo`, `PluginConfigResponse`                                                                                             |
| `platform/common/src/types/config.ts`       | Config schema for `plugins.path` and `plugins.rootPackageJsonPath`                                                                                           |
| `platform/core/src/config/defaults/core.ts` | Defaults for `plugins.path` (`PLUGINS_PATH` env or `../../plugins`) and `plugins.rootPackageJsonPath` (`ROOT_PACKAGE_JSON_PATH` env or `../../package.json`) |
| `platform/server/src/lib/plugins.ts`        | `buildPluginRouters`, `pluginAssetsMiddleware` (route mounting + static asset serving)                                                                       |

### Plugin Contract

A plugin is a folder with a `package.json` and a backend entry point `src/index.ts` that compiles to `dist/index.js`. There are two ways a plugin gets discovered:

1. **Filesystem-scanned:** a folder at `plugins/<namespace>/<name>/`. Any folder found under `config.plugins.path` is loaded automatically (see "Enable" below). In production this path is a host-mounted volume, not part of the deployed image or git checkout — see the warning above and §9.
2. **Referenced:** a folder anywhere else in the repo (e.g. `examples/<name>/`) that is **not** scanned automatically. It only loads when its path (relative to the repo root) is listed in the root `package.json`'s `openpeeps.plugins` array. These are keyed as `examples/<name>` and are the mechanism used for demo/example plugins that shouldn't ship enabled by default. See §7.

### Backend Exports

| Export         | Required | Purpose                                                                                       |
| -------------- | -------- | --------------------------------------------------------------------------------------------- |
| `interceptors` | No       | Map of `CoreEvents` handlers (`postCreated`, `profileCreated`, `jamRecordingCompleted`, etc.) |
| `routes`       | No       | Express `Router` factory — receives a fresh `Router` instance                                 |
| `configSchema` | No       | `{ schema: () => ZodSchema, defaults: object }` for admin config UI                           |
| `locales`      | No       | i18next resource packs (`{ en, de, … }`) merged into host translations                        |
| `manifest`     | No       | Frontend component manifest (see §4)                                                          |

### Backend Loading

1. **Scan:** `initializePlugins()` reads `config.plugins.path` (default `../../plugins`, resolved from `platform/server`, i.e. the repo root's `plugins/`) and enumerates subdirectories matching `package.json`.
2. **Enable:** A scanned plugin is skipped unless its `package.json` contains `{ "openpeeps": { "enabled": true } }`. Omitting the field also enables the plugin; set `"enabled": false` to disable it without removing the folder.
3. **Referenced plugins:** Plugins outside `plugins/<namespace>/<name>/` are not scanned. `enumerateReferencedPluginInfos()` reads `config.plugins.rootPackageJsonPath` (default `../../package.json`, i.e. the root `package.json`; env `ROOT_PACKAGE_JSON_PATH`) and loads the paths listed in that file's `openpeeps.plugins` array. There is no separate enable flag for these — presence in the array is the only gate.
4. **Sort:** All discovered plugins (scanned + referenced) are topologically sorted by `dependencies` declared in `package.json`. Cycles or unresolved dependencies are logged and dropped.
5. **Load:** Each plugin is dynamically imported via `import(\`${pluginPath}/dist/index.js\`)`.
6. **Hook:** If the module exports `interceptors()`, handlers are registered on the core event `hub`.
7. **Config:** If the module exports `configSchema`, it is registered via `registerConfigSchema(namespace, name, …)`.
8. **Locales:** If the module exports `locales` (`{ en, de, … }`, same nested-object shape as host locale files), they are merged into the host i18n catalog. Prefer namespaced keys (`plugins.peepsAi.knowledgeBase.title`). Configuration menu chrome can ship `configuration.plugins.<slug>.title` / `.description`. Host keys stay available through the same `t()` that `PluginSlot` already passes as `translate`.
9. **Manifest:** If the module exports `manifest`, it is stored and exposed by `GET /api/openpeeps/core/v1/plugins/manifest`.

```mermaid
sequenceDiagram
  participant B as boot (initializeServer)
  participant L as initializePlugins()
  participant FS as plugins.path (filesystem)
  participant ROOT as root package.json (openpeeps.plugins)
  participant P as plugin dist/index.js
  participant H as event hub
  participant CFG as config registry

  B->>L: initializePlugins()
  L->>FS: enumeratePluginInfos()
  FS-->>L: PluginInfo[] (with package.json deps)
  L->>ROOT: enumerateReferencedPluginInfos()
  ROOT-->>L: PluginInfo[] (referenced plugins, e.g. examples/*)
  L->>L: sortByDependencies()
  loop each plugin, in order
    L->>P: import(dist/index.js)
    P-->>L: {interceptors?, routes?, configSchema?, locales?, manifest?}
    L->>H: register interceptors()
    L->>CFG: registerConfigSchema(namespace, name, configSchema)
    L->>L: register plugin locales
    L->>L: store manifest for /plugins/manifest
  end
```

### Current extension points

- **Event interceptors** — `profileCreated`, `postCreated`, `jamRecordingCompleted`, `followCreated`, `notificationCreated`, `reactionCreated`, `entryCreated`, `rsvpCreated`, `postAnnounced`, `configUpdated`.
- **Config schema registration** — plugins declare Zod schemas and defaults for their own settings, edited via the same admin UI as core configs.
- **Locales** — plugins export i18next resource packs. The host merges them into `GET /i18n/:lang` so plugin UI and host chrome share one `t()`. Host strings win on key conflicts; Custom Text overrides still win last.
- **API routes** — plugins export `routes(router)` and receive an Express `Router` mounted under `/api/openpeeps/core/v1/plugins/<namespace>/<name>`.
- **Frontend manifest** — plugins declare components that target named slots in the React UI.
- **Member-facing slots** — `plugins.profile.fields` and
  `plugins.profile.settings` (static), plus `plugins.profile.tabs.<slug>` (a
  profile tab) and `plugins.settings.<slug>` (a row on `/settings` and a page
  at `/settings/<slug>`). Web-only; see §4.

### Current state

- Backend loader is production-ready for event interception, config extension, and API route extension.
- Frontend registry is implemented as a React context (`PluginRegistryProvider`) and loads plugin scripts from `/plugin-assets/<namespace>/<name>/...`.
- No plugins are enabled by default; the default `plugins/` directory at the repo root is empty and the root `package.json`'s `openpeeps.plugins` array is empty unless a project opts a plugin in.
- Scanned plugins (`plugins/<namespace>/<name>/`) support an `{ "openpeeps": { "enabled": false } }` flag to disable without removing the folder; any folder found is otherwise loaded. Referenced plugins (`openpeeps.plugins` in the root `package.json`) have no separate enable flag — listing the path is the enable/disable switch.
- There is **no sandboxing** — plugins run in the same Node process with full access to `@openpeepshq/core` and the configured Express app.

---

## 2. API Endpoints

Core endpoints exposed for plugin discovery:

| Method | Path                                                  | Description                                                                      | Auth                  |
| ------ | ----------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------- |
| `GET`  | `/api/openpeeps/core/v1/plugins`                      | Loaded plugin metadata (key, namespace, name, version, displayName, description) | None                  |
| `GET`  | `/api/openpeeps/core/v1/plugins/config`               | Merged plugin config tree                                                        | Auth required         |
| `GET`  | `/api/openpeeps/core/v1/plugins/manifest`             | Frontend component manifests per plugin                                          | None                  |
| `any`  | `/api/openpeeps/core/v1/plugins/<namespace>/<name>/*` | Plugin-defined Express routes                                                    | _See §3_              |
| `POST` | `/api/openpeeps/core/v1/admin/plugins/install`        | Install a plugin from npm or git                                                 | `core-plugins-manage` |

The plugin's `routes(router)` function receives a fresh Express `Router` already scoped to `/api/openpeeps/core/v1/plugins/<namespace>/<name>`, so routes inside the plugin should use relative paths.

### Installing from private sources

The admin Plugins page accepts one-shot credentials for private sources:

- npm packages use an access token and an optional HTTPS registry URL.
- HTTPS git repositories use a username and access token.
- SSH git repositories use an `ssh://` URL and an unencrypted deploy key.

Credentials are passed only to the install subprocess and are never stored in
the installed-plugin record. Temporary npm configuration, askpass helpers, SSH
keys, and known-hosts files are removed after every attempt. Do not put
credentials in a repository URL; HTTPS URLs containing user information are
rejected. SSH URLs may contain the required git username.

SSH host keys use trust on first use for each installation. This keeps deploy
keys portable across git providers, but an intercepted first connection could
be trusted. Prefer HTTPS token authentication when host identity cannot be
verified independently.

Clones that use an SSH deploy key prefer the hybrid key exchange
`mlkem768x25519-sha256` when the client lists it, and keep the classical
algorithms as fallbacks. Unauthenticated `ssh://` clones use the operator's
SSH settings. Token authentication is HTTPS only, so the preference does not
apply to it.

### Installing from the plugin store

The admin Plugins page can browse and install plugins from
`plugins.openpeeps.org`. The operator pins the store with two environment
variables; the instance never trusts either value from the store origin:

- `PLUGIN_STORE_URL` — the store origin (HTTPS, or HTTP on loopback). The store
  is hidden while it is unset.
- `PLUGIN_STORE_PUBLIC_KEY` — the store's Ed25519 public key (PEM; `\n` escapes
  are accepted). Store installs fail closed while it is unset.

An install asks the store for a one-shot download grant for this instance's
origin (`POST /v1/entitlements`; paid listings answer `402` until purchased),
downloads `GET /v1/artifacts/<namespace>/<name>/<version>`, and verifies the
base64 Ed25519 signature over UTF-8 `listing\nversion\nsha256` against the
pinned key, so an artifact cannot be replayed under another listing or version.
The download is capped at 100 MiB. Before anything is written, every tarball
member must be a regular file or directory with a relative path, and the
extracted size is capped at 1 GiB. `package.json` must be at the top of the
tarball or in its only top-level directory, as in `npm pack` output.

Store plugins are prebuilt: no `npm install` or build script runs, so the
tarball must bundle its own dependencies (host peer dependencies are linked).
The package inside must be the listing's own `namespace/name`. Like every
installed plugin it stays disabled until an admin enables it, can be
uninstalled, and is re-downloaded from the store at the recorded version when
its files go missing.

---

## 3. Plugin Routes and Security

**Important: Plugin routes are mounted as raw Express Routers before the Riddl catch-all.** This means they bypass Riddl's built-in authentication, authorization, and error-handling pipelines.

### Responsibility

Plugin authors **must** implement their own authentication and capability checks if routes require protection. Riddl's `ensureRoleCapabilities`, `ensureAccess`, and similar helpers are not available in plugin routes.

### Example: Auth-protected plugin route

```ts
import type { Router } from 'express';
import { ensurePluginAuth } from '@openpeepshq/core/plugins';

export const routes = async (router: Router) => {
  router.get('/secure-data', ensurePluginAuth(), async (req, res) => {
    // req.pluginProfile is set to { id: string } when the token is valid.
    // Note: this helper only verifies the JWT signature and the presence of a
    // profile identity. It does not expose the handle or check revocation.
    res.json({ data: 'secret', profile: req.pluginProfile });
  });
};
```

### Best Practices

1. **Default to authenticated:** If your plugin serves sensitive data, always require auth.
2. **Minimize exposed endpoints:** Only expose what plugins/app needs.
3. **Validate input:** Use Zod schemas in plugin route handlers.

---

## 4. Frontend Plugin System

Step-by-step authoring, the slots the app actually renders, and theming: [Plugin Development Guide (Front-end)](/docs/development/plugins/frontend).

The frontend uses a **slot-based registry**. Plugins ship plain JavaScript IIFE bundles that call `window.__OPENPEEPS_PLUGINS__.registerComponent(slot, key, Component)`.

```mermaid
graph LR
  App["PluginRegistryProvider"] -->|fetches| Manifest["GET /plugins/manifest"]
  Manifest --> Loader["PluginLoader"]
  Loader -->|injects &lt;script&gt;| Bundle["/plugin-assets/&lt;ns&gt;/&lt;name&gt;/asset.js"]
  Bundle -->|window.__OPENPEEPS_PLUGINS__.registerComponent| App
  App --> Slot["PluginSlot name='plugins.header'"]
  Slot --> Render["Renders registered components for that slot"]
```

### React API

| Symbol                   | Location                        | Purpose                                                                                           |
| ------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------- |
| `PluginRegistryProvider` | `@openpeepshq/react/components` | Context owning slot/component state; exposes `window.__OPENPEEPS_PLUGINS__`                       |
| `PluginLoader`           | `@openpeepshq/react/components` | Fetches manifest, injects `<script>` tags for each declared asset                                 |
| `PluginSlot`             | `@openpeepshq/react/components` | Renders all components registered for a named slot (function component, no class `ErrorBoundary`) |
| `usePluginRegistry`      | `@openpeepshq/react/components` | Direct access to `registerComponent`, `getComponentsForSlot`, and `listSlots`                     |

### Usage example

```tsx
import { PluginSlot } from '@openpeepshq/react/components';

function SomePage() {
  return (
    <>
      <PluginSlot name="plugins.header" />
      <main>core content</main>
      <PluginSlot name="plugins.footer" />
    </>
  );
}
```

Analytics tabs are not a fixed host list. Register
`plugins.admin.analytics.<slug>` (one kebab-case segment, not a core
analytics path such as `members` or `reports`). The host adds a tab and
renders that slot at `/admin/analytics/<slug>`, passing `analyticsRange`
and `analyticsGroups`.

Configuration pages work the same way. Register
`plugins.admin.configuration.<slug>` (one kebab-case segment, not a core
configuration path such as `community`, `email`, `i18n`, or
`server-settings`). The host adds a row on `/admin/configuration` and
renders that slot at `/admin/configuration/<slug>`.

### Manifest Schema (Zod)

```ts
const pluginManifestSchema = z.object({
  components: z
    .array(
      z.object({
        slot: z.string(),
        asset: z.string(),
        componentKey: z.string(),
      }),
    )
    .default([]),
});
```

### Theming

Plugins should follow the host's community theme rather than hardcode colors, so
they stay readable when an admin changes the primary/secondary color or switches
light/dark. There are two ways to do this, and they're complementary:

1. **CSS custom properties.** `libraries/react-ui/src/styles/globals.css` defines
   the color tokens on `:root` / `[data-theme='OpenpeepsLight'|'OpenpeepsDark']`.
   The ones a plugin can rely on (host-wide, not plugin-internal) are:

   | Variable                       | Meaning                                                                       |
   | ------------------------------ | ----------------------------------------------------------------------------- |
   | `--color-primary`              | Community's configured primary/brand color                                    |
   | `--color-primary-foreground`   | Text/icon color that reads on `--color-primary`                               |
   | `--color-secondary`            | Community's configured secondary color (falls back to a default if unset)     |
   | `--color-secondary-foreground` | Text/icon color that reads on `--color-secondary`                             |
   | `--color-surface`              | Neutral panel/card background (not admin-configurable, but tracks light/dark) |

   **Important:** the values are stored as space-separated RGB channels (e.g.
   `--color-primary: 12 144 167;`), not hex and not a full `rgb(...)` string. Use
   them with the `rgb()` function: `rgb(var(--color-primary) / 0.5)` for 50%
   opacity, or `rgb(var(--color-primary))` for solid. A plugin's own stylesheet
   (see the Tailwind caveat below) can reference these directly — they're set on
   `document.body`, so any element inside the app picks them up by inheritance.

2. **`window.__OPENPEEPS_THEME__` for plugin JS.** For plugin code that builds
   inline styles (like `web/greeter.js` in the example plugin) rather than
   shipping a stylesheet, the host resolves the same tokens to ready-to-use
   `rgb(...)` strings and publishes them on `window` once the theme is applied:

   ```js
   window.__OPENPEEPS_THEME__ = {
     primary: 'rgb(12 144 167)',
     primaryForeground: 'rgb(255 255 255)',
     secondary: 'rgb(...)', // only set if the community configured one
     secondaryForeground: 'rgb(...)', // only set alongside `secondary`
     surface: 'rgb(244 244 245)',
   };
   ```

   Read it defensively — it may be `undefined` on older hosts, and individual
   keys may be missing (e.g. `secondary` when the community hasn't set one):

   ```js
   const theme = window.__OPENPEEPS_THEME__ || {};
   const primary = theme.primary || '#2563eb'; // sensible hardcoded fallback
   ```

   The global is set by `OpenpeepsThemeProvider`
   (`platform/react/src/components/layout/OpenpeepsThemeProvider.tsx`) right
   after it injects the theme override `<style>` tag, so it reflects the
   current community theme and the signed-in profile's light/dark preference.
   It is **not** reactive — if the admin changes the theme while the page is
   open, plugin components that read it once won't update until next reload,
   same as any other value read off `window` at mount time.

---

## 5. Plugin Frontend Bundles

Plugin bundles are served from `/plugin-assets/<namespace>/<name>/<asset>` and should use the global `window.React` object exposed by `PluginRegistryProvider`.

```js
// plugins/<namespace>/<name>/web/widget.js
const Widget = () => React.createElement('div', null, 'Hello!');
window.__OPENPEEPS_PLUGINS__.registerComponent(
  'plugins.header',
  'my-ns/my-plugin/widget',
  Widget,
);
```

### Build Contract (IMPORTANT)

1. **React must be external.** Plugin builds must declare `react` and `react-dom` as `peerDependencies` or `external`. Bundling your own React instance causes "Invalid Hook Call" errors.
2. **Ship an IIFE for `web/` bundles.** The loader injects a classic `<script>` (`async`, no `type="module"`). ESM `import` in that file does not run. The `dist/index.js` server entry stays ESM.
3. **Asset naming must match manifest.** The `asset` field in the manifest must exactly match the path under the plugin root, and the file must sit inside `web/`.
4. **Do not rely on the host Tailwind classes.** The host app's Tailwind build only scans its own source tree, so utility classes used exclusively inside a plugin bundle (e.g. `bg-primary/10`) are not guaranteed to exist in the final CSS. Use inline styles, or attach your own stylesheet from the IIFE. The loader does not inject `<link>` tags.

The greeter ships `web/greeter.js` as a hand-written IIFE. A JSX build, when you need one, is described in the [front-end guide](/docs/development/plugins/frontend).

---

## 6. Plugin Static Assets

Server serves plugin frontend assets at:

```
GET /plugin-assets/<namespace>/<name>/<path>
```

This is configured via `pluginAssetsMiddleware()` in `platform/server/src/lib/plugins.ts`, mounted in `platform/server/src/server.ts`. Only paths under `web/` are servable; the middleware parses `req.path` (not raw regex params) to resolve the plugin's namespace/name/asset, resolves the plugin's root from the loaded `Plugin.path` (not by recomputing it from `plugins.path`, so referenced plugins under `examples/` resolve correctly too), resolves symlinks with `fs.realpathSync`, and rejects anything that escapes the plugin's own directory. Path traversal returns `403 Forbidden`.

---

## 7. Example Plugin

A working example lives at `examples/greeter-plugin/`, built as a fully standalone node module (`@openpeepshq-examples/greeter-plugin`):

- `src/index.ts` — backend entry with `interceptors`, `routes`, `configSchema`, `manifest`
- `web/greeter.js` — frontend IIFE bundle
- `package.json` — declares `@openpeepshq/core` and `@openpeepshq/common` as dependencies

Build: `pnpm --filter @openpeepshq-examples/greeter-plugin build`

The example demonstrates:

1. An interceptor on `postCreated`.
2. A custom Express route `GET /api/openpeeps/core/v1/plugins/examples/greeter-plugin/hello`.
3. A dynamic config schema (`greeting`).
4. A frontend manifest for the slot `plugins.header`.
5. A global-React frontend bundle that renders a banner in `/plugins` via `PluginSlot`.

Unlike `plugins/<namespace>/<name>/`, folders under `examples/` are **not** scanned automatically. It only loads when the root `package.json` references it:

```json
"openpeeps": {
  "plugins": ["examples/greeter-plugin"]
}
```

**It ships disabled by default** — the root `package.json`'s `openpeeps.plugins` array is empty. To try the example, add `"examples/greeter-plugin"` to that array as shown above, then run `pnpm --filter @openpeepshq-examples/greeter-plugin build` (and restart the server if it's already running). Remove the entry again (or empty the whole array) to disable it. This makes `examples/` a safe place for demo/reference plugins that ship in the repo but stay off by default — contrast with `plugins/<namespace>/<name>/`, where any folder present is loaded unless explicitly disabled.

The `Dockerfile` builds plugins via the `plugins/*/*` glob rather than a hardcoded plugin name, so any plugin dropped under `plugins/<namespace>/<name>/` is picked up by the production build. Plugins referenced from `examples/` are opt-in and are not built by that glob; build them explicitly (e.g. via their own `pnpm --filter` target) if you want to ship one.

---

## 8. Open Decisions

1. **No sandboxing.** Plugins run in the same Node process with full access to `@openpeepshq/core` and the Express app. Plugin installation = server code execution.
2. **No signing/validating manifests.** `pluginManifestSchema.parse()` validates structure; semantic trust of manifest content is the server operator's responsibility.
3. **No plugin registry.** Admins install plugins directly from npm or git.
4. **Plugin distribution format:** Currently plain folders with compiled `dist/index.js`. npm packages remain possible.
5. **Plugin versioning & updates:** Use `package.json` dependencies/peerDependencies. Core API changes are not version-gated yet.
6. **Frontend module loading:** Implemented as simple `<script>` injection of plugin bundles. Native ESM / import maps may replace this in the future.
7. **Plugin marketplace / discovery:** Out of scope; plugins are installed manually.
8. **Plugin enumeration is public.** `GET /plugins` and `GET /plugins/manifest` return plugin names, versions, and manifest metadata without authentication. This is considered acceptable metadata disclosure, but operators should be aware that plugin names/versions may leak implementation details.

## 9. Deployment

The example Traefik stack (`traefik/docker-compose.yml`) loads plugins from a
volume-mounted directory (`../plugins:/apat/plugins`). The mounted tree must be
a built workspace: each plugin needs its own `node_modules` (so pnpm workspace
symlinks resolve) and a compiled `dist/index.js`. Before starting the stack:

```sh
pnpm install
pnpm -r --filter "*plugins*" build
```

Then start the stack:

```sh
cd traefik
cp .env.example .env
# edit .env and set SERVICE_DOMAIN
docker compose up -d --build
```

Inbound TLS on that stack is terminated by the external Traefik. Load
`traefik/tls-options.yml` there (Traefik v3.8.3 or newer) so TLS 1.3 prefers
`X25519MLKEM768` while TLS 1.2 and classical groups remain available.

The `Dockerfile` also sets `ROOT_PACKAGE_JSON_PATH=/apat/package.json` alongside
`PLUGINS_PATH=/apat/plugins`, so referenced plugins (§7) resolve correctly in
this image without extra configuration — the loader reads the same root
`package.json` that was baked into the image at build time.

### Persistence, self-healing, and backups

Plugins installed via the admin UI are written to `PLUGINS_PATH` **inside the
container**. Point `PLUGINS_PATH` at a named volume or bind mount (as the
example stack does) — `docker compose up` with a new image discards the
container's writable layer, so a plugin tree that is not volume-mounted is
lost with it.

As a safety net, on boot the server re-downloads admin-installed plugins whose
files are missing: public npm/git sources are re-fetched automatically. Private
sources cannot be re-fetched because credentials are never stored, so they
appear as failed plugins ("reinstall it with its credentials") until an admin
reinstalls them.

Backups (`opc backups create`) include the plugins directory, so restores and
instance moves carry installed plugins with the instance; restored plugin peer
links are re-anchored to the current host packages.

### Troubleshooting: a removed/renamed plugin keeps loading

`plugins/<namespace>/<name>/` is scanned from the **host** directory bind-mounted
at `PLUGINS_PATH` (`../plugins:/apat/plugins` in the Traefik stack), not from
the application image. Renaming or deleting a plugin in git has no effect on
that host directory — it's operator-managed and persists across deploys and
image rebuilds.

If a plugin you removed or renamed in the repo still appears to be loaded
after deploying:

1. Check what the server thinks is loaded: `GET /api/openpeeps/core/v1/plugins`.
2. Inspect the host directory mounted at `PLUGINS_PATH` (or `docker compose exec <service> find /apat/plugins`) for the old `<namespace>/<name>/` folder.
3. Delete the stale folder from the host and restart the container. Deleting it from the git repo alone is not enough — it must also be removed from wherever the plugin volume is mounted from.
