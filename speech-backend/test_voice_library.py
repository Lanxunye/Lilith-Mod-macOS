import asyncio, json, os, socket, tempfile, threading, time, unittest, urllib.request, urllib.error
from pathlib import Path
from unittest.mock import patch
from voice_library import VoiceLibrary, LibraryError

class LibraryTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);self.cache=self.root/'cache';self.cache.mkdir();self.now=time.time();self.running=False
        self.lib=VoiceLibrary(self.root,self.cache,clock=lambda:self.now,busy=lambda:self.running)
    def tearDown(self):self.tmp.cleanup()
    def audio(self,days=0):
        name=self.lib.save(b'RIFFfixture','测试语音','desktop');os.utime(self.lib.outputs/name,(self.now-days*86400,)*2);return name
    def test_default_disabled_and_protected_material(self):
        name=self.audio(30);reference=self.root/'references';reference.mkdir();(reference/name).write_bytes(b'reference');self.assertIsNone(self.lib.due());self.assertTrue((self.lib.outputs/name).exists())
        plan=self.lib.plan();self.assertEqual(plan['count'],1);self.assertEqual(self.lib.delete(plan['plan_id'])['deleted'],1);self.assertTrue((reference/name).exists());self.assertFalse((self.lib.outputs/name).with_suffix('.json').exists())
    def test_plan_expiry_changes_busy_and_single_use(self):
        name=self.audio();p=self.lib.plan(ids=[name]);self.running=True
        with self.assertRaises(LibraryError):self.lib.delete(p['plan_id'])
        self.running=False;(self.lib.outputs/name).write_bytes(b'changed');self.assertEqual(self.lib.delete(p['plan_id'])['skipped'],1)
        with self.assertRaises(LibraryError):self.lib.delete(p['plan_id'])
        p=self.lib.plan(ids=[name]);self.now+=601
        with self.assertRaises(LibraryError):self.lib.delete(p['plan_id'])
        self.assertTrue((self.lib.outputs/name).exists())
    def test_paths_links_leases_and_cache_scope(self):
        name=self.audio();outside=self.root/'treasure';outside.write_bytes(b'do not delete');link=self.lib.outputs/'20261102-000000-aaaaaaaa.wav';link.symlink_to(outside)
        with self.assertRaises(LibraryError):self.lib.plan(ids=['../../treasure'])
        with self.assertRaises(LibraryError):self.lib.audio(link.name)
        self.lib.reading[name]=1;self.assertEqual(self.lib.plan()['count'],0);self.lib.reading.clear()
        cached=self.cache/'11111111-1111-1111-1111-111111111111.wav';cached.write_bytes(b'cache');(self.cache/'unmanaged.txt').write_bytes(b'keep')
        self.assertEqual(self.lib.delete(self.lib.plan(collection='cache')['plan_id'])['deleted'],1);self.assertTrue((self.lib.outputs/name).exists());self.assertTrue(outside.exists());self.assertTrue((self.cache/'unmanaged.txt').exists())
    def test_schedule_retention_restart_and_disable(self):
        old=self.audio(10);fresh=self.audio(1)
        self.lib.update({'auto_delete':True,'retention_days':7,'cleanup_time':'03:00'});next_run=self.lib.settings['next_cleanup_at'];self.assertGreater(next_run,self.now);self.assertIsNone(self.lib.due())
        self.now=next_run+1;restarted=VoiceLibrary(self.root,self.cache,clock=lambda:self.now);result=restarted.due();self.assertEqual(result['deleted'],1);self.assertFalse((restarted.outputs/old).exists());self.assertTrue((restarted.outputs/fresh).exists());self.assertIsNone(restarted.due())
        restarted.update({'auto_delete':False,'retention_days':7,'cleanup_time':'03:00'});self.now+=864000;self.assertIsNone(restarted.due());self.assertTrue((restarted.outputs/fresh).exists())
    def test_invalid_settings_fail_closed(self):
        for body in [None,{}, {'auto_delete':True,'retention_days':0,'cleanup_time':'03:00'},{'auto_delete':True,'retention_days':7,'cleanup_time':'25:00'}]:
            with self.assertRaises(LibraryError):self.lib.update(body)
        self.lib.settings_file.parent.mkdir(exist_ok=True);self.lib.settings_file.write_text('{"auto_delete":"yes","retention_days":-1}')
        self.assertFalse(VoiceLibrary(self.root,self.cache).settings['auto_delete'])

