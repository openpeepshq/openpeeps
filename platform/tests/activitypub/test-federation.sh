#!/bin/bash
# =============================================================================
# ActivityPub Federation Test Script
# =============================================================================
# Verifies that ActivityPub federation works across two OpenPeeps instances
# and one Mastodon instance.
#
# Prerequisites:
#   - setup.sh must have completed successfully
#   - python3 (for JSON parsing)
#   - node (Node 24 / OpenSSL 3.5+; TLS handshake checks)
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.yml"
# Domain + mode come from .env (written by setup.sh); fall back to the local
# self-signed test domain when .env is absent.
if [ -f "$SCRIPT_DIR/.env" ]; then
  set -a; . "$SCRIPT_DIR/.env"; set +a
fi
DNS_SUFFIX="${DNS_SUFFIX:-activity-pub.test.ap.social}"
PUBLIC="${PUBLIC:-0}"

# Run from the script directory so we find certs/
cd "$SCRIPT_DIR"

ALPHA_DOMAIN="alpha.$DNS_SUFFIX"
BETA_DOMAIN="beta.$DNS_SUFFIX"
MASTO_DOMAIN="mastodon.$DNS_SUFFIX"
ALPHA="https://$ALPHA_DOMAIN"
BETA="https://$BETA_DOMAIN"
MASTO="https://$MASTO_DOMAIN"

# Local mode uses a self-signed CA (curl must be pointed at it); public mode
# relies on the system trust store (Let's Encrypt is a public CA).
CURL_CA="$SCRIPT_DIR/certs/ca.crt"
CURL_OPTS=(-sS --retry 3 --retry-delay 2 --max-time 30)
if [ "$PUBLIC" != "1" ]; then
  CURL_OPTS+=(--cacert "$CURL_CA")
fi

# ── Colors ──────────────────────────────────────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

pass() { echo -e "  ${GREEN}✓ PASS${NC}: $1"; }
fail() { echo -e "  ${RED}✗ FAIL${NC}: $1"; FAILURES=$((FAILURES + 1)); }
info() { echo -e "  ${YELLOW}…${NC} $1"; }

FAILURES=0

# Node 24 (OpenSSL 3.5) can offer X25519MLKEM768; the host openssl may be older.
tls_handshake() {
  node -e '
    const tls = require("tls");
    const servername = process.argv[1];
    const extra = JSON.parse(process.argv[2] || "{}");
    const socket = tls.connect(
      { host: servername, port: 443, servername, rejectUnauthorized: false, ...extra },
      () => {
        const group = (socket.getEphemeralKeyInfo() || {}).name || "";
        process.stdout.write(JSON.stringify({ protocol: socket.getProtocol(), group }));
        socket.end();
      },
    );
    socket.on("error", (err) => {
      console.error(err.message);
      process.exit(1);
    });
  ' "$ALPHA_DOMAIN" "$1"
}

echo ""
echo "═══════════════════════════════════════════════════════════════"
echo " ActivityPub Federation Test Suite"
echo "═══════════════════════════════════════════════════════════════"
echo ""

# ── 0. TLS handshake (hybrid preferred, classical + TLS 1.2 kept) ────────────
echo "── TLS handshake checks ──────────────────────────────────"

info "Checking host Node can offer X25519MLKEM768..."
if ! command -v node >/dev/null 2>&1; then
  fail "node is required for TLS handshake checks (Node 24 / OpenSSL 3.5+)"
  NODE_CLIENT="node missing"
  NODE_OPENSSL="unknown"
else
  NODE_CLIENT="node $(node -v)"
  NODE_OPENSSL=$(node -p 'process.versions.openssl' 2>/dev/null || echo unknown)
  if node -e 'const [maj, min] = process.versions.openssl.split(".").map(Number); process.exit(maj > 3 || (maj === 3 && min >= 5) ? 0 : 1)'; then
    pass "Host $NODE_CLIENT (OpenSSL $NODE_OPENSSL) can offer X25519MLKEM768"
  else
    fail "Host $NODE_CLIENT (OpenSSL $NODE_OPENSSL) cannot offer X25519MLKEM768"
  fi
fi

