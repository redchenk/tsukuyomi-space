import datetime,hashlib,json,os,stat,subprocess,sys,time
from pathlib import Path
side,mode=sys.argv[1:]
assert side in ('domestic','overseas')
domestic=side=='domestic'
app=Path('/opt/yachiyo-status' if domestic else '/opt/yachiyo-status-observer')
observer=app/'observer.py'
service='yachiyo-status-'+('cdn' if domestic else 'observer')+'.service'
timer='yachiyo-status-'+('sample@cdn' if domestic else 'observer')+'.timer'
state=Path('/var/lib')/service[:-8]/('public.json' if domestic else 'history.json')
def digest(data):
    return hashlib.sha256(data).hexdigest()
def ctl(*args):
    return subprocess.run(['systemctl',*args],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,universal_newlines=True).stdout.strip()
def props(unit,*keys):
    return {k:ctl('show',unit,'-p',k,'--value') for k in keys}
def health():
    print('MONITOR',side,'runtime',sys.version.split()[0],'as_root',os.geteuid()==0,flush=True)
    print('MONITOR timer',props(timer,'ActiveState','UnitFileState','Unit','LastTriggerUSec'))
    print('MONITOR unit',props(service,'User','ActiveState','Result','ExecMainStatus','ExecMainExitTimestamp','StateDirectory'))
    print('MONITOR script',digest(observer.read_bytes()) if observer.is_file() else 'missing','regular',not observer.is_symlink(),'unit_target',str(observer) in ctl('show',service,'-p','ExecStart','--value'))
    if state.is_file():
        v=json.loads(state.read_bytes())
        values={'cdn':v.get('state')} if domestic else {k:v[k].get('value') for k in ['site','api','login','content','gallery','room','cdn','db','llm','tts'] if isinstance(v.get(k),dict)}
        print('MONITOR results',int(time.time()-state.stat().st_mtime),{k:s if s in ('up','down','degraded','unknown') else '?' for k,s in values.items()},'header_age',None if domestic else int(time.time()-v.get('header',0)))
    else:
        print('MONITOR state missing')
    if domestic:
        print('MONITOR other timers',[(n,ctl('is-active','yachiyo-status-sample@'+n+'.timer')) for n in ('llm','tts')])
    print('MONITOR timers available',[v.split()[0] for v in ctl('list-units','yachiyo-status*.timer','--plain','--no-legend','--all').splitlines() if v.strip()])
health()
