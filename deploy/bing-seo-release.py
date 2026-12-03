"""Publish only the verified search templates alongside the matching domestic frontend."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

stage = Path(sys.argv[1]).resolve()
label = sys.argv[2]
root = Path('/var/www/tsukuyomi-space')
paths = ['backend/middleware/static.js', 'backend/seo/article-search.js', 'backend/seo/compose-page.js', 'backend/seo/render-article.js', 'backend/services/html-sanitizer.js', 'backend/services/site-feed.js', 'shared/markdown.cjs']
backup = Path(tempfile.mkdtemp(prefix='bing-seo-', dir='/var/backups'))
candidate = backup / 'candidate'

def digest(path):
    return hashlib.sha256(path.read_bytes()).digest()

def install(source, target):
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
        temp = Path(tmp.name)
    try:
        shutil.copy2(source, temp)
        st = target.stat()
        os.chown(temp, st.st_uid, st.st_gid)
        os.chmod(temp, st.st_mode & 0o777)
        os.replace(temp, target)
    finally:
        if temp.exists():
            temp.unlink()

def reload_api():
    subprocess.run(['pm2', 'reload', 'tsukuyomi-api'], cwd=root, check=True, stdout=subprocess.DEVNULL)
    for _ in range(30):
        try:
            with urllib.request.urlopen('http://127.0.0.1:3000/api/health', timeout=2) as response:
                if json.load(response)['status'] == 'ok':
                    return
        except (OSError, ValueError):
            pass
        time.sleep(1)
    raise RuntimeError('The reloaded API failed its health check')

for name in paths:
    live = root / name
    assert live.is_file() and not live.is_symlink() and live.resolve() == live
    for folder in [backup, candidate]:
        target = folder / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(live, target)

patch = ['git', 'apply']
# The patch is generated from pinned in-repository paths during the build.
def apply_patch(*args, check=True):
    return subprocess.run([*patch, *args, str(stage/'bing-seo.patch')], cwd=candidate,
        check=check, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

if apply_patch('--check', check=False).returncode == 0:
    apply_patch()
elif apply_patch('--reverse', '--check', check=False).returncode:
    raise RuntimeError('Public page source differs from the verified patch baseline')

for name in paths:
    subprocess.run(['node','--check',str(candidate/name)],check=True)

changed = []
try:
    for name in paths:
        if digest(candidate/name) == digest(backup/name):
            continue
        assert digest(root/name) == digest(backup/name)
        install(candidate/name, root/name)
        changed.append(name)
    if changed:
        reload_api()
    def public(path):
        return subprocess.check_output(['curl','--fail','--silent','--show-error','--max-time','15',
            '--resolve','yachiyo.hk:443:127.0.0.1','https://yachiyo.hk'+path]).decode()
    wiki = public('/wiki/characters/rai')
    assert 'data-seo-fallback' in wiki and '<h2>资料来源</h2>' in wiki
    assert '<noscript>\n  <main>' not in wiki
    assert '八千代 AI 角色对话指南' in public('/topics/ai-character-room')
    assert '月读空间公开动态｜' in public('/rss.xml')
    assert 'noindex,follow' in public('/chatroom') and 'noindex,follow' in public('/growth')
    subprocess.run(['python3', str(stage/'design-frontend-release.py'), str(stage), label], check=True)
except BaseException:
    for name in reversed(changed):
        assert digest(root/name) == digest(candidate/name)
        install(backup/name, root/name)
    if changed:
        reload_api()
    raise
print('Public pages verified; rollback copies:', backup)

# Notify IndexNow only after the live files and endpoints pass verification.
# Use the pre-existing public ownership file and check its configured endpoint.
keyfile = root/'data/indexnow-key'
if keyfile.is_file():
    import re
    key = keyfile.read_text().strip()
    try:
        from urllib.parse import quote
        assert re.fullmatch(r'[a-f0-9]{48}', key)
        assert public('/indexnow-'+key+'.txt') == key
        updated = ['/', '/stage?page=2', '/wiki/characters/rai', '/wiki/terms/yachiyo-cup',
            '/articles/114/article-2', '/articles/118/qwq', '/articles/284/article-6', '/articles/328/1-7',
            '/articles/11/这是一篇公告哦', '/topics/ai-character-room', '/topics/kaguya-yachiyo',
            '/topics/yachiyo-live2d', '/topics/chou-kaguya-hime', '/topics/cosmic-princess-kaguya-wiki', '/topics/pixel-art-community']
        payload = {'host':'yachiyo.hk','key':key,'keyLocation':'https://yachiyo.hk/indexnow-'+key+'.txt',
            'urlList':['https://yachiyo.hk'+quote(path,safe='/?=&') for path in updated]}
        req=urllib.request.Request('https://api.indexnow.org/indexnow',data=json.dumps(payload).encode(),headers={'Content-Type':'application/json'})
        with urllib.request.urlopen(req,timeout=15) as response:
            print('IndexNow:', response.status, 'for', len(updated),'changed canonical URLs')
    except Exception as err:
        print('IndexNow submission unconfirmed:',type(err).__name__,getattr(err,'code',''))
else:
    print('IndexNow ownership file unavailable in the default data directory')
