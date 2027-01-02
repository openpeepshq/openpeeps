#!/bin/sh
#
# Publish-set selection for the npmjs.com staged-publishing half of the
# publish-packages job in .forgejo/workflows/build.yaml ("Detect packages
# to publish"). Extracted from the workflow so the classification logic and
# the `npm stage list --json` payload guard also have a local runner:
# scripts/publish-package-set.test.mjs pins the three branches and the
# guard with a stubbed npm, which CI cannot do against the real registry
# on pushes to main.
#
# Classification per publishable package:
#   - local version == npm registry version -> already published, skip;
#   - pkg@version in `npm stage list`       -> staged, skip (staging the
#     same version twice fails, and `npm view` does not show versions
#     awaiting approval);
#   - otherwise                             -> publish.
#
# Stdout is exactly one line, `bumped=<space-separated shorts>`, which the
# workflow step appends to $FORGEJO_OUTPUT; all logs go to stderr.
#
# POSIX sh (the job runs in node:24-alpine); node is needed for the
# payload guard and the package.json version reads.

set -eu

if [ -z "${NPM_TOKEN:-}" ]; then
  echo "NPM_TOKEN secret is required to stage @openpeepshq on npmjs.com" >&2
  exit 1
fi

npm_bin="${NPM_BIN:-npm}"
packages="${PACKAGES:-}"
if [ -z "$packages" ]; then
  packages="\
common:platform/common:@openpeepshq/common \
client:platform/client:@openpeepshq/client \
react:platform/react:@openpeepshq/react \
rn-components:platform/rn-components:@openpeepshq/rn-components \
core:platform/core:@openpeepshq/core \
worker:platform/worker:@openpeepshq/worker \
cli:platform/cli:@openpeepshq/cli \
i18n:platform/i18n:@openpeepshq/i18n \
fetch-client:libraries/fetch-client:@openpeepshq/fetch-client \
greenscreen:libraries/greenscreen:@openpeepshq/greenscreen \
react-ui:libraries/react-ui:@openpeepshq/react-ui \
geocoder:libraries/geocoder:@openpeepshq/geocoder"
fi

# Staged versions: `npm view` does not show versions awaiting approval, and
# staging the same version twice fails, so read the staged versions too.
# The token rides on npm_config_//registry.npmjs.org/:_authToken so it never
# lands in .npmrc.
staged_json=$(env "npm_config_//registry.npmjs.org/:_authToken=${NPM_TOKEN}" \
  "$npm_bin" stage list --json) || {
  echo "npm stage list --json failed (registry unreachable or token rejected)" >&2
  exit 1
}

# Guard the payload before deriving the skip set from it: a non-array
# payload dies inside JSON.parse with a bare SyntaxError, and an array of
# non-objects would silently produce `undefined@undefined` lines, so a
# corrupt or changed API response would skip packages from staging with no
# visible signal. Print the payload and fail the step instead.
staged=$(printf '%s' "$staged_json" | node -e '
const raw = require("fs").readFileSync(0, "utf8");
let parsed;
try {
  parsed = JSON.parse(raw);
} catch {
  process.stderr.write("npm stage list --json returned invalid JSON:\n" + raw + "\n");
  process.exit(1);
}
if (!Array.isArray(parsed)) {
  process.stderr.write("npm stage list --json returned a non-array payload:\n" + raw + "\n");
  process.exit(1);
}
for (const entry of parsed) {
  if (
    typeof entry !== "object" ||
    entry === null ||
    typeof entry.packageName !== "string" ||
    typeof entry.version !== "string"
  ) {
    process.stderr.write(
      "npm stage list --json returned an entry without packageName/version strings:\n" +
        JSON.stringify(entry) +
        "\n(full payload follows)\n" + raw + "\n",
    );
    process.exit(1);
  }
}
process.stdout.write(parsed.map((s) => s.packageName + "@" + s.version).join("\n"));
') || {
  echo "failing the step: unusable npm stage list payload (see above)" >&2
  exit 1
}

bumped=""
for pair in $packages; do
  short=$(printf '%s' "$pair" | cut -d: -f1)
  dir=$(printf '%s' "$pair" | cut -d: -f2)
  pkg=$(printf '%s' "$pair" | cut -d: -f3)
  local_ver=$(node -p "require('./${dir}/package.json').version")
  registry_ver=$("$npm_bin" view "$pkg" version 2>/dev/null || echo "not-published")
  if [ "$local_ver" = "$registry_ver" ]; then
    echo "  $short: ${local_ver} (already published) -> skip" >&2
  elif printf '%s\n' "$staged" | grep -qxF "${pkg}@${local_ver}"; then
    echo "  $short: ${local_ver} (staged, awaiting approval) -> skip" >&2
  else
    bumped="$bumped $short"
    echo "  $short: ${local_ver} (local) != ${registry_ver} (npm) -> publish" >&2
  fi
done

echo "Packages to publish: ${bumped:-none}" >&2
echo "bumped=${bumped}"
