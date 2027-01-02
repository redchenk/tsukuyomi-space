"""Preserve browser origin for WebAuthn on the overseas API proxy only."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

SITE = 'tsukuyomi-space.com'
VHOST = Path('/opt/1panel/www/conf.d/tsukuyomi-space.com.conf')
NGINX = ['docker', 'exec', '1Panel-openresty-HX9X', 'nginx']
OLD = '        proxy_set_header Origin https://yachiyo.hk;'
PREVIOUS = '''        # WebAuthn verifies the signed origin. Preserve it on both device flows.
        set $tsu_api_origin https://yachiyo.hk;
        if ($uri ~ ^/api/auth/(?:passkeys|device)/) {
            set $tsu_api_origin $http_origin;
        }
        proxy_set_header Origin $tsu_api_origin;'''
NEW = '''        # Use the verified origin for short-lived device challenges and QR polls.
        # Inherit the API headers below, retaining the browser's WebAuthn origin.
        location ~ ^/api/auth/(?:passkeys|device)/ {
            set $tsu_api_origin $http_origin;
            proxy_pass https://origin.yachiyo.hk;
            proxy_ssl_verify_depth 3;
            proxy_ssl_verify on;
            proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
        }
        set $tsu_api_origin https://yachiyo.hk;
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
    if 'proxy_ssl_name yachiyo.hk;' not in body or 'proxy_ssl_server_name on;' not in body:
        raise ValueError('Unknown upstream TLS policy')
    if body.count(NEW) == 1 and OLD not in body and PREVIOUS not in body:
        return text
    if 'location ~ ^/api/auth/' in body:
        raise ValueError('Conflicting auth location')
    if body.count(PREVIOUS) == 1 and OLD not in body:
        return head + start + body.replace(PREVIOUS, NEW) + end + tail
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


def probe(path, status):
    response = subprocess.run([
        'curl', '--silent', '--show-error', '--max-time', '9', '--resolve',
        SITE + ':443:127.0.0.1', '-D', '-',
        '-H', 'Content-Type: application/json', '-H', 'Origin: https://' + SITE,
        '-H', 'X-Requested-With: XMLHttpRequest', '-d', '{}',
        'https://' + SITE + '/api/auth/' + path,
    ], capture_output=True, text=True)
    headers, _, body = response.stdout.partition('\n\n')
    if (response.returncode or not re.match(r'HTTP/\S+ ' + str(status) + r'\b', headers)
            or not re.search(r'^access-control-allow-origin: https://' + re.escape(SITE) + '$',
                             headers, re.M | re.I)):
        return False
    if path == 'passkeys/login/options':
        try:
            options = json.loads(body)['data']['options']
            return options['rpId'] == SITE and options['userVerification'] == 'required'
        except (ValueError, TypeError, KeyError):
            return False
    return True


def verify():
    # Ownerless requests cannot approve or consume a login. Never log a challenge.
    for _ in range(4):
        if probe('device/status', 410) and probe('passkeys/login/options', 200):
            return
        time.sleep(2)
    raise RuntimeError('Overseas device login or passkey origin did not verify')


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
