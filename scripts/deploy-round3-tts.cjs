'use strict';
// Weight deployment only. Preserve the installed conversation/context modules.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync,spawn}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),app=path.join(os.homedir(),'Applications/Qwen3-TTS-MLX');
const train=path.join(app,'lilith-training-20261024'),round=path.join(train,'round3-20261027');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const plugins=path.join(game,'BepInEx/plugins'),node=path.join(game,'LilithMod/runtime/node/bin/node');
const data=path.join(os.homedir(),'Library/Application Support/LilithAI'),backend=path.join(app,'local-deployment/lilith_speech.py');
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const runtime=()=>JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));
async function api(route,method='GET',body){const r=runtime();if(r.host!=='127.0.0.1'||r.lifecycle!=='standalone')throw Error('unexpected_runtime');const response=await fetch(`http://127.0.0.1:${r.port}${route}`,{method,headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('api_failed:'+route);return response.json();}
async function idle(){const d=await api('/v1/dsh'),s=await api('/v1/speech'),q=await api('/v1/qq'),p=await api('/v1/dsh/reply-parts');if(d.active||(d.pending||[]).length||p.pending||q.pending||q.voice_pending||q.art_pending||['preparing','playing'].includes(s.status)||s.queued)throw Error('service_busy');return {speech:s,qq:{voice_enabled:q.voice_enabled,group_voice_enabled:q.group_voice_enabled,voice_mode:q.voice_mode}};}
async function exited(pid){for(let n=0;n<200;n++){try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')return;}await new Promise(r=>setTimeout(r,50));}throw Error('process_stop_timeout');}
function archive(max){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{max??=db.prepare('SELECT COALESCE(MAX(seq),0) n FROM messages').get().n;const h=crypto.createHash('sha256');let count=0;for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){h.update(JSON.stringify(row));count++;}return {max,count,sha256:h.digest('hex')};}finally{db.close();}}
function startNode(){execFileSync(node,[path.join(game,'LilithMod/companion-service.cjs'),'start'],{stdio:'ignore',env:{...process.env,LILITH_AI_DATA_DIR:data}});}
function startBackend(){const fd=fs.openSync(path.join(app,'logs/round3-production.log'),'a');try{const child=spawn(path.join(app,'.venv/bin/python'),[path.join(app,'local-deployment/server.py')],{cwd:app,detached:true,stdio:['ignore',fd,fd],env:{...process.env,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',TOKENIZERS_PARALLELISM:'false'}});child.unref();return child.pid;}finally{fs.closeSync(fd);}}
async function health(){const r=await fetch('http://127.0.0.1:8875/local/lilith/health',{signal:AbortSignal.timeout(2000)});if(!r.ok)throw Error('backend_not_ready');return r.json();}
(async()=>{
 const chosen=JSON.parse(fs.readFileSync(path.join(round,'selection.json')));
 if(!chosen.deployable||!(chosen.fresh_validation_passed||chosen.human_emotion_accepted))throw Error('candidate_not_validated');
 if(!Object.keys(chosen.checks||{}).length)throw Error('candidate_checks_missing');
 for(const result of Object.values(chosen.checks))if(!result.finite_and_no_new_overflow||!result.no_token_limit||!result.asr_retention)throw Error('candidate_technical_checks_failed');
 if(hash(path.join(chosen.checkpoint,'adapter.safetensors'))!==chosen.sha256)throw Error('candidate_changed');
 const staged=path.join(round,'lilith_speech.staged.py');if(!fs.readFileSync(staged,'utf8').includes(chosen.sha256))throw Error('backend_identity_mismatch');
 if(!fs.readFileSync(path.join(repo,'companion/src/chat-speech.js'),'utf8').includes(chosen.sha256))throw Error('node_identity_mismatch');
 const oldHealth=await health();if(oldHealth.adapter_sha256!==chosen.parent_sha256)throw Error('production_adapter_changed');
 const beforeState=await idle(),old=runtime(),pythonPid=Number(fs.readFileSync(path.join(app,'local-deployment/server.pid'),'utf8'));
 const command=pid=>execFileSync('/bin/ps',['-p',String(pid),'-o','command='],{encoding:'utf8'});
 if(!command(old.pid).includes(path.join(plugins,'companion/src/server.js'))||!command(pythonPid).includes(path.join(app,'local-deployment/server.py')))throw Error('process_identity_mismatch');
 const backup=path.join(os.homedir(),'Library/Application Support/LilithModBackups','round3-tts-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 const targets=[['companion/src/chat-speech.js',path.join(repo,'companion/src/chat-speech.js')],['companion/src/qq-speech.js',path.join(repo,'companion/src/qq-speech.js')]];
 const protectedPaths=['config.json','qq.json','speech-settings.json'].map(f=>path.join(data,f));
 for(const f of ['companion/src/server.js','companion/src/speech-prosody.js','companion/src/qq-bridge.js','companion/src/qq-mind.js','character/lilith.json','character/lilith-style.json','character/lilith-expression.json','character/qq-group-style.json'])protectedPaths.push(path.join(plugins,f));
 protectedPaths.push(path.join(app,'local-deployment/lilith-prosody-references.json'));
 const protectedState=protectedPaths.map(file=>({file,sha256:hash(file)}));
 fs.writeFileSync(path.join(backup,'protected-state.json'),JSON.stringify({beforeState,protectedState},null,2),{mode:0o600});
 for(const f of ['config.json','qq.json','speech-settings.json'])fs.copyFileSync(path.join(data,f),path.join(backup,f));
 for(const [f]of targets){const dst=path.join(backup,f);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.copyFileSync(path.join(plugins,f),dst);}
 fs.copyFileSync(backend,path.join(backup,'lilith_speech.py'));
 const before=archive();const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});db.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));db.close();
 await idle();process.kill(old.pid,'SIGTERM');await exited(old.pid);process.kill(pythonPid,'SIGTERM');await exited(pythonPid);
 let backendPid;
 try{
  for(const [f,src]of targets){const dst=path.join(plugins,f);fs.copyFileSync(src,dst+'.round3');fs.renameSync(dst+'.round3',dst);}
  fs.copyFileSync(staged,backend+'.round3');fs.renameSync(backend+'.round3',backend);backendPid=startBackend();
  let h;for(let i=0;i<80;i++){try{h=await health();break;}catch{}await new Promise(r=>setTimeout(r,250));}
  if(h?.adapter_sha256!==chosen.sha256||h?.adapter_id!==chosen.adapter_id)throw Error('new_backend_identity_mismatch');
  const audio=await fetch('http://127.0.0.1:8875/local/lilith/speech',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:'晚安，安心睡吧。明天的事，明天再慢慢说。',style:'soft',ending:'falling'}),signal:AbortSignal.timeout(60000)});
  if(!audio.ok||audio.headers.get('x-lilith-adapter-sha256')!==chosen.sha256)throw Error('production_synthesis_failed');
  const wav=Buffer.from(await audio.arrayBuffer());if(wav.length<2444||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE')throw Error('production_invalid_audio');fs.writeFileSync(path.join(round,'production-smoke.wav'),wav);
  startNode();await api('/v1/dsh/start','POST',{});
  const state=await idle();h=await health();if(!h.loaded||state.speech.adapter_sha256!==chosen.sha256)throw Error('installed_adapter_not_loaded');
  if(state.speech.enabled!==beforeState.speech.enabled||JSON.stringify(state.qq)!==JSON.stringify(beforeState.qq))throw Error('voice_settings_changed');
  if(JSON.stringify(archive(before.max))!==JSON.stringify(before))throw Error('conversation_archive_changed');
  for(const item of protectedState)if(hash(item.file)!==item.sha256)throw Error('protected_state_changed:'+path.basename(item.file));
  const result={at:new Date().toISOString(),deployed:true,backup,adapter_id:chosen.adapter_id,sha256:chosen.sha256,backend_pid:backendPid,source_files:targets.map(([f])=>f),voice_settings_preserved:true,conversation_archive_preserved:true,context_layer_unchanged:true,game_restart_required:false,real_qq_test_messages_sent:0};
  fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(result,null,2),{mode:0o600});fs.writeFileSync(path.join(repo,'evidence/round3-20261027/deployment.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }catch(e){try{startNode();}catch{}console.error('已写入的文件保留，不自动恢复。');throw e;}
})().catch(e=>{console.error('第三轮 TTS 部署停止：'+e.message);process.exitCode=1;});
