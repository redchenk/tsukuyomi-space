"""Restart only the pilot database and API, then verify committed data and the shared-loopback gateway."""
import json
import subprocess
import time
import urllib.error
import urllib.request
import uuid

PREFIX = 'tsukuyomi-pg-pilot-'
marker = 'recovery-' + uuid.uuid4().hex

def docker(*args):
    return subprocess.check_output(['docker', *args], text=True).strip()

def sql(statement):
    return docker('exec', PREFIX+'db','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','site_trial','-c',statement)

def articles():
    with urllib.request.urlopen('http://127.0.0.1:18443/api/articles',timeout=2) as res:
        body=json.load(res)
        return bool(body.get('success') and body.get('data'))

def gateway():
    output=docker('exec', PREFIX+'web','node','-e',
        "fetch('http://127.0.0.1:18799/official-api/healthz').then(r=>r.json()).then(x=>console.log(x.status)).catch(()=>process.exit(1))")
    return output=='ok'

def wait_for(f,timeout=75):
    start=time.monotonic()
    while time.monotonic()-start<timeout:
        try:
            if f(): return round(time.monotonic()-start,2)
        except (OSError, ValueError, subprocess.CalledProcessError):
            pass
        time.sleep(.25)
    raise RuntimeError('Readiness timeout')

assert articles() and gateway()
sql(f"INSERT INTO users(id,username,email,password_hash) VALUES('{marker}','{marker}','{marker}@example.invalid','disabled')")
try:
    before=docker('inspect','-f','{{.State.StartedAt}}', PREFIX+'web')
    start=time.monotonic()
    op=subprocess.Popen(['docker','restart',PREFIX+'db'],stdout=subprocess.DEVNULL)
    bad=0
    while op.poll() is None:
        try:
            if not articles(): bad+=1
        except (OSError,ValueError): bad+=1
        time.sleep(.2)
    assert op.returncode==0
    wait_for(articles)
    assert docker('inspect','-f','{{.State.StartedAt}}',PREFIX+'web')==before
    assert sql(f"SELECT count(*) FROM users WHERE id='{marker}'")=='1'
    print('PASS database restart, committed record retained, API recovered in existing process. Elapsed seconds',round(time.monotonic()-start,2),'failed probes',bad,flush=True)
    docker('restart',PREFIX+'web')
    wait_for(articles)
    assert wait_for(gateway)>=0
    print('PASS API process restart, gateway remains in same private network namespace.',flush=True)
finally:
    sql(f"DELETE FROM users WHERE id='{marker}'")
