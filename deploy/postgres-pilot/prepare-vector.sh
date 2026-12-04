#!/usr/bin/env bash
set -euo pipefail
cd /srv/tsukuyomi-pg-pilot
mkdir -p vector/build vector/models
install -d -o 1000 -g 1000 -m 0700 data/room-vector
cp site/backend/local-memory/requirements.lock vector/build/
docker build --pull -t tsukuyomi-pg-pilot-vector:local -f - vector/build <<'DOCKER'
FROM python@sha256:ef56ae98435cc40d8a27020b0b32a9941515acd5840f0fba34858bb34dd362d1
COPY requirements.lock /tmp/
RUN pip --disable-pip-version-check install --no-cache-dir --only-binary=:all: --require-hashes -r /tmp/requirements.lock
DOCKER
python3 - <<'PY'
import hashlib, json, os, shutil, urllib.request
from pathlib import Path
base = Path('vector/models')
def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()
for name, spec in json.loads(Path('site/backend/local-memory/models.manifest.json').read_text()).items():
    path=base/name
    if path.exists() and digest(path)==spec['sha256']: continue
    tmp=path.with_suffix('.part')
    with urllib.request.urlopen(spec['url'],timeout=120) as r,tmp.open('wb') as f:
        shutil.copyfileobj(r,f)
    if digest(tmp)!=spec['sha256']: raise ValueError('Model checksum mismatch '+name)
    os.replace(tmp,path)
    print('Verified',name,flush=True)
PY
