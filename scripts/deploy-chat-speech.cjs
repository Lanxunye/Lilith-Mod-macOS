'use strict';
// Bounded local deployment. Keep configuration, journals, accepted DSH extensions and native bridge intact.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const plugins=path.join(game,'BepInEx/plugins'),node=path.join(game,'LilithMod/runtime/node/bin/node');
const hash=p=>fs.existsSync(p)?crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'):null;
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));if(r.lifecycle!=='standalone'||r.host!=='127.0.0.1')throw Error('unexpected_service_runtime');return r;}
async function api(route,method='GET',body){const r=runtime(),response=await fetch(`http://127.0.0.1:${r.port}`+route,{method,headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('service_request_failed:'+route);return response.json();}
async function waitExit(pid){for(let n=0;n<200;n++){try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')return;}await new Promise(r=>setTimeout(r,50));}throw Error('process_stop_timeout');}
function archive(max){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{max??=db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n;const digest=crypto.createHash('sha256');let count=0;for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){digest.update(JSON.stringify(row));count++;}return {max,count,sha256:digest.digest('hex')};}finally{db.close();}}
async function idle(){const dsh=await api('/v1/dsh');if(dsh.active)throw Error('dsh_task_in_progress');const parts=await api('/v1/dsh/reply-parts');if(parts.pending)throw Error('reply_parts_in_progress');return dsh.pending||[];}
function startService(){execFileSync(node,[path.join(game,'LilithMod/companion-service.cjs'),'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'ignore'});}
(async()=>{
 const pending=await idle();
 const health=await(await fetch('http://127.0.0.1:8875/local/lilith/health')).json();
 if(health.adapter_sha256!=='301dc9b1c30ad2b426cd1ea85fee55fcfb0db08a81e696472a527617fc79accb'||!health.loaded)throw Error('accepted_speech_backend_not_verified');
 const backup=path.join(data,'deploy-backups','chat-speech-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 fs.writeFileSync(path.join(backup,'pending-approvals.json'),JSON.stringify(pending,null,2),{mode:0o600});
 const files=['LilithMod.dll','companion/src/server.js','companion/src/chat-speech.js','companion/src/qq-bridge.js','companion/src/qq-capabilities.js','companion/src/qq-speech.js','companion/web/index.html','companion/web/app.js'];
 const sources={'LilithMod.dll':path.join(repo,'plugin/bin/Release/net6.0/LilithMod.dll')};
 const records=files.map(file=>{const dst=path.join(plugins,file),saved=path.join(backup,file);fs.mkdirSync(path.dirname(saved),{recursive:true});if(fs.existsSync(dst))fs.copyFileSync(dst,saved);return {file,before_sha256:hash(dst),after_sha256:hash(sources[file]||path.join(repo,file))};});
 const protectedFiles=['config.json','qq.json','dsh-lilith/home/profiles/lilith/package.json','dsh-lilith/home/speak-up/lilith-config.json','dsh-lilith/home/fish-memory/lilith-config.json','dsh-lilith/home/fish-memory/lilith-owner.json'];
 const protectedState=protectedFiles.map(file=>({file:path.join(data,file),sha256:hash(path.join(data,file))}));
 protectedState.push({file:path.join(plugins,'liblilith_macos.dylib'),sha256:hash(path.join(plugins,'liblilith_macos.dylib'))});
 const before=archive();const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});db.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));db.close();
 const executable=path.join(game,'Lilith.app/Contents/MacOS/Lilith');
 const games=execFileSync('/bin/ps',['-axo','pid=,comm='],{encoding:'utf8'}).split('\n').map(s=>s.trim().match(/^(\d+)\s+(.+)$/)).filter(m=>m&&m[2]===executable).map(m=>Number(m[1]));
 for(const pid of games){process.kill(pid,'SIGTERM');await waitExit(pid);}
 await idle();const old=runtime();
 const cmd=execFileSync('/bin/ps',['-p',String(old.pid),'-o','command='],{encoding:'utf8'});
 if(!cmd.includes(path.join(plugins,'companion/src/server.js')))throw Error('service_identity_mismatch');
 process.kill(old.pid,'SIGTERM');await waitExit(old.pid);
 try{
  for(const file of files){const src=sources[file]||path.join(repo,file),dst=path.join(plugins,file);fs.copyFileSync(src,dst+'.speech-deploy');fs.renameSync(dst+'.speech-deploy',dst);}
  startService();
  const state=await api('/v1/speech');if(state.adapter_sha256!==health.adapter_sha256)throw Error('speech_service_not_loaded');
  await api('/v1/dsh/start','POST',{});
  if(JSON.stringify(archive(before.max))!==JSON.stringify(before))throw Error('conversation_archive_changed');
  for(const entry of protectedState)if(hash(entry.file)!==entry.sha256)throw Error('protected_state_changed:'+path.basename(entry.file));
  const proof={at:new Date().toISOString(),backup,deployed:true,game_stopped:games.length>0,game_restart_required:true,
   speech_adapter_sha256:health.adapter_sha256,speech_default_enabled:state.enabled,archive_preserved:true,
   config_qq_memory_preserved:true,native_bridge_preserved:true,pending_approvals_archived:pending.length,files:records};
  fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});
  fs.writeFileSync(path.join(repo,'evidence/chat-speech-deployment.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
 }catch(error){
  // Owner requested keeping already-written files; never silently roll them back.
  try{startService();}catch{}throw error;
 }
})().catch(error=>{console.error('Chat speech deployment stopped: '+error.message);process.exitCode=1;});
