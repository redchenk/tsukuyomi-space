"""Activate only the Room proxy delta alongside the domestic frontend."""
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
paths = ['shared/llm-protocol.cjs', 'backend/routes/chat.js', 'backend/services/llm.js']
backup = Path(tempfile.mkdtemp(prefix='room-refusal-', dir='/var/backups'))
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
# The patch is generated from three pinned in-repository paths during the build.
def apply_patch(*args, check=True):
    return subprocess.run([*patch, *args, str(stage/'room-backend.patch')], cwd=candidate,
        check=check, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

if apply_patch('--check', check=False).returncode == 0:
    apply_patch()
elif apply_patch('--reverse', '--check', check=False).returncode:
    raise RuntimeError('Room proxy source differs from the verified patch baseline')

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
    subprocess.run(['node','-e', """
const p = require('./shared/llm-protocol.cjs');
const { buildChatPayload } = require('./backend/services/llm');
const assert = require('node:assert/strict');
const chatUrl='https://api.anthropic.com/v1/messages',model='claude-opus-5-5';
assert.throws(()=>p.checkStatus({choices:[{finish_reason:'content_filter'}]}),{code:'LLM_REFUSED'});
assert.equal(buildChatPayload({chatUrl,model,history:[],message:'health',respectRefusal:true}).fallbacks, undefined);
"""],cwd=root,check=True)
    subprocess.run(['python3', str(stage/'design-frontend-release.py'), str(stage), label], check=True)
except BaseException:
    for name in reversed(changed):
        assert digest(root/name) == digest(candidate/name)
        install(backup/name, root/name)
    if changed:
        reload_api()
    raise
print('Room proxy verified; rollback copies:', backup)
