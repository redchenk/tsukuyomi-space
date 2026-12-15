#!/usr/bin/env bash
# Run only in the Debian build stage. The archive and the final image use
# exactly the same relocatable pg-native binding, without a global loader path.
set -euo pipefail
binding=node_modules/libpq/build/Release/addon.node
libs="$(dirname "$binding")/pg-libs"
client="$(pg_config --libdir)/libpq.so.5"
test -f "$binding"
mkdir -m 755 "$libs"
install -m 644 "$client" "$libs/libpq.so.5"
dependencies="$(LC_ALL=C ldd "$client")"
if grep -Fq 'not found' <<<"$dependencies"; then
    echo 'Incomplete PostgreSQL client dependencies in build image' >&2
    exit 1
fi
# The host provides glibc, its loader and the compiler runtime, as for Node.
# Copy the client dependency tree only, following the distribution's symlinks.
while read -r name file; do
    case "$name" in
        libc.so.*|libm.so.*|libpthread.so.*|libdl.so.*|libresolv.so.*|librt.so.*|libanl.so.*|libgcc_s.so.*|libstdc++.so.*) continue ;;
    esac
    [[ "$name" == *.so.* && "$name" != */* && "$file" == /* && -f "$file" ]]
    install -m 644 "$file" "$libs/$name"
done < <(awk '$2 == "=>" && $3 ~ /^\// {print $1, $3}' <<<"$dependencies")
# DT_RPATH is inherited by dependencies of libpq. Scope it to this addon.
patchelf --force-rpath --set-rpath '$ORIGIN/pg-libs' "$binding"
node -e "require('pg-native')"
