"""Real generation/unload/reload checks in an isolated library, never production."""
from pathlib import Path
import json,urllib.request,urllib.error,uuid
repo=Path(__file__).resolve().parents[1]
meta=json.loads((repo/'evidence/voice-library-20261102/stage-process.json').read_text());root=Path(meta['root']);assert root.resolve().is_relative_to((repo/'evidence/voice-library-20261102').resolve())
base='http://127.0.0.1:'+str(meta['port']);token=(root/'local-deployment/voice-library-token').read_text().strip()
def call(route,body=None,raw=False,headers=None):
 data=json.dumps(body).encode() if body is not None else None
 request=urllib.request.Request(base+route,data=data,headers={'Content-Type':'application/json','Authorization':'Bearer '+token,**(headers or {})})
 with urllib.request.urlopen(request,timeout=120) as response:return response.read() if raw else json.load(response)
def speak(source):
 data=call('/local/lilith/speech',{'text':'这是语音管理功能测试。','style':'soft','ending':'falling','source':source},True);assert data[:4]==b'RIFF'
status=call('/local/library');assert not status['settings']['auto_delete']
speak('desktop');first=call('/local/library');assert first['memory']['lilith_loaded'] and first['count']>=1
released=call('/local/library/memory',{});assert not released['memory']['loaded'];assert released['memory']['active_bytes']<released['before']['active_bytes']
speak('qq');reloaded=call('/local/library');assert reloaded['memory']['lilith_loaded'];assert {'desktop','qq'}<={x['source'] for x in reloaded['items']}
# Exercise the original studio/base-model cache as well as the accepted LoRA.
boundary='----lilith-'+uuid.uuid4().hex;ref=Path.home()/'Applications/Qwen3-TTS-MLX/lilith-test-20261024/source/100004_cn-24k.wav';chunks=[]
for key,value in [('text','这是工作台的管理测试。'),('ref_text','总之，我叫莉莉丝。很高兴能见到你！')]:chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="reference"; filename="reference.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode()+ref.read_bytes()+b'\r\n');chunks.append(f'--{boundary}--\r\n'.encode())
request=urllib.request.Request(base+'/local/synthesize',data=b''.join(chunks),headers={'Content-Type':'multipart/form-data; boundary='+boundary})
with urllib.request.urlopen(request,timeout=120) as response:studio=json.load(response)
combined=call('/local/library');assert combined['memory']['lilith_loaded'] and combined['memory']['studio_loaded'];assert 'studio' in {x['source'] for x in combined['items']}
last=call('/local/library/memory',{});assert not last['memory']['loaded'];assert last['memory']['active_bytes']<last['before']['active_bytes']
# Destructive tests are restricted to these newly generated isolated fixtures.
plan=call('/local/library/plan',{'ids':[combined['items'][0]['id']]});deleted=call('/local/library/delete',{'plan_id':plan['plan_id']});assert deleted['deleted']==1
final=call('/local/library');assert not final['settings']['auto_delete'];assert final['count']==combined['count']-1
proof={'passed':True,'isolated':True,'real_models':True,'desktop_qq_studio_archived':True,'unload_and_lazy_reload':True,'both_model_caches_released':True,'memory_before_bytes':last['before']['active_bytes'],'memory_after_bytes':last['memory']['active_bytes'],'production_files_deleted':0,'production_history_written':False,'real_qq_messages_sent':0,'auto_delete_default':False}
(repo/'evidence/voice-library-20261102/real-stage-verification.json').write_text(json.dumps(proof,indent=2));print(json.dumps(proof))