info "Checking TLS 1.3 handshake prefers X25519MLKEM768..."
TLS13=$(tls_handshake '{}' || true)
if echo "$TLS13" | grep -q '"protocol":"TLSv1.3"' \
  && echo "$TLS13" | grep -q '"group":"X25519MLKEM768"'; then
  pass "TLS 1.3 negotiated X25519MLKEM768"
else
  fail "TLS 1.3 handshake did not negotiate X25519MLKEM768"
  echo "   Response: $TLS13"
  echo "   Client: $NODE_CLIENT, OpenSSL $NODE_OPENSSL"
fi

info "Checking TLS 1.2 handshake still succeeds..."
TLS12=$(tls_handshake '{"minVersion":"TLSv1.2","maxVersion":"TLSv1.2"}' || true)
if echo "$TLS12" | grep -q '"protocol":"TLSv1.2"'; then
  pass "TLS 1.2 handshake succeeded"
else
  fail "TLS 1.2 handshake failed"
  echo "   Response: $TLS12"
fi

info "Checking TLS 1.3 classical X25519 fallback..."
TLS13_CLASSICAL=$(tls_handshake '{"ecdhCurve":"X25519"}' || true)
if echo "$TLS13_CLASSICAL" | grep -q '"protocol":"TLSv1.3"' \
  && echo "$TLS13_CLASSICAL" | grep -q '"group":"X25519"'; then
  pass "TLS 1.3 classical X25519 fallback succeeded"
else
  fail "TLS 1.3 classical X25519 fallback failed"
  echo "   Response: $TLS13_CLASSICAL"
fi

echo ""

# ── 1. Verify actor endpoints are served ─────────────────────────────────────
echo "── Actor endpoint checks ─────────────────────────────────"

info "Checking OpenPeeps Alpha actor (alice)..."
RESP=$(curl "${CURL_OPTS[@]}" -H "Accept: application/activity+json" \
  "$ALPHA/ap/users/alice" || true)
if echo "$RESP" | grep -q '"type":"Person"\|"type": "Person"' \
  && echo "$RESP" | grep -q 'preferredUsername'; then
  pass "Alpha actor JSON served with Person type and preferredUsername"
else
  fail "Alpha actor endpoint returned unexpected response"
  echo "   Response: $(echo "$RESP" | head -c 300)"
fi

info "Checking OpenPeeps Beta actor (bob)..."
RESP=$(curl "${CURL_OPTS[@]}" -H "Accept: application/activity+json" \
  "$BETA/ap/users/bob" || true)
if echo "$RESP" | grep -q '"type":"Person"\|"type": "Person"' \
  && echo "$RESP" | grep -q 'preferredUsername'; then
  pass "Beta actor JSON served with Person type and preferredUsername"
else
  fail "Beta actor endpoint returned unexpected response"
  echo "   Response: $(echo "$RESP" | head -c 300)"
fi

info "Checking Mastodon actor (admin)..."
RESP=$(curl "${CURL_OPTS[@]}" -H "Accept: application/activity+json" \
  "$MASTO/users/admin" || true)
if echo "$RESP" | grep -q '"type":"Person"\|"type": "Person"' \
  && echo "$RESP" | grep -q 'preferredUsername'; then
  pass "Mastodon actor JSON served with Person type and preferredUsername"
else
  fail "Mastodon actor endpoint returned unexpected response"
  echo "   Response: $(echo "$RESP" | head -c 300)"
fi

# ── 1b. Directory opt-out (discoverable flag) ────────────────────────────────
echo "── Directory opt-out checks ──────────────────────────────"

# Alice on Alpha opts out of the member directory; the actor JSON-LD must
# publish "discoverable": false. Bob on Beta keeps the default and must not
# carry the flag at all (an explicit true/absent both normalize to omission).
info "Opting alice out of the member directory (SQL body update)..."
if docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U openpeeps -d openpeeps_alpha -c \
  "UPDATE profiles SET body = jsonb_set(COALESCE(body, '{}'::jsonb), '{discoverable}', 'false'::jsonb, true) WHERE handle = 'alice' AND type = 'local';" \
  >/dev/null 2>&1; then
  pass "Alice's profile body updated with discoverable: false"
else
  fail "Could not update alice's profile body via SQL"
fi

info "Checking Alpha actor publishes discoverable: false for alice..."
RESP=$(curl "${CURL_OPTS[@]}" -H "Accept: application/activity+json" \
  "$ALPHA/ap/users/alice" || true)
