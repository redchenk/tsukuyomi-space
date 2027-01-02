import argparse
import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch


PROJECT = Path(__file__).resolve().parents[1]


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, PROJECT / 'deploy' / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


release = load('safe_release', 'safe-release.py')
retention = load('prune_releases', 'prune-release-backups.py')


class DeploymentSafetyTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / 'app'
        self.root.mkdir()
        self.front = self.root / 'dist/frontend'
        self.artifact = self.base / 'artifact'
        self.write(self.front / 'index.html', '<script src="/assets/main-old12345.js"></script>')
        self.write(self.front / 'assets/main-old12345.js', 'old script')
        self.write(self.artifact / 'index.html', '<script src="/assets/main-new12345.js"></script>')
        self.write(self.artifact / 'assets/main-new12345.js', 'new script')
        self.write(self.root / 'backend/server.js', 'old code')
        self.write(self.root / 'backend/hotfix.js', 'old hotfix')
        self.write(self.root / 'package.json', json.dumps({'scripts': {'build:web': 'vite build'}, 'dependencies': {}}))
        for name in ('assets/music/song.flac', 'assets/audio/speech.wav', 'models/character.moc3', 'lib/core.js'):
            self.write(self.root / name, 'original resource\n')
        self.write(self.root / '.gitignore', 'dist/\n')
        self.git('init', '-q')
        self.git('config', 'user.email', 'test@example.invalid')
        self.git('config', 'user.name', 'Deployment Test')
        self.git('add', '.')
        self.git('commit', '-qm', 'original')
        self.before = self.git('rev-parse', 'HEAD').decode().strip()

    def write(self, path, content):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)

    def git(self, *args):
        return release.git(self.root, *args)

    def candidate(self):
        self.write(self.root / 'backend/server.js', 'new code')
        self.write(self.root / 'backend/hotfix.js', 'preserved server fix')
        self.git('commit', '-qam', 'candidate')
        target = self.git('rev-parse', 'HEAD').decode().strip()
        self.git('branch', 'codex-deploy', target)
        bundle = self.base / 'candidate.bundle'
        self.git('bundle', 'create', str(bundle), 'refs/heads/codex-deploy')
        self.git('checkout', '--detach', self.before)
        self.write(self.root / 'backend/hotfix.js', 'preserved server fix')
        # Server resources can have local line-ending differences. Keep them.
        (self.root / 'lib/core.js').write_bytes(b'original resource\r\n')
        return target, bundle

    def prepare(self, environment_release=False, brand_artifact=None, retire_room_artwork=False):
        target, bundle = self.candidate()
        args = argparse.Namespace(state=str(self.base / 'backups/1-1-domestic'), site='domestic',
                                  root=str(self.root), frontend=str(self.front), artifact=str(self.artifact),
                                  bundle=str(bundle), commit=target, extra_resource=[],
                                  base_url='https://example.invalid', resolve='', environment_release=environment_release,
                                  brand_artifact=str(brand_artifact) if brand_artifact else None,
                                  retire_room_artwork=retire_room_artwork)
        return release.prepare(args)

    def mock_fetch(self, state, path):
        if path == '/api/health':
            return b'{"status":"ok"}'
        if path.startswith('/?'):
            return (Path(state['frontend_real']) / 'index.html').read_bytes()
        name = path.split('?', 1)[0].lstrip('/')
        root = state['root'] if name in release.BRAND_FILES else state['frontend_real']
        return (Path(root) / name).read_bytes()

    def frontend_args(self, **overrides):
        values = dict(state=str(self.base / 'backups/frontend-only'), site='domestic',
                      root=str(self.root), frontend=str(self.front), artifact=str(self.artifact),
                      bundle=None, commit='frontend-build-commit', extra_resource=[],
                      base_url='https://example.invalid', resolve='', frontend_only=True,
                      environment_release=False, brand_artifact=None, retire_room_artwork=False)
        values.update(overrides)
        return argparse.Namespace(**values)

    def renderer_fixture(self):
        home = self.base.resolve() / 'renderer'
        self.write(home / 'service.py', '# baseline')
        self.write(home / 'seo-pages-en.json', '{}')
        self.write(home / 'cache/translations.sqlite3', 'operator data')
        os.chmod(home / 'service.py', 0o640)
        files = {}
        for name, (relative, _, expected) in release.TRANSLATION_FILES.items():
            self.assertEqual(release.sha(PROJECT / relative), expected)
            files[name] = (relative, release.sha(home / name), expected)
        for name, value in [('TRANSLATION_HOME', home), ('TRANSLATION_FILES', files)]:
            context = patch.object(release, name, value)
            context.start()
            self.addCleanup(context.stop)
        for name, value in [('translation_unit', 'tsukuyomi-translation.service'), ('translation_health', None)]:
            context = patch.object(release, name, return_value=value)
            context.start()
            self.addCleanup(context.stop)
        return home, self.frontend_args(site='overseas', frontend_only=False, translation_source=PROJECT)

    def english_route_fixture(self):
        _, args = self.renderer_fixture()
        vhost = self.base.resolve() / 'conf.d/tsukuyomi-space.com.conf'
        original = (PROJECT / 'deploy/overseas-openresty.conf').read_text()
        self.assertEqual(original.count(release.ENGLISH_LOCATIONS), 1)
        text = original.replace(release.ENGLISH_LOCATIONS, '    # Local issuer and callback configuration')
        self.write(vhost, text)
        os.chmod(vhost, 0o640)
        for name, value in [('ENGLISH_ROOT', self.front.resolve()), ('ENGLISH_VHOST', vhost)]:
            context = patch.object(release, name, value)
            context.start()
            self.addCleanup(context.stop)
        return args, vhost, text

    def test_only_reviewed_english_locations_are_added_and_restored_with_the_renderer(self):
        args, host, original = self.english_route_fixture()
        with patch.object(release, 'validate_openresty') as validate, \
                patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            state = release.prepare(args)
            self.assertEqual(host.read_text(), original)
            release.activate(state)
            self.assertEqual(host.read_text().replace('\n\n' + release.ENGLISH_LOCATIONS, ''), original)
            self.assertEqual(host.stat().st_mode & 0o777, 0o640)
            self.assertEqual(release.english_vhost_text(host.read_text()), host.read_text())
            validate.assert_called_with(release.sha(host), reload=True)
            release.rollback(state)
            self.assertEqual(host.read_text(), original)
            validate.assert_called_with(release.sha(host), reload=True)

    def test_linked_english_root_is_managed_and_cannot_be_retargeted(self):
        args, host, original = self.english_route_fixture()
        front = self.base.resolve() / 'served'
        front.symlink_to(self.front.resolve(), target_is_directory=True)
        args.frontend = str(front)
        with patch.object(release, 'ENGLISH_ROOT', front), patch.object(release, 'validate_openresty'), \
                patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            state = release.prepare(args)
            self.assertIn('english_routes', state)
            self.assertEqual(state['frontend_real'], str(self.front.resolve()))
            release.activate(state)
            self.assertIn(release.ENGLISH_LOCATIONS, host.read_text())
            front.unlink()
            front.symlink_to(self.base.resolve(), target_is_directory=True)
            with self.assertRaisesRegex(RuntimeError, 'outside release'):
                release.check_english_routes(state, 'after')
            front.unlink()
            front.symlink_to(self.front.resolve(), target_is_directory=True)
            release.rollback(state)
            self.assertEqual(host.read_text(), original)

    def test_production_origin_verifies_every_route_and_rejects_404s_or_unprotected_shells(self):
        state = dict(status='active', translation=True, english_routes=True, base_url=release.ENGLISH_BASE,
                     resolve=release.ENGLISH_RESOLVE, index_after=hashlib.sha256(b'current').hexdigest())
        def response(path):
            if path == '/atelier?show=1':
                return 301, b'', b'', (release.ENGLISH_BASE+'/pixel?show=1').encode()
            if path in ('/pages', '/about', '/picks'):
                return 200, b'content-language: en', b'data-seo-fallback '+(release.ENGLISH_BASE+path).encode(), b''
            return 200, b'x-robots-tag: noindex, follow\r\ncache-control: private, no-store', b'current', b''
        with patch.object(release, 'english_response', side_effect=response) as probe:
            release.verify_english_origin(state)
            self.assertEqual(probe.call_count, 7)
        for failed, bad in [('/about', (404, b'', b'', b'')), ('/mine', (200, b'', b'current', b'')),
                            ('/atelier?show=1', (301, b'', b'', b'https://tsukuyomi-space.com/pixel'))]:
            with patch.object(release, 'english_response', side_effect=lambda path: bad if path == failed else response(path)):
                with self.assertRaises(RuntimeError):
                    release.verify_english_origin(state)
        with patch.object(release, 'run', return_value=b'HTTP/1.1 200 OK\r\nKey: value\r\n\r\ntext\n200\n'):
            self.assertEqual(release.english_response('/mine'), (200, b'http/1.1 200 ok\r\nkey: value', b'text', b''))

    def test_production_translation_cannot_silently_skip_route_setup(self):
        _, args = self.renderer_fixture()
        args.base_url = release.ENGLISH_BASE
        args.resolve = release.ENGLISH_RESOLVE
        with patch.object(release, 'ENGLISH_ROOT', self.base / 'different'), self.assertRaisesRegex(RuntimeError, 'pinned live'):
            release.prepare(args)

    def test_english_config_validation_failure_immediately_restores_previous_routes(self):
        args, host, original = self.english_route_fixture()
        with patch.object(release, 'validate_openresty', side_effect=[None, RuntimeError('invalid config'), None]), \
                patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            state = release.prepare(args)
            with self.assertRaisesRegex(RuntimeError, 'invalid config'):
                release.activate(state)
            self.assertEqual(host.read_text(), original)
            release.rollback(state)

    def test_renderer_gateway_failures_can_serve_the_app_but_unknown_paths_still_return_404(self):
        current = (PROJECT / 'deploy/overseas-openresty.conf').read_text()
        self.assertEqual(release.english_vhost_text(current), current)
        self.assertNotIn('404', release.ENGLISH_HANDLER)
        for prior in ('', release.ENGLISH_COLLECTIONS):
            old = current.replace(release.ENGLISH_LOCATIONS, prior).replace(
                '\n' + release.ENGLISH_HANDLER, '').replace(release.ENGLISH_CHAIN, release.ENGLISH_DISPATCH)
            result = release.english_vhost_text(old)
            self.assertEqual(result.count(release.ENGLISH_LOCATIONS), 1)
            self.assertEqual(result.count(release.ENGLISH_HANDLER), 1)
            self.assertEqual(result.count(release.ENGLISH_CHAIN), 2)
            self.assertEqual(release.english_vhost_text(result), result)

    def test_existing_english_route_or_target_drift_fails_closed(self):
        args, host, original = self.english_route_fixture()
        with self.assertRaisesRegex(RuntimeError, 'manual reconciliation'):
            release.english_vhost_text(original + '\n    location = /mine { return 444; }\n')
        with patch.object(release, 'validate_openresty'):
            state = release.prepare(args)
            self.write(host, original + '\n# operator edit\n')
            with self.assertRaisesRegex(RuntimeError, 'outside release'):
                release.activate(state)
            self.assertEqual(host.read_text(), original + '\n# operator edit\n')
            host.unlink()
            host.symlink_to(self.front / 'index.html')
            with self.assertRaisesRegex(RuntimeError, 'regular overseas'):
                release.check_english_routes(state, 'before')

    def test_english_config_requires_the_correct_mount_and_successful_syntax_check(self):
        with patch.object(release.subprocess, 'check_output') as output, patch.object(release.subprocess, 'run') as run:
            output.side_effect = [b'1Panel-openresty-TEST', b'other  file']
            with self.assertRaisesRegex(RuntimeError, 'mount changed'):
                release.validate_openresty('known', reload=True)
            run.assert_not_called()
            output.side_effect = [b'1Panel-openresty-TEST', b'known  file']
            run.return_value.returncode = 1
            with self.assertRaisesRegex(RuntimeError, 'validate or reload'):
                release.validate_openresty('known', reload=True)
            self.assertEqual(run.call_count, 1)
            self.assertEqual(run.call_args.args[0][-1], '-t')

    def test_renderer_upgrade_and_rollback_preserve_cache_and_permissions(self):
        home, args = self.renderer_fixture()
        state = release.prepare(args)
        with patch.object(release.subprocess, 'check_call') as commands, patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
            self.assertEqual((home / 'service.py').read_bytes(), (PROJECT / 'deploy/overseas-translation-service.py').read_bytes())
            self.assertEqual((home / 'service.py').stat().st_mode & 0o777, 0o640)
            self.assertEqual((home / 'seo-pages-en.json').read_bytes(), (PROJECT / 'shared/seo-pages-en.json').read_bytes())
            release.rollback(state)
            self.assertEqual(commands.call_count, 2)
            commands.assert_called_with(['systemctl', 'restart', 'tsukuyomi-translation.service'], timeout=60)
        self.assertEqual((home / 'service.py').read_text(), '# baseline')
        self.assertEqual((home / 'seo-pages-en.json').read_text(), '{}')
        self.assertEqual((home / 'cache/translations.sqlite3').read_text(), 'operator data')

    def test_renderer_is_not_restarted_when_already_current(self):
        home, args = self.renderer_fixture()
        for name, (relative, _, _) in release.TRANSLATION_FILES.items():
            shutil.copy2(PROJECT / relative, home / name)
        with patch.object(release.subprocess, 'check_call') as commands, patch.object(release, 'fetch', side_effect=self.mock_fetch):
            state = release.prepare(args)
            release.activate(state)
            release.rollback(state)
            commands.assert_not_called()

    def test_renderer_partial_activation_and_failure_can_be_rolled_back(self):
        home, args = self.renderer_fixture()
        state = release.prepare(args)
        with patch.object(release.subprocess, 'check_call') as commands, patch.object(release, 'fetch', side_effect=self.mock_fetch):
            commands.side_effect = [subprocess.CalledProcessError(1, 'restart'), None]
            with self.assertRaises(subprocess.CalledProcessError):
                release.activate(state)
            self.assertEqual(state['status'], 'activating')
            # Also tolerate just one of the two atomic replacements.
            self.write(home / 'seo-pages-en.json', '{}')
            release.rollback(state)
        self.assertEqual((home / 'service.py').read_text(), '# baseline')
        self.assertEqual(state['status'], 'rolled_back')

    def test_renderer_rejects_unrelated_targets_and_unknown_versions(self):
        home, args = self.renderer_fixture()
        for site in ('domestic', 'overseas'):
            with self.assertRaisesRegex(RuntimeError, 'full overseas'):
                release.prepare(self.frontend_args(site=site, translation_source=PROJECT))
        self.write(home / 'service.py', '# manual edit')
        with self.assertRaisesRegex(RuntimeError, 'Unrecognized renderer'):
            release.prepare(args)
        self.assertEqual((home / 'service.py').read_text(), '# manual edit')

    def test_renderer_rejects_symlinks_or_concurrent_changes(self):
        home, args = self.renderer_fixture()
        state = release.prepare(args)
        script = home / 'service.py'
        self.write(script, '# changed')
        with self.assertRaisesRegex(RuntimeError, 'outside release'):
            release.activate(state)
        script.unlink()
        script.symlink_to(Path(state['state_dir']) / 'translation.before/service.py')
        with self.assertRaisesRegex(RuntimeError, 'regular renderer'):
            release.activate(state)
        self.assertEqual(state['status'], 'prepared')

    def test_renderer_checks_staged_files_before_replacing_either(self):
        home, args = self.renderer_fixture()
        state = release.prepare(args)
        self.write(Path(args.state) / 'translation.after/seo-pages-en.json', '{}')
        with self.assertRaisesRegex(RuntimeError, 'candidate changed'):
            release.activate(state)
        self.assertEqual((home / 'service.py').read_text(), '# baseline')
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.rollback(state)

    def test_renderer_requires_one_matching_service(self):
        units = b'tsukuyomi-api.service loaded active running\ntsukuyomi-translation.service loaded active running\n'
        renderer = b'{ path=/opt/tsukuyomi-translation/venv/bin/python ; argv[]=/opt/tsukuyomi-translation/venv/bin/python /opt/tsukuyomi-translation/service.py ; }\n'
        with patch.object(release, 'run', side_effect=[units, b'other', renderer]):
            self.assertEqual(release.translation_unit(), 'tsukuyomi-translation.service')
        with patch.object(release, 'run', side_effect=[units, renderer, renderer]):
            with self.assertRaisesRegex(RuntimeError, 'unique English'):
                release.translation_unit()

    def test_frontend_release_and_rollback_preserve_dirty_checkout_and_runtime(self):
        self.write(self.root / 'backend/server.js', 'staged production fix')
        self.git('add', 'backend/server.js')
        self.write(self.root / 'backend/server.js', 'unstaged production fix')
        untouched = {'backend/server.js', 'backend/untracked.js', 'src/page.vue',
                     'node_modules/native/build.node', '.env', 'data/fixture.db', '.git/index'}
        for name in untouched - {'backend/server.js', '.git/index'}:
            self.write(self.root / name, 'existing ' + name)
        before = {name: (self.root / name).read_bytes() for name in untouched}
        head = self.git('rev-parse', 'HEAD')
        with patch.object(release, 'git', side_effect=AssertionError('Frontend publication must not operate on Git')), \
                patch.object(release, 'prepare_dependencies', side_effect=AssertionError('Must preserve dependencies')), \
                patch.object(release.subprocess, 'check_call') as commands, \
                patch.object(release, 'fetch', side_effect=self.mock_fetch):
            state = release.prepare(self.frontend_args())
            release.activate(state)
            self.assertEqual((self.front / 'index.html').read_bytes(), (self.artifact / 'index.html').read_bytes())
            release.rollback(state)
        self.assertIn('main-old12345.js', (self.front / 'index.html').read_text())
        self.assertEqual({name: (self.root / name).read_bytes() for name in untouched}, before)
        self.assertEqual(self.git('rev-parse', 'HEAD'), head)
        self.assertEqual([call.args[0] for call in commands.call_args_list],
                         [['pm2', 'reload', 'tsukuyomi-api']] * 2)

    def test_frontend_release_rejects_dependency_and_protected_resource_flags(self):
        for options in ({'environment_release': True}, {'brand_artifact': 'brand'}, {'retire_room_artwork': True}):
            with self.subTest(options=options), self.assertRaisesRegex(RuntimeError, 'Frontend-only releases cannot'):
                release.prepare(self.frontend_args(**options))
        self.assertFalse((self.base / 'backups/frontend-only').exists())

    def test_frontend_extra_entry_update_and_rollback(self):
        self.write(self.front / 'compat/index.html', '<h1>previous probe</h1>')
        self.write(self.artifact / 'compat/index.html', '<script type="module" src="/assets/main-new12345.js"></script>')
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            state = release.prepare(self.frontend_args())
            release.activate(state)
            self.assertEqual((self.front / 'compat/index.html').read_bytes(), (self.artifact / 'compat/index.html').read_bytes())
            release.rollback(state)
        self.assertEqual((self.front / 'compat/index.html').read_text(), '<h1>previous probe</h1>')

    def test_frontend_new_entry_rollback_preserves_unrelated_files(self):
        self.write(self.front / 'compat/operator.txt', 'keep this')
        self.write(self.artifact / 'compat/index.html', '<h1>new probe</h1>')
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            state = release.prepare(self.frontend_args())
            release.activate(state)
            release.rollback(state)
        self.assertFalse((self.front / 'compat/index.html').exists())
        self.assertEqual((self.front / 'compat/operator.txt').read_text(), 'keep this')

    def test_frontend_extra_entry_blocks_concurrent_edits_and_symlink(self):
        self.write(self.artifact / 'compat/index.html', '<h1>new probe</h1>')
        state = release.prepare(self.frontend_args())
        self.write(self.front / 'compat/index.html', 'operator edit')
        with self.assertRaisesRegex(RuntimeError, 'changed outside this release'):
            release.activate(state)
        state['status'] = 'activating'
        with self.assertRaisesRegex(RuntimeError, 'changed outside this release'):
            release.rollback(state)
        shutil.rmtree(self.front / 'compat')
        (self.front / 'compat').symlink_to(self.base, target_is_directory=True)
        with self.assertRaisesRegex(RuntimeError, 'symlink'):
            release.frontend_files(self.artifact, self.front)

    def test_reading_guide_is_atomic_and_rejects_html(self):
        guide = self.artifact / 'llms.txt'
        self.write(guide, '# Tsukuyomi Space\n\n<script>not a guide</script>')
        with self.assertRaisesRegex(RuntimeError, 'plain text public guide'):
            release.frontend_files(self.artifact, self.front)
        self.write(guide, '# Tsukuyomi Space\n\n## Wiki\n')
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            state = release.prepare(self.frontend_args())
            release.activate(state)
            self.assertEqual((self.front / 'llms.txt').read_bytes(), guide.read_bytes())
            release.rollback(state)
        self.assertFalse((self.front / 'llms.txt').exists())

    def platform_gzip(self, data=b'new script'):
        name = 'assets/main-new12345.js'
        self.write(self.front / name, 'new script')
        src, dst = (root / (name + '.gz') for root in (self.artifact, self.front))
        encoded = gzip.compress(data, compresslevel=9, mtime=0)
        src.write_bytes(encoded[:9] + b'\x03' + encoded[10:])
        dst.write_bytes(encoded[:9] + b'\x13' + encoded[10:])
        return src, dst

    def test_gzip_os_byte_only_preserves_immutable_asset_through_rollback(self):
        src, dst = self.platform_gzip()
        before = dst.read_bytes()
        self.assertNotEqual(before, src.read_bytes())
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            state = release.prepare(self.frontend_args())
            release.activate(state)
            release.verify(state, attempts=1)
            self.assertEqual(dst.read_bytes(), before)
            release.rollback(state)
            self.assertEqual(dst.read_bytes(), before)

    def test_gzip_os_byte_still_requires_matching_original_and_valid_payload(self):
        for data in (b'old script', b'new script' + b'x' * 1000000, b'new'):
            with self.subTest(length=len(data)), self.assertRaisesRegex(RuntimeError, 'different content'):
                self.platform_gzip(data)
                release.frontend_files(self.artifact, self.front)
        src, dst = self.platform_gzip()
        for path in (src, dst):
            path.write_bytes(path.read_bytes()[:-1])
        with self.assertRaisesRegex(RuntimeError, 'different content'):
            release.frontend_files(self.artifact, self.front)
        src, dst = self.platform_gzip()
        dst.with_suffix('').unlink()
        with self.assertRaisesRegex(RuntimeError, 'different content'):
            release.frontend_files(self.artifact, self.front)

    def test_gzip_other_changes_after_prepare_block_activation(self):
        src, dst = self.platform_gzip()
        state = release.prepare(self.frontend_args())
        for offset in (4, 9, 12, -1):
            with self.subTest(offset=offset), self.assertRaisesRegex(RuntimeError, 'different content'):
                data = bytearray(src.read_bytes())
                data[offset] ^= 1
                dst.write_bytes(data)
                release.activate(state)
        self.assertEqual(state['status'], 'prepared')

    def test_frontend_entry_allowlist_rejects_other_html(self):
        self.write(self.artifact / 'compat/other.html', 'not allowlisted')
        with self.assertRaisesRegex(RuntimeError, 'Only allowlisted HTML'):
            release.frontend_files(self.artifact, self.front)

    def test_frontend_release_still_blocks_resource_changes_before_activation(self):
        state = release.prepare(self.frontend_args())
        self.write(self.root / 'assets/music/song.flac', 'changed during preparation')
        with self.assertRaises(RuntimeError), patch.object(release.subprocess, 'check_call') as commands:
            release.activate(state)
        commands.assert_not_called()
        self.assertIn('main-old12345.js', (self.front / 'index.html').read_text())

    def test_frontend_verification_failure_can_restore_the_previous_entry(self):
        state = release.prepare(self.frontend_args())
        with patch.object(release.subprocess, 'check_call'), \
                patch.object(release, 'verify', side_effect=RuntimeError('health failed')):
            with self.assertRaisesRegex(RuntimeError, 'health failed'):
                release.activate(state)
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.rollback(state)
        self.assertEqual(state['status'], 'rolled_back')
        self.assertIn('main-old12345.js', (self.front / 'index.html').read_text())

    def test_overseas_frontend_release_does_not_reload_an_api_process(self):
        state = release.prepare(self.frontend_args(site='overseas'))
        with patch.object(release.subprocess, 'check_call') as commands, patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
            release.rollback(state)
        commands.assert_not_called()

    def brand_candidate(self):
        source = self.base / 'brand'
        for name in release.BRAND_FILES:
            data = (b'\x89PNG\r\n\x1a\n' if name.endswith('.png') else
                    b'\x00\x00\x01\x00' if name.endswith('.ico') else b'{"name":"old"}')
            (self.root / name).parent.mkdir(parents=True, exist_ok=True)
            (self.root / name).write_bytes(data)
        self.git('add', '.')
        self.git('commit', '-qm', 'original icons')
        self.before = self.git('rev-parse', 'HEAD').decode().strip()
        for name in release.BRAND_FILES:
            data = (self.root / name).read_bytes()
            data = data + b'new' if not name.endswith('.webmanifest') else b'{"name":"new"}'
            (self.root / name).write_bytes(data)
            (source / name).parent.mkdir(parents=True, exist_ok=True)
            (source / name).write_bytes(data)
        return source

    def test_explicit_brand_release_and_rollback_preserve_other_resources(self):
        source = self.brand_candidate()
        expected = {name: self.git('show', self.before + ':' + name) for name in release.BRAND_FILES}
        state = self.prepare(brand_artifact=source)
        original = release.resource_manifest(self.root, 'domestic', brand_release=True)
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
            for name in release.BRAND_FILES:
                self.assertEqual((self.root / name).read_bytes(), (source / name).read_bytes())
            release.rollback(state)
        self.assertEqual(original, release.resource_manifest(self.root, 'domestic', brand_release=True))
        for name in release.BRAND_FILES:
            self.assertEqual((self.root / name).read_bytes(), expected[name])

    def test_brand_exception_is_explicit_and_cannot_include_music(self):
        source = self.brand_candidate()
        state = self.prepare(brand_artifact=source)
        with self.assertRaisesRegex(RuntimeError, 'protected/unmanaged'):
            release.check_git(self.root, state['before'], state['target'])
        self.write(source / 'assets/music/song.flac', 'forbidden')
        with self.assertRaisesRegex(RuntimeError, 'unexpected directory|exactly the six'):
            release.brand_files(source, self.root)
        self.write(self.root / 'assets/music/song.flac', 'changed')
        self.git('commit', '-qam', 'music change')
        with self.assertRaisesRegex(RuntimeError, 'protected/unmanaged'):
            release.check_git(self.root, self.before, 'HEAD', brand_release=True)

    def test_brand_release_rejects_preparation_tampering_and_symlink_parent(self):
        source = self.brand_candidate()
        state = self.prepare(brand_artifact=source)
        self.write(self.root / 'assets/icons/icon-32.png', 'operator edit')
        with self.assertRaisesRegex(RuntimeError, 'outside this release'):
            release.activate(state)
        shutil.rmtree(self.root / 'assets/icons')
        (self.root / 'assets/icons').symlink_to(source / 'assets/icons', target_is_directory=True)
        with self.assertRaisesRegex(RuntimeError, 'symlink'):
            release.verify_brand(state, mixed=True)

    def test_brand_rollback_never_overwrites_newer_operator_icons(self):
        source = self.brand_candidate()
        state = self.prepare(brand_artifact=source)
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
        self.write(self.root / 'favicon.ico', 'newer icon')
        with self.assertRaisesRegex(RuntimeError, 'outside this release'):
            release.rollback(state)
        self.assertEqual((self.root / 'favicon.ico').read_text(), 'newer icon')

    def test_brand_source_must_match_commit_and_have_valid_image_headers(self):
        source = self.brand_candidate()
        (source / 'favicon.ico').write_bytes(b'\x00\x00\x01\x00different')
        with self.assertRaisesRegex(RuntimeError, 'does not match requested commit'):
            self.prepare(brand_artifact=source)
        (source / 'assets/icons/icon-32.png').write_bytes(b'not a PNG')
        with self.assertRaisesRegex(RuntimeError, 'not PNG'):
            release.brand_files(source, self.root)

    def test_overseas_brand_release_rolls_back_preexisting_and_new_files(self):
        source = self.brand_candidate()
        self.write(self.front / 'favicon.ico', 'previous overseas favicon')
        args = argparse.Namespace(state=str(self.base / 'backups/icons-overseas'), site='overseas',
                                  root=str(self.front), frontend=str(self.front), artifact=str(self.artifact),
                                  bundle=None, commit=None, extra_resource=[], base_url='https://example.invalid',
                                  resolve='', brand_artifact=str(source))
        state = release.prepare(args)
        with patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
            release.rollback(state)
        self.assertEqual((self.front / 'favicon.ico').read_text(), 'previous overseas favicon')
        self.assertFalse((self.front / 'assets/icons/icon-32.png').exists())

    def retired_candidate(self):
        original = {name: ('original Room artwork ' + name).encode() for name in release.RETIRED_ROOM_ARTWORK}
        pins = {name: hashlib.sha256(data).hexdigest() for name, data in original.items()}
        guard = patch.dict(release.RETIRED_ROOM_ARTWORK, pins)
        guard.start()
        self.addCleanup(guard.stop)
        for name, data in original.items():
            self.write(self.root / name, data.decode())
        self.write(self.root / 'assets/images/room-bg.webp', 'still used by standalone Live2D')
        self.git('add', '.')
        self.git('commit', '-qm', 'original Room artwork')
        self.before = self.git('rev-parse', 'HEAD').decode().strip()
        for name in original:
            (self.root / name).unlink()
        return original

    def test_room_artwork_retirement_and_rollback_preserve_all_other_resources(self):
        original = self.retired_candidate()
        state = self.prepare(retire_room_artwork=True)
        resources = release.resource_manifest(self.root, 'domestic', retire_room_artwork=True)
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
            self.assertTrue(all(not (self.root / name).exists() for name in original))
            self.assertEqual(resources, release.resource_manifest(self.root, 'domestic', retire_room_artwork=True))
            release.rollback(state)
        self.assertEqual(resources, release.resource_manifest(self.root, 'domestic', retire_room_artwork=True))
        for name, data in original.items():
            self.assertEqual((self.root / name).read_bytes(), data)
        self.assertEqual(self.git('rev-parse', 'HEAD').decode().strip(), self.before)

    def test_room_artwork_exception_requires_flag_and_rejects_other_media(self):
        self.retired_candidate()
        state = self.prepare(retire_room_artwork=True)
        with self.assertRaisesRegex(RuntimeError, 'protected/unmanaged'):
            release.check_git(self.root, state['before'], state['target'])
        for name in ('assets/music/song.flac', 'assets/images/room-bg.webp'):
            with self.subTest(name=name):
                self.git('checkout', '--detach', state['before'])
                (self.root / name).unlink()
                self.git('commit', '-qam', 'unapproved deletion')
                with self.assertRaisesRegex(RuntimeError, 'protected/unmanaged'):
                    release.check_git(self.root, state['before'], 'HEAD', retire_room_artwork=True)

    def test_room_artwork_exception_rejects_replacement_or_different_original(self):
        self.retired_candidate()
        name = next(iter(release.RETIRED_ROOM_ARTWORK))
        self.git('checkout', '--detach', self.before)
        self.write(self.root / name, 'replacement artwork')
        self.git('commit', '-qam', 'replacement')
        with self.assertRaisesRegex(RuntimeError, 'only be deleted'):
            release.check_git(self.root, self.before, 'HEAD', retire_room_artwork=True)
        modified_before = self.git('rev-parse', 'HEAD').decode().strip()
        (self.root / name).unlink()
        self.git('commit', '-qam', 'remove modified artwork')
        with self.assertRaisesRegex(RuntimeError, 'approved original'):
            release.check_git(self.root, modified_before, 'HEAD', retire_room_artwork=True)

    def test_room_artwork_retirement_rejects_server_edit_and_symlink(self):
        self.retired_candidate()
        state = self.prepare(retire_room_artwork=True)
        name = next(iter(release.RETIRED_ROOM_ARTWORK))
        self.write(self.root / name, 'operator artwork edit')
        with self.assertRaisesRegex(RuntimeError, 'existing server edit'):
            release.retired_artwork_files(self.root)
        with self.assertRaisesRegex(RuntimeError, 'outside this release'):
            release.activate(state)
        (self.root / name).unlink()
        (self.root / name).symlink_to(self.root / 'assets/images/room-bg.webp')
        with self.assertRaisesRegex(RuntimeError, 'symlink'):
            release.verify_retired_artwork(state, mixed=True)

    def test_room_artwork_retirement_rejects_backup_tampering_before_mutation(self):
        self.retired_candidate()
        state = self.prepare(retire_room_artwork=True)
        name = next(iter(release.RETIRED_ROOM_ARTWORK))
        self.write(Path(state['state_dir']) / 'retired.before' / name, 'corrupted backup')
        with self.assertRaisesRegex(RuntimeError, 'backup changed'):
            release.activate(state)
        self.assertEqual(self.git('rev-parse', 'HEAD').decode().strip(), state['before'])

    def test_room_artwork_rollback_rejects_new_operator_image(self):
        self.retired_candidate()
        state = self.prepare(retire_room_artwork=True)
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
        name = next(iter(release.RETIRED_ROOM_ARTWORK))
        self.write(self.root / name, 'new operator image')
        with self.assertRaisesRegex(RuntimeError, 'outside this release'):
            release.rollback(state)
        self.assertEqual((self.root / name).read_text(), 'new operator image')
        self.assertEqual(self.git('rev-parse', 'HEAD').decode().strip(), state['target'])

    def test_overseas_room_artwork_retirement_handles_missing_and_existing_files(self):
        original = self.retired_candidate()
        name = next(iter(original))
        self.write(self.front / name, original[name].decode())
        args = argparse.Namespace(state=str(self.base / 'backups/retired-overseas'), site='overseas',
                                  root=str(self.front), frontend=str(self.front), artifact=str(self.artifact),
                                  bundle=None, commit=None, extra_resource=[], base_url='https://example.invalid',
                                  resolve='', retire_room_artwork=True)
        state = release.prepare(args)
        with patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
            self.assertFalse((self.front / name).exists())
            release.rollback(state)
        self.assertEqual((self.front / name).read_bytes(), original[name])
        self.assertTrue(all(not (self.front / other).exists() for other in original if other != name))

    def test_release_and_rollback_preserve_resources_hotfix_and_old_assets(self):
        state = self.prepare()
        original = release.resource_manifest(self.root, 'domestic')
        old_asset = self.front / 'assets/main-old12345.js'
        old_mtime = old_asset.stat().st_mtime_ns
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
            self.assertEqual((self.root / 'backend/server.js').read_text(), 'new code')
            self.assertEqual(self.git('rev-parse', 'HEAD').decode().strip(), state['target'])
            release.rollback(state)
        self.assertEqual((self.root / 'backend/server.js').read_text(), 'old code')
        self.assertEqual((self.root / 'backend/hotfix.js').read_text(), 'preserved server fix')
        self.assertEqual(self.git('rev-parse', 'HEAD').decode().strip(), self.before)
        self.assertEqual(original, release.resource_manifest(self.root, 'domestic'))
        self.assertEqual(old_mtime, old_asset.stat().st_mtime_ns)
        self.assertTrue((self.front / 'assets/main-new12345.js').is_file())

    def test_changed_and_deleted_protected_files_are_rejected(self):
        for name in ('assets/music/song.flac', 'assets/audio/speech.wav', 'models/character.moc3', 'lib/core.js'):
            with self.subTest(name=name):
                self.git('checkout', '--detach', self.before)
                (self.root / name).unlink()
                self.git('commit', '-qam', 'remove resource')
                with self.assertRaisesRegex(RuntimeError, 'protected/unmanaged'):
                    release.check_git(self.root, self.before, 'HEAD')
        self.git('checkout', '--detach', self.before)
        self.write(self.root / 'backend/db/migrations/999_change.js', 'migration')
        self.git('add', '.')
        self.git('commit', '-qm', 'schema')
        with self.assertRaisesRegex(RuntimeError, 'migration release'):
            release.check_git(self.root, self.before, 'HEAD')

    def test_vue_stylesheet_sources_can_release_and_rollback_without_touching_media(self):
        name = 'assets/css/vue/pages/terminal-workspace.css'
        self.write(self.root / name, 'old styles')
        self.git('add', name)
        self.git('commit', '-qm', 'stylesheet source')
        self.before = self.git('rev-parse', 'HEAD').decode().strip()
        self.write(self.root / name, 'new styles')
        state = self.prepare()
        original = release.resource_manifest(self.root, 'domestic')
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
            self.assertEqual((self.root / name).read_text(), 'new styles')
            release.rollback(state)
        self.assertEqual((self.root / name).read_text(), 'old styles')
        self.assertEqual(original, release.resource_manifest(self.root, 'domestic'))
        self.assertFalse(release.code_path('assets/css/vue/model.moc3'))
        self.assertFalse(release.code_path('assets/music/song.css'))

    def test_staging_definitions_release_and_rollback_preserve_local_environment(self):
        names = ('.env.drift-test.example', 'docker-compose.drift-test.yml')
        for name in names:
            self.write(self.root / name, 'staging definition')
        self.git('add', '--', *names)
        self.write(self.root / '.env.drift-test.local', 'operator staging configuration')
        state = self.prepare()
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
            for name in names:
                self.assertEqual((self.root / name).read_text(), 'staging definition')
            release.rollback(state)
        for name in names:
            self.assertFalse((self.root / name).exists())
        self.assertEqual((self.root / '.env.drift-test.local').read_text(), 'operator staging configuration')

    def test_staging_definition_exception_does_not_allow_local_or_unknown_configs(self):
        for name in ('.env', '.env.drift-test.local', '.env.production',
                     '.env.other-test.example', 'docker-compose.override.yml'):
            with self.subTest(name=name):
                self.git('checkout', '--detach', self.before)
                self.write(self.root / name, 'operator configuration')
                self.git('add', '--', name)
                self.git('commit', '-qm', 'unmanaged configuration')
                with self.assertRaisesRegex(RuntimeError, 'protected/unmanaged'):
                    release.check_git(self.root, self.before, 'HEAD')

    def test_conflicting_server_edit_is_not_discarded(self):
        state = self.prepare()
        self.write(self.root / 'backend/hotfix.js', 'new operator edit')
        with self.assertRaisesRegex(RuntimeError, 'Server edit changed'):
            release.activate(state)
        self.assertEqual((self.root / 'backend/hotfix.js').read_text(), 'new operator edit')
        self.assertEqual(self.git('rev-parse', 'HEAD').decode().strip(), self.before)

    def test_dependency_updates_require_an_environment_rollback_plan(self):
        self.write(self.root / 'package-lock.json', '{"lockfileVersion":3}')
        self.git('add', '.')
        self.git('commit', '-qm', 'dependency update')
        with self.assertRaisesRegex(RuntimeError, 'separate environment release'):
            release.check_git(self.root, self.before, 'HEAD')

    def test_build_script_edit_reuses_dependencies_in_code_release(self):
        self.write(self.root / 'package.json', json.dumps({'scripts': {'build:web': 'vite build --mode overseas'}, 'dependencies': {}}))
        with patch.object(release, 'prepare_dependencies') as install:
            state = self.prepare()
        install.assert_not_called()
        self.assertEqual(state['status'], 'prepared')
        self.assertNotIn('dependencies', state)

    def test_build_script_edit_also_skips_install_in_environment_release(self):
        self.write(self.root / 'package.json', json.dumps({'scripts': {'build:web': 'vite build --mode overseas'}, 'dependencies': {}}))
        with patch.object(release, 'prepare_dependencies') as install:
            state = self.prepare(environment_release=True)
        install.assert_not_called()
        self.assertEqual(state['status'], 'prepared')

    def test_dependency_or_install_hook_change_cannot_use_code_only_release(self):
        for package in ({'dependencies': {'example': '1.0.0'}},
                        {'scripts': {'postinstall': 'node install.js'}},
                        {'workspaces': ['packages/*']}):
            with self.subTest(package=package):
                self.git('checkout', '--detach', self.before)
                self.write(self.root / 'package.json', json.dumps(package))
                self.git('commit', '-qam', 'install inputs')
                with self.assertRaisesRegex(RuntimeError, 'separate environment release'):
                    release.check_git(self.root, self.before, 'HEAD')

    def test_locked_dependency_change_is_staged_only_in_explicit_environment_release(self):
        self.write(self.root / 'package-lock.json', '{"lockfileVersion":3}')
        self.git('add', 'package-lock.json')
        with patch.object(release, 'prepare_dependencies') as install:
            state = self.prepare(environment_release=True)
        install.assert_called_once_with(state)

    def test_environment_release_restores_the_original_dependency_tree(self):
        original_resources = release.resource_manifest(self.root, 'domestic')
        self.write(self.root / 'node_modules/native/build.node', 'old native dependency')
        old_mtime = (self.root / 'node_modules/native/build.node').stat().st_mtime_ns
        stage = self.root / '.release-dependencies/fixture'
        self.write(stage / 'node_modules/native/build.node', 'new native dependency')
        self.write(self.root / 'package-lock.json', 'new locked dependencies')
        state = {'root': str(self.root), 'dependencies': {'stage': str(stage),
                 'previous': str(stage / 'previous-node_modules'), 'lock_hash': release.sha(self.root / 'package-lock.json')}}
        release.activate_dependencies(state)
        self.assertEqual((self.root / 'node_modules/native/build.node').read_text(), 'new native dependency')
        release.rollback_dependencies(state)
        self.assertEqual((self.root / 'node_modules/native/build.node').read_text(), 'old native dependency')
        self.assertEqual((self.root / 'node_modules/native/build.node').stat().st_mtime_ns, old_mtime)
        self.assertEqual(release.resource_manifest(self.root, 'domestic'), original_resources)

    def test_dependency_rollback_recovers_an_interruption_between_renames(self):
        stage = self.root / '.release-dependencies/fixture'
        self.write(stage / 'previous-node_modules/native/build.node', 'old dependency')
        self.write(stage / 'node_modules/native/build.node', 'new dependency')
        state = {'root': str(self.root), 'dependencies': {'stage': str(stage), 'previous': str(stage / 'previous-node_modules')}}
        release.rollback_dependencies(state)
        self.assertEqual((self.root / 'node_modules/native/build.node').read_text(), 'old dependency')
        self.assertEqual((stage / 'node_modules/native/build.node').read_text(), 'new dependency')

    def test_pg_code_only_reload_does_not_provision_or_walk_persistent_directories(self):
        # Exercise the actual shell branches. Substitute all system operations
        # so this test can run without privileges or a service installation.
        env_dir, data, logs = (self.base / p for p in ('etc', 'data', 'logs'))
        logs.mkdir()
        retired = data / 'tsukuyomi.db'
        self.write(retired, 'retired database')
        retired.chmod(0o400)
        self.write(data / 'backups/tsukuyomi-1.db', 'retired backup')
        self.write(env_dir / 'tsukuyomi-space.env', 'DATABASE_URL=fixture\nSITE_PG_BACKUP_COMMAND=pg-backup\n')
        self.write(self.root / 'deploy/backup-retention.sh', 'prune_sqlite_backups() { exit 82; }\n')
        for name in ('lib/bundled/live2d-room-neuro-live.iife.js', 'dist/live2d-studio/index.html',
                     'lib/bundled/live2d-room-neuro-live.20260727-adaptive-perf-r9.iife.js'):
            self.write(self.root / name, 'prebuilt')
        bindir = self.base / 'stubs'
        trace = self.base / 'calls'
        for command in ('find', 'install', 'chown', 'chmod', 'groupadd', 'useradd', 'npm', 'pm2',
                        'pg-backup', 'node', 'curl', 'systemctl', 'nginx'):
            executable = bindir / command
            self.write(executable, '#!/bin/sh\ncmd=$(basename "$0")\nprintf "%s %s\\n" "$cmd" "$*" >> "$TRACE"\n'
                       'case "$*" in *"$ENV_DIR"*|*"$DATA_DIR"*|*"$LOG_DIR"*) exit 83;; esac\n'
                       'if [ "$cmd" = node ]; then cat >/dev/null; fi\n')
            executable.chmod(0o755)
        env = dict(APP_DIR=str(self.root), ENV_DIR=str(env_dir), DATA_DIR=str(data), LOG_DIR=str(logs),
                   PATH=str(bindir) + os.pathsep + '/usr/bin:/bin', TRACE=str(trace), INSTALL_DEPS='true')
        command = ['bash', str(PROJECT / 'deploy/deploy.sh'), '--code-only']
        subprocess.run(command, cwd=self.root, env=env, check=True, capture_output=True)
        calls = trace.read_text()
        self.assertEqual(calls.count('pg-backup'), 1)
        self.assertLess(calls.index('pg-backup'), calls.index('pm2 startOrReload'))
        self.assertIn('npm ls --omit=dev', calls)
        self.assertNotIn('npm install', calls)
        self.assertNotIn('install -d', calls)
        self.assertIn('pm2 save', calls)
        self.assertEqual(retired.read_text(), 'retired database')
        self.assertEqual(retired.stat().st_mode & 0o777, 0o400)
        trace.unlink()
        logs.rmdir()
        result = subprocess.run(command, cwd=self.root, env=env, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b'existing environment', result.stderr)
        self.assertFalse(trace.exists())
        self.assertFalse(logs.exists())

    def runtime_fixture(self, backend=None):
        self.write(self.root / 'Dockerfile', 'FROM fixture\n')
        self.write(self.root / 'deploy/bundle-libpq.sh', '#!/bin/sh\n')
        self.write(self.root / 'deploy/package-runtime.sh', '#!/bin/sh\n')
        self.write(self.root / 'backend/db/postgres/schema.sql', 'fixture schema')
        self.write(self.root / '.node-version', '24.24.0\n')
        self.write(self.root / 'package-lock.json', '{"lockfileVersion":3}')
        self.write(self.root / 'backend/package.json', json.dumps(backend or {'private': True}))
        self.write(self.root / 'deploy/runtime-release.sha256',
                   ''.join(release.sha(self.root / name) + '  ' + name + '\n' for name in release.RUNTIME_INPUTS))
        self.git('add', '.')

    def test_runtime_inputs_require_the_exact_reviewed_plan(self):
        self.runtime_fixture()
        self.git('commit', '-qm', 'runtime')
        with self.assertRaisesRegex(RuntimeError, 'separate environment'):
            release.check_git(self.root, self.before, 'HEAD', environment_release=True)
        with self.assertRaisesRegex(RuntimeError, 'explicit environment'):
            release.check_git(self.root, self.before, 'HEAD', runtime_release=True)
        release.check_git(self.root, self.before, 'HEAD', environment_release=True, runtime_release=True)
        self.write(self.root / '.node-version', '99.0.0\n')
        self.git('commit', '-qam', 'unplanned runtime')
        with self.assertRaisesRegex(RuntimeError, 'Runtime plan'):
            release.check_git(self.root, self.before, 'HEAD', environment_release=True, runtime_release=True)

    def test_runtime_does_not_authorize_nested_installs_or_migrations(self):
        self.runtime_fixture({'private': True, 'scripts': {'install': 'bad'}})
        self.git('commit', '-qm', 'nested install')
        with self.assertRaisesRegex(RuntimeError, 'commands-only'):
            release.check_git(self.root, self.before, 'HEAD', environment_release=True, runtime_release=True)
        self.runtime_fixture()
        self.write(self.root / 'backend/db/migrations/test.js', 'migration')
        self.git('add', '.')
        self.git('commit', '-qm', 'migration')
        with self.assertRaisesRegex(RuntimeError, 'migration'):
            release.check_git(self.root, self.before, 'HEAD', environment_release=True, runtime_release=True)

    def test_runtime_rejects_unverified_archives_and_escaping_entries(self):
        archive, stage = self.base / 'runtime.tar.gz', self.base / 'stage'
        stage.mkdir()
        with tarfile.open(archive, 'w:gz') as out:
            out.addfile(tarfile.TarInfo('node_modules/../../escape'))
        with self.assertRaisesRegex(RuntimeError, 'digest'):
            release.extract_runtime(archive, '0' * 64, stage)
        with self.assertRaisesRegex(RuntimeError, 'Unexpected runtime'):
            release.extract_runtime(archive, release.sha(archive), stage)
        with tarfile.open(archive, 'w:gz') as out:
            link = tarfile.TarInfo('node_modules/link')
            link.type = tarfile.SYMTYPE
            link.linkname = '../../outside'
            out.addfile(link)
        with self.assertRaises(tarfile.FilterError):
            release.extract_runtime(archive, release.sha(archive), stage)
        self.assertFalse((self.base / 'escape').exists())

    def test_runtime_transaction_recovers_interpreter_and_both_dependency_trees(self):
        self.runtime_fixture()
        target, bundle = self.candidate()
        self.write(self.root / 'node_modules/module', 'old')
        self.write(self.root / 'backend/node_modules/module', 'old nested')
        runtime = self.root / release.RUNTIME_BIN / 'node'
        archive = self.base / 'runtime.tar.gz'
        self.write(self.base / 'node', 'new node')
        with tarfile.open(archive, 'w:gz') as out:
            out.add(self.base / 'node', arcname=str(release.RUNTIME_BIN / 'node'))
            self.write(self.base / 'lock', '{"lockfileVersion":3}')
            out.add(self.base / 'lock', arcname='package-lock.json')
        args = self.frontend_args(frontend_only=False, environment_release=True,
                                  commit=target, bundle=str(bundle), runtime_archive=str(archive),
                                  runtime_sha256=release.sha(archive))
        with patch.object(release, 'active_interpreter', side_effect=lambda root: str(runtime) if runtime.exists() else '/old/node'), \
                patch.object(release, 'validate_runtime'), patch.object(release, 'fetch', side_effect=self.mock_fetch), \
                patch.object(release.subprocess, 'check_call'):
            state = release.prepare(args)
            self.assertFalse(runtime.exists())
            self.assertEqual((self.root / 'node_modules/module').read_text(), 'old')
            release.activate(state)
            self.assertEqual(runtime.read_text(), 'new node')
            self.assertFalse((self.root / 'backend/node_modules').exists())
            release.rollback(state)
        self.assertEqual((self.root / 'node_modules/module').read_text(), 'old')
        self.assertEqual((self.root / 'backend/node_modules/module').read_text(), 'old nested')
        self.assertIn('/old/node', (Path(args.state) / 'rollback.config.cjs').read_text())
        self.assertEqual(self.git('rev-parse', 'HEAD').decode().strip(), self.before)

    def test_align_only_known_versions_and_restore_actual_code_with_legacy_style_intact(self):
        self.write(self.root / release.LEGACY_STYLE, 'legacy stylesheet')
        self.git('add', '.')
        self.git('commit', '-qm', 'old baseline')
        old = self.git('rev-parse', 'HEAD').decode().strip()
        style = self.root / release.LEGACY_STYLE
        style_blob = release.git_blob(style)
        self.write(self.root / 'backend/server.js', 'already published code')
        self.write(self.root / 'backend/runtime.js', 'already published untracked module')
        self.write(self.root / 'backend/db/migrations/init.js', 'read pg baseline')
        style.unlink()
        self.git('add', '-A')
        self.git('commit', '-qm', 'postgres cutover')
        published = self.git('rev-parse', 'HEAD').decode().strip()
        self.write(self.root / 'backend/server.js', 'release code')
        self.write(self.root / 'backend/runtime.js', 'release module')
        self.write(self.root / 'backend/new.js', 'new file')
        self.git('add', '-A')
        self.git('commit', '-qm', 'candidate')
        target = self.git('rev-parse', 'HEAD').decode().strip()
        self.git('checkout', '--detach', old)
        self.write(style, 'locally maintained CSS')
        original = (style.read_bytes(), style.stat().st_mtime_ns)
        self.write(self.root / 'backend/server.js', 'already published code')
        self.write(self.root / 'backend/runtime.js', 'already published untracked module')
        self.write(self.root / 'backend/db/migrations/init.js', 'read pg baseline')
        with patch.object(release, 'PG_BASE', published), patch.object(release, 'LEGACY_STYLE_BLOB', style_blob), \
                patch.object(release, 'check_runtime_plan'):
            with self.assertRaisesRegex(RuntimeError, 'protected'):
                release.check_git(self.root, old, target, environment_release=True, runtime_release=True)
            paths = release.check_git(self.root, old, target, environment_release=True, runtime_release=True, reconcile=True)
            self.write(self.root / 'backend/runtime.js', 'unknown edit')
            with self.assertRaisesRegex(RuntimeError, 'Unrecognized production edits'):
                release.alignment_snapshot(self.root, old, paths)
            self.write(self.root / 'backend/runtime.js', 'already published untracked module')
            state = dict(root=str(self.root), before=old, target=target, paths=paths, state_dir=str(self.base),
                         alignment=release.alignment_snapshot(self.root, old, paths))
            release.backup_alignment(state)
            release.apply_alignment(state)
            self.assertEqual((self.root / 'backend/server.js').read_text(), 'release code')
            self.assertTrue((self.root / 'backend/new.js').is_file())
            self.assertEqual((style.read_bytes(), style.stat().st_mtime_ns), original)
            self.write(self.root / 'backend/db/migrations/init.js', 'new migration')
            self.git('commit', '-qam', 'unexpected migration')
            with self.assertRaisesRegex(RuntimeError, 'separate migration'):
                release.check_alignment(self.root, old, 'HEAD')
            release.restore_alignment(state)
            self.assertEqual((self.root / 'backend/server.js').read_text(), 'already published code')
            self.assertEqual((self.root / 'backend/runtime.js').read_text(), 'already published untracked module')
            self.assertFalse((self.root / 'backend/new.js').exists())
            self.assertEqual((style.read_bytes(), style.stat().st_mtime_ns), original)

    def test_preserve_untracked_room_build_input_only_for_unchanged_pinned_object(self):
        room = self.root / release.ROOM_SOURCE
        self.write(room, 'published')
        self.write(self.root / 'backend/server.js', 'new build')
        self.git('add', '.')
        self.git('commit', '-qm', 'published')
        published = self.git('rev-parse', 'HEAD').decode().strip()
        pinned = release.git_blob(room)
        self.write(room, 'new upstream change')
        self.git('commit', '-qam', 'changed')
        updated = self.git('rev-parse', 'HEAD').decode().strip()
        self.git('checkout', '--detach', self.before)
        self.write(room, 'private build input')
        original = (room.read_bytes(), room.stat().st_mtime_ns)
        with patch.object(release, 'ROOM_BLOB', pinned), patch.object(release, 'PG_BASE', published):
            def retained(target, reconcile=True):
                return release.retained_room_source(self.root, self.before, target, [release.ROOM_SOURCE], reconcile)
            self.assertFalse(retained(published, False))
            self.assertFalse(retained(updated))
            kept = retained(published)
            self.assertEqual(kept, {release.ROOM_SOURCE: release.sha(room)})
            paths = release.changed_paths(self.root, self.before, published)
            snapshot = release.alignment_snapshot(self.root, self.before, paths, kept)
            self.assertNotIn(release.ROOM_SOURCE, snapshot)
            state = dict(root=str(self.root), before=self.before, target=published, retained=kept,
                         paths=paths, alignment=snapshot, state_dir=str(self.base))
            release.backup_alignment(state)
            release.apply_alignment(state)
            self.assertEqual((room.read_bytes(), room.stat().st_mtime_ns), original)
            self.assertEqual(self.git('show', 'HEAD:' + release.ROOM_SOURCE), b'published')
            release.restore_alignment(state)
            self.assertEqual((room.read_bytes(), room.stat().st_mtime_ns), original)
            release.verify_retained(state)
            self.write(room, 'changed during preparation')
            with self.assertRaisesRegex(RuntimeError, 'Retained Room'):
                release.verify_retained(state)
            room.unlink()
            room.symlink_to(self.root / 'backend/server.js')
            self.assertFalse(retained(published))

    def test_subsequent_release_preserves_local_room_input_and_checks_backup(self):
        room = self.root / release.ROOM_SOURCE
        self.write(room, 'published')
        self.git('add', '.')
        self.git('commit', '-qm', 'pinned room input')
        self.before = self.git('rev-parse', 'HEAD').decode().strip()
        pinned = release.git_blob(room)
        target, bundle = self.candidate()
        self.write(room, 'operator file')
        original = (room.read_bytes(), room.stat().st_mtime_ns)
        args = self.frontend_args(frontend_only=False, commit=target, bundle=str(bundle))
        with patch.object(release, 'ROOM_BLOB', pinned), patch.object(release.subprocess, 'check_call'), \
                patch.object(release, 'fetch', side_effect=self.mock_fetch):
            state = release.prepare(args)
            self.assertEqual((Path(args.state) / 'source.before' / release.ROOM_SOURCE).read_bytes(), original[0])
            release.activate(state)
            release.rollback(state)
        self.assertEqual((room.read_bytes(), room.stat().st_mtime_ns), original)

    def test_passkeys_requires_all_pinned_files_and_two_read_only_schema_checks(self):
        for name, digest in release.PASSKEY_RELEASE.items():
            self.assertEqual(release.sha(PROJECT / name), digest)
            self.write(self.root / name, (PROJECT / name).read_text())
        self.git('add', 'backend/db')
        self.git('commit', '-qm', 'reviewed 065 files')
        with patch.object(release, 'verify_postgres') as verify:
            state = self.prepare()
            verify.assert_called_once_with(self.root, passkeys=True)
            verify.side_effect = RuntimeError('Passkey schema changed')
            with self.assertRaisesRegex(RuntimeError, 'schema changed'):
                release.activate(state)
            self.assertEqual(verify.call_count, 2)
            self.assertTrue(verify.call_args.kwargs['passkeys'])
            self.assertEqual(state['status'], 'prepared')
        self.git('checkout', 'codex-deploy', '--', 'backend/db')
        self.write(self.root / 'backend/db/postgres/065_user_passkeys.sql', 'unexpected change')
        self.git('commit', '-qm', 'different migration', '--', 'backend/db')
        with self.assertRaisesRegex(RuntimeError, 'migration release'):
            release.check_git(self.root, self.before, 'HEAD')

    def test_afdian_requires_all_pinned_files_and_two_read_only_schema_checks(self):
        for name, digest in release.AFDIAN_RELEASE.items():
            source = (PROJECT / name).read_text()
            if name.endswith('/init.js'):
                source = source.replace("latest?.version !== '065'", "latest?.version !== '064'")
            self.write(self.root / name, source)
            self.assertEqual(release.sha(self.root / name), digest)
        self.git('add', 'backend/db')
        self.git('commit', '-qm', 'reviewed 064 files')
        with patch.object(release, 'verify_postgres') as verify:
            state = self.prepare()
            verify.assert_called_once_with(self.root, afdian=True)
            verify.side_effect = RuntimeError('Afdian schema changed')
            with self.assertRaisesRegex(RuntimeError, 'schema changed'):
                release.activate(state)
            self.assertEqual(verify.call_count, 2)
            self.assertTrue(verify.call_args.kwargs['afdian'])
            self.assertEqual(state['status'], 'prepared')
        self.git('checkout', 'codex-deploy', '--', 'backend/db')
        self.write(self.root / 'backend/db/postgres/064_afdian_orders.sql', 'unexpected change')
        self.git('commit', '-qm', 'different migration', '--', 'backend/db')
        with self.assertRaisesRegex(RuntimeError, 'migration release'):
            release.check_git(self.root, self.before, 'HEAD')

    def test_only_pinned_063_can_adopt_a_preinstalled_two_factor_table(self):
        for name, digest in release.FACTOR_RELEASE.items():
            source = (PROJECT / name).read_text()
            if name.endswith('/init.js'):
                source = source.replace("latest?.version !== '065'", "latest?.version !== '063'")
            self.write(self.root / name, source)
            self.assertEqual(release.sha(self.root / name), digest)
        self.git('add', 'backend/db')
        self.git('commit', '-qm', 'reviewed 063 files')
        with patch.object(release, 'verify_postgres') as verify:
            state = self.prepare()
            verify.assert_called_once_with(self.root, factors=True)
            verify.side_effect = RuntimeError('two factor schema changed')
            with self.assertRaisesRegex(RuntimeError, 'schema changed'):
                release.activate(state)
            self.assertEqual(verify.call_count, 2)
            self.assertEqual(state['status'], 'prepared')
        # prepare() checked out the old server tree. Restore just the reviewed files.
        self.git('checkout', 'codex-deploy', '--', 'backend/db')
        self.write(self.root / 'backend/db/postgres/063_user_two_factor.sql', 'unexpected change')
        self.git('commit', '-qm', 'different migration', '--', 'backend/db')
        with self.assertRaisesRegex(RuntimeError, 'migration release'):
            release.check_git(self.root, self.before, 'HEAD')

    def install_discussion_fixture(self):
        for name, digest in release.DISCUSSION_RELEASE.items():
            source = (PROJECT / name).read_text()
            if name.endswith('/init.js'):
                source = source.replace("latest?.version !== '065'", "latest?.version !== '062'")
            self.write(self.root / name, source)
            self.assertEqual(release.sha(self.root / name), digest)
        self.git('add', 'backend/db')
        self.git('commit', '-qm', 'reviewed 062 files')

    def test_only_the_reviewed_complete_062_files_can_adopt_a_preinstalled_schema(self):
        self.install_discussion_fixture()
        paths = release.check_git(self.root, self.before, 'HEAD')
        self.assertEqual(set(paths), set(release.DISCUSSION_RELEASE))
        sql = 'backend/db/postgres/062_gallery_discussion.sql'
        for name in release.DISCUSSION_RELEASE:
            with self.subTest(name=name):
                self.write(self.root / name, 'unreviewed')
                self.git('commit', '-qam', 'different content')
                with self.assertRaisesRegex(RuntimeError, 'migration release'):
                    release.check_git(self.root, self.before, 'HEAD')
                self.git('restore', '--source=HEAD^', '--', name)
        self.git('rm', '-f', sql)
        self.git('commit', '-qam', 'partial set')
        with self.assertRaisesRegex(RuntimeError, 'migration release'):
            release.check_git(self.root, self.before, 'HEAD')

    def test_check_062_twice_and_refuse_to_switch_after_database_drift(self):
        self.install_discussion_fixture()
        with patch.object(release, 'verify_postgres') as verify:
            state = self.prepare()
            verify.assert_called_once_with(self.root, discussion=True)
            verify.side_effect = RuntimeError('database no longer ready')
            with self.assertRaisesRegex(RuntimeError, 'database no longer ready'):
                release.activate(state)
            self.assertEqual(verify.call_count, 2)
            self.assertTrue(verify.call_args.kwargs['discussion'])
        self.assertEqual(self.git('rev-parse', 'HEAD').decode().strip(), self.before)
        self.assertEqual((self.root / 'backend/server.js').read_text(), 'old code')
        self.assertEqual(state['status'], 'prepared')

    def test_missing_discussion_schema_blocks_preparation(self):
        self.install_discussion_fixture()
        with patch.object(release, 'verify_postgres', side_effect=RuntimeError('missing 062')):
            with self.assertRaisesRegex(RuntimeError, 'missing 062'):
                self.prepare()
        self.assertEqual(self.git('rev-parse', 'HEAD').decode().strip(), self.before)

    def test_gallery_preflight_is_read_only_and_checks_the_runtime_grants(self):
        with patch.object(release, 'active_interpreter', return_value='/node'), \
                patch.object(release.subprocess, 'run') as run:
            for status in (1, 41, 42, 43, 44, 45):
                run.return_value.returncode = status
                with self.assertRaises(RuntimeError):
                    release.verify_postgres(self.root, discussion=True)
            run.return_value.returncode = 0
            release.verify_postgres(self.root, discussion=True)
            query = run.call_args.args[0][-1]
            for text in ('BEGIN READ ONLY', 'ROLLBACK', 'gallery_comments', 'drift_bookmarks', 'plaza_bookmarks',
                         'gallery_comment_likes', 'plaza_cards', 'gallery_bookmarks', 'has_sequence_privilege',
                         'has_table_privilege', 'has_column_privilege', '061-pg-1', '062', 'gallery_discussion'):
                self.assertIn(text, query)
            self.assertNotRegex(query, r'COMMIT|ALTER TABLE|CREATE TABLE|DROP TABLE|INSERT INTO|DELETE FROM')

    def test_postgres_alignment_fails_closed_on_missing_or_wrong_baseline(self):
        with patch.object(release, 'active_interpreter', return_value='/node'), \
                patch.object(release.subprocess, 'run') as run:
            for status in (1, 41, 42, 43):
                run.return_value.returncode = status
                with self.assertRaises(RuntimeError):
                    release.verify_postgres(self.root)
            run.return_value.returncode = 0
            release.verify_postgres(self.root)
            query = run.call_args.args[0][-1]
            self.assertIn("BEGIN READ ONLY", query)
            self.assertIn("ROLLBACK", query)
            self.assertNotIn("COMMIT", query)

    def test_code_checkout_cannot_follow_a_server_symlink(self):
        target, _ = self.candidate()
        moved = self.base / 'operator-code'
        (self.root / 'backend').rename(moved)
        (self.root / 'backend').symlink_to(moved, target_is_directory=True)
        with self.assertRaisesRegex(RuntimeError, 'existing symlink'):
            release.check_git(self.root, self.before, target)
        self.assertEqual((moved / 'server.js').read_text(), 'old code')

    def test_asset_collisions_media_and_symlinks_are_rejected(self):
        self.write(self.front / 'assets/main-new12345.js', 'different existing bytes')
        with self.assertRaisesRegex(RuntimeError, 'different content'):
            release.frontend_files(self.artifact, self.front)
        (self.front / 'assets/main-new12345.js').unlink()
        self.write(self.artifact / 'assets/music/song.flac', 'must not upload')
        with self.assertRaisesRegex(RuntimeError, 'Unexpected artifact directory'):
            release.frontend_files(self.artifact, self.front)
        shutil.rmtree(self.artifact / 'assets/music')
        (self.front / 'assets/main-new12345.js').symlink_to(self.root / 'lib/core.js')
        with self.assertRaisesRegex(RuntimeError, 'symlink'):
            release.frontend_files(self.artifact, self.front)

    def test_overseas_symlink_and_game_resources_survive_failed_release(self):
        link = self.base / 'frontend'
        link.symlink_to(self.front, target_is_directory=True)
        self.write(self.front / 'game-assets/runtime.html.gz', 'existing game')
        args = argparse.Namespace(state=str(self.base / 'backups/1-1-overseas'), site='overseas',
                                  root=str(link), frontend=str(link), artifact=str(self.artifact),
                                  bundle=None, commit=None, extra_resource=[],
                                  base_url='https://example.invalid', resolve='')
        state = release.prepare(args)
        before = release.resource_manifest(link, 'overseas')
        with patch.object(release, 'verify', side_effect=RuntimeError('HTTP failed')):
            with self.assertRaisesRegex(RuntimeError, 'HTTP failed'):
                release.activate(state)
        with patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.rollback(state)
        self.assertTrue(link.is_symlink())
        self.assertEqual(link.resolve(), self.front.resolve())
        self.assertEqual(before, release.resource_manifest(link, 'overseas'))
        self.assertEqual(release.sha(link / 'index.html'), state['index_before'])

    def test_resource_content_and_permissions_are_verified(self):
        state = self.prepare()
        path = self.root / 'models/character.moc3'
        path.chmod(0o600)
        with self.assertRaisesRegex(RuntimeError, 'Protected resources changed'):
            release.verify_resources(state)

    def test_stale_http_entry_fails_verification(self):
        state = self.prepare()
        state['status'] = 'active'
        shutil.copy2(self.artifact / 'index.html', self.front / 'index.html')
        with patch.object(release, 'fetch', side_effect=[b'{"status":"ok"}', b'stale frontend']):
            with self.assertRaisesRegex(RuntimeError, 'stale or incorrect'):
                release.verify(state, attempts=1)

    def test_static_icons_outside_build_root_do_not_break_release_or_rollback(self):
        icon = '<link rel="icon" href="/assets/icons/icon-32.png">'
        self.write(self.root / 'assets/icons/icon-32.png', 'existing static icon')
        for directory in (self.front, self.artifact):
            index = directory / 'index.html'
            index.write_text(icon + index.read_text())
        self.write(self.artifact / 'assets/theme-new12345.css', 'new style')
        index = self.artifact / 'index.html'
        index.write_text(index.read_text() + '<link rel="stylesheet" href="/assets/theme-new12345.css">')
        state = self.prepare()
        original = release.resource_manifest(self.root, 'domestic')
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch) as fetch:
            release.activate(state)
            self.assertIn('/assets/theme-new12345.css', [call.args[1] for call in fetch.call_args_list])
            release.rollback(state)
            self.assertNotIn('/assets/icons/icon-32.png', [call.args[1] for call in fetch.call_args_list])
        self.assertEqual(original, release.resource_manifest(self.root, 'domestic'))

    def test_incorrect_http_build_asset_still_fails_verification(self):
        state = self.prepare()
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
        def wrong_asset(state, path):
            return b'wrong script' if path.endswith('.js') else self.mock_fetch(state, path)
        with patch.object(release, 'fetch', side_effect=wrong_asset):
            with self.assertRaisesRegex(RuntimeError, 'HTTP asset mismatch'):
                release.verify(state, attempts=1)

    def test_newer_release_is_not_overwritten_by_rollback(self):
        state = self.prepare()
        state['status'] = 'active'
        self.git('add', 'backend/hotfix.js')
        self.git('commit', '-qm', 'operator commit')
        with self.assertRaisesRegex(RuntimeError, 'newer server commit'):
                release.rollback(state)

    def test_composed_public_documents_require_exact_current_resource_entries(self):
        index = '<html><head><script type="module" src="/assets/main-new12345.js"></script></head><body><div id="app"></div></body></html>'
        self.write(self.artifact / 'index.html', index)
        state = self.prepare()
        with patch.object(release.subprocess, 'check_call'), patch.object(release, 'fetch', side_effect=self.mock_fetch):
            release.activate(state)
        composed = index.replace('<div id="app"></div>', '<div id="app"><noscript><h1 data-seo-fallback>Public content</h1><img src="/assets/public-other12345.png"></noscript></div>')
        def page(state, path):
            return composed.encode() if path.startswith('/?') else self.mock_fetch(state, path)
        with patch.object(release, 'fetch', side_effect=page):
            release.verify(state, attempts=1)
        composed = composed.replace('main-new12345.js', 'main-old12345.js')
        with patch.object(release, 'fetch', side_effect=page):
            with self.assertRaisesRegex(RuntimeError, 'resource entries are stale'):
                release.verify(state, attempts=1)

    def test_manually_updated_frontend_is_not_overwritten_by_rollback(self):
        state = self.prepare()
        state['status'] = 'active'
        self.write(self.front / 'index.html', 'newer operator frontend')
        with self.assertRaisesRegex(RuntimeError, 'newer or manually edited frontend'):
            release.rollback(state)
        self.assertEqual((self.front / 'index.html').read_text(), 'newer operator frontend')

    def test_retention_is_per_site_and_preserves_pending_states_and_other_files(self):
        root = self.base / 'backups'
        for site in ('domestic', 'overseas'):
            for n in range(4):
                path = root / 'frontend' / f'{site}-{n}.html'
                self.write(path, 'backup')
                os.utime(path, (n + 1, n + 1))
                state_path = root / 'releases' / f'{n}-1-{site}'
                self.write(state_path / 'state.json', json.dumps({'format': 'tsukuyomi-release-v1', 'state_dir': str(state_path), 'site': site, 'status': 'active'}))
                os.utime(state_path, (n + 1, n + 1))
        pending = root / 'releases/99-1-domestic/state.json'
        self.write(pending, json.dumps({'site': 'domestic', 'status': 'prepared'}))
        self.write(root / 'frontend/operator-notes.html', 'keep')
        removed = retention.prune(root, 2)
        self.assertEqual(len(removed), 8)
        self.assertTrue(pending.exists())
        self.assertTrue((root / 'frontend/operator-notes.html').exists())
        self.assertEqual(len(list((root / 'frontend').glob('domestic-*.html'))), 2)
        with self.assertRaises(ValueError):
            retention.prune(root, 0)


if __name__ == '__main__':
    unittest.main()
