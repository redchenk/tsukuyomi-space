#!/usr/bin/env python3
"""Prepare, publish, verify and roll back code-only releases on either host.

Run this copy from the uploaded staging directory, not the checkout being updated.
Only Python's standard library is required, including on the overseas frontend host.
"""
import argparse
import fcntl
import gzip
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
import zlib


PROTECTED = ('assets', 'lib', 'models', 'models-v3', 'models-v4', 'live2d-core.js',
             'dist/live2d-studio', 'game-assets', 'game-runtime')
FRONTEND_PROTECTED = ('assets/music', 'assets/video', 'assets/audio', 'assets/uploads',
                      'lib', 'models', 'models-v3', 'models-v4', 'live2d-core.js',
                      'live2d-studio', 'game-assets', 'game-runtime')
CODE_DIRS = ('backend', 'shared', 'src', 'scripts', 'tests', 'deploy', 'docs', '.github', 'live2d-studio')
SOURCE_STYLE_DIR = 'assets/css/vue'
BRAND_FILES = ('favicon.ico', 'site.webmanifest', 'assets/icons/icon-32.png',
               'assets/icons/icon-180.png', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png')
# Only these two byte-exact, retired Room illustrations may be removed by the
# explicit flag. Never accept arbitrary media paths or operator-modified files.
RETIRED_ROOM_ARTWORK = {
    'assets/images/room-bg.png': '60ec45e2a4c5298d97ab8dbba3e8f1c6986aee06feaaeda6a28817539a90fb37',
    'assets/images/room-night-apartment-38e66dfa.webp': 'c49fddc6a4fc59760fc8bdf36632f858b20ecbacdd2098f4be80072966721922',
}
CODE_FILES = ('.node-version', 'package.json', 'package-lock.json', 'Dockerfile', '.dockerignore', '.gitignore',
              '.gitattributes', '.env.example', '.env.docker.example', '.env.overseas',
              # Versioned staging definitions only; real .env and local overrides
              # remain unmanaged. A code-only release never starts this stack.
              '.env.drift-test.example', 'docker-compose.drift-test.yml',
              'docker-compose.yml', 'docker-compose.resources.example.yml',
              'vite.config.js', 'vite.frontend.config.js', 'playwright.config.js',
              'README.md', 'README_EN.md', 'LICENSE', 'design.md', 'design-qa.md')
ASSET_NAME = re.compile(r'^[^/\\]+-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9.]+$')
FRONTEND_ENTRIES = ('index.html', 'compat/index.html', 'llms.txt')
DEPENDENCY_FIELDS = ('dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies',
                     'peerDependenciesMeta', 'overrides', 'workspaces', 'config', 'os', 'cpu', 'libc', 'packageManager')
INSTALL_SCRIPTS = ('preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare')


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(args, cwd=None):
    return subprocess.check_output(args, cwd=cwd)


def git(root, *args):
    # Production only imports a CI bundle. Never start a repository-wide GC or
    # use one pack/index worker per CPU on the small production host.
    return run(['git', '-c', 'core.hooksPath=/dev/null', '-c', 'gc.auto=0',
                '-c', 'maintenance.auto=false', '-c', 'pack.threads=1',
                '-c', 'index.threads=1', '-c', 'pack.windowMemory=32m',
                '-c', 'core.deltaBaseCacheLimit=32m', *args], cwd=root)


def beneath(name, roots):
    return any(name == root or name.startswith(root + '/') for root in roots)


def code_path(name):
    # These tracked stylesheet sources are compiled into the local frontend
    # artifact. Music, uploads, models and other assets remain protected.
    return (beneath(name, (SOURCE_STYLE_DIR,)) and name.endswith('.css')) or (
        not beneath(name, PROTECTED) and (name in CODE_FILES or beneath(name, CODE_DIRS)))


def changed_paths(root, before, after):
    return [os.fsdecode(p) for p in git(root, 'diff', '--no-renames', '--name-only', '-z', before, after).split(b'\0') if p]


def dependency_install_needed(root, before, after, paths):
    if 'package-lock.json' in paths:
        return True
    if 'package.json' not in paths:
        return False
    old = json.loads(git(root, 'show', before + ':package.json'))
    new = json.loads(git(root, 'show', after + ':package.json'))
    return (any(old.get(key) != new.get(key) for key in DEPENDENCY_FIELDS)
            or any(old.get('scripts', {}).get(key) != new.get('scripts', {}).get(key) for key in INSTALL_SCRIPTS))


# The SQL is applied and restore-tested separately by the database owner.
# A normal release may only adopt the exact reviewed, additive migration
# files. The application process and the deploy tool never run DDL.
DISCUSSION_RELEASE = {
    'backend/db/migrations/init.js': '5d12bb986cf775de71689e7fbd5da3b36de69c5a2044c98b0372dfe23e5eef7d',
    'backend/db/migrations/062_gallery_discussion.js': 'f4021f57b1e39dc2b262934210b4ef5ce2218ed62f015dfb96785f3f96fc7ff7',
    'backend/db/postgres/062_gallery_discussion.sql': 'f1c1bb5db1f962e424a1822c25cd91f630ed84d64e3da70ae546597d6624dc15',
    'backend/db/postgres/identity-columns.json': 'f8a6d123fd37ad60ac77159329f17df3f7c844f13aa2885a73856c22ab38c934',
}


FACTOR_RELEASE = {
    'backend/db/migrations/init.js': '26c25684a795878ed70d13697da430536084f437fad0319075a73cac662ce899',
    'backend/db/migrations/063_user_two_factor.js': '2c319b708aabe40ba79d895c09e9dc897243e8d00e8f59781775df75e89ba56e',
    'backend/db/postgres/063_user_two_factor.sql': 'bcdfb6ce9082dae7ff66e6ea3e5a300639bec729e270f53e1a70fcfd9d7d4119',
}


PASSKEY_RELEASE = {
    'backend/db/migrations/init.js': 'cd78841a0b8a141c5ad07ee2e964b1a0eed37a1994d57ea606792f1b57fbfd38',
    'backend/db/migrations/065_user_passkeys.js': '487f0e60f8bc00282b5141c27809026d5e4e7bd78e67c2f5a71e1e95e611306a',
    'backend/db/postgres/065_user_passkeys.sql': '87c4cea425a0901e8898a3603483e21377b51b54dd90fa37161add177a3e5028',
}


def adopts_passkeys(paths):
    return 'backend/db/migrations/065_user_passkeys.js' in paths


AFDIAN_RELEASE = {
    'backend/db/migrations/init.js': '8dcd76c959e2a19cd818ae8845b927dafb3470a90d4e031b083a8388ff354b07',
    'backend/db/migrations/064_afdian_orders.js': '42c7004697380ebd74ddc26a9b76a8d0d901a0ff53ed653549e463bcf7db867a',
    'backend/db/postgres/064_afdian_orders.sql': 'be853fda7716c9ff33355dd98148aab1368d4edb5fb8a176bb801b7bf51c0049',
}


def adopts_afdian(paths):
    return 'backend/db/migrations/064_afdian_orders.js' in paths


def adopts_factors(paths):
    return 'backend/db/migrations/063_user_two_factor.js' in paths


def adopts_discussion(paths):
    return 'backend/db/migrations/062_gallery_discussion.js' in paths


def check_schema_files(root, target, paths):
    changed = {p for p in paths if beneath(p, ('backend/db/migrations', 'backend/db/postgres'))}
    # The original schema.sql remains independently pinned by RUNTIME_INPUTS.
    # This gate concerns JS migrations and versioned, incremental PostgreSQL scripts.
    if not any(name.startswith('backend/db/migrations/') or
               re.match(r'backend/db/postgres/[0-9]+_.*\.sql$', name) for name in changed):
        return
    reviewed = PASSKEY_RELEASE if adopts_passkeys(changed) else AFDIAN_RELEASE if adopts_afdian(changed) else FACTOR_RELEASE if adopts_factors(changed) else DISCUSSION_RELEASE
    require(changed == reviewed.keys(),
            'Database migration changes require a separate migration release: ' + ', '.join(sorted(changed)))
    for path, digest in reviewed.items():
        require(git(root, 'ls-tree', target, '--', path)
                and hashlib.sha256(git(root, 'show', target + ':' + path)).hexdigest() == digest,
                'Unexpected file in the reviewed migration release: ' + path)


def check_git(root, before, after, environment_release=False, brand_release=False, retire_room_artwork=False,
              runtime_release=False, reconcile=False):
    git(root, 'merge-base', '--is-ancestor', before, after)
    paths = changed_paths(root, before, after)
    retired = set(paths) & RETIRED_ROOM_ARTWORK.keys() if retire_room_artwork else set()
    for name in retired:
        require(not git(root, 'ls-tree', after, '--', name), 'Retired artwork can only be deleted: ' + name)
        require(hashlib.sha256(git(root, 'show', before + ':' + name)).hexdigest() == RETIRED_ROOM_ARTWORK[name],
                'Retired artwork does not match the approved original: ' + name)
    if reconcile:
        require(environment_release and runtime_release and not brand_release, 'Alignment requires a verified runtime')
        check_alignment(root, before, after)
    forbidden = [p for p in paths if not code_path(p) and not (brand_release and p in BRAND_FILES)
                 and p not in retired and not (reconcile and p == LEGACY_STYLE)]
    require(not forbidden, 'Code-only release would change protected/unmanaged paths: ' + ', '.join(forbidden))
    for name in paths:
        current = Path(root)
        for part in Path(name).parts:
            current /= part
            require(not current.is_symlink(), 'Code path crosses an existing symlink: ' + name)
    if not reconcile:
        check_schema_files(root, after, paths)
    if runtime_release:
        require(environment_release, 'A runtime requires an explicit environment release')
        check_runtime_plan(Path(root), after)
    else:
        require(not any(p in ('.node-version', 'backend/package.json', 'backend/package-lock.json') for p in paths)
                and (environment_release or not dependency_install_needed(root, before, after, paths)),
                'Dependency changes require a separate environment release with a dependency rollback plan')
    if 'package.json' in paths and not runtime_release:
        old_package = json.loads(git(root, 'show', before + ':package.json'))
        new_package = json.loads(git(root, 'show', after + ':package.json'))
        require(old_package.get('engines') == new_package.get('engines'),
                'Dependency/runtime changes require a separate environment release: engines')
    for entry in git(root, 'ls-tree', '-r', '-z', after).split(b'\0'):
        if not entry:
            continue
        metadata, name = entry.split(b'\t', 1)
        if os.fsdecode(name) in paths:
            require(metadata.split()[0] in (b'100644', b'100755'), 'Code release cannot install symlinks or submodules: ' + os.fsdecode(name))
    if brand_release:
        for name in set(paths) & set(BRAND_FILES):
            require(bool(git(root, 'ls-tree', after, '--', name)), 'Brand release cannot delete icons: ' + name)
    return paths


# The domestic PostgreSQL cutover predates the server's next Git update.
# Its active files may be newer than HEAD. The prior published main tree is
# the upper bound for adoption, never the new PR or an arbitrary Git object.
PG_BASE = '53d73f5ba6e8e97bc34c06261d47e2bfdfa9904a'
LEGACY_STYLE = 'assets/css/vue-app.css'
LEGACY_STYLE_BLOB = '1531528c9a14138ab5eb7385fcb82d5a00112f47'


def check_alignment(root, before, target):
    git(root, 'merge-base', '--is-ancestor', before, PG_BASE)
    git(root, 'merge-base', '--is-ancestor', PG_BASE, target)
    require(git(root, 'rev-parse', before + ':' + LEGACY_STYLE).decode().strip() == LEGACY_STYLE_BLOB
            and not git(root, 'ls-tree', target, '--', LEGACY_STYLE),
            'Unexpected historical stylesheet revision')
    require(not git(root, 'diff', '--name-only', PG_BASE, target, '--',
                    'backend/db/migrations', 'backend/db/postgres/schema.sql'),
            'Database migration changes require a separate migration release')


DISCUSSION_PREFLIGHT = """
        const installed = db.querySync(`
            SELECT version, name FROM schema_migrations ORDER BY version DESC LIMIT 1`);
        if (installed[0]?.version !== '062' || installed[0]?.name !== 'gallery_discussion') process.exitCode = 44;
        const tables = {
            gallery_comments: 'id, asset_id, user_id, reply_to_id, content, status, request_id, created_at',
            gallery_comment_likes: 'comment_id, user_id',
            gallery_bookmarks: 'user_id, asset_id, created_at',
            plaza_cards: 'message_id, category, has_title, asset_id',
            plaza_bookmarks: 'user_id, message_id, created_at',
            drift_bookmarks: 'user_id, bottle_id, created_at'
        };
        for (const [name, columns] of Object.entries(tables)) {
            db.querySync(`SELECT ${columns} FROM public.${name} LIMIT 0`);
            const grants = db.querySync(`
                SELECT CASE WHEN has_table_privilege($1::text, 'INSERT')
                    AND ($1::text = 'public.plaza_cards' OR has_table_privilege($1::text, 'DELETE'))
                    THEN 'ok' ELSE 'missing' END AS status`, ['public.' + name]);
            if (grants[0]?.status !== 'ok') process.exitCode = 45;
        }
        const access = db.querySync(`
            SELECT CASE WHEN has_column_privilege('public.gallery_comments', 'status', 'UPDATE')
                AND has_sequence_privilege(pg_get_serial_sequence('public.gallery_comments','id'), 'USAGE')
                AND NOT has_schema_privilege('public','CREATE')
                THEN 'ok' ELSE 'missing' END AS status`);
        if (access[0]?.status !== 'ok') process.exitCode = 45;
    """


FACTOR_PREFLIGHT = """
        const applied = db.querySync('SELECT version, name FROM schema_migrations ORDER BY version DESC LIMIT 2');
        if (applied[0]?.version !== '063' || applied[0]?.name !== 'user_two_factor' ||
            applied[1]?.version !== '062' || applied[1]?.name !== 'gallery_discussion') process.exitCode = 46;
        db.querySync('SELECT user_id, version, secret, recovery, last_step FROM public.user_two_factor LIMIT 0');
        const access = db.querySync(`
            SELECT CASE WHEN has_table_privilege('public.user_two_factor','INSERT')
                AND has_table_privilege('public.user_two_factor','UPDATE')
                AND NOT has_schema_privilege('public','CREATE')
                THEN 'ok' ELSE 'missing' END AS status`);
        if (access[0]?.status !== 'ok') process.exitCode = 47;
    """


AFDIAN_PREFLIGHT = """
        const applied = db.querySync('SELECT version, name FROM schema_migrations ORDER BY version DESC LIMIT 2');
        if (applied[0]?.version !== '064' || applied[0]?.name !== 'afdian_orders' ||
            applied[1]?.version !== '063' || applied[1]?.name !== 'user_two_factor') process.exitCode = 48;
        db.querySync(`SELECT order_id, creator_id, buyer_hash, plan_id, sku_id, title, amount_cents,
            credit_cents, verified_at, user_id, credited_at FROM public.afdian_orders LIMIT 0`);
        const access = db.querySync(`
            SELECT CASE WHEN has_table_privilege('public.afdian_orders','INSERT')
                AND has_column_privilege('public.afdian_orders','user_id','UPDATE')
                AND has_column_privilege('public.afdian_orders','credited_at','UPDATE')
                AND NOT has_column_privilege('public.afdian_orders','credit_cents','UPDATE')
                AND NOT has_table_privilege('public.afdian_orders','DELETE')
                AND NOT has_schema_privilege('public','CREATE')
                AND EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.idx_afdian_account'::regclass
                    AND indrelid='public.user_oauth_accounts'::regclass AND indisunique AND indisvalid)
                THEN 'ok' ELSE 'missing' END AS status`);
        if (access[0]?.status !== 'ok') process.exitCode = 49;
    """


PASSKEY_PREFLIGHT = """
        const applied = db.querySync('SELECT version, name FROM schema_migrations ORDER BY version DESC LIMIT 2');
        if (applied[0]?.version !== '065' || applied[0]?.name !== 'user_passkeys' ||
            applied[1]?.version !== '064' || applied[1]?.name !== 'afdian_orders') process.exitCode = 50;
        db.querySync('SELECT credential_id, user_id, rp_id, public_key, sign_count, created_ms, used_ms FROM public.user_passkeys LIMIT 0');
        if (!db.querySync(`
            SELECT 1 WHERE has_table_privilege('public.user_passkeys','INSERT')
                AND has_table_privilege('public.user_passkeys','DELETE')
                AND has_column_privilege('public.user_passkeys','sign_count','UPDATE')
                AND has_column_privilege('public.user_passkeys','used_ms','UPDATE')
                AND NOT has_column_privilege('public.user_passkeys','public_key','UPDATE')
                AND NOT has_column_privilege('public.user_passkeys','user_id','UPDATE')
                AND NOT has_table_privilege('public.user_passkeys','TRUNCATE')`).length) process.exitCode = 51;
"""


def verify_postgres(root, discussion=False, factors=False, afdian=False, passkeys=False):
    """Read the schema and permissions as the app account. No SQL migrations."""
    # Keep the database URL inside the host environment and out of command
    # arguments, serialized release state and Actions output.
    script = """
        set -a
        . /etc/tsukuyomi-space/tsukuyomi-space.env
        set +a
        test -n "${DATABASE_URL:-}" || exit 41
        test -n "${SITE_PG_BACKUP_COMMAND:-}" && command -v "$SITE_PG_BACKUP_COMMAND" >/dev/null || exit 42
        exec runuser -u tsukuyomi -g www-data --preserve-environment -- "$1" -e "$2"
    """
    query = """
        const db = new (require('pg-native'))();
        db.connectSync(process.env.DATABASE_URL);
        db.querySync('BEGIN READ ONLY');
        const result = db.querySync('SELECT version FROM site_pg_baseline');
    """ + (PASSKEY_PREFLIGHT if passkeys else AFDIAN_PREFLIGHT if afdian else FACTOR_PREFLIGHT if factors else DISCUSSION_PREFLIGHT if discussion else '') + """
        db.querySync('ROLLBACK');
        db.end();
        if (result.length !== 1 || result[0].version !== '061-pg-1') process.exitCode = 43;
    """
    result = subprocess.run(['bash', '-ec', script, 'baseline', active_interpreter(root), query],
                            cwd=Path(root) / 'backend', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            timeout=25)
    reason = {41: 'PostgreSQL is not configured', 42: 'Native backup command unavailable',
              43: 'PostgreSQL baseline does not match 061-pg-1',
              44: 'Separate 062 gallery_discussion database release not found',
              45: 'PostgreSQL gallery permissions do not match the application role',
              46: 'Separate 063 user_two_factor database release not found',
              47: 'PostgreSQL two-factor permissions do not match the application role',
              48: 'Separate 064 afdian_orders database release not found',
              49: 'PostgreSQL Afdian permissions or binding index do not match',
              50: 'Separate 065 user_passkeys database release not found',
              51: 'Passkey permissions do not match the application role'}
    require(result.returncode == 0, reason.get(result.returncode, 'Read-only PostgreSQL preflight failed'))
    print('PostgreSQL 061-pg-1' + (' and 065' if passkeys else ' and 064' if afdian else ' and 063' if factors else ' and 062' if discussion else '') + ' confirmed in a read-only transaction')


def published_versions(root, before, paths):
    # Every changed file is checked against its own path in main history.
    # Unknown edits and untracked collisions are never overwritten.
    known = {name: set() for name in paths}
    for entry in git(root, 'ls-tree', '-r', '-z', before).split(b'\0'):
        if entry:
            meta, name = entry.split(b'\t', 1)
            if os.fsdecode(name) in known:
                known[os.fsdecode(name)].add(meta.split()[2].decode())
    for values in known.values():
        if not values:
            values.add(None)
    records = git(root, 'log', '--format=', '--raw', '--no-abbrev', '--no-renames', '-m', '-z',
                  before + '..' + PG_BASE).split(b'\0')
    for meta, name in zip(records[::2], records[1::2]):
        name = os.fsdecode(name)
        if name in known:
            mode, blob = meta.split()[1], meta.split()[3]
            if mode in (b'100644', b'100755', b'000000'):
                known[name].add(None if mode == b'000000' else blob.decode())
    return known


# This build input was copied separately to the pre-cutover host. It is
# neither loaded by the API nor built on the host. Keep the private copy in
# place only while the reviewed upstream file remains exactly unchanged.
ROOM_SOURCE = 'shared/room-chat-runtime.cjs'
ROOM_BLOB = '7ec032afec10dfa831a3a0be2bf63c9f245ce461'


def retained_room_source(root, before, target, paths, reconcile):
    source = Path(root) / ROOM_SOURCE
    if not source.exists() or source.is_symlink() or source.parent.is_symlink() or not source.is_file():
        return {}
    if ROOM_SOURCE in paths:
        if not reconcile or git(root, 'ls-tree', before, '--', ROOM_SOURCE):
            return {}
    elif not git(root, 'ls-tree', before, '--', ROOM_SOURCE):
        return {}
    entry = git(root, 'ls-tree', target, '--', ROOM_SOURCE).split(b'\t')[0].split()
    if entry != [b'100644', b'blob', ROOM_BLOB.encode()] or git_blob(source) == ROOM_BLOB:
        return {}
    return {ROOM_SOURCE: sha(source)}


def verify_retained(state):
    for name, expected in state.get('retained', {}).items():
        source = Path(state['root']) / name
        require(name == ROOM_SOURCE and not source.parent.is_symlink() and not source.is_symlink()
                and source.is_file() and sha(source) == expected, 'Retained Room source changed')


def alignment_snapshot(root, before, paths, retained=()):
    names = [name for name in paths if name != LEGACY_STYLE and name not in RETIRED_ROOM_ARTWORK
             and name not in retained]
    require(all(code_path(name) for name in names), 'Cannot reconcile protected files')
    known = published_versions(root, before, names)
    result, conflicts = {}, []
    for name in names:
        path = Path(root) / name
        require(not path.is_symlink() and (not path.exists() or path.is_file()),
                'Unexpected server file type: ' + name)
        digest = None
        if path.exists():
            digest = git_blob(path)
        if digest not in known[name]:
            conflicts.append(name)
        result[name] = digest
    require(not conflicts, 'Unrecognized production edits need review (' + str(len(conflicts)) +
            '): ' + ', '.join(conflicts[:25]))
    print('Verified published code against server HEAD', before[:12], 'paths:', len(names))
    return result


def git_blob(path):
    digest = hashlib.sha1(('blob %d\0' % path.stat().st_size).encode())
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def backup_alignment(state):
    root, backup = Path(state['root']), Path(state['state_dir']) / 'source.before'
    for name, digest in state['alignment'].items():
        if digest:
            copy_atomic(root / name, backup / name)
            require(git_blob(backup / name) == digest, 'Server file changed during backup: ' + name)


def apply_alignment(state):
    root, target = Path(state['root']), state['target']
    # Keep the old stylesheet intact, including metadata and directory times.
    # Only its obsolete Git index entry is retired.
    # Hash-checked artwork has its own backup and restore operations.
    index_only = [name for name in state['paths'] if name not in state['alignment']]
    verify_retained(state)
    require(set(index_only) <= {LEGACY_STYLE, *RETIRED_ROOM_ARTWORK, *state.get('retained', {})},
            'Unexpected index-only path')
    git(root, 'restore', '--source=' + target, '--staged', '--', *index_only)
    git(root, 'restore', '--source=' + target, '--staged', '--worktree', '--', *state['alignment'])
    require(git(root, 'write-tree').strip() == git(root, 'rev-parse', target + '^{tree}').strip(),
            'Reconciled Git index differs from the tested tree')
    git(root, 'update-ref', 'HEAD', target, state['before'])


def restore_alignment(state):
    root, backup = Path(state['root']), Path(state['state_dir']) / 'source.before'
    for name, digest in state['alignment'].items():
        if digest:
            require(git_blob(backup / name) == digest, 'Code backup changed: ' + name)
    for name, digest in state['alignment'].items():
        if digest:
            copy_atomic(backup / name, root / name)
        else:
            (root / name).unlink(missing_ok=True)


RUNTIME_INPUTS = ('.node-version', 'package.json', 'package-lock.json', 'backend/package.json',
                  'backend/db/postgres/schema.sql', 'Dockerfile', 'deploy/bundle-libpq.sh', 'deploy/package-runtime.sh')
RUNTIME_BIN = Path('node_modules/.tsukuyomi-runtime/bin')


def check_runtime_plan(root, target):
    """Only the reviewed package set can opt into a full runtime replacement."""
    expected = ''.join(hashlib.sha256(git(root, 'show', target + ':' + name)).hexdigest()
                       + '  ' + name + '\n' for name in RUNTIME_INPUTS)
    require(git(root, 'show', target + ':deploy/runtime-release.sha256') == expected.encode(),
            'Runtime plan does not match the requested release')
    backend = json.loads(git(root, 'show', target + ':backend/package.json'))
    require(backend.get('private') is True and not set(backend).intersection(DEPENDENCY_FIELDS)
            and not set(backend.get('scripts', {})).intersection(INSTALL_SCRIPTS)
            and not git(root, 'ls-tree', target, '--', 'backend/package-lock.json'),
            'The backend must be a commands-only package using the root lock')
    require(not (root / 'backend/node_modules').is_symlink(),
            'Cannot replace symlinked backend dependencies')


def extract_runtime(archive, digest, stage):
    # Check the hash from the build job against the same file descriptor used
    # for extraction. Reject devices, traversal and links outside the stage.
    require(archive.is_file() and not archive.is_symlink(), 'Missing or symlinked runtime archive')
    require(hasattr(tarfile, 'data_filter'), 'Python tarfile data filter required')
    with archive.open('rb') as stream:
        checksum = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            checksum.update(chunk)
        require(checksum.hexdigest() == digest, 'Runtime archive digest mismatch')
        stream.seek(0)
        with tarfile.open(fileobj=stream, mode='r:gz') as package:
            for entry in package:
                path = Path(entry.name)
                require(not path.is_absolute() and '..' not in path.parts and
                        (entry.name in ('package.json', 'package-lock.json') or
                         path.parts[:1] == ('node_modules',)), 'Unexpected runtime entry: ' + entry.name)
                package.extract(entry, stage, filter='data')


def validate_runtime(root, target, stage):
    for name in ('package.json', 'package-lock.json'):
        require((stage / name).read_bytes() == git(root, 'show', target + ':' + name),
                'Runtime package does not match release: ' + name)
    binary = stage / RUNTIME_BIN / 'node'
    version = git(root, 'show', target + ':.node-version').strip()
    require(run([str(binary), '-v'], cwd=stage).strip() == b'v' + version,
            'Runtime Node version does not match release')
    env = dict(os.environ, PATH=str(binary.parent) + os.pathsep + os.environ['PATH'],
               MEM0_TELEMETRY='false', DOTENV_CONFIG_QUIET='true')
    subprocess.check_call([str(binary.parent / 'npm'), 'ls', '--omit=dev', '--depth=0'],
                          cwd=stage, env=env, stdout=subprocess.DEVNULL)
    subprocess.check_call([str(binary), '-e', """
        require('pg-native');
        const path = require('node:path');
        const loaded = process.report.getReport().sharedObjects;
        const client = path.resolve('node_modules/libpq/build/Release/pg-libs/libpq.so.5');
        if (!loaded.some(file => path.resolve(file) === client)) {
            throw new Error('Runtime must use its bundled PostgreSQL client');
        }
        require('sharp'); require('mem0ai/oss');
        const db = new (require('better-sqlite3'))(':memory:');
        db.prepare('select 1').get(); db.close();
    """], cwd=stage, env=env)


def active_interpreter(root):
    pid = run(['pm2', 'pid', 'tsukuyomi-api'], cwd=root).decode().strip()
    require(pid.isdigit() and int(pid) > 1, 'Expected one running API process')
    binary = Path('/proc', pid, 'exe').resolve(strict=True)
    require(binary.is_file() and os.access(binary, os.X_OK), 'Cannot determine previous Node interpreter')
    return str(binary)


def stage_dependencies(root):
    dependency_root = root / '.release-dependencies'
    require(not dependency_root.is_symlink(), 'Dependency staging cannot be a symlink')
    dependency_root.mkdir(exist_ok=True, mode=0o700)
    os.chmod(dependency_root, 0o700)
    require((root / 'node_modules').is_dir() and not (root / 'node_modules').is_symlink(),
            'Environment release requires a regular existing node_modules tree')
    return Path(tempfile.mkdtemp(prefix='environment-', dir=dependency_root))


def prepare_runtime(state, archive, digest):
    root = Path(state['root'])
    prior = active_interpreter(root)
    stage = stage_dependencies(root)
    try:
        extract_runtime(archive, digest, stage)
        validate_runtime(root, state['target'], stage)
        state['dependencies'] = dict(stage=str(stage), previous=str(stage / 'previous-node_modules'),
                                     lock_hash=sha(stage / 'package-lock.json'), prior_node=prior)
        nested = root / 'backend/node_modules'
        if nested.exists():
            require(nested.is_dir() and not nested.is_symlink(), 'Unexpected nested dependencies')
            state['dependencies']['nested'] = str(stage / 'previous-backend-node_modules')
    except Exception:
        shutil.rmtree(stage)
        raise


def prepare_dependencies(state):
    """Install a locked dependency tree without touching the running application.

    The active tree is moved to the release backup only during activation; a
    rollback moves it back verbatim. No npm command runs in the live checkout.
    """
    root = Path(state['root'])
    stage = stage_dependencies(root)
    for name in ('package.json', 'package-lock.json'):
        (stage / name).write_bytes(git(root, 'show', state['target'] + ':' + name))
    subprocess.check_call(['npm', 'ci', '--omit=dev', '--no-audit', '--no-fund'], cwd=stage,
                          env=dict(os.environ, npm_config_jobs='1'))
    subprocess.check_call(['npm', 'ls', '--omit=dev', '--depth=0'], cwd=stage)
    subprocess.check_call(['node', '-e', "const D=require('better-sqlite3');const d=new D(':memory:');d.prepare('select 1').get();d.close();if(require('./package.json').dependencies?.mem0ai)require('mem0ai/oss');"], cwd=stage,
                          env=dict(os.environ, MEM0_TELEMETRY='false', DOTENV_CONFIG_QUIET='true'))
    state['dependencies'] = {'stage': str(stage), 'lock_hash': sha(stage / 'package-lock.json'),
                             'previous': str(stage / 'previous-node_modules')}


def activate_dependencies(state):
    dependency = state.get('dependencies')
    if not dependency:
        return
    root, stage = Path(state['root']), Path(dependency['stage'])
    require(sha(root / 'package-lock.json') == dependency['lock_hash'], 'Prepared dependency lock does not match release')
    require(not Path(dependency['previous']).exists(), 'Dependency backup already exists')
    # Persist the plan before either rename so rollback also handles a process
    # interruption between the two operations. Both paths are on one filesystem.
    if dependency.get('nested'):
        require(not Path(dependency['nested']).exists(), 'Nested dependency backup already exists')
        os.replace(root / 'backend/node_modules', dependency['nested'])
    os.replace(root / 'node_modules', dependency['previous'])
    os.replace(stage / 'node_modules', root / 'node_modules')


def rollback_dependencies(state):
    dependency = state.get('dependencies')
    if not dependency:
        return
    root, stage = Path(state['root']), Path(dependency['stage'])
    if dependency.get('nested') and Path(dependency['nested']).exists():
        require(not (root / 'backend/node_modules').exists(), 'Nested dependencies changed outside this release')
        os.replace(dependency['nested'], root / 'backend/node_modules')
    if not Path(dependency['previous']).exists():
        return
    if (root / 'node_modules').exists():
        require(not (stage / 'failed-node_modules').exists(), 'Failed dependency tree already exists')
        os.replace(root / 'node_modules', stage / 'failed-node_modules')
    os.replace(dependency['previous'], root / 'node_modules')


def sha(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def resource_manifest(root, site, extra=(), brand_release=False, retire_room_artwork=False):
    result = {}

    def visit(path, name, ancestors=()):
        if brand_release and name in BRAND_FILES:
            return  # The exact six brand files have their own hash/rollback checks.
        if retire_room_artwork and name in RETIRED_ROOM_ARTWORK:
            return  # Exact approved deletions have separate before/after checks.
        if not path.exists() and not path.is_symlink():
            result[name] = None
            return
        info = path.lstat()
        item = {'mode': stat.S_IMODE(info.st_mode), 'uid': info.st_uid, 'gid': info.st_gid}
        # Uploads can change during service; tracked Vue styles are released as
        # source code. Protect their directory identity, rather than recording
        # live upload hashes or treating a source edit as a media change.
        if name in ('assets/uploads', SOURCE_STYLE_DIR):
            item['link'] = os.readlink(path) if path.is_symlink() else None
            result[name] = item
            return
        if not ((brand_release and name == 'assets/icons') or (retire_room_artwork and name == 'assets/images')):
            item['mtime_ns'] = info.st_mtime_ns
        if path.is_symlink():
            item['link'] = os.readlink(path)
            result[name] = item
            target = path.resolve()
            require(str(target) not in ancestors, 'Cyclic resource symlink: ' + name)
            visit(target, name + '/@target', (*ancestors, str(target)))
        elif path.is_dir():
            item['type'] = 'dir'
            result[name] = item
            for child in sorted(path.iterdir()):
                visit(child, name + '/' + child.name, ancestors)
        elif path.is_file():
            item.update(type='file', size=info.st_size, sha256=sha(path))
            result[name] = item
        else:
            raise RuntimeError('Unsupported resource type: ' + str(path))

    for name in PROTECTED if site == 'domestic' else FRONTEND_PROTECTED:
        visit(Path(root) / name, name)
    for path in extra:
        visit(Path(path), 'external:' + str(path))
    return result


def verify_resources(state):
    actual = resource_manifest(state['root'], state['site'], state['extra_resources'], bool(state.get('brand')),
                               bool(state.get('retired_artwork')))
    expected = json.loads((Path(state['state_dir']) / 'resources.json').read_text())
    changes = [p for p in sorted(actual.keys() | expected.keys()) if actual.get(p) != expected.get(p)]
    require(not changes, 'Protected resources changed; no automatic resource restore will run: ' + ', '.join(changes[:20]))


def retired_artwork_path(root, name):
    require(name in RETIRED_ROOM_ARTWORK, 'Unapproved retired artwork path')
    path = Path(root)
    for part in Path(name).parts:
        path /= part
        require(not path.is_symlink(), 'Retired artwork path crosses a symlink: ' + name)
    require(not path.exists() or path.is_file(), 'Retired artwork target is not a file: ' + name)
    return path


def retired_artwork_files(root):
    files = {}
    for name, expected in RETIRED_ROOM_ARTWORK.items():
        path = retired_artwork_path(root, name)
        actual = sha(path) if path.exists() else None
        require(actual in (None, expected), 'Retired artwork has an existing server edit: ' + name)
        info = path.stat() if path.exists() else None
        files[name] = dict(before=actual, after=None,
                           uid=info.st_uid if info else None, gid=info.st_gid if info else None)
    return files


def verify_retired_artwork(state, phase=None, mixed=False):
    retired = state.get('retired_artwork')
    if not retired:
        return
    require(set(retired['files']) == set(RETIRED_ROOM_ARTWORK), 'Invalid retired artwork state')
    phase = phase or ('before' if state['status'] == 'rolled_back' else 'after')
    for name, hashes in retired['files'].items():
        require(hashes['before'] in (None, RETIRED_ROOM_ARTWORK[name]) and hashes['after'] is None,
                'Invalid retired artwork hashes: ' + name)
        if hashes['before'] is not None:
            require(sha(Path(state['state_dir']) / 'retired.before' / name) == hashes['before'],
                    'Retired artwork backup changed: ' + name)
        path = retired_artwork_path(state['root'], name)
        actual = sha(path) if path.exists() else None
        require(actual in ((hashes['before'], None) if mixed else (hashes[phase],)),
                'Retired artwork changed outside this release: ' + name)


def publish_retired_artwork(state, rollback=False):
    for name, hashes in state.get('retired_artwork', {}).get('files', {}).items():
        target = retired_artwork_path(state['root'], name)
        if rollback and hashes['before'] is not None:
            source = Path(state['state_dir']) / 'retired.before' / name
            require(sha(source) == hashes['before'], 'Retired artwork backup changed: ' + name)
            copy_atomic(source, target)
            info = target.stat()
            if (info.st_uid, info.st_gid) != (hashes['uid'], hashes['gid']):
                os.chown(target, hashes['uid'], hashes['gid'])
        else:
            target.unlink(missing_ok=True)


def brand_files(source, root):
    source, root = Path(source), Path(root)
    require(source.is_dir() and not source.is_symlink(), 'Brand artifact must be a regular directory')
    entries = list(source.rglob('*'))
    require(not any(p.is_symlink() for p in entries), 'Brand artifact symlinks are forbidden')
    require(all(p.is_file() or (p.is_dir() and p.relative_to(source).as_posix() in ('assets', 'assets/icons'))
                for p in entries), 'Brand artifact contains an unexpected directory or file type')
    require({p.relative_to(source).as_posix() for p in entries if p.is_file()} == set(BRAND_FILES),
            'Brand artifact must contain exactly the six approved icon/manifest files')
    result = {}
    for name in BRAND_FILES:
        current = root
        for part in Path(name).parts:
            current /= part
            require(not current.is_symlink(), 'Brand target crosses an existing symlink: ' + name)
        require(not current.exists() or current.is_file(), 'Brand target is not a file: ' + name)
        data = (source / name).read_bytes()
        require(0 < len(data) <= 1024 * 1024, 'Brand file must be at most 1 MiB: ' + name)
        if name.endswith('.png'):
            require(data.startswith(b'\x89PNG\r\n\x1a\n'), 'Brand icon is not PNG: ' + name)
        elif name.endswith('.ico'):
            require(data.startswith(b'\x00\x00\x01\x00'), 'Brand favicon is not ICO')
        else:
            require(isinstance(json.loads(data), dict), 'Brand manifest must be a JSON object')
        result[name] = dict(before=sha(current) if current.exists() else None, after=sha(source / name))
    return result


def verify_brand(state, phase=None, mixed=False):
    brand = state.get('brand')
    if not brand:
        return
    phase = phase or ('before' if state['status'] == 'rolled_back' else 'after')
    for name, hashes in brand['files'].items():
        path = Path(state['root'])
        for part in Path(name).parts:
            path /= part
            require(not path.is_symlink(), 'Brand target became a symlink: ' + name)
        actual = sha(path) if path.exists() else None
        allowed = hashes.values() if mixed else (hashes[phase],)
        require(actual in allowed, 'Brand file changed outside this release: ' + name)


def publish_brand(state, rollback=False):
    brand = state.get('brand')
    if not brand:
        return
    source = Path(state['state_dir']) / 'brand.before' if rollback else Path(brand['source'])
    for name, hashes in brand['files'].items():
        target = Path(state['root']) / name
        if rollback and hashes['before'] is None:
            target.unlink(missing_ok=True)
        else:
            expected = hashes['before' if rollback else 'after']
            require(sha(source / name) == expected, 'Brand artifact changed after preparation: ' + name)
            copy_atomic(source / name, target)


def same_gzip_across_platforms(path, target):
    """Keep an immutable sidecar only if the sole difference is the gzip OS byte."""
    if not path.name.endswith(('.js.gz', '.css.gz')):
        return False
    original, existing = path.with_suffix(''), target.with_suffix('')
    if any(p.is_symlink() or not p.is_file() for p in (original, existing)) or sha(original) != sha(existing):
        return False
    with path.open('rb') as src, target.open('rb') as dst:
        a, b = src.read(10), dst.read(10)
        # Node zlib level 9, no optional fields, Linux (3) and macOS (19).
        if {a, b} != {bytes.fromhex('1f8b0800000000000203'), bytes.fromhex('1f8b0800000000000213')}:
            return False
        while True:
            block = src.read(65536)
            if block != dst.read(65536):
                return False
            if not block:
                break
    # Both deflate streams and trailers are identical. Bound decoding by the original.
    try:
        with original.open('rb') as raw, gzip.open(path, 'rb') as decoded:
            for block in iter(lambda: raw.read(65536), b''):
                if decoded.read(len(block)) != block:
                    return False
            return not decoded.read(1)
    except (OSError, EOFError, zlib.error):
        return False


def frontend_files(source, destination):
    source, destination = Path(source), Path(destination)
    require(source.is_dir() and not source.is_symlink(), 'Missing or symlinked frontend artifact')
    require((source / 'index.html').is_file(), 'Missing frontend index.html')
    files = []
    for path in sorted(source.rglob('*')):
        require(not path.is_symlink(), 'Artifact symlinks are not allowed: ' + str(path))
        relative = path.relative_to(source)
        name = relative.as_posix()
        if path.is_dir():
            require(name in ('assets', 'compat'), 'Unexpected artifact directory: ' + name)
            continue
        require(path.is_file(), 'Unexpected artifact entry: ' + name)
        require(name in FRONTEND_ENTRIES or (len(relative.parts) == 2 and relative.parts[0] == 'assets' and ASSET_NAME.fullmatch(relative.name)),
                'Only allowlisted HTML, llms.txt and flat hashed assets can be published: ' + name)
        if name == 'llms.txt':
            require(path.stat().st_size <= 16384, 'Public guide is too large')
            text = path.read_text(encoding='utf-8')
            require(text.startswith('# Tsukuyomi Space\n') and not any(c in text for c in ('<', '\x00')),
                    'Expected a plain text public guide')
        target = destination / relative
        require(not target.is_symlink() and not (destination / 'assets').is_symlink(), 'Refusing to overwrite a frontend symlink: ' + name)
        require(target.parent == destination or not target.parent.is_symlink(), 'Refusing to publish through a frontend symlink: ' + name)
        if target.exists():
            require(target.is_file(), 'Frontend target is not a file: ' + name)
            if name not in FRONTEND_ENTRIES:
                require(sha(path) == sha(target) or same_gzip_across_platforms(path, target),
                        'Existing hashed asset has different content: ' + name)
        files.append(name)
    require(bool(files), 'Empty frontend artifact')
    return files


def copy_atomic(source, target, owner=None):
    target = Path(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(prefix='.tsukuyomi-', dir=target.parent)
    os.close(fd)
    try:
        shutil.copy2(source, temp)
        if owner:
            os.chown(temp, owner['uid'], owner['gid'])
            os.chmod(temp, owner['mode'])
        os.replace(temp, target)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def save(state):
    directory = Path(state['state_dir'])
    fd, temp = tempfile.mkstemp(prefix='.state-', dir=directory)
    try:
        with os.fdopen(fd, 'w') as stream:
            stream.write(json.dumps(state, indent=2) + '\n')
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, directory / 'state.json')
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def check_frontend_target(state):
    require(str(Path(state['frontend']).resolve()) == state['frontend_real'], 'Frontend symlink target changed since preparation')
    index = Path(state['frontend_real']) / 'index.html'
    require(index.is_file() and not index.is_symlink(), 'Frontend index is missing or symlinked')


def publishes_code(state):
    return state['site'] == 'domestic' and not state.get('frontend_only', False)


# The English renderer lives outside the document root. Only this reviewed
# transition is allowed. Models, translations and unit files stay put.
TRANSLATION_HOME = Path('/opt/tsukuyomi-translation')
TRANSLATION_FILES = {
    'service.py': ('deploy/overseas-translation-service.py',
                   '1b65666e9e25faf7323abdfc67c1b4ec6d2e6e52e0309cb310181540607d4705',
                   '29ee0cc6fa67715f8b40d4f36a4d0596349b603e089732e4351ed4dd2dbe5088'),
    'seo-pages-en.json': ('shared/seo-pages-en.json',
                          '11efb2f6456c9573190ae3fd4cdfccd6dc0072b7c670d72155e9cb48464b5850',
                          'da512fd4bf2e9c4d675dbd190be4d923993b55a5f49d4bde747d098787afc78b'),
}


def translation_unit():
    units = run(['systemctl', 'list-units', '--type=service', '--all', '--no-legend',
                 '--no-pager', '--plain', '*tsukuyomi*']).decode().splitlines()
    matches = []
    for row in units:
        name = row.split()[0] if row.split() else ''
        if re.fullmatch(r'[a-zA-Z0-9_.@-]*tsukuyomi[a-zA-Z0-9_.@-]*\.service', name) and not name.startswith('-'):
            start = run(['systemctl', 'show', '--property=ExecStart', '--value', name]).decode()
            if re.search(r'(?<!\S)/opt/tsukuyomi-translation/service\.py(?:\s|;|$)', start):
                matches.append(name)
    require(len(matches) == 1, 'Could not identify a unique English renderer unit')
    return matches[0]


def translation_health(unit, attempts=20):
    from urllib.request import build_opener, ProxyHandler
    opener = build_opener(ProxyHandler({}))
    for attempt in range(attempts):
        try:
            run(['systemctl', 'is-active', '--quiet', unit])
            with opener.open('http://127.0.0.1:8790/health', timeout=2) as response:
                result = json.loads(response.read(4096))
            if (isinstance(result, dict) and result.get('ok') is True
                    and result.get('languages') == ['zh', 'ja', 'en']):
                return
        except (OSError, ValueError, subprocess.CalledProcessError):
            pass
        if attempt + 1 < attempts:
            time.sleep(1)
    raise RuntimeError('English renderer is not ready')


def translation_path(name):
    path = TRANSLATION_HOME / name
    require(name in TRANSLATION_FILES and path.resolve() == path and path.is_file()
            and not path.is_symlink() and path.stat().st_nlink == 1,
            'Expected a regular renderer file: ' + name)
    return path


# The English virtual host contains operator edits, including isolated OAuth
# callbacks. Insert just these locations. Never replace the host with a template.
ENGLISH_ROOT = Path('/opt/1panel/www/sites/tsukuyomi-space.com/frontend')
ENGLISH_VHOST = Path('/opt/1panel/www/conf.d/tsukuyomi-space.com.conf')
ENGLISH_BASE = 'https://tsukuyomi-space.com'
ENGLISH_RESOLVE = 'tsukuyomi-space.com:443:127.0.0.1'


def english_frontend_matches(state):
    # 1Panel can expose a symlink to the live site tree. Match the pinned
    # canonical directory on both sides and recheck it on every transition.
    return (ENGLISH_ROOT.is_dir() and ENGLISH_ROOT.resolve(strict=True) == Path(state['frontend_real'])
            and Path(state['frontend']).resolve(strict=True) == Path(state['frontend_real']))


ENGLISH_COLLECTIONS = r"""    # Public collections use the translated renderer. Account tools stay private.
    location ~ ^/(?:pages|about|picks)/?$ {
        error_page 418 = @english_seo;
        return 418;
    }

    location ~ ^/(?:mine|online|admin/account-deletions)/?$ {
        try_files /index.html =404;
        add_header X-Robots-Tag "noindex, follow" always;
        add_header Cache-Control "private, no-store" always;
        include /usr/local/openresty/nginx/conf/conf.d/_tsukuyomi-space-security-headers.inc;
    }

    location = /atelier { return 301 /pixel$is_args$args; }"""


ENGLISH_DISPATCH = '        error_page 418 = @english_seo;'
ENGLISH_CHAIN = '        recursive_error_pages on;\n' + ENGLISH_DISPATCH
ENGLISH_HANDLER = r"""        proxy_intercept_errors on;
        error_page 502 503 504 = @english_shell;"""
ENGLISH_FALLBACK = r"""    location @english_shell {
        try_files /index.html =503;
        add_header Cache-Control "private, no-store" always;
        add_header Content-Language "en" always;
        include /usr/local/openresty/nginx/conf/conf.d/_tsukuyomi-space-security-headers.inc;
    }"""
ENGLISH_LOCATIONS = (ENGLISH_COLLECTIONS.replace(ENGLISH_DISPATCH, ENGLISH_CHAIN)
                     + '\n\n' + ENGLISH_FALLBACK)


def english_vhost_text(text):
    anchor = '    root /www/sites/tsukuyomi-space.com/frontend;'
    require(text.count(anchor) == 1 and text.count('location @english_seo {') == 1
            and 'tsukuyomi-space.com' in text and 'try_files /index.html =404;' in text
            and '_tsukuyomi-space-security-headers.inc;' in text,
            'Unexpected overseas site root, renderer or security headers')
    handler = '    location @english_seo {'
    if ENGLISH_LOCATIONS not in text:
        if text.count(ENGLISH_COLLECTIONS) == 1:
            text = text.replace(ENGLISH_COLLECTIONS, ENGLISH_LOCATIONS)
        else:
            for line in text.splitlines():
                if line.lstrip().startswith('location '):
                    require(not re.search(r'(?:[/|:])(?:pages|about|picks|mine|online|admin/account-deletions|atelier)(?:[|)/ $]|$)', line),
                            'Existing overseas location needs manual reconciliation')
            require('@english_shell' not in text or ENGLISH_HANDLER in text,
                    'Existing overseas fallback needs manual reconciliation')
            text = text.replace(anchor, anchor + '\n\n' + ENGLISH_LOCATIONS, 1)
    # Both public entry locations use a named error_page dispatch. Limit
    # recursion to these locations. 404s are still handled by the renderer.
    if ENGLISH_HANDLER not in text:
        current = text.split(handler, 1)[1].split('\n    }', 1)[0]
        require('proxy_intercept_errors' not in current and 'error_page' not in current,
                'Existing overseas renderer fallback needs manual reconciliation')
        text = text.replace(handler, handler + '\n' + ENGLISH_HANDLER, 1)
    text = text.replace(ENGLISH_CHAIN, ENGLISH_DISPATCH).replace(ENGLISH_DISPATCH, ENGLISH_CHAIN)
    require(text.count(ENGLISH_HANDLER) == 1 and text.count('location @english_shell {') == 1
            and text.count(ENGLISH_CHAIN) >= 2 and text.count(ENGLISH_LOCATIONS) == 1,
            'English fallback or route dispatch does not match the reviewed configuration')
    return text


def english_vhost_info():
    path = ENGLISH_VHOST
    require(path.is_file() and not path.is_symlink() and path.stat().st_nlink == 1,
            'Expected a regular overseas configuration file')
    return path.stat()


def validate_openresty(digest, reload=False):
    running = subprocess.check_output(['docker', 'ps', '--format', '{{.Names}}',
                                       '--filter', 'name=^/1Panel-openresty-'], timeout=12).decode().splitlines()
    require(len(running) == 1 and re.fullmatch(r'1Panel-openresty-[a-zA-Z0-9]+', running[0]),
            'Could not identify a unique managed OpenResty instance')
    prefix = ['docker', 'exec', running[0]]
    binary = '/usr/local/openresty/nginx/sbin/nginx'
    mounted = '/usr/local/openresty/nginx/conf/conf.d/tsukuyomi-space.com.conf'
    result = subprocess.check_output([*prefix, 'sha256sum', mounted], timeout=12).split()
    require(result and result[0].decode() == digest, 'OpenResty site mount changed')
    for options in ([['-t'], ['-s', 'reload']] if reload else [['-t']]):
        result = subprocess.run([*prefix, binary, *options], stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, timeout=25)
        require(result.returncode == 0, 'Could not validate or reload overseas OpenResty')


def prepare_english_routes(state):
    require(state.get('translation') and state['site'] == 'overseas' and not state.get('frontend_only')
            and english_frontend_matches(state), 'Unexpected English route target')
    info = english_vhost_info()
    original = ENGLISH_VHOST.read_bytes()
    updated = english_vhost_text(original.decode()).encode()
    spec = dict(uid=info.st_uid, gid=info.st_gid, mode=stat.S_IMODE(info.st_mode),
                canonical=str(ENGLISH_VHOST.resolve(strict=True)))
    for phase, data in [('before', original), ('after', updated)]:
        target = Path(state['state_dir']) / ('routes.' + phase)
        with target.open('xb') as stream:
            os.fchmod(stream.fileno(), 0o600)
            stream.write(data)
        spec[phase] = hashlib.sha256(data).hexdigest()
    require(sha(ENGLISH_VHOST) == spec['before'], 'English routes changed during backup')
    validate_openresty(spec['before'])
    state['english_routes'] = spec
    print('English route preparation:', 'updated' if spec['before'] != spec['after'] else 'unchanged',
          'linked root' if ENGLISH_ROOT.resolve() != ENGLISH_ROOT else 'direct root')


def check_english_routes(state, phase, mixed=False):
    spec = state.get('english_routes')
    if not spec:
        return
    info = english_vhost_info()
    allowed = (spec['before'], spec['after']) if mixed else (spec[phase],)
    require(state.get('translation') and state['site'] == 'overseas' and not state.get('frontend_only')
            and english_frontend_matches(state) and sha(ENGLISH_VHOST) in allowed
            and str(ENGLISH_VHOST.resolve(strict=True)) == spec['canonical']
            and info.st_uid == spec['uid'] and info.st_gid == spec['gid'] and stat.S_IMODE(info.st_mode) == spec['mode'],
            'English site configuration changed outside release')


def publish_english_routes(state, rollback=False):
    spec = state.get('english_routes')
    if not spec:
        return
    check_english_routes(state, 'before', mixed=rollback)
    if spec['before'] == spec['after']:
        if not rollback and state['base_url'].rstrip('/') == ENGLISH_BASE:
            # An earlier reload may have left old workers accepting requests.
            # Only signal a validated matching configuration when it is stale.
            if english_response('/atelier?show=1')[0] == 404:
                validate_openresty(spec['after'], reload=True)
        return
    directory = Path(state['state_dir'])
    sources = {p: directory / ('routes.' + p) for p in ('before', 'after')}
    for key, path in sources.items():
        require(path.is_file() and not path.is_symlink() and sha(path) == spec[key], 'Modified overseas route backup')
    phase = 'before' if rollback else 'after'
    if sha(ENGLISH_VHOST) == spec[phase]:
        return
    copy_atomic(sources[phase], ENGLISH_VHOST, owner=spec)
    try:
        check_english_routes(state, phase)
        validate_openresty(spec[phase], reload=True)
    except Exception:
        if not rollback and sha(ENGLISH_VHOST) == spec['after']:
            copy_atomic(sources['before'], ENGLISH_VHOST, owner=spec)
            validate_openresty(spec['before'], reload=True)
        raise


def prepare_translation(state, source):
    unit = translation_unit()
    translation_health(unit)
    directory = Path(state['state_dir'])
    files = {}
    for name, (relative, baseline, expected) in TRANSLATION_FILES.items():
        current, candidate = translation_path(name), Path(source) / relative
        before = sha(current)
        require(before in (baseline, expected), 'Unrecognized renderer file: ' + name + ' ' + before)
        require(candidate.is_file() and not candidate.is_symlink() and candidate.resolve() == candidate.absolute()
                and sha(candidate) == expected, 'Unexpected renderer artifact: ' + name)
        if name == 'service.py':
            compile(candidate.read_bytes(), name, 'exec')
        else:
            pages = json.loads(candidate.read_bytes())
            require(isinstance(pages, dict) and '/wiki' in pages and '/' in pages,
                    'Missing English public route copy')
        info = current.stat()
        files[name] = dict(before=before, after=expected, uid=info.st_uid, gid=info.st_gid,
                           mode=stat.S_IMODE(info.st_mode))
        for phase, src in [('before', current), ('after', candidate)]:
            saved = directory / ('translation.' + phase) / name
            copy_atomic(src, saved)
            require(sha(saved) == files[name][phase], 'Renderer changed during backup: ' + name)
    state['translation'] = dict(unit=unit, files=files)


def check_translation(state, phase, mixed=False):
    spec = state.get('translation')
    if not spec:
        return
    require(state['site'] == 'overseas' and not state.get('frontend_only')
            and set(spec['files']) == set(TRANSLATION_FILES) and translation_unit() == spec['unit'],
            'English renderer target changed')
    for name, item in spec['files'].items():
        path = translation_path(name)
        info = path.stat()
        expected = (item['before'], item['after']) if mixed else (item[phase],)
        require(sha(path) in expected and info.st_uid == item['uid'] and info.st_gid == item['gid']
                and stat.S_IMODE(info.st_mode) == item['mode'],
                'English renderer changed outside release: ' + name)


def publish_translation(state, rollback=False):
    spec = state.get('translation')
    if not spec or all(item['before'] == item['after'] for item in spec['files'].values()):
        return
    phase = 'before' if rollback else 'after'
    check_translation(state, 'before', mixed=rollback)
    source = Path(state['state_dir']) / ('translation.' + phase)
    for name, item in spec['files'].items():
        entry = source / name
        require(entry.is_file() and not entry.is_symlink() and sha(entry) == item[phase],
                'English renderer backup or candidate changed: ' + name)
    for name, item in spec['files'].items():
        path = translation_path(name)
        if sha(path) != item[phase]:
            copy_atomic(source / name, path, owner=item)
    check_translation(state, phase)
    subprocess.check_call(['systemctl', 'restart', spec['unit']], timeout=60)
    translation_health(spec['unit'])
    print('English renderer and language support verified:', phase)


def prepare(args):
    state_dir = Path(args.state).absolute()
    require(not state_dir.exists(), 'Release state already exists; use a new release id')
    root = Path(args.root).absolute()
    frontend = Path(args.frontend).absolute()
    require(root.is_dir() and frontend.is_dir(), 'Existing application/frontend directory is required')
    require((frontend / 'index.html').is_file() and not (frontend / 'index.html').is_symlink(), 'Existing regular index.html is required for rollback')
    frontend_only = bool(getattr(args, 'frontend_only', False))
    require(not frontend_only or not any((getattr(args, 'environment_release', False),
                                         getattr(args, 'brand_artifact', None),
                                         getattr(args, 'retire_room_artwork', False))),
            'Frontend-only releases cannot change dependencies or protected resources')
    translation_source = getattr(args, 'translation_source', None)
    require(not translation_source or (args.site == 'overseas' and not frontend_only),
            'Renderer updates require a full overseas release')
    archive = getattr(args, 'runtime_archive', None)
    digest = getattr(args, 'runtime_sha256', None)
    require(not (archive or digest) or (archive and digest and args.site == 'domestic'
            and getattr(args, 'environment_release', False) and re.fullmatch('[0-9a-f]{64}', digest)),
            'A runtime archive and verified digest require a domestic environment release')
    files = frontend_files(args.artifact, frontend)
    state = dict(format='tsukuyomi-release-v1', site=args.site, root=str(root), frontend=str(frontend), frontend_real=str(frontend.resolve()),
                 frontend_only=frontend_only, source_commit=getattr(args, 'commit', None),
                 artifact=str(Path(args.artifact).resolve()), state_dir=str(state_dir), status='preparing',
                 extra_resources=args.extra_resource, base_url=args.base_url, resolve=args.resolve,
                 files=files, index_before=sha(frontend / 'index.html'), index_after=sha(Path(args.artifact) / 'index.html'))
    state['extra_entries'] = {
        name: {'before': sha(frontend / name) if (frontend / name).exists() else None,
               'after': sha(Path(args.artifact) / name)}
        for name in files if name in FRONTEND_ENTRIES and name != 'index.html'
    }
    brand_source = getattr(args, 'brand_artifact', None)
    if brand_source:
        state['brand'] = dict(source=str(Path(brand_source).resolve()), files=brand_files(brand_source, root))
    retire_room_artwork = bool(getattr(args, 'retire_room_artwork', False))
    if retire_room_artwork:
        state['retired_artwork'] = dict(files=retired_artwork_files(root))
    if publishes_code(state):
        require(args.bundle and args.commit, 'Domestic release requires a bundle and commit')
        git(root, 'fetch', str(Path(args.bundle).resolve()), 'refs/heads/codex-deploy')
        target = git(root, 'rev-parse', 'FETCH_HEAD').decode().strip()
        require(target == args.commit, 'Bundle commit does not match requested commit')
        before = git(root, 'rev-parse', 'HEAD').decode().strip()
        environment_release = bool(getattr(args, 'environment_release', False))
        reconcile = getattr(args, 'align_postgres', False) and LEGACY_STYLE in changed_paths(root, before, target)
        print('Checking domestic Git baseline', before[:12], 'against', target[:12])
        paths = check_git(root, before, target, environment_release, bool(brand_source), retire_room_artwork,
                          bool(archive), reconcile)
        if adopts_passkeys(paths):
            verify_postgres(root, passkeys=True)
        if adopts_afdian(paths):
            verify_postgres(root, afdian=True)
        if adopts_factors(paths):
            verify_postgres(root, factors=True)
        if adopts_discussion(paths):
            verify_postgres(root, discussion=True)
        state['retained'] = retained_room_source(root, before, target, paths, reconcile)
        if reconcile:
            verify_postgres(root)
            state['alignment'] = alignment_snapshot(root, before, paths, state['retained'])
        if brand_source:
            for name, hashes in state['brand']['files'].items():
                require(hashlib.sha256(git(root, 'show', target + ':' + name)).hexdigest() == hashes['after'],
                        'Brand artifact does not match requested commit: ' + name)
                require((root / name).is_file() and sha(root / name) == hashlib.sha256(git(root, 'show', before + ':' + name)).hexdigest(),
                        'Existing server brand edit needs review: ' + name)
        require(not git(root, 'diff', '--cached', '--name-only'), 'Staged server edits need review before deployment')
        dirty = [os.fsdecode(p) for p in git(root, 'diff', '--name-only', '-z').split(b'\0') if p]
        adopted = []
        for name in dirty:
            if beneath(name, PROTECTED) or name in state['retained'] or (reconcile and name in state['alignment']):
                continue
            require(name in paths and code_path(name), 'Uncommitted server edit needs review: ' + name)
            path = root / name
            require(path.is_file() and not path.is_symlink() and path.read_bytes() == git(root, 'show', target + ':' + name),
                    'Incoming code does not exactly preserve server edit: ' + name)
            adopted.append(name)
        untracked = {os.fsdecode(p) for p in git(root, 'ls-files', '--others', '--exclude-standard', '-z').split(b'\0') if p}
        require(not any(beneath(name, untracked) and name not in state.get('alignment', {})
                        and name not in state['retained'] for name in paths),
                'Incoming code collides with untracked server files')
        state.update(before=before, target=target, paths=paths, adopted=adopted,
                     environment_release=environment_release,
                     worktree_patch=hashlib.sha256(git(root, 'diff', '--binary', 'HEAD')).hexdigest())
    state_dir.mkdir(parents=True, mode=0o700)
    os.chmod(state_dir, 0o700)
    shutil.copy2(__file__, state_dir / 'release.py')
    if translation_source:
        prepare_translation(state, translation_source)
        if state['base_url'].rstrip('/') == ENGLISH_BASE:
            require(state['resolve'] == ENGLISH_RESOLVE and english_frontend_matches(state),
                    'Production English renderer requires the pinned live web root and loopback')
        if english_frontend_matches(state):
            prepare_english_routes(state)
    shutil.copy2(frontend / 'index.html', state_dir / 'index.before.html')
    for name, hashes in state['extra_entries'].items():
        if hashes['before'] is not None:
            copy_atomic(frontend / name, state_dir / 'entries.before' / name)
    if brand_source:
        for name, hashes in state['brand']['files'].items():
            if hashes['before'] is not None:
                copy_atomic(root / name, state_dir / 'brand.before' / name)
    for name, hashes in state.get('retired_artwork', {}).get('files', {}).items():
        if hashes['before'] is not None:
            copy_atomic(root / name, state_dir / 'retired.before' / name)
    (state_dir / 'resources.json').write_text(json.dumps(resource_manifest(root, args.site, args.extra_resource, bool(brand_source), retire_room_artwork), sort_keys=True))
    if publishes_code(state):
        (state_dir / 'server-edits.patch').write_bytes(git(root, 'diff', '--binary', 'HEAD', '--', *state['adopted']) if state['adopted'] else b'')
        index = git(root, 'rev-parse', '--git-path', 'index').decode().strip()
        state['git_index'] = str((root / index).resolve())
        shutil.copy2(state['git_index'], state_dir / 'git-index.before')
        for name, expected in state['retained'].items():
            backup = state_dir / 'source.before' / name
            copy_atomic(root / name, backup)
            require(sha(backup) == expected, 'Retained Room backup mismatch')
            print('Preserving host-local frontend source in place:', name)
        if 'alignment' in state:
            backup_alignment(state)
        if archive:
            state['runtime_sha256'] = digest
            prepare_runtime(state, Path(archive), digest)
        elif state.get('environment_release') and dependency_install_needed(root, state['before'], state['target'], state['paths']):
            prepare_dependencies(state)
    state['status'] = 'prepared'
    save(state)
    return state


def restart(state):
    if state['site'] == 'domestic':
        if state.get('frontend_only', False):
            # The API caches the HTML shell. Reload its existing PM2 definition
            # without replacing source, dependencies or environment settings.
            subprocess.check_call(['pm2', 'reload', 'tsukuyomi-api'], cwd=state['root'])
            return
        config = 'deploy/ecosystem.config.cjs'
        prior = state.get('dependencies', {}).get('prior_node')
        if prior:
            # PM2 retains a previously configured interpreter when the old
            # ecosystem file omits it. Override it only in the rollback copy.
            original = str(Path(state['root']) / config)
            config = Path(state['state_dir']) / 'rollback.config.cjs'
            config.write_text('const config = require(' + json.dumps(original) + ');\n'
                              'config.apps.find(a => a.name === "tsukuyomi-api").interpreter = '
                              + json.dumps(prior) + ';\nmodule.exports = config;\n')
        subprocess.check_call(['pm2', 'startOrReload', str(config), '--update-env'], cwd=state['root'])
        subprocess.check_call(['pm2', 'save'], cwd=state['root'])


def activate(state):
    require(state['status'] == 'prepared', 'Release must be prepared before activation')
    check_frontend_target(state)
    require(sha(Path(state['frontend_real']) / 'index.html') == state['index_before'], 'Frontend changed after preparation')
    check_extra_entries(state, 'before')
    check_translation(state, 'before')
    check_english_routes(state, 'before')
    verify_resources(state)
    verify_brand(state, 'before')
    verify_retired_artwork(state, 'before')
    frontend_files(state['artifact'], state['frontend_real'])
    if publishes_code(state):
        require(git(state['root'], 'rev-parse', 'HEAD').decode().strip() == state['before'], 'Server HEAD changed after preparation')
        incoming = check_git(state['root'], state['before'], state['target'], state.get('environment_release', False),
                             bool(state.get('brand')), bool(state.get('retired_artwork')),
                             bool(state.get('runtime_sha256')),
                             'alignment' in state)
        if adopts_passkeys(incoming):
            verify_postgres(state['root'], passkeys=True)
        if adopts_afdian(incoming):
            verify_postgres(state['root'], afdian=True)
        if adopts_factors(incoming):
            verify_postgres(state['root'], factors=True)
        if adopts_discussion(incoming):
            verify_postgres(state['root'], discussion=True)
        if state.get('runtime_sha256'):
            require(active_interpreter(Path(state['root'])) == state['dependencies']['prior_node'],
                    'Running Node interpreter changed after preparation')
        require(hashlib.sha256(git(state['root'], 'diff', '--binary', 'HEAD')).hexdigest() == state['worktree_patch'], 'Server edit changed after preparation')
        require(not git(state['root'], 'diff', '--cached', '--name-only'), 'Server index changed after preparation')
        untracked = {os.fsdecode(p) for p in git(state['root'], 'ls-files', '--others', '--exclude-standard', '-z').split(b'\0') if p}
        verify_retained(state)
        require(not any(beneath(name, untracked) and name not in state.get('alignment', {})
                        and name not in state.get('retained', {}) for name in state['paths']),
                'Incoming code collides with new server files')
        if 'alignment' in state:
            verify_postgres(state['root'])
            require(alignment_snapshot(state['root'], state['before'], state['paths'],
                                       state['retained']) == state['alignment'],
                    'Server code changed after alignment preparation')
    state['status'] = 'activating'
    save(state)
    if publishes_code(state):
        # Adopt only byte-identical incoming fixes, preserving existing content.
        for name in state['adopted']:
            require((Path(state['root']) / name).read_bytes() == git(state['root'], 'show', state['target'] + ':' + name), 'Server edit changed after preparation')
            git(state['root'], 'add', '--', name)
        if 'alignment' in state:
            apply_alignment(state)
        else:
            git(state['root'], 'merge', '--ff-only', state['target'])
        activate_dependencies(state)
    publish_brand(state)
    publish_retired_artwork(state)
    for name in state['files']:
        if name not in FRONTEND_ENTRIES and not (Path(state['frontend_real']) / name).exists():
            copy_atomic(Path(state['artifact']) / name, Path(state['frontend_real']) / name)
    for name, hashes in state.get('extra_entries', {}).items():
        require(sha(Path(state['artifact']) / name) == hashes['after'], 'Frontend entry artifact changed: ' + name)
        copy_atomic(Path(state['artifact']) / name, Path(state['frontend_real']) / name)
    # Publish the entry only after every immutable asset is available.
    copy_atomic(Path(state['artifact']) / 'index.html', Path(state['frontend_real']) / 'index.html')
    publish_english_routes(state)
    publish_translation(state)
    if publishes_code(state):
        env = dict(os.environ, APP_DIR=state['root'], BUILD_ON_SERVER='false', INSTALL_NGINX_CONFIG='false',
                   HARDEN_OPENRESTY_ORIGIN='false', INSTALL_SERVER_MAINTENANCE='false')
        subprocess.check_call(['bash', 'deploy/deploy.sh', '--code-only'], cwd=state['root'], env=env)
    elif state.get('frontend_only', False):
        restart(state)
    state['status'] = 'active'
    save(state)
    verify(state)


def fetch(state, path):
    args = ['curl', '--fail', '--silent', '--show-error', '--connect-timeout', '5', '--max-time', '15',
            '-H', 'Cache-Control: no-cache', '-H', 'Sec-Fetch-Mode: navigate', '-A', 'Mozilla/5.0 TsukuyomiReleaseCheck']
    if state['resolve']:
        args += ['--resolve', state['resolve']]
    return run([*args, state['base_url'].rstrip('/') + path])


def english_response(path):
    # Do not let a CDN hit, client routing or following a redirect disguise an
    # unserved document. No cookies, headers, or document content are logged.
    raw = run(['curl', '--disable', '--noproxy', '*', '--silent', '--show-error', '--http1.1',
               '--connect-timeout', '3', '--max-time', '15', '--resolve', ENGLISH_RESOLVE,
               '-H', 'Sec-Fetch-Mode: navigate', '--dump-header', '-', '--write-out',
               '\n%{http_code}\n%{redirect_url}', ENGLISH_BASE + path])
    response, code, destination = raw.rsplit(b'\n', 2)
    head, _, body = response.partition(b'\r\n\r\n')
    return int(code), head.lower(), body, destination


def verify_english_origin(state):
    if state['status'] != 'active' or not state.get('translation') or state['base_url'].rstrip('/') != ENGLISH_BASE:
        return
    require(state.get('english_routes') and state['resolve'] == ENGLISH_RESOLVE,
            'Missing English route preparation')
    for name in ('pages', 'about', 'picks', 'mine', 'online', 'admin/account-deletions'):
        status, headers, content, _ = english_response('/' + name)
        require(status == 200, 'English origin response for /' + name + ': ' + str(status))
        if name in ('pages', 'about', 'picks'):
            require(b'data-seo-fallback' in content and (ENGLISH_BASE + '/' + name).encode() in content
                    and b'content-language: en' in headers, 'Missing English public document: ' + name)
        else:
            require(b'x-robots-tag: noindex' in headers and b'private, no-store' in headers
                    and hashlib.sha256(content).hexdigest() == state['index_after'],
                    'Missing private English shell or headers: ' + name)
    status, _, _, destination = english_response('/atelier?show=1')
    require(status == 301 and destination == (ENGLISH_BASE + '/pixel?show=1').encode(),
            'English pixel shortcut must preserve its query')
    print('English routes verified at origin including SEO, noindex and pixel redirect')


def frontend_entry_references(html):
    class Entries(HTMLParser):
        def __init__(self):
            super().__init__()
            self.in_head = False
            self.references = []

        def handle_starttag(self, tag, attrs):
            values = dict(attrs)
            if tag == 'head':
                self.in_head = True
            if not self.in_head:
                return
            if tag == 'script' and values.get('type') == 'module' and values.get('src'):
                self.references.append(values['src'])
            if tag == 'link' and values.get('rel') in ('stylesheet', 'modulepreload') and values.get('href'):
                self.references.append(values['href'])

        def handle_endtag(self, tag):
            if tag == 'head':
                self.in_head = False

    parser = Entries()
    parser.feed(html.decode('utf-8'))
    return sorted(parser.references)


def check_extra_entries(state, phase, mixed=False):
    for name, hashes in state.get('extra_entries', {}).items():
        target = Path(state['frontend_real']) / name
        require(not target.is_symlink() and not target.parent.is_symlink(), 'Frontend entry became a symlink: ' + name)
        current = sha(target) if target.exists() else None
        expected = (hashes['before'], hashes['after']) if mixed else (hashes[phase],)
        require(current in expected, 'Frontend entry changed outside this release: ' + name)


def verify(state, attempts=15):
    require(state['status'] in ('active', 'rolled_back'), 'Only an activated or rolled-back release can be verified')
    check_frontend_target(state)
    verify_retained(state)
    expected = state['index_before'] if state['status'] == 'rolled_back' else state['index_after']
    require(sha(Path(state['frontend_real']) / 'index.html') == expected, 'Frontend entry does not match this release')
    check_extra_entries(state, 'before' if state['status'] == 'rolled_back' else 'after')
    verify_resources(state)
    verify_brand(state)
    verify_retired_artwork(state)
    check_translation(state, 'before' if state['status'] == 'rolled_back' else 'after')
    check_english_routes(state, 'before' if state['status'] == 'rolled_back' else 'after')
    if state.get('translation'):
        translation_health(state['translation']['unit'])
    for attempt in range(attempts):
        try:
            if state.get('runtime_sha256'):
                root = Path(state['root'])
                interpreter = state['dependencies']['prior_node'] if state['status'] == 'rolled_back' else str(root / RUNTIME_BIN / 'node')
                require(active_interpreter(root) == interpreter, 'Unexpected API Node interpreter')
            health = json.loads(fetch(state, '/api/health'))
            require(health.get('status') == 'ok', 'API health response is not ok')
            html = fetch(state, '/?release-check=' + expected[:16])
            if hashlib.sha256(html).hexdigest() != expected:
                # Public documents may compose metadata and an inert noscript
                # fallback around the unchanged app shell. Require the exact
                # current module/style entry set rather than a full-body hash.
                require(b'data-seo-fallback' in html and b'<noscript>' in html,
                        'HTTP frontend entry is stale or incorrect')
                current_entries = frontend_entry_references((Path(state['frontend_real']) / 'index.html').read_bytes())
                require(current_entries and frontend_entry_references(html) == current_entries,
                        'HTTP frontend resource entries are stale or incorrect')
            # Only hashed build assets live in frontend_real. Static icons/media
            # are served from the resource root (or an upstream on overseas).
            # Their local contents remain covered by verify_resources above.
            entries = frontend_entry_references(html)
            if not entries and hashlib.sha256(html).hexdigest() == expected:
                entries = [value.decode() for value in re.findall(rb'(?:src|href)="(/assets/[^"?]+)', html)]
            references = [reference.encode() for reference in entries
                          if reference.count('/') == 2 and ASSET_NAME.fullmatch(reference.rsplit('/', 1)[1])]
            require(references, 'Frontend has no built asset references')
            for reference in set(references):
                name = reference.decode().lstrip('/')
                require(hashlib.sha256(fetch(state, '/' + name)).hexdigest() == sha(Path(state['frontend_real']) / name), 'HTTP asset mismatch: ' + name)
            for name, hashes in state.get('extra_entries', {}).items():
                entry_hash = hashes['before' if state['status'] == 'rolled_back' else 'after']
                if entry_hash is None:
                    continue
                entry = fetch(state, '/' + name + '?release-check=' + entry_hash[:16])
                require(hashlib.sha256(entry).hexdigest() == entry_hash, 'HTTP frontend entry mismatch: ' + name)
                for reference in frontend_entry_references(entry):
                    require(reference.startswith('/assets/') and ASSET_NAME.fullmatch(reference.rsplit('/', 1)[-1]),
                            'Unexpected frontend entry reference: ' + reference)
                    require(hashlib.sha256(fetch(state, reference)).hexdigest() == sha(Path(state['frontend_real']) / reference.lstrip('/')),
                            'HTTP asset mismatch: ' + reference)
            for name, hashes in state.get('brand', {}).get('files', {}).items():
                expected_hash = hashes['before' if state['status'] == 'rolled_back' else 'after']
                if expected_hash is not None:
                    require(hashlib.sha256(fetch(state, '/' + name + '?release=' + expected_hash[:16])).hexdigest() == expected_hash,
                            'HTTP brand asset mismatch: ' + name)
            verify_english_origin(state)
            print('Health, frontend assets and protected resources verified:', state['site'])
            return
        except (RuntimeError, subprocess.CalledProcessError, ValueError) as error:
            if attempt + 1 == attempts:
                raise RuntimeError('Release verification failed: ' + str(error)) from error
            time.sleep(2)


def rollback(state):
    if state['status'] == 'rolled_back':
        verify(state)
        return
    if state['status'] == 'prepared':
        print('No active change to roll back:', state['site'])
        return
    require(state['status'] in ('activating', 'active'), 'Cannot roll back this release state')
    check_frontend_target(state)
    require(sha(Path(state['frontend_real']) / 'index.html') in (state['index_before'], state['index_after']),
            'Refusing rollback over a newer or manually edited frontend entry')
    check_extra_entries(state, 'before', mixed=True)
    verify_brand(state, mixed=True)
    verify_retired_artwork(state, mixed=True)
    check_translation(state, 'before', mixed=True)
    check_english_routes(state, 'before', mixed=True)
    if publishes_code(state):
        head = git(state['root'], 'rev-parse', 'HEAD').decode().strip()
        require(head in (state['before'], state['target']), 'Refusing rollback over a newer server commit')
        if 'alignment' in state:
            restore_alignment(state)
        elif state['paths']:
            # Restore only the allowlisted code paths, never the whole worktree.
            git(state['root'], 'restore', '--source=' + state['before'], '--staged', '--worktree', '--', *state['paths'])
        git(state['root'], 'update-ref', 'HEAD', state['before'], head)
        patch = Path(state['state_dir']) / 'server-edits.patch'
        if patch.stat().st_size:
            git(state['root'], 'apply', str(patch))
        shutil.copy2(Path(state['state_dir']) / 'git-index.before', state['git_index'])
        rollback_dependencies(state)
    publish_brand(state, rollback=True)
    publish_retired_artwork(state, rollback=True)
    for name, hashes in state.get('extra_entries', {}).items():
        if hashes['before'] is None:
            (Path(state['frontend_real']) / name).unlink(missing_ok=True)
        else:
            backup = Path(state['state_dir']) / 'entries.before' / name
            require(sha(backup) == hashes['before'], 'Frontend entry backup changed: ' + name)
            copy_atomic(backup, Path(state['frontend_real']) / name)
    copy_atomic(Path(state['state_dir']) / 'index.before.html', Path(state['frontend_real']) / 'index.html')
    publish_translation(state, rollback=True)
    publish_english_routes(state, rollback=True)
    restart(state)
    state['status'] = 'rolled_back'
    save(state)
    # New hashed files are intentionally retained. No user data or media is deleted.
    verify(state)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=('prepare', 'activate', 'verify', 'rollback', 'check-git'))
    parser.add_argument('--state')
    parser.add_argument('--site', choices=('domestic', 'overseas'))
    parser.add_argument('--root')
    parser.add_argument('--frontend')
    parser.add_argument('--artifact')
    parser.add_argument('--bundle')
    parser.add_argument('--translation-source', help='Publish the reviewed English renderer and its public copy')
    parser.add_argument('--commit')
    parser.add_argument('--before', default='HEAD~1')
    parser.add_argument('--base-url')
    parser.add_argument('--resolve', default='')
    parser.add_argument('--extra-resource', action='append', default=[])
    parser.add_argument('--frontend-only', action='store_true', help='Publish built frontend files while preserving the existing server checkout and dependencies')
    parser.add_argument('--environment-release', action='store_true', help='Stage locked dependencies with verbatim rollback of the prior tree')
    parser.add_argument('--align-postgres', action='store_true',
                        help='Align a pre-PostgreSQL Git index only after verifying the active 061-pg-1 site')
    parser.add_argument('--runtime-archive', help='Prebuilt, version-pinned Node and native dependencies')
    parser.add_argument('--runtime-sha256', help='Expected archive digest from the CI build job')
    parser.add_argument('--brand-artifact', help='Explicitly publish only six approved favicon/manifest/icon files, with hash checks and rollback')
    parser.add_argument('--retire-room-artwork', action='store_true', help='Retire only the two hash-pinned obsolete Room illustrations, with backups and rollback')
    args = parser.parse_args()
    if args.command == 'check-git':
        check_git(args.root or '.', args.before, args.commit or 'HEAD', brand_release=bool(args.brand_artifact),
                  retire_room_artwork=args.retire_room_artwork)
        return
    require(args.state, '--state is required')
    parent = Path(args.state).absolute().parent
    parent.mkdir(parents=True, exist_ok=True)
    with (parent / '.release.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if args.command == 'prepare':
            require(all((args.site, args.root, args.frontend, args.artifact, args.base_url)), 'Missing prepare arguments')
            state = prepare(args)
        else:
            state = json.loads((Path(args.state) / 'state.json').read_text())
            if args.command == 'activate':
                activate(state)
            elif args.command == 'rollback':
                rollback(state)
            else:
                verify(state)
        print('Release state:', state['site'], state['status'])


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, subprocess.CalledProcessError, OSError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