if echo "$RESP" | grep -q '"discoverable":false\|"discoverable": false'; then
  pass "Opted-out actor publishes discoverable: false"
else
  fail "Opted-out actor does not publish discoverable: false"
  echo "   Response: $(echo "$RESP" | head -c 300)"
fi

info "Checking Beta actor omits the flag for default member bob..."
RESP=$(curl "${CURL_OPTS[@]}" -H "Accept: application/activity+json" \
  "$BETA/ap/users/bob" || true)
# The JSON-LD context always names the term, so match only an actual value.
if echo "$RESP" | grep -qE '"discoverable": ?(true|false)'; then
  fail "Default member actor unexpectedly carries a discoverable flag"
  echo "   Response: $(echo "$RESP" | grep -o '"discoverable":[^,]*' | head -1)"
else
  pass "Default member actor omits the discoverable flag"
fi

echo ""

# ── 2. Verify nodeInfo / instance metadata ───────────────────────────────────
echo "── Instance metadata checks ───────────────────────────────"

info "Checking Mastodon instance info..."
# Mastodon's /.well-known/nodeinfo returns a discovery document with a link
# to the actual NodeInfo 2.0 document — follow it.
RESP=$(curl "${CURL_OPTS[@]}" "$MASTO/.well-known/nodeinfo" || true)
NODEINFO_URL=$(echo "$RESP" | python3 -c "import sys,json; links=json.load(sys.stdin).get('links',[]); print(next((l.get('href','') for l in links if 'schema/2.0' in l.get('rel','')), ''))" 2>/dev/null || echo "")
if [ -n "$NODEINFO_URL" ]; then
  RESP=$(curl "${CURL_OPTS[@]}" "$NODEINFO_URL" || true)
fi
if echo "$RESP" | grep -q '"version"'; then
  pass "Mastodon nodeinfo is reachable"
else
  fail "Mastodon nodeinfo check failed"
  echo "   Response: $(echo "$RESP" | head -c 300)"
fi

info "Checking OpenPeeps Alpha WebFinger..."
RESP=$(curl "${CURL_OPTS[@]}" "$ALPHA/.well-known/webfinger?resource=acct:alice@$ALPHA_DOMAIN" || true)
if echo "$RESP" | grep -q 'alice' && echo "$RESP" | grep -q 'ap/users'; then
  pass "Alpha WebFinger resolves actor URI"
else
  fail "Alpha WebFinger check failed"
  echo "   Response: $(echo "$RESP" | head -c 300)"
fi

echo ""

# ── 3. Mastodon follows alice ────────────────────────────────────────────────
# First, because notes are delivered to followers only: without this follow no
# later row can see anything on Mastodon.
echo "── Mastodon → OpenPeeps follow ────────────────────────────"

json_get() {
  python3 -c "import sys,json; print(json.load(sys.stdin).get('$1') or '')" 2>/dev/null || true
}

# db_query DATABASE SQL
db_query() {
  docker compose -f "$COMPOSE_FILE" exec -T postgres \
    psql -U openpeeps -d "$1" -tA -c "$2" </dev/null
}

# Mastodon only searches post text with Elasticsearch, which this stack does
# not run, so the rows read the status by its URI.
masto_status() {
  db_query mastodon_production \
    "SELECT $1 FROM statuses WHERE uri = '$(note_uri "$2")' AND deleted_at IS NULL;"
}

# Retry a command every 2s until it succeeds or 60s have passed.
wait_until() {
  local deadline=$(($(date +%s) + 60))
  until "$@"; do
    [ "$(date +%s)" -lt "$deadline" ] || return 1
    sleep 2
  done
}

info "Creating Mastodon OAuth app and token..."
APP_RESP=$(curl "${CURL_OPTS[@]}" -X POST "$MASTO/api/v1/apps" \
  -H "Content-Type: application/json" \
  -d '{"client_name":"FederationTest","redirect_uris":"urn:ietf:wg:oauth:2.0:oob","scopes":"read write follow"}' || true)
TOKEN_RESP=$(curl "${CURL_OPTS[@]}" -X POST "$MASTO/oauth/token" \
  -d "grant_type=password&client_id=$(echo "$APP_RESP" | json_get client_id)&client_secret=$(echo "$APP_RESP" | json_get client_secret)" \
  --data-urlencode "username=admin@${DNS_SUFFIX}" --data-urlencode "password=password123" --data-urlencode "scope=read write follow" || true)
