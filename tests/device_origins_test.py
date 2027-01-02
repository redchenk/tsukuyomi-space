from pathlib import Path
import re
import runpy
import unittest
from unittest.mock import patch
from subprocess import CompletedProcess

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
        self.assertEqual(render(after.replace(proxy['NEW'], proxy['PREVIOUS'])), after)
        pattern = re.search(r'location ~ (.+) \{', proxy['NEW'])[1]
        self.assertIn('proxy_ssl_verify on;', proxy['NEW'])
        self.assertIn('proxy_ssl_verify_depth 3;', proxy['NEW'])
        self.assertIn('proxy_pass https://origin.yachiyo.hk;', proxy['NEW'])
        self.assertIn('set $tsu_api_origin $http_origin;', proxy['NEW'])
        for path in ('/api/auth/device/start', '/api/auth/passkeys/enroll/options'):
            self.assertRegex(path, pattern)
        for path in ('/api/auth/login', '/api/auth/device-other/', '/api/auth/oauth/qq',
                     '/test/api/auth/passkeys/', '/api/auth/passkeysX/login'):
            self.assertNotRegex(path, pattern)

    def test_server_must_return_the_signed_site_and_correct_status(self):
        headers = 'HTTP/2 200\nAccess-Control-Allow-Origin: https://tsukuyomi-space.com\n\n'
        data = '{"data":{"options":{"rpId":"tsukuyomi-space.com","userVerification":"required"}}}'
        with patch('subprocess.run') as run:
            run.return_value = CompletedProcess([], 0, headers + data)
            self.assertTrue(proxy['probe']('passkeys/login/options', 200))
            self.assertFalse(proxy['probe']('device/status', 410))
            for invalid in (headers + data.replace('tsukuyomi-space.com', 'yachiyo.hk'),
                            headers + data.replace('required', 'preferred'),
                            headers.replace('tsukuyomi-space.com', 'yachiyo.hk') + data,
                            headers + 'unavailable'):
                run.return_value = CompletedProcess([], 0, invalid)
                self.assertFalse(proxy['probe']('passkeys/login/options', 200))

    def test_unknown_upstream_or_origin_policy_is_untouched(self):
        for drift in (before.replace(proxy['OLD'], ''), before + before,
                      before.replace('proxy_ssl_name yachiyo.hk;', ''),
                      before.replace(proxy['OLD'], 'location ~ ^/api/auth/ {}\n' + proxy['OLD']),
                      before.replace('proxy_set_header Host yachiyo.hk;', '')):
            with self.assertRaises(ValueError):
                render(drift)


if __name__ == '__main__':
    unittest.main()
