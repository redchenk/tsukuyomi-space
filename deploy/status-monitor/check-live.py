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
if not domestic:
    recent=subprocess.check_output(['journalctl','-u',service,'-n','130','--no-pager','-o','cat'],universal_newlines=True)
    observations=[]
    for line in recent.splitlines():
        if not line.startswith('{'): continue
        try: sample=json.loads(line)
        except ValueError: continue
        if isinstance(sample,dict) and 'room' in sample:
            observations.append([k for k in ('site','api','content','cdn','login','db','llm','tts','room','gallery') if sample.get(k)!='up'])
    print('MONITOR scheduled non-green keys by run (oldest first)',observations[-12:],flush=True)

import tempfile,signal
old='73fa64ba232c52094d28af622646083f46a4ef684d63f215098ceda87fdce03d'
new='9b84642ec91d8af0859478068353eb61941c8e3cf57b46a9e283ab6390832f22'
user='yachiyo-cdn' if domestic else 'yachiyo-status'
checks=('cdn',) if domestic else ('site','api','login','content','gallery','room','cdn','db','llm','tts')
backup=app/('observer.py.saved-'+old[:12])
def require(ok,reason):
    if not ok: raise RuntimeError(reason)
def evidence():
    data=json.loads(state.read_bytes())
    if domestic:
        return data['checkedAt']/1000,{'cdn':data['state']}
    return min(data[k]['when'] for k in checks),{k:data[k]['value'] for k in checks}
def baseline(expected):
    require(observer.is_file() and not observer.is_symlink() and app.resolve()==app and observer.stat().st_uid==0,'unexpected file')
    require(digest(observer.read_bytes())==expected,'live script drift')
    require(ctl('is-enabled',timer)=='enabled' and ctl('is-active',timer)=='active','timer not ready')
    require(ctl('show',timer,'-p','Unit','--value')==service,'timer target drift')
    require(ctl('show',service,'-p','User','--value')==user,'user drift')
    require(str(observer) in ctl('show',service,'-p','ExecStart','--value'),'service target drift')
    when,values=evidence()
    require(0<=time.time()-when<170 and all(v=='up' for v in values.values()),'production evidence not green')
    if domestic:
        require(all(ctl('is-active','yachiyo-status-sample@'+n+'.timer')=='active' for n in ('llm','tts')),'other timers')
    return when
def smoke(source,label):
    child=subprocess.run(['runuser','-u',user,'--','env','-i','PATH=/usr/bin:/bin','/usr/bin/python3','-I','-B','-c',read_only,side],
                          input=source,stdout=subprocess.PIPE,stderr=subprocess.PIPE,cwd='/',timeout=75)
    require(child.returncode==0,'read-only probe failed')
    report=json.loads(child.stdout)
    print('MONITOR',label,report,flush=True)
    require(report['result']=={k:'up' for k in checks},'probe not green')
    if not domestic:
        require(report['regions']=={'domestic':'up','external':'up'},'region disagree')
    if label=='candidate':
        images=[r for r in report['reads'] if r[0]=='image']
        require(len(images)==3 and all(r[1:]==[206,512,True] for r in images),'partial reads not confirmed')
        if not domestic:
            require(any(r[0]=='/api/messages' and r[1]==200 and r[2]<400000 and r[3] for r in report['reads']),'compression not confirmed')
    return report['result']
def exchange(payload,expected):
    require(digest(observer.read_bytes())==expected,'unexpected observer')
    st=observer.stat()
    fd,tmp=tempfile.mkstemp(prefix='.observer-',dir=str(app))
    try:
        with os.fdopen(fd,'wb') as out:
            os.fchown(fd,st.st_uid,st.st_gid)
            os.fchmod(fd,stat.S_IMODE(st.st_mode))
            out.write(payload);out.flush();os.fsync(fd)
        require(not observer.is_symlink() and digest(observer.read_bytes())==expected,'concurrent edit')
        os.replace(tmp,observer)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
def restore():
    require(backup.is_file() and not backup.is_symlink() and digest(backup.read_bytes())==old,'invalid rollback source')
    exchange(backup.read_bytes(),new)
    require(digest(observer.read_bytes())==old,'rollback failed')
    print('MONITOR restored baseline',flush=True)
def activate():
    require(os.geteuid()==0,'need privileged file install')
    if not backup.exists():
        os.link(observer,backup)
    require(not backup.is_symlink() and digest(backup.read_bytes())==old,'backup conflict')
    # Allow any in-flight run of the old code to finish normally.
    deadline=time.monotonic()+85
    while ctl('is-active',service)!='inactive' or time.time()-state.stat().st_mtime>36:
        require(time.monotonic()<deadline,'no safe cutover gap')
        time.sleep(2)
    before=baseline(old)
    require(ctl('show',service,'-p','Result','--value')=='success','baseline failed')
    trigger=ctl('show',timer,'-p','LastTriggerUSec','--value')
    print('MONITOR preflight passed. Backup verified. Awaiting two scheduled samples.',flush=True)
    for event in (signal.SIGHUP,signal.SIGTERM):
        signal.signal(event,lambda *_:sys.exit(1))
    start=time.time()
    try:
        exchange(candidate,old)
        deadline=time.monotonic()+192
        count=0
        while count<2:
            time.sleep(3)
            require(time.monotonic()<deadline,'scheduled samples timed out')
            current=ctl('show',timer,'-p','LastTriggerUSec','--value')
            if current==trigger:continue
            active=ctl('is-active',service)
            require(active!='failed','service failed')
            if active!='inactive':continue
            when,values=evidence()
            if when<=before or when<=start:continue
            require(ctl('show',service,'-p','Result','--value')=='success','timer run failed')
            require(ctl('show',service,'-p','ExecMainStatus','--value')=='0','exit status')
            baseline(new)
            count+=1
            print('MONITOR production sample',side,count,round(when-before,1),'seconds',values,flush=True)
            before,trigger=when,current
        health()
    except BaseException:
        if digest(observer.read_bytes())==new: restore()
        raise
if mode=='inspect': sys.exit(0)
require(mode in ('preflight','publish','verify','revert-domestic','revert-overseas'),'unknown mode')
require(digest(candidate)==new,'unexpected candidate')
compile(candidate,'observer.py','exec')
if mode=='verify':
    baseline(new)
    smoke(candidate,'candidate')
elif mode=='revert-'+side:
    restore()
elif mode=='publish' and digest(observer.read_bytes())==new:
    baseline(new)
    smoke(candidate,'candidate')
    print('MONITOR already active and checked',flush=True)
elif mode in ('preflight','publish'):
    baseline(old)
    live=smoke(observer.read_bytes(),'baseline')
    require(live==smoke(candidate,'candidate'),'check mismatch')
    baseline(old)
    if mode=='preflight' and not domestic:
        require(smoke(candidate,'candidate')==smoke(observer.read_bytes(),'baseline'),'second pass differs')
        baseline(old)
    if mode=='publish': activate()