TOKEN_MASTO=$(echo "$TOKEN_RESP" | json_get access_token)
if [ -n "$TOKEN_MASTO" ]; then
  pass "Mastodon OAuth token obtained"
else
  fail "Mastodon OAuth token failed"
  echo "   Response: $(echo "$TOKEN_RESP" | head -c 300)"
fi

info "Having Mastodon look up and follow alice@$ALPHA_DOMAIN..."
# `resolve=true` makes Mastodon fetch an account it has not seen yet;
# `/accounts/lookup` only knows already stored ones.
ACCOUNT_RESP=$(curl "${CURL_OPTS[@]}" \
  "$MASTO/api/v2/search?type=accounts&resolve=true&q=alice%40$ALPHA_DOMAIN" \
  -H "Authorization: Bearer $TOKEN_MASTO" || true)
ACCOUNT_ID=$(echo "$ACCOUNT_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin)['accounts'][0]['id'])" 2>/dev/null || true)
if [ -n "$ACCOUNT_ID" ]; then
  pass "Mastodon resolved alice"
  curl "${CURL_OPTS[@]}" -o /dev/null -X POST "$MASTO/api/v1/accounts/$ACCOUNT_ID/follow" \
    -H "Authorization: Bearer $TOKEN_MASTO" || true
else
  fail "Mastodon could not resolve alice@$ALPHA_DOMAIN"
  echo "   Response: $(echo "$ACCOUNT_RESP" | head -c 300)"
fi

follow_recorded() {
  [ "$(db_query openpeeps_alpha "SELECT count(*) FROM follows WHERE to_id = (SELECT id::text FROM profiles WHERE handle = 'alice' AND type = 'local') AND from_id IN (SELECT id::text FROM profiles WHERE uri LIKE 'https://$MASTO_DOMAIN/%');")" -gt 0 ]
}
if wait_until follow_recorded; then
  pass "Follow edge recorded in OpenPeeps Alpha database"
else
  fail "Follow edge not recorded on Alpha — no note will be delivered to Mastodon"
fi

echo ""

# ── 4. Note, edit, delete and mention (OpenPeeps → Mastodon) ─────────────────
echo "── Note federation ────────────────────────────────────────"

info "Logging in as alice on Alpha..."
LOGIN_RESP=$(curl "${CURL_OPTS[@]}" -X POST "$ALPHA/api/openpeeps/core/v1/auth/login" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"alice@alpha.$DNS_SUFFIX\",\"password\":\"password123\"}" || true)
TOKEN_ALPHA=$(echo "$LOGIN_RESP" | json_get token)
if [ -n "$TOKEN_ALPHA" ]; then
  pass "Alpha login successful"
else
  fail "Alpha login failed"
  echo "   Response: $(echo "$LOGIN_RESP" | head -c 300)"
fi

# alpha_post METHOD PATH [JSON] — prints the body, then the status on a new line.
alpha_post() {
  curl "${CURL_OPTS[@]}" -X "$1" "$ALPHA/api/openpeeps/core/v1/posts$2" \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $TOKEN_ALPHA" \
    -w '\n%{http_code}' ${3:+-d "$3"} || true
}

# Create a public note and print its id.
create_note() {
  alpha_post POST "" \
    "{\"visibility\":\"public\",\"type\":\"note\",\"data\":{\"type\":\"note\",\"content\":\"$1\"}}" \
    | head -1 | json_get id
}

note_uri() { echo "$ALPHA/ap/objects/$1"; }
masto_has() { masto_status text "$1" | grep -q "$2"; }
masto_lacks() { [ "$(masto_status "count(*)" "$1")" = "0" ]; }

RUN="$(date +%s)"

info "Creating a public note on Alpha..."
NOTE_ID=$(create_note "Hello from OpenPeeps Alpha! before-$RUN")
NOTE_ARRIVED=0
if [ -n "$NOTE_ID" ] && wait_until masto_has "$NOTE_ID" "before-$RUN"; then
  NOTE_ARRIVED=1
  pass "Note arrived on Mastodon"
else
  fail "Note did not arrive on Mastodon (id: ${NOTE_ID:-none})"
fi

