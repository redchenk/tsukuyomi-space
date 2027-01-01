# Run only the read-only entry points, without the service's alert credentials.
from pathlib import Path
import json,sys,urllib.parse,types,time
side=sys.argv[1]
probe=types.ModuleType('readonly_probe')
exec(compile(sys.stdin.buffer.read(),'observer.py','exec'),probe.__dict__)
old_fetch=probe.fetch
seen=[]
def measured(url,headers=None,data=None,**options):
    parsed=urllib.parse.urlsplit(url)
    if data is not None or parsed.scheme!='https' or parsed.netloc not in ('yachiyo.hk','oss.yachiyo.hk'):
        raise RuntimeError('non-probe destination blocked')
    t=time.monotonic()
    item=parsed.path if parsed.path in ('/','/room','/api/messages','/api/assets/gallery') else 'bundle' if parsed.path.startswith('/assets/') else 'other'
    try:
        code,meta,body=old_fetch(url,headers,data,**options)
    except Exception as exc:
        seen.append(['failure',item,type(exc).__name__,round(time.monotonic()-t,2)])
        raise
    if item in ('/room','/','bundle'):
        seen.append([item,code,len(body),round(time.monotonic()-t,2)])
    if parsed.netloc=='oss.yachiyo.hk':
        interval=meta.get('Content-Range','')
        seen.append(['image',code,len(body),interval.startswith('bytes 0-511/')])
    elif parsed.path in ('/api/messages','/api/assets/gallery'):
        seen.append([parsed.path,code,len(body),meta.get('Content-Encoding','identity')=='gzip'])
    return code,meta,body
probe.fetch=measured
try:
    regions={}
    result={'cdn':probe.cdn_region()['state']} if side=='domestic' else probe.collect(regions)
    print(json.dumps(dict(result=result,regions=regions,reads=sorted(seen)),sort_keys=True))
except Exception as error:
    print(type(error).__name__,file=sys.stderr)
    sys.exit(1)