class ApiTests(unittest.TestCase):
    def setUp(self):
        from fastapi import FastAPI
        import uvicorn
        from voice_library_api import install_library
        self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);(self.root/'local-deployment').mkdir();self.started=threading.Event();self.finish=threading.Event();self.loaded=True
        app=FastAPI()
        async def release():self.loaded=False;return {'released':True}
        with patch.dict(os.environ,{'LILITH_AI_DATA_DIR':str(self.root/'data')}):
            self.lib=install_library(app,self.root,lambda:{'loaded':self.loaded,'active_bytes':100 if self.loaded else 0,'cache_bytes':0},release)
        @app.post('/local/lilith/speech')
        async def generate():
            self.started.set();await asyncio.to_thread(self.finish.wait);return {'ok':True}
        self.sock=socket.socket();self.sock.bind(('127.0.0.1',0));self.sock.listen();port=self.sock.getsockname()[1]
        self.server=uvicorn.Server(uvicorn.Config(app,log_level='error'));self.thread=threading.Thread(target=lambda:self.server.run(sockets=[self.sock]),daemon=True);self.thread.start()
        for _ in range(100):
            if self.server.started:break
            time.sleep(.01)
        self.base='http://127.0.0.1:'+str(port);self.token=app.state.voice_library_token
    def tearDown(self):self.finish.set();self.server.should_exit=True;self.thread.join(5);self.sock.close();self.tmp.cleanup()
    def call(self,path='',method='GET',body=None,auth=True):
        headers={'Content-Type':'application/json'}
        if auth:headers['Authorization']='Bearer '+self.token
        req=urllib.request.Request(self.base+'/local/library'+path,method=method,headers=headers,data=json.dumps(body).encode() if body is not None else None)
        try:
            with urllib.request.urlopen(req,timeout=10) as response:return response.status,json.load(response)
        except urllib.error.HTTPError as error:return error.code,json.load(error)
    def test_auth_plan_delete_open_and_memory(self):
        self.assertEqual(self.call(auth=False)[0],401);self.assertEqual(self.call('/memory','POST',{},False)[0],401)
        name=self.lib.save(b'RIFFtest','测试');status,data=self.call();self.assertEqual(status,200);self.assertEqual(data['count'],1)
        self.assertEqual(self.call('/settings','PATCH',[])[0],400)
        with patch('voice_library_api.subprocess.run') as opened:
            self.assertEqual(self.call('/open','POST',{'collection':'generated'})[0],200);self.assertEqual(opened.call_args.args[0],['/usr/bin/open',str(self.lib.outputs)])
        self.assertEqual(self.call('/open','POST',{'collection':'../../'})[0],400)
        _,plan=self.call('/plan','POST',{'ids':[name]});self.assertEqual(self.call('/delete','POST',{'plan_id':plan['plan_id']})[1]['deleted'],1)
        self.assertEqual(self.call('/memory','POST',{})[1]['memory']['loaded'],False)
    def test_active_inference_refuses_unload(self):
        def request():
            with urllib.request.urlopen(urllib.request.Request(self.base+'/local/lilith/speech',data=b'{}',headers={'Content-Type':'application/json'}),timeout=10) as r:r.read()
        request_thread=threading.Thread(target=request);request_thread.start();self.assertTrue(self.started.wait(3));self.assertEqual(self.call('/memory','POST',{})[0],409);self.assertTrue(self.loaded);self.finish.set();request_thread.join(3);self.assertEqual(self.call('/memory','POST',{})[0],200)

if __name__=='__main__':unittest.main(verbosity=2)