info "Editing the note..."
# The PUT body is the bare note data, without the create envelope.
EDIT_STATUS=$(alpha_post PUT "/$NOTE_ID" "{\"type\":\"note\",\"content\":\"Hello from OpenPeeps Alpha! after-$RUN\"}" | tail -1)
if [ "$EDIT_STATUS" = "200" ] && wait_until masto_has "$NOTE_ID" "after-$RUN"; then
  pass "Edited text arrived on Mastodon"
else
  fail "Edited text did not arrive on Mastodon (PUT: HTTP $EDIT_STATUS)"
  echo "   Mastodon has: $(masto_status text "$NOTE_ID")"
fi

info "Deleting the note..."
# Absence only proves deletion if the note was on Mastodon first.
DELETE_STATUS=$(alpha_post DELETE "/$NOTE_ID" | tail -1)
if [ "$NOTE_ARRIVED" != 1 ]; then
  fail "Note removal not checked, because the note never arrived on Mastodon"
elif [[ "$DELETE_STATUS" =~ ^20[04]$ ]] && wait_until masto_lacks "$NOTE_ID"; then
  pass "Note removed from Mastodon"
else
  fail "Note still on Mastodon after the delete (DELETE: HTTP $DELETE_STATUS)"
fi
# An unknown object URI falls through to the web app (HTTP 200, HTML), so the
# status says nothing; what matters is that the note is not in the answer.
if [ "$NOTE_ARRIVED" != 1 ]; then
  fail "Deleted note not checked on Alpha, because the note never arrived on Mastodon"
elif curl "${CURL_OPTS[@]}" -H "Accept: application/activity+json" \
  "$(note_uri "$NOTE_ID")" | grep -q "$RUN"; then
  fail "Alpha still serves the deleted note"
else
  pass "Alpha no longer serves the deleted note"
fi

info "Resolving @admin@$MASTO_DOMAIN through Alpha's profile search..."
REMOTE_SEARCH=$(curl "${CURL_OPTS[@]}" \
  "$ALPHA/api/openpeeps/core/v1/search/profiles?q=%40admin%40$MASTO_DOMAIN" \
  -H "Authorization: Bearer $TOKEN_ALPHA" || true)
if echo "$REMOTE_SEARCH" | python3 -c "
import sys, json
sys.exit(not any(
    r['data'].get('handle') == 'admin'
    and (r['data'].get('activityPub') or {}).get('domain') == '$MASTO_DOMAIN'
    for r in json.load(sys.stdin)))" 2>/dev/null; then
  pass "Remote profile resolved"
else
  fail "Remote profile did not resolve, so it cannot be mentioned"
  echo "   Response: $(echo "$REMOTE_SEARCH" | head -c 300)"
fi

info "Mentioning @admin@$MASTO_DOMAIN in a note..."
mention_notified() {
  curl "${CURL_OPTS[@]}" "$MASTO/api/v1/notifications?types[]=mention&limit=80" \
    -H "Authorization: Bearer $TOKEN_MASTO" | grep -q "mention-$RUN"
}
MENTION_ID=$(create_note "mention-$RUN @admin@$MASTO_DOMAIN")
if [ -n "$MENTION_ID" ] && wait_until mention_notified; then
  pass "Mastodon notified the mentioned account"
else
  fail "Mastodon did not notify the mentioned account (id: ${MENTION_ID:-none})"
  echo "   Mastodon has: $(masto_status text "$MENTION_ID")"
fi

echo ""

# ── Summary ──────────────────────────────────────────────────────────────────
echo "═══════════════════════════════════════════════════════════════"
if [ "$FAILURES" -eq 0 ]; then
  echo -e " ${GREEN}All tests passed!${NC}"
else
  echo -e " ${RED}$FAILURES test(s) failed.${NC}"
fi
echo "═══════════════════════════════════════════════════════════════"
echo ""

# ── Diagnostic info ──────────────────────────────────────────────────────────
echo "Quick inspection URLs:"
echo "  Alpha actor:      $ALPHA/ap/users/alice"
echo "  Beta actor:       $BETA/ap/users/bob"
echo "  Mastodon actor:   $MASTO/users/admin"
echo "  Mastodon admin:   $MASTO/web/login (log in as admin / password123)"
echo "  Mailpit:          http://localhost:8025"
echo ""

exit $FAILURES
