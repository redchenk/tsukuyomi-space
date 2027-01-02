"""PostgreSQL retention and OSS transport checks, with no provider credentials."""
from datetime import date, timedelta
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock

DIR = Path(__file__).resolve().parents[1] / 'deploy/storage-archive'


def load(name):
    spec = importlib.util.spec_from_file_location(name, DIR / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


backup = load('native-backup')
archive = load('archive')


class DailyRetentionTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.today = date(2027, 1, 9)
        self.store = Mock(receipt_path=archive.receipt_path)
        self.store.archive.side_effect = self.verify

    def add(self, day):
        path = self.root / f'site-{day.isoformat()}.dump'
        path.write_bytes(b'PGDMP')
        return path

    def verify(self, path, release):
        receipt = archive.receipt_path(path)
        if release:
            self.assertTrue(receipt.exists())
            path.unlink()
        else:
            receipt.touch()

    def test_seven_latest_and_last_per_calendar_month(self):
        dates = [self.today - timedelta(days=n) for n in range(75)]
        for day in dates:
            self.add(day)
        untouched = [self.add(self.today + timedelta(days=1)), self.root / 'site-2026-13-31.dump',
                     self.root / 'other-2026-12-01.dump', self.root / 'site-2026-12-10.partial']
        for path in untouched:
            path.touch()
        backup.rotate(self.root, self.today, self.store)
        self.assertEqual(set(backup.snapshots(self.root, self.today)),
                         set(dates[:7]) | {date(2026, 12, 31), date(2026, 11, 30), date(2026, 10, 31)})
        self.assertTrue(all(p.exists() for p in untouched))
        self.store.reset_mock()
        backup.rotate(self.root, self.today, self.store)
        self.store.archive.assert_not_called()

    def test_gaps_keep_seven_actual_copies(self):
        for n in [0, 1, 3, 4, 5, 7, 8]:
            self.add(self.today - timedelta(days=n))
        backup.rotate(self.root, self.today, self.store)
        self.assertEqual(len(backup.snapshots(self.root, self.today)), 7)

    def test_missing_today_or_failed_upload_never_prunes(self):
        files = [self.add(self.today - timedelta(days=n)) for n in range(1, 11)]
        with self.assertRaises(RuntimeError):
            backup.rotate(self.root, self.today, self.store)
        self.store.archive.assert_not_called()
        files.append(self.add(self.today))
        self.store.archive.side_effect = RuntimeError('failed')
        with self.assertRaises(RuntimeError):
            backup.rotate(self.root, self.today, self.store)
        self.assertTrue(all(p.exists() for p in files))

    def test_no_receipt_means_no_delete(self):
        for n in range(10):
            self.add(self.today - timedelta(days=n))
        self.store.archive.side_effect = None
        backup.rotate(self.root, self.today, self.store)
        self.assertFalse(any(c.args[1] for c in self.store.archive.call_args_list))

    def test_transport_uses_active_node_as_site_user(self):
        command = archive.transport('read', 'a' * 64)
        self.assertEqual(command[:4], ['runuser', '-u', 'tsukuyomi', '--'])
        self.assertEqual(command[-4], '/var/www/tsukuyomi-space/node_modules/.tsukuyomi-runtime/bin/node')


if __name__ == '__main__':
    unittest.main()
