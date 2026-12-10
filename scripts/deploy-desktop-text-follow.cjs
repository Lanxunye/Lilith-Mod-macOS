'use strict';
// One local presentation update. Do not publish unrelated workspace changes.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync,spawn}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const {patchServer}=require('./desktop-text-follow-patch.cjs');
const repo=path.resolve(__dirname,'..'),evidence=path.join(repo,'evidence/desktop-text-follow-20261027');
const staged=JSON.parse(fs.readFileSync(path.join(evidence,'staging.json')));
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const plugins=path.join(game,'BepInEx/plugins'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const app=path.join(os.homedir(),'Applications/Qwen3-TTS-MLX'),node=path.join(game,'LilithMod/runtime/node/bin/node');
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const runtime=()=>JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));
async function api(route,method='GET'){const r=runtime();if(r.host!=='127.0.0.1')throw Error('unexpected_host');const res=await fetch(`http://127.0.0.1:${r.port}${route}`,{method,headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{}),signal:AbortSignal.timeout(20000)});if(!res.ok)throw Error('api_failed:'+route);return res.json();}
async function idle(){const d=await api('/v1/dsh'),s=await api('/v1/speech'),q=await api('/v1/qq'),p=await api('/v1/dsh/reply-parts');if(d.active||(d.pending||[]).length||p.pending||q.pending||q.voice_pending||q.art_pending||['preparing','playing'].includes(s.status)||s.queued)throw Error('service_busy');return {dsh_running:d.running,desktop:s.enabled,adapter:s.adapter_sha256,private:q.voice_enabled,group:q.group_voice_enabled,mode:q.voice_mode};}
const command=pid=>{try{return execFileSync('/bin/ps',['-p',String(pid),'-o','command='],{encoding:'utf8'}).trim();}catch{return '';}};
async function exited(pid){for(let n=0;n<150;n++){try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')return;}await new Promise(r=>setTimeout(r,100));}throw Error('process_stop_timeout');}
function archive(file,max){const db=new DatabaseSync(file,{readOnly:true});try{max??=db.prepare('SELECT COALESCE(MAX(seq),0) n FROM messages').get().n;const h=crypto.createHash('sha256');let count=0;for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){h.update(JSON.stringify(row));count++;}return {max,count,sha256:h.digest('hex')};}finally{db.close();}}
(async()=>{
 const files=['server.js','chat-speech.js'];for(const name of files)if(hash(path.join(plugins,'companion/src',name))!==staged.before[name])throw Error('installed_source_changed:'+name);
 if(patchServer(fs.readFileSync(path.join(plugins,'companion/src/server.js'),'utf8'))!==fs.readFileSync(path.join(staged.stage,'companion/src/server.js'),'utf8'))throw Error('unrelated_server_changes');
 const beforeState=await idle(),old=runtime();if(old.lifecycle!=='standalone')throw Error('unexpected_service_lifecycle');
 if(!command(old.pid).includes(path.join(plugins,'companion/src/server.js')))throw Error('service_identity_mismatch');
 const exe=path.join(game,'Lilith.app/Contents/MacOS/Lilith');
 const gamePids=execFileSync('/bin/ps',['-axo','pid=,command='],{encoding:'utf8'}).split('\n').map(s=>s.match(/^\s*(\d+)\s+(.+)$/)).filter(m=>m&&(m[2]===exe||m[2].startsWith(exe+' '))).map(m=>Number(m[1]));if(gamePids.length>1)throw Error('multiple_games_running');
 const backup=path.join(os.homedir(),'Library/Application Support/LilithModBackups','desktop-text-follow-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(path.join(backup,'companion/src'),{recursive:true,mode:0o700});
 const protectedFiles=[...['config.json','qq.json','speech-settings.json'].map(f=>path.join(data,f)),...['companion/src/speech-prosody.js','companion/src/qq-bridge.js','companion/src/qq-speech.js','LilithMod.dll','character/lilith.json','character/lilith-style.json','character/lilith-expression.json','character/qq-group-style.json'].map(f=>path.join(plugins,f)),path.join(app,'local-deployment/lilith_speech.py'),path.join(app,'local-deployment/lilith-prosody-references.json')];
 const protectedState=protectedFiles.map(file=>({file,sha256:hash(file)}));fs.writeFileSync(path.join(backup,'before.json'),JSON.stringify({beforeState,protectedState,staged},null,2),{mode:0o600});
 for(const f of ['config.json','qq.json','speech-settings.json'])fs.copyFileSync(path.join(data,f),path.join(backup,f));
 for(const name of files)fs.copyFileSync(path.join(plugins,'companion/src',name),path.join(backup,'companion/src',name));
 const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});db.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));db.close();const before=archive(path.join(backup,'conversations.sqlite'));
 await idle();for(const pid of gamePids){if(!command(pid).startsWith(exe))throw Error('game_identity_changed');process.kill(pid,'SIGTERM');await exited(pid);}
 if(command(old.pid)){if(!command(old.pid).includes(path.join(plugins,'companion/src/server.js')))throw Error('service_identity_changed');process.kill(old.pid,'SIGTERM');await exited(old.pid);}
 try{
  for(const name of files){const dst=path.join(plugins,'companion/src',name);if(hash(dst)!==staged.before[name])throw Error('source_changed_during_stop');fs.copyFileSync(path.join(staged.stage,'companion/src',name),dst+'.text-follow');fs.renameSync(dst+'.text-follow',dst);}
  execFileSync(node,[path.join(game,'LilithMod/companion-service.cjs'),'start'],{stdio:'pipe',env:{...process.env,LILITH_AI_DATA_DIR:data}});
  if(beforeState.dsh_running)await api('/v1/dsh/start','POST');
  const afterState=await idle(),speech=await api('/v1/speech');if(speech.text_follow!=='after_voice_start'||JSON.stringify(afterState)!==JSON.stringify(beforeState))throw Error('installed_state_mismatch');
  if(JSON.stringify(archive(path.join(data,'conversations.sqlite'),before.max))!==JSON.stringify(before))throw Error('conversation_archive_changed');
  for(const item of protectedState)if(hash(item.file)!==item.sha256)throw Error('protected_state_changed:'+path.basename(item.file));
  const backend=await(await fetch('http://127.0.0.1:8875/local/lilith/health')).json();if(backend.adapter_sha256!==beforeState.adapter)throw Error('voice_model_changed');
  const proof={at:new Date().toISOString(),deployed:true,backup,files:files.map(f=>'companion/src/'+f),model_sha256:beforeState.adapter,text_follow:'after_voice_start',voice_lead_ms:150,game_restarted:gamePids.length>0,service_lifecycle:runtime().lifecycle,archive_preserved:true,settings_preserved_before_relaunch:true,protected_modules_unchanged:true,unrelated_workspace_changes_not_deployed:true,real_qq_test_messages_sent:0};
  fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});fs.writeFileSync(path.join(evidence,'deployment.json'),JSON.stringify(proof,null,2));
  if(gamePids.length){const fd=fs.openSync(path.join(backup,'game-relaunch.log'),'a',0o600);const child=spawn(node,[path.join(game,'LilithMod/launch-installed-macos.cjs')],{cwd:game,detached:true,stdio:['ignore',fd,fd]});child.unref();fs.closeSync(fd);}
  console.log(JSON.stringify(proof));
 }catch(e){console.error('已写文件保留，不自动回退；请按备份记录定向修复。');throw e;}
})().catch(e=>{console.error('桌面文字跟随部署停止：'+e.message);process.exitCode=1;});
