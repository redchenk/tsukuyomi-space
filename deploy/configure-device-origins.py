"""Preserve browser origin for WebAuthn on the overseas API proxy only."""
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time

SITE = 'tsukuyomi-space.com'
VHOST = Path('/opt/1panel/www/conf.d/tsukuyomi-space.com.conf')
NGINX = ['docker', 'exec', '1Panel-openresty-HX9X', 'nginx']
OLD = '        proxy_set_header Origin https://yachiyo.hk;'
NEW = '''        # WebAuthn verifies the signed origin. Preserve it on both device flows.
        set $tsu_api_origin https://yachiyo.hk;
        if ($uri ~ ^/api/auth/(?:passkeys|device)/) {
            set $tsu_api_origin $http_origin;
        }
        proxy_set_header Origin $tsu_api_origin;'''


def render(text):
    if 'server_name tsukuyomi-space.com www.tsukuyomi-space.com;' not in text:
        raise ValueError('Unexpected virtual host')
    start = '    location ^~ /api/ {\n'
    if text.count(start) != 1:
        raise ValueError('Expected one API block')
    head, block = text.split(start)
    body, end, tail = block.partition('\n    }')
    if not end or 'proxy_set_header Host yachiyo.hk;' not in body:
        raise ValueError('Unknown upstream')
    if body.count(NEW) == 1 and OLD not in body:
        return text
    if body.count(OLD) != 1 or '$tsu_api_origin' in text:
        raise ValueError('Unexpected API origin policy')
    return head + start + body.replace(OLD, NEW) + end + tail


def install(expected, content):
    info = VHOST.stat()
    fd, name = tempfile.mkstemp(dir=VHOST.parent)
    try:
        with os.fdopen(fd, 'wb') as output:
            output.write(content)
            os.fchown(output.fileno(), info.st_uid, info.st_gid)
            os.fchmod(output.fileno(), info.st_mode & 0o777)
            output.flush()
            os.fsync(output.fileno())
        if VHOST.is_symlink() or VHOST.read_bytes() != expected:
            raise RuntimeError('Virtual host changed during installation')
        os.replace(name, VHOST)
    finally:
        Path(name).unlink(missing_ok=True)


def verify():
    # This ownerless status request cannot issue, approve or consume a login.
    for _ in range(6):
        response = subprocess.run([
            'curl', '--silent', '--show-error', '--max-time', '9', '--resolve',
            SITE + ':443:127.0.0.1', '-o', '/dev/null', '-D', '-',
            '-H', 'Content-Type: application/json', '-H', 'Origin: https://' + SITE,
            '-H', 'X-Requested-With: XMLHttpRequest', '-d', '{}',
            'https://' + SITE + '/api/auth/device/status',
        ], capture_output=True, text=True)
        if (response.returncode == 0 and
                re.search(r'^HTTP/\S+ (404|410)\b', response.stdout, re.M) and
                re.search(r'^access-control-allow-origin: https://tsukuyomi-space\.com$',
                          response.stdout, re.M | re.I)):
            return
        time.sleep(2)
    raise RuntimeError('Overseas origin did not reach the API')


def reload_proxy():
    subprocess.run(NGINX + ['-t'], check=True, capture_output=True)
    subprocess.run(NGINX + ['-s', 'reload'], check=True, capture_output=True)


def main():
    if VHOST.is_symlink() or not VHOST.is_file():
        raise ValueError('Expected the overseas virtual host file')
    before = VHOST.read_bytes()
    after = render(before.decode()).encode()
    if before != after:
        backup = Path('/var/backups/tsukuyomi-space/device-origins')
        backup.mkdir(mode=0o700, parents=True, exist_ok=True)
        with (backup / ('vhost-' + str(time.time_ns()) + '.before')).open('xb') as stream:
            stream.write(before)
        install(before, after)
        try:
            reload_proxy()
            verify()
        except BaseException:
            install(after, before)
            reload_proxy()
            raise
    else:
        verify()
    print('Verified the original overseas device login origin')


if __name__ == '__main__':
    main()
