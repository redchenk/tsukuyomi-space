#!/usr/bin/python3
"""Domestic daily backups. Install as /srv/tsu-cn-pg/ops/native-backup.py."""
from contextlib import ExitStack
from datetime import date
import fcntl
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess

ROOT = Path('/var/backups/tsukuyomi-space/postgresql')
ADMIN = '/srv/tsu-cn-pg/ops/admin'
ARCHIVE = '/usr/local/lib/tsukuyomi-archive/archive.py'


def snapshots(root, today):
    result = {}
    for path in sorted(root.glob('site-????-??-??.dump')):
        try:
            day = date.fromisoformat(path.stem[5:])
        except ValueError:
            continue
        if day > today or path.name != f'site-{day.isoformat()}.dump':
            continue
        if path.is_symlink() or not path.is_file() or path.stat().st_size == 0:
            raise ValueError('Invalid daily snapshot: ' + path.name)
        result[day] = path
    return result


def rotate(root, today, arch):
    daily = snapshots(root, today)
    if today not in daily:
        raise RuntimeError('Missing current snapshot')
    # Keep seven successful dates even after gaps. A month closes with its last good dump.
    monthly = {(day.year, day.month): day for day in sorted(daily)}
    keep = set(sorted(daily)[-7:]) | set(monthly.values())
    for day in sorted(daily, reverse=True):
        path = daily[day]
        receipt = arch.receipt_path(path)
        if receipt.is_symlink():
            raise ValueError('Unexpected receipt link')
        if not receipt.is_file():
            arch.archive(path, False)
    # Re-read, decrypt and compare the remote copy before releasing any local file.
    for day in sorted(set(daily) - keep):
        path = daily[day]
        receipt = arch.receipt_path(path)
        if receipt.is_file() and not receipt.is_symlink():
            arch.archive(path, True)


def daily_backup(root, today, arch):
    dump = root / f'site-{today.isoformat()}.dump'
    if dump.exists():
        return
    if shutil.disk_usage(root).free < 800 * 1024**2:
        raise RuntimeError('Insufficient room for daily PostgreSQL backup')
    stage = dump.with_suffix('.partial')
    if stage.is_symlink():
        raise ValueError('Unexpected partial dump link')
    with stage.open('wb') as dest:
        subprocess.run([ADMIN, 'pg_dump', '-U', 'postgres', '-Fc', '-Z', '3', '-d', 'site_live'],
                       stdin=subprocess.DEVNULL, stdout=dest, check=True)
        dest.flush()
        os.fsync(dest.fileno())
    with stage.open('rb') as src:
        subprocess.run([ADMIN, 'pg_restore', '--file=/dev/null'], stdin=src, check=True)
    os.replace(stage, dump)
    arch.sync_parent(dump)
    print('Native PostgreSQL dump read in full:', dump.name, dump.stat().st_size, flush=True)


def main():
    os.umask(0o077)
    ROOT.mkdir(mode=0o700, exist_ok=True)
    spec = importlib.util.spec_from_file_location('domestic_existing_archive', ARCHIVE)
    arch = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(arch)
    with ExitStack() as scope:
        for name in ('tsu-cn-pg-backup', 'tsukuyomi-oss-archive', 'tsukuyomi-maintenance'):
            fd = scope.enter_context(open('/run/lock/' + name + '.lock', 'a'))
            fcntl.flock(fd, fcntl.LOCK_EX)
        today = date.today()
        daily_backup(ROOT, today, arch)
        rotate(ROOT, today, arch)


if __name__ == '__main__':
    main()
