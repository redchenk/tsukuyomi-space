from email.message import Message
import importlib.util
import pathlib
import unittest
from unittest.mock import patch

path = pathlib.Path(__file__).resolve().parents[1]/'deploy/status-monitor/observer.py'
spec = importlib.util.spec_from_file_location('observer', path)
observer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(observer)


class ObserverTest(unittest.TestCase):
    def test_missing_or_old_samples_are_unknown(self):
        for snapshot in ({}, {'services':[]}, {'version':1,'services':{'tts':{'state':'up','checkedAt':1,'observedAt':1}}}):
            self.assertEqual(observer.ai_state(snapshot,'tts',200000), 'unknown')

    def test_gallery_fallback_and_independent_objects(self):
        assets=[{'id':str(i),'mime_type':'image/png','preview_url':'preview'+str(i),'access_url':'fallback'} for i in range(3)]
        for primary,fallback,expected in [('ok','ok','up'),('http_403','ok','degraded'),('http_503','http_503','down')]:
            with patch.object(observer,'gallery',return_value=assets), patch.object(observer,'image_result',side_effect=lambda u:fallback if u=='fallback' else primary):
                self.assertEqual(observer.cdn_region()['state'],expected)
        with patch.object(observer,'gallery',return_value=[assets[0],assets[0]]),patch.object(observer,'image_result',return_value='transport_error'):
            self.assertEqual(observer.cdn_region()['state'],'unknown')
        with patch.object(observer,'gallery',side_effect=ValueError()):
            self.assertEqual(observer.cdn_region()['state'],'unknown')

    def test_origin_fallback_verifies_bytes_without_following_redirects(self):
        url='/api/assets/gallery-fallback/gallery-id'
        item={'preview_url':'preview','access_url':'old','fallback_url':url}
        with patch.object(observer,'image_result',side_effect=['timeout','ok']) as check:
            self.assertEqual(observer.cdn_object(item),'timeout>ok')
            self.assertEqual([c.args[0] for c in check.call_args_list],['preview',url])
        mime=Message()
        mime['Content-Type']='image/jpeg'
        for status,body,expected in [(206,bytes.fromhex('ffd8ff'),'ok'),(200,b'<html>','invalid_image'),(302,b'','http_302')]:
            with patch.object(observer,'fetch',return_value=(status,mime,body)) as get:
                self.assertEqual(observer.image_read(url),expected)
                self.assertEqual(get.call_args.args[0],observer.SITE+url)
                self.assertEqual(get.call_args.args[1]['Range'],'bytes=0-511')
        self.assertIn('备用路径',observer.cdn_description('up','fallback'))

    def test_direct_preview_requests_range_and_still_checks_type_and_bytes(self):
        url='https://oss.yachiyo.hk/gallery/photo.jpg'
        mime=Message()
        mime['Content-Type']='image/jpeg'
        for status,body,expected in [(206,bytes.fromhex('ffd8ff'),'ok'),(200,bytes.fromhex('ffd8ff'),'ok'),
                                     (206,b'<html>','invalid_image'),(500,b'','http_500')]:
            with patch.object(observer,'fetch',return_value=(status,mime,body)) as get:
                self.assertEqual(observer.image_read(url),expected)
                self.assertEqual(get.call_count,1)
                self.assertEqual(get.call_args.args[1]['Range'],'bytes=0-511')
                self.assertEqual(get.call_args.kwargs,dict(maxbytes=512,timeout=5,prefix=True))
        with patch.object(observer,'fetch') as get:
            self.assertEqual(observer.image_read('https://invalid.example/gallery/x'),'unverified_target')
            get.assert_not_called()

    def test_preview_range_refusal_retries_original_get_before_fallback(self):
        url='https://oss.yachiyo.hk/gallery/photo.jpg'
        mime=Message()
        mime['Content-Type']='image/jpeg'
        good=(200,mime,bytes.fromhex('ffd8ff'))
        for status in (400,403,416,501):
            with patch.object(observer,'fetch',side_effect=[(status,mime,b''),good]) as get:
                self.assertEqual(observer.image_read(url),'ok')
                self.assertNotIn('Range',get.call_args.args[1])
                self.assertEqual(get.call_args.args[0],url)
        item={'preview_url':url,'fallback_url':'/api/assets/gallery-fallback/gallery-id'}
        with patch.object(observer,'fetch',side_effect=[(403,mime,b''),(403,mime,b''),good]) as get:
            self.assertEqual(observer.cdn_object(item),'http_403>ok')
            self.assertEqual(get.call_args.args[0],observer.SITE+item['fallback_url'])

    def test_content_still_checks_original_full_feed(self):
        import gzip
        ok=b'{"success":true,"data":[]}'
        for encoded,body,expected in [(True,ok,True),(False,ok,True),
                                      (True,b'{"success":true,"data":{}}',False),
                                      (True,b'{"success":false,"data":[]}',False)]:
            response=(200,{'Content-Encoding':'gzip'},gzip.compress(body)) if encoded else (200,{},body)
            with patch.object(observer,'fetch',side_effect=[(200,{},ok),response]) as get:
                self.assertEqual(observer.content(),expected)
                self.assertEqual([c.args[0] for c in get.call_args_list],
                                 [observer.SITE+'/api/articles?limit=1',observer.SITE+'/api/messages?limit=1'])
                self.assertEqual(get.call_args.args[1]['Accept-Encoding'],'gzip')
                self.assertEqual(get.call_args.args[1]['Cache-Control'],'no-cache')

    def test_json_compression_limits_and_identity_compatibility(self):
        import gzip
        headers={'Content-Encoding':'GZip'}
        valid=b'{"success":true,"data":{"assets":[]}}'
        with patch.object(observer,'fetch',return_value=(200,headers,gzip.compress(valid))):
            self.assertEqual(observer.gallery(),[])
        with patch.object(observer,'fetch',side_effect=[(406,{},b''),(200,{},valid)]) as get:
            self.assertEqual(observer.gallery(),[])
            self.assertEqual(get.call_args.args[1]['Accept-Encoding'],'identity')
        for body in [gzip.compress(valid)[:-2],b'bad',gzip.compress(valid+b' '*observer.MAX_BODY)]:
            with patch.object(observer,'fetch',return_value=(200,headers,body)):
                with self.assertRaises(ValueError):
                    observer.gallery()
        with patch.object(observer,'fetch',return_value=(401,{},b'{"code":"UNAUTHORIZED"}')) as get:
            self.assertEqual(observer.json_get('/api/auth/me',401)['code'],'UNAUTHORIZED')
            self.assertNotIn('Accept-Encoding',get.call_args.args[1])

    def test_cdn_incidents_keep_thresholds_regions_and_manual_override(self):
        events=[]
        writes=[]
        def api(key,path,payload,post=False):
            if path=='/status-page/info':
                return {'custom_domain':'status.yachiyo.hk',
                        'components':[{'name':observer.LABELS['cdn'],'component_id':'cdn'}]}
            if path.endswith('/active/list'):
                return {'items':[e for e in events if e['type']==payload['type']]}
            if path.endswith('/change/info'): return events[0]
            self.assertTrue(post)
            writes.append(payload.copy())
            if path.endswith('/change/create'):
                self.assertFalse(payload['notify_subscribers'])
                events.append(dict(payload,change_id=7,affected_components=[{'component_id':'cdn'}]))
            elif payload['status']=='resolved': events.clear()
            else: events[0]['updates']=[payload]
            return {}
        history={}
        def poll(i,local,external):
            now=60*i
            state=observer.combined_cdn(external,{'state':local,'checkedAt':now*1000},now*1000)
            observer.reconcile('test',{'cdn':state},history,now,{'domestic':local,'external':external})
        with patch.object(observer,'flash',api):
            poll(1,'up','down')
            self.assertFalse(writes)
            poll(2,'up','down')
            self.assertEqual(writes[0]['description'],observer.cdn_description('up','down'))
            self.assertEqual(writes[0]['updates'][0]['component_changes'][0]['status'],'degraded')
            poll(3,'up','down')
            poll(4,'down','down')
            self.assertEqual(len(writes),1)
            poll(5,'down','down')
            self.assertEqual(writes[-1]['component_changes'][0]['status'],'full_outage')
            poll(6,'up','up')
            self.assertEqual(len(writes),2)
            poll(7,'up','up')
            self.assertEqual([w['status'] for w in writes],['investigating','monitoring','resolved'])
            events.append({'type':'maintenance','affected_components':[{'component_id':'cdn'}]})
            poll(8,'down','down')
            poll(9,'down','down')
            self.assertEqual(len(writes),3)

    def test_fresh_regional_corroboration_and_gateway(self):
        now=200000
        for external,domestic,age,expected in [('down','down',0,'down'),('up','up',0,'up'),('down','up',0,'degraded'),
                                                ('up','down',0,'degraded'),('down','down',181000,'degraded'),('up','up',181000,'unknown')]:
            self.assertEqual(observer.combined_cdn(external,{'state':domestic,'checkedAt':now-age},now),expected)
        snapshot={'version':1,'services':{'llm':{'state':'up','checkedAt':now,'observedAt':now}}}
        with patch.object(observer,'json_get',side_effect=OSError()):
            self.assertEqual(observer.llm_gateway(snapshot,now),'degraded')
            self.assertEqual(observer.llm_gateway({},now),'unknown')

    def test_tts_billing_failure_uses_current_synthesis_evidence(self):
        now=200000
        for online,observed,expected in [(False,'unknown','unknown'),(True,'degraded','degraded'),(False,'down','down'),(True,'up','degraded')]:
            snapshot={'version':1,'services':{'tts':{'state':observed,'checkedAt':now,'observedAt':now}}}
            self.assertEqual(observer.tts_state({'data':{'reason':'credit_unavailable','online':online}},snapshot,now),expected)
        self.assertEqual(observer.tts_state({'data':{'reason':'offline','online':False}},{},now),'down')

    def test_read_and_write_use_the_supported_flashduty_encoding(self):
        with patch.object(observer,'fetch',return_value=(200,{},b'{"data":{}}')) as fetch:
            observer.flash('fixture','/status-page/info',{'page_id':observer.PAGE})
            _, headers, body = fetch.call_args.args
            self.assertIsNone(body)
            self.assertNotIn('Content-Type',headers)
            observer.flash('fixture','/status-page/update',{'page_id':observer.PAGE},True)
            _, headers, body = fetch.call_args.args
            self.assertEqual(headers['Content-Type'],'application/json')
            self.assertIsNotNone(body)
            with self.assertRaises(ValueError):
                observer.flash('fixture','/status-page/info',{'page_id':0})

    def test_incident_lifecycle_is_idempotent_and_silent(self):
        events = []
        writes = []
        info = {'custom_domain':'status.yachiyo.hk','components':[{'name':observer.LABELS['tts'],'component_id':'voice'}]}
        def api(key, endpoint, value, post=False):
            self.assertEqual(value['page_id'],observer.PAGE)
            if endpoint.endswith('/info') and 'change_id' not in value: return info
            if endpoint.endswith('/active/list'): return {'items':events if value['type']=='incident' else []}
            if endpoint.endswith('/change/info'): return events[0]
            self.assertTrue(post)
            writes.append(value.copy())
            if endpoint.endswith('/change/create'):
                self.assertFalse(value['notify_subscribers'])
                events.append(dict(value,change_id=1,affected_components=[{'component_id':'voice'}]))
            elif value['status']=='resolved': events.clear()
            return {}
        history = {}
        with patch.object(observer,'flash',api):
            for now,state in enumerate(['down','down','down','up','up']):
                observer.reconcile('test',{'tts':state},history,now)
            self.assertEqual([v['status'] for v in writes],['investigating','resolved'])
            self.assertEqual(writes[-1]['component_changes'][0]['status'],'operational')
            events.append({'title':'人工事件','type':'incident','affected_components':[{'component_id':'voice'}]})
            for now in (100,160):
                observer.reconcile('test',{'tts':'down'},history,now)
            self.assertEqual(len(writes),2)
        self.assertEqual(observer.thresholds({'value':'down','when':100,'count':2},'down',360)['count'],1)

if __name__=='__main__': unittest.main()
