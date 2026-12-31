# Traefik deployment stack

This directory contains a production-style `docker-compose.yml` for running
OpenPeeps behind a Traefik reverse proxy.

## Usage

```sh
cd traefik
cp .env.example .env
# edit .env and set SERVICE_DOMAIN
docker compose up -d --build
```

This compose file does not start Traefik. Load `tls-options.yml` on the
external Traefik that terminates HTTPS (file provider, Traefik v3.8.3 or
newer). That wiring is operator-side; see Notes.

## Notes

- `PLUGINS_PATH=/plugins` is set explicitly so operators control which plugins
  are loaded by mounting the desired plugin tree to `../plugins`.
- The mounted plugin tree must be a built workspace: each plugin needs its
  own `node_modules` (so workspace symlinks resolve) and a compiled `dist/`
  directory. Run `pnpm install && pnpm -r --filter "*plugins*" build` in the
  plugin root before (re)starting the stack, otherwise plugin loading fails.
- Postgres and Redis run as compose-managed services.
- `traefik-public` is expected to be an external Docker network managed by your
  Traefik container.
- Inbound TLS key exchange: run Traefik **v3.8.3 or newer** and load
  `tls-options.yml` with the file provider. That keeps TLS 1.2 and classical
  groups as fallbacks, and lets TLS 1.3 clients negotiate `X25519MLKEM768`.
  Check a live handshake with Node 24 or OpenSSL 3.5+:
  `openssl s_client -connect "$SERVICE_DOMAIN:443" -servername "$SERVICE_DOMAIN" -tls1_3 </dev/null`
  should report `Negotiated TLS1.3 group: X25519MLKEM768`.
  TLS 1.2 must still succeed:
  `openssl s_client -connect "$SERVICE_DOMAIN:443" -servername "$SERVICE_DOMAIN" -tls1_2 </dev/null`.
  A classical TLS 1.3 client must still succeed:
  `openssl s_client -connect "$SERVICE_DOMAIN:443" -servername "$SERVICE_DOMAIN" -tls1_3 -groups X25519 </dev/null`
  should report `Peer Temp Key: X25519, 253 bits`. OpenSSL 3.5 prints
  `Negotiated TLS1.3 group` only for hybrid groups.
  Traefik v3.8.3 logs that connections can use a key exchange that is not
  post-quantum. That warning is expected while TLS 1.2 and classical groups
  remain as fallbacks. Do not drop the classical curves to silence it.
- docs.openpeeps.org is built from `platform/web/docs`, not this README. The
  docs workflow rebuilds that site on `main`; regenerating
  `docs-site/src/generated/docs-manifest.json` here would not pick up this
  file.
