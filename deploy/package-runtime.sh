#!/usr/bin/env bash
# Reuse the tested image, including its native modules and matching Node ABI.
set -euo pipefail
image="${1:?runtime image required}"
archive="${2:?output archive required}"
sha256sum --strict --check deploy/runtime-release.sha256
test ! -e backend/package-lock.json
mkdir -p "$(dirname "$archive")"
docker run --rm --network none --user root --entrypoint sh "$image" -ec '
    export MEM0_TELEMETRY=false
    npm ls --omit=dev --depth=0 >&2
    node -e "
        require(\"pg-native\"); require(\"sharp\"); require(\"mem0ai/oss\");
        const db = new (require(\"better-sqlite3\"))(\":memory:\");
        db.prepare(\"select 1\").get(); db.close();
    " >&2
    runtime=node_modules/.tsukuyomi-runtime
    mkdir -p "$runtime/bin" "$runtime/lib/node_modules"
    cp /usr/local/bin/node "$runtime/bin/"
    cp -a /usr/local/lib/node_modules/npm "$runtime/lib/node_modules/"
    ln -s ../lib/node_modules/npm/bin/npm-cli.js "$runtime/bin/npm"
    tar -czf - package.json package-lock.json node_modules
' > "$archive"
# Rehearse the server-side extraction and ABI checks in CI before any transfer.
python3 -B - "$archive" <<'PY'
import runpy, sys, tempfile
from pathlib import Path
release = runpy.run_path("deploy/safe-release.py")
archive = Path(sys.argv[1])
with tempfile.TemporaryDirectory() as folder:
    stage = Path(folder)
    release['extract_runtime'](archive, release['sha'](archive), stage)
    release['validate_runtime'](Path.cwd(), 'HEAD', stage)
PY
