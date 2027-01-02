from pathlib import Path
import re
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[1]
proxy = runpy.run_path(str(ROOT / 'deploy/configure-device-origins.py'))
render = proxy['render']
after = (ROOT / 'deploy/overseas-openresty.conf').read_text()
before = after.replace(proxy['NEW'], proxy['OLD'])


class OriginTest(unittest.TestCase):
    def test_only_the_two_auth_paths_preserve_origin(self):
        self.assertNotEqual(before, after)
        self.assertEqual(render(before), after)
        self.assertEqual(render(after), after)
        pattern = re.search(r'if \(\$uri ~ (.+)\) \{', proxy['NEW'])[1]
        for path in ('/api/auth/device/start', '/api/auth/passkeys/enroll/options'):
            self.assertRegex(path, pattern)
        for path in ('/api/auth/login', '/api/auth/device-other/', '/api/auth/oauth/qq',
                     '/test/api/auth/passkeys/', '/api/auth/passkeysX/login'):
            self.assertNotRegex(path, pattern)

    def test_unknown_upstream_or_origin_policy_is_untouched(self):
        for drift in (before.replace(proxy['OLD'], ''), before + before,
                      before.replace('proxy_set_header Host yachiyo.hk;', '')):
            with self.assertRaises(ValueError):
                render(drift)


if __name__ == '__main__':
    unittest.main()
