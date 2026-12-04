"""Summarize the pilot's completed checks without including request bodies or credentials."""
import datetime
import json
import re
import subprocess
from pathlib import Path
from zoneinfo import ZoneInfo

BASE = Path('/srv/tsukuyomi-pg-pilot')
OPS = BASE / 'ops'

def log(name):
    return (OPS / name).read_text(errors='replace')

def counts(text):
    keys = ('tests','pass','fail','cancelled','skipped','todo')
    series = {k:[int(n) for n in re.findall(r'^ℹ '+k+r' (\d+)$',text,re.M)] for k in keys}
    if not series['tests'] or len({len(items) for items in series.values()}) != 1:
        raise ValueError('Incomplete Node test report')
    for total,passed,failed,cancelled,skipped,todo in zip(*(series[k] for k in keys)):
        if total != passed or any((failed,cancelled,skipped,todo)):
            raise ValueError('Node report has outstanding cases')
    # The frontend build emits its own probe before the full frontend suite.
    return series['pass'][-1]

def suites(dir_name, expected=None):
    files=list((OPS / dir_name).glob('*.log'))
    names={p.name.removesuffix('.log') for p in files}
    if expected is not None and names!=expected:
        raise ValueError('Missing or unexpected suites: '+str(sorted(names^expected)))
    return dict(sorted((p.name.removesuffix('.log'),counts(p.read_text(errors='replace'))) for p in files))

def passed(name, markers):
    data=log(name)
    if not all(m in data for m in markers):
        raise ValueError('Incomplete verification in '+name)
    return data.strip().splitlines()

def sql(database,statement):
    args=['docker','exec','tsukuyomi-pg-pilot-db','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',database,'-c',statement]
    return subprocess.check_output(args,text=True).strip()

names={p.name for p in (BASE/'site/tests').glob('*.test.*') if not p.name.startswith('.') and p.suffix in {'.cjs','.js','.mjs'}}
frontend={x for x in names if x.startswith('frontend-')}
primary=suites('final-results',names-frontend)
providers=suites('isolated-results',{'payments.test.js','github-oauth.test.js','google-oauth.test.js','qq-oauth-binding.test.js','official-tts.test.js','room-official-api.test.mjs','api.test.js'})
python_logs=log('python-final.log')+log('storage-verification.log')
python_total=sum(int(n) for n in re.findall(r'^Ran (\d+) tests?',python_logs,re.M))
assert python_total and len(re.findall(r'^OK$',python_logs,re.M))==9 and 'FAILED (' not in python_logs
volume=passed('volume-import.log',['Imported and verified 99 tables, 131433 rows','Verified import duration'])
entropy=passed('entropy-rehearsal.log',['Imported and verified 99 tables, 131433 rows','Verified import seconds'])
restore=passed('restore.log',['PASS schema, ownership','Restore seconds'])
races=passed('wallet-race.log',['exact final balance 30 and hold 0'])
reconnect=passed('connection-recovery.log',['PASS existing Node process'])
rehearsal=passed('restart-rehearsal.log',['PASS database restart','PASS API process restart'])
load_test=[json.loads(line) for line in log('compare-load.log').splitlines() if line.startswith('{')]
assert len(load_test)==2 and all(item['rows']==120 and not any(item['errors']) for item in load_test)
mismatches=int(sql('site_rehearsal',"""WITH totals AS (SELECT user_id,sum(balance_delta_atoms) b,sum(held_delta_atoms) h FROM billing_wallet_entries GROUP BY user_id)
SELECT count(*) FROM billing_wallets LEFT JOIN totals USING(user_id) WHERE balance_atoms IS DISTINCT FROM b OR held_atoms IS DISTINCT FROM h"""))
assert mismatches==0
for root, manifest in [('site','deployed-source-sha256'),('public-assets','public-asset-sha256')]:
    subprocess.run(['sha256sum','--check','--quiet',str(OPS/manifest)],cwd=BASE/root,check=True)
assert not subprocess.check_output(['docker','port','tsukuyomi-pg-pilot-db'],text=True).strip()
assert subprocess.check_output(['docker','network','inspect','-f','{{.Internal}}','tsukuyomi-pg-pilot-qa'],text=True).strip()=='true'
report={
    'verified_at':datetime.datetime.now(ZoneInfo('Asia/Shanghai')).isoformat(timespec='seconds'),
    'public_trial':'https://192.3.99.214',
    'scope':'Main site PostgreSQL, synthetic isolated data, no paid upstream, real payment or production OAuth credentials.',
    'source_files_sha256_verified':len(log('deployed-source-sha256').splitlines()),
    'runtime_access':{'database_host_port':None,'test_network_internal':True,'runtime_role':'site_runtime','schema_create':sql('site_trial',"SELECT has_schema_privilege('site_runtime','public','CREATE')")=='t'},
    'schema':{'business_tables':int(sql('site_trial',"SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename<>'site_pg_baseline'")),'foreign_keys':int(sql('site_trial',"SELECT count(*) FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace")),'business_triggers':int(sql('site_trial','SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal'))},
    'postgres_version':sql('site_trial','SHOW server_version'),
    'main_site':{'frontend_files':len(frontend),'frontend_cases':counts(log('final-frontend.log')),'other_files':len(primary),'other_cases':sum(primary.values()),'suites':primary},
    'independent_gateway_cases':counts(log('gateway-final.log')),
    'python_cases':python_total,'sqlite_compatibility_cases':counts(log('sqlite-regression.log')),
    'outbound_disabled_network_suites':providers,
    'migration':{'representative':volume,'less_compressible':entropy,'rollback_and_retry':passed('import-retry.log',['PASS mid-import','destructive overwrite was refused'])},
    'wallet':{'ledger_discrepancies':mismatches,'rehearsal_accounts':int(sql('site_rehearsal','SELECT count(*) FROM billing_wallets')),'concurrent_operations':races,'largest_credit_atoms':sql('site_rehearsal','SELECT max(balance_delta_atoms) FROM billing_wallet_entries')},
    'restore':restore,'connection_recovery':reconnect,'service_restarts':rehearsal,
    'four_process_read_write_comparison':load_test,
    'real_embedding_and_worker':passed('memory-roundtrip.log',['PASS actual 512D']),
    'tls_keepalive':passed('https-visits.log',['PASS six concurrent']),
    'dialect':passed('dialect-roundtrip.log',['PASS case folding']),
    'media_files_sha256_verified':len(log('public-asset-sha256').splitlines()),
    'certificate_renewal_rehearsal':bool(passed('cert-renew-check.log',['all simulated renewals succeeded'])),
    'browser':json.loads(log('browser-acceptance.json')),
    'domestic_cutover':False,
}
print(json.dumps(report,ensure_ascii=False,indent=2))
