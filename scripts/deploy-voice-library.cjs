'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync,spawn}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),evidence=path.join(repo,'evidence/voice-library-20261102'),baseline=JSON.parse(fs.readFileSync(path.join(evidence,'deployment-baseline.json')));
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith'),plugins=path.join(game,'BepInEx/plugins'),app=path.join(os.homedir(),'Applications/Qwen3-TTS-MLX'),local=path.join(app,'local-deployment'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const node=path.join(game,'LilithMod/runtime/node/bin/node'),service=path.join(game,'LilithMod/companion-service.cjs');
const hash=p=>fs.existsSync(p)?crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'):null;
const runtime=()=>JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));
const command=pid=>{try{return execFileSync('/bin/ps',['-p',String(pid),'-o','command='],{encoding:'utf8'}).trim();}catch{return '';}};
async function api(route,post=false){const r=runtime();if(r.host!=='127.0.0.1'||r.lifecycle!=='standalone')throw Error('unexpected_runtime');const response=await fetch(`http://127.0.0.1:${r.port}${route}`,{method:post?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(post?{body:'{}'}:{}),signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('api_failed:'+route);return response.json();}
async function idle(){const [d,q,s,p,b,a]=await Promise.all(['/v1/dsh','/v1/qq','/v1/speech','/v1/dsh/reply-parts','/v1/bili','/v1/art/jobs'].map(p=>api(p)));if(d.active||d.pending?.length||q.pending||q.qq_voice_pending||q.group_art_pending||q.private_art_pending||p.pending||s.queued||['preparing','playing'].includes(s.status)||b.busy||b.pending||a.jobs.some(j=>!['completed','failed'].includes(j.status)))throw Error('service_busy');return {dsh:d.running,desktop:s.enabled,voice_model:s.adapter_sha256,private:q.voice_enabled,group:q.group_voice_enabled,mode:q.voice_mode};}
async function exited(pid){for(let n=0;n<150;n++){try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')return;}await new Promise(r=>setTimeout(r,100));}throw Error('process_stop_timeout');}
function archive(file,max){const db=new DatabaseSync(file,{readOnly:true});try{max??=db.prepare('SELECT COALESCE(MAX(seq),0) n FROM messages').get().n;const h=crypto.createHash('sha256');for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max))h.update(JSON.stringify(row));return {max,sha256:h.digest('hex')};}finally{db.close();}}
function startNode(){execFileSync(node,[service,'start'],{stdio:'pipe',timeout:15000,env:{...process.env,LILITH_AI_DATA_DIR:data}});}
function startPython(){const fd=fs.openSync(path.join(app,'logs/voice-library.log'),'a',0o600);try{const child=spawn(path.join(app,'.venv/bin/python'),[path.join(local,'server.py')],{cwd:app,detached:true,stdio:['ignore',fd,fd],env:{...process.env,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',TOKENIZERS_PARALLELISM:'false',LILITH_AI_DATA_DIR:data}});child.unref();return child.pid;}finally{fs.closeSync(fd);}}
(async()=>{
 if(!JSON.parse(fs.readFileSync(path.join(evidence,'real-stage-verification.json'))).passed)throw Error('staged_model_validation_missing');
 for(const [file,digest]of Object.entries(baseline.node))if(hash(path.join(plugins,file))!==digest)throw Error('installed_node_changed:'+file);
 for(const [file,digest]of Object.entries(baseline.backend))if(hash(path.join(local,file))!==digest)throw Error('installed_backend_changed:'+file);
 const before=await idle(),old=runtime(),pythonPid=Number(fs.readFileSync(path.join(local,'server.pid'),'utf8'));
 if(!command(old.pid).includes(path.join(plugins,'companion/src/server.js'))||!command(pythonPid).includes(path.join(local,'server.py')))throw Error('process_identity_mismatch');
 const health=await(await fetch('http://127.0.0.1:8875/local/lilith/health')).json();if(health.adapter_sha256!==before.voice_model)throw Error('voice_model_mismatch');
 const exe=path.join(game,'Lilith.app/Contents/MacOS/Lilith');const games=execFileSync('/bin/ps',['-axo','pid=,command='],{encoding:'utf8'}).split('\n').map(s=>s.match(/^\s*(\d+)\s+(.+)$/)).filter(m=>m&&(m[2]===exe||m[2].startsWith(exe+' '))).map(m=>Number(m[1]));
 const backup=path.join(os.homedir(),'Library/Application Support/LilithModBackups','voice-library-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 const targets=[];
 for(const file of Object.keys(baseline.node))targets.push({file:path.join(plugins,file),source:path.join(repo,file),backup:path.join(backup,'plugins',file)});
 for(const file of Object.keys(baseline.backend))targets.push({file:path.join(local,file),source:path.join(repo,file==='speech-library.js'?'companion/web/speech-library.js':'speech-backend/'+file),backup:path.join(backup,'backend',file)});
 for(const item of targets){fs.mkdirSync(path.dirname(item.backup),{recursive:true});if(fs.existsSync(item.file))fs.copyFileSync(item.file,item.backup);}
 const protectedFiles=[...['config.json','qq.json','speech-settings.json'].map(f=>path.join(data,f)),...fs.readdirSync(path.join(plugins,'companion/src')).filter(f=>f.endsWith('.js')&&!['server.js','chat-speech.js','mac-ui.js'].includes(f)).map(f=>path.join(plugins,'companion/src',f)),path.join(plugins,'LilithMod.dll'),path.join(local,'lilith-prosody-references.json')];
 for(const dir of ['outputs','references'])for(const entry of fs.readdirSync(path.join(app,dir),{withFileTypes:true}))if(entry.isFile())protectedFiles.push(path.join(app,dir,entry.name));
 const protectedState=protectedFiles.map(file=>({file,sha256:hash(file)}));fs.writeFileSync(path.join(backup,'before.json'),JSON.stringify({before,protectedState,baseline},null,2),{mode:0o600});
 for(const file of ['config.json','qq.json','speech-settings.json'])fs.copyFileSync(path.join(data,file),path.join(backup,file));
 const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});db.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));db.close();const history=archive(path.join(backup,'conversations.sqlite'));
 const paused=[];let pythonStopped=false,nodeStopped=false;await idle();
 try{
  for(const pid of games){if(!command(pid).startsWith(exe))throw Error('game_identity_changed');process.kill(pid,'SIGSTOP');paused.push(pid);}
  process.kill(old.pid,'SIGTERM');await exited(old.pid);nodeStopped=true;
  // The old companion may own and shut down its Python child while exiting.
  if(command(pythonPid)){if(!command(pythonPid).includes(path.join(local,'server.py')))throw Error('backend_identity_changed');process.kill(pythonPid,'SIGTERM');await exited(pythonPid);}pythonStopped=true;
  for(const item of targets){fs.copyFileSync(item.source,item.file+'.voice-library');fs.renameSync(item.file+'.voice-library',item.file);}
  const newPython=startPython();pythonStopped=false;
  let ready=false;for(let i=0;i<100;i++){try{const h=await(await fetch('http://127.0.0.1:8875/local/lilith/health',{signal:AbortSignal.timeout(1000)})).json();if(h.adapter_sha256===before.voice_model){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,200));}if(!ready)throw Error('backend_not_ready');
  startNode();nodeStopped=false;if(before.dsh)await api('/v1/dsh/start',true);
  const status=await api('/v1/speech/library');if(status.settings.auto_delete!==false)throw Error('unexpected_auto_delete_policy');
  const after=await idle();if(JSON.stringify(after)!==JSON.stringify(before))throw Error('voice_settings_changed');
  for(const entry of protectedState)if(hash(entry.file)!==entry.sha256)throw Error('protected_file_changed:'+path.basename(entry.file));
  if(JSON.stringify(archive(path.join(data,'conversations.sqlite'),history.max))!==JSON.stringify(history))throw Error('conversation_archive_changed');
  const proof={at:new Date().toISOString(),deployed:true,backup,python_pid:newPython,node_pid:runtime().pid,voice_model_sha256:before.voice_model,auto_delete:false,original_audio_and_references_preserved:true,archive_preserved:true,voice_settings_preserved:true,game_closed:false,game_temporarily_paused:paused.length>0,files:targets.map(t=>({file:t.file,sha256:hash(t.file)})),real_qq_messages_sent:0};fs.writeFileSync(path.join(evidence,'deployment.json'),JSON.stringify(proof,null,2));fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});console.log(JSON.stringify({deployed:true,backup,auto_delete:false,archive_preserved:true,original_audio_preserved:true}));
 }catch(e){if(pythonStopped)try{startPython();}catch{}if(nodeStopped)try{startNode();}catch{}console.error('已写入文件保留，不自动回退。');throw e;}finally{for(const pid of paused)try{process.kill(pid,'SIGCONT');}catch{}}
})().catch(e=>{console.error('语音管理部署停止：'+e.message);process.exitCode=1;});
