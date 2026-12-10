'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith'),target=path.join(game,'BepInEx/plugins/companion/src');
const node=path.join(game,'LilithMod/runtime/node/bin/node'),service=path.join(game,'LilithMod/companion-service.cjs'),evidence=path.join(repo,'evidence/qq-image-flow-20261028');
const hash=f=>fs.existsSync(f)?crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'):null;
const runtime=()=>JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));
async function api(route,post=false){const r=runtime();if(r.host!=='127.0.0.1'||r.lifecycle!=='standalone')throw Error('standalone_loopback_required');const res=await fetch(`http://127.0.0.1:${r.port}${route}`,{method:post?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(post?{body:'{}'}:{}),signal:AbortSignal.timeout(30000)});if(!res.ok)throw Error('service_check_failed:'+route);return res.json();}
async function idle(){const [q,d,b,a,s]=await Promise.all(['/v1/qq','/v1/dsh','/v1/bili','/v1/art/jobs','/v1/speech'].map(r=>api(r)));if(q.pending||q.group_art_pending||q.private_art_pending||q.qq_voice_pending||d.active||d.pending?.length||b.busy||b.pending||a.jobs.some(j=>!['completed','failed'].includes(j.status))||['preparing','playing'].includes(s.status))throw Error('service_busy');const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{if(db.prepare("SELECT 1 FROM inbox WHERE state='processing' UNION ALL SELECT 1 FROM outbox WHERE state='sending' UNION ALL SELECT 1 FROM reply_batches WHERE state='pending' LIMIT 1").get())throw Error('delivery_busy');}finally{db.close();}return {dsh_running:d.running};}
function archive(file,max){const db=new DatabaseSync(file,{readOnly:true});try{max??=db.prepare('SELECT COALESCE(MAX(seq),0) n FROM messages').get().n;const h=crypto.createHash('sha256');for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max))h.update(JSON.stringify(row));return {max,sha256:h.digest('hex')};}finally{db.close();}}
const command=pid=>{try{return execFileSync('/bin/ps',['-p',String(pid),'-o','command='],{encoding:'utf8'}).trim();}catch{return '';}};
async function exited(pid){for(let i=0;i<150;i++){try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')return;}await new Promise(r=>setTimeout(r,100));}throw Error('service_stop_timeout');}
function start(){execFileSync(node,[service,'start'],{stdio:'pipe',env:{...process.env,LILITH_AI_DATA_DIR:data},timeout:15000});}
(async()=>{
 const readProof=JSON.parse(fs.readFileSync(path.join(evidence,'real-read.json')));if(!readProof.passed)throw Error('real_image_not_verified');
 if(fs.existsSync(path.join(target,'qq-image.js')))throw Error('image_module_already_exists');
 // Derive the exact expected change from the installed module before copying.
 let expected=fs.readFileSync(path.join(target,'qq-capabilities.js'),'utf8');
 const replace=(from,to)=>{if(expected.split(from).length!==2)throw Error('image_patch_context_changed');expected=expected.replace(from,to);};
 const declaration=expected.match(/^function imageType\(bytes\).*\n/m)?.[0];if(!declaration)throw Error('image_type_context_changed');replace(declaration,'');
 const marker="const {intentFor,semanticAllowed,createStickerSelection}=require('./sticker-selection');";
 replace(marker,marker+"\nconst {MAX_SOURCE_BYTES,imageType,prepareVisionImage}=require('./qq-image');");
 replace("const c=getConfig();if(!c.vision_enabled||!c.vision_api_key)throw fault('qq_vision_not_configured');const type=imageType(bytes);if(bytes.length>6*1024*1024)throw fault('qq_image_too_large');","const c=getConfig();if(!c.vision_enabled||!c.vision_api_key)throw fault('qq_vision_not_configured');const prepared=await prepareVisionImage(bytes);bytes=prepared.bytes;const type=prepared.mime;");
 replace("if(/^https?:/i.test(file)){const result=await fetchPublic(file,{limit:6*1024*1024,allowHost});return {bytes:result.bytes,mime:imageType(result.bytes)};}","if(/^https?:/i.test(file)){const result=await fetchPublic(file,{limit:MAX_SOURCE_BYTES,timeout:30000,allowHost});return prepareVisionImage(result.bytes);}");
 replace('stat.size>6*1024*1024','stat.size>MAX_SOURCE_BYTES');
 replace('const r=await fetchPublic(url,{limit:6*1024*1024,allowHost});bytes=r.bytes;','const r=await fetchPublic(url,{limit:MAX_SOURCE_BYTES,timeout:30000,allowHost});bytes=r.bytes;');
 replace('\n\n  const mime=imageType(bytes);return {bytes,mime};','\n  return prepareVisionImage(bytes);');
 if(expected!==fs.readFileSync(path.join(repo,'companion/src/qq-capabilities.js'),'utf8'))throw Error('unrelated_capability_changes');
 const before=await idle(),old=runtime();if(!command(old.pid).includes(path.join(target,'server.js')))throw Error('service_identity_mismatch');
 const exe=path.join(game,'Lilith.app/Contents/MacOS/Lilith'),games=execFileSync('/bin/ps',['-axo','pid=,command='],{encoding:'utf8'}).split('\n').map(s=>s.match(/^\s*(\d+)\s+(.+)$/)).filter(m=>m&&(m[2]===exe||m[2].startsWith(exe+' '))).map(m=>Number(m[1]));
 const backup=path.join(os.homedir(),'Library/Application Support/LilithModBackups','qq-image-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});fs.copyFileSync(path.join(target,'qq-capabilities.js'),path.join(backup,'qq-capabilities.js'));
 const protectedFiles=[...['config.json','qq.json','speech-settings.json'].map(f=>path.join(data,f)),...fs.readdirSync(target).filter(f=>f.endsWith('.js')&&f!=='qq-capabilities.js').map(f=>path.join(target,f)),path.join(game,'BepInEx/plugins/LilithMod.dll')];
 const protectedState=protectedFiles.map(file=>({file,sha256:hash(file)}));fs.writeFileSync(path.join(backup,'before.json'),JSON.stringify({before,protectedState},null,2),{mode:0o600});for(const f of ['config.json','qq.json','speech-settings.json'])fs.copyFileSync(path.join(data,f),path.join(backup,f));
 const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{db.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));}finally{db.close();}const history=archive(path.join(backup,'conversations.sqlite')),originalHash=hash(path.join(target,'qq-capabilities.js'));let stopped=false;const paused=[];
 await idle();try{
  for(const pid of games){if(!command(pid).startsWith(exe))throw Error('game_identity_changed');process.kill(pid,'SIGSTOP');paused.push(pid);}
  if(runtime().pid!==old.pid||hash(path.join(target,'qq-capabilities.js'))!==originalHash)throw Error('service_changed');process.kill(old.pid,'SIGTERM');await exited(old.pid);stopped=true;
  for(const file of ['qq-image.js','qq-capabilities.js']){const dst=path.join(target,file);fs.copyFileSync(path.join(repo,'companion/src',file),dst+'.image-fix');fs.renameSync(dst+'.image-fix',dst);}
  start();stopped=false;if(before.dsh_running)await api('/v1/dsh/start',true);
  for(const item of protectedState)if(hash(item.file)!==item.sha256)throw Error('protected_state_changed:'+path.basename(item.file));
  if(JSON.stringify(archive(path.join(data,'conversations.sqlite'),history.max))!==JSON.stringify(history))throw Error('archive_changed');
  const q=await api('/v1/qq');if(!q.vision_enabled||!q.vision_api_key_configured)throw Error('vision_configuration_changed');
  const proof={at:new Date().toISOString(),deployed:true,backup,files:['qq-capabilities.js','qq-image.js'],source_limit_bytes:20*1024*1024,vision_limit_bytes:6*1024*1024,download_timeout_ms:30000,archive_preserved:true,protected_modules_and_settings_preserved:true,game_closed:false,game_temporarily_paused:paused.length>0,real_qq_messages_sent:0};fs.writeFileSync(path.join(evidence,'deployment.json'),JSON.stringify(proof,null,2));fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});console.log(JSON.stringify(proof));
 }catch(e){if(stopped)try{start();}catch{}throw e;}finally{for(const pid of paused)try{process.kill(pid,'SIGCONT');}catch{}}
})().catch(e=>{console.error('私聊大图修复部署停止：'+e.message+'；已写文件保留，不自动回退。');process.exitCode=1;});
