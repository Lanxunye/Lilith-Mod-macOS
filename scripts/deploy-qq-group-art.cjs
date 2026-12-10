#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith'),target=path.join(game,'BepInEx/plugins/companion');
const node=path.join(game,'LilithMod/runtime/node/bin/node'),service=path.join(game,'LilithMod/companion-service.cjs');
const replyOnly=process.argv.includes('--reply-only'),build=replyOnly?'0.3.4-macos.dev11.1':'0.3.4-macos.dev11';
const files=replyOnly?['src/qq-group-art.js','src/qq-bridge.js','src/server.js','release-info.json']:['src/qq-group-art.js','src/artwork.js','src/qq-bridge.js','src/qq-capabilities.js','src/qq-speech.js','src/server.js','web/app.js','release-info.json','package.json'];
const hash=p=>fs.existsSync(p)?crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'):null;
let backup,stopped=false,changed=false,settingsChanged=false;
function replaceSection(installed,source,start,end){const a=installed.indexOf(start),b=installed.indexOf(end,a),c=source.indexOf(start),d=source.indexOf(end,c);if(a<0||b<a||c<0||d<c)throw Error('semantic_patch_anchor_invalid');return installed.slice(0,a)+source.slice(c,d)+installed.slice(b);}
function deploymentContent(file){
 const source=fs.readFileSync(path.join(repo,'companion',file));if(!replyOnly||!['src/server.js','src/qq-bridge.js'].includes(file))return source;
 let installed=fs.readFileSync(path.join(target,file),'utf8');
 if(file==='src/server.js')return Buffer.from(replaceSection(installed,source.toString(),'  async function nativeReply(','  async function generateChat('));
 installed=replaceSection(installed,source.toString(),'  const groupArt=createQQGroupArt(','  const qqSpeech=createQQSpeech(');
 if(!installed.includes('if(await groupArt.accept(b))')){if(!installed.includes('if(groupArt.accept(b))'))throw Error('semantic_await_anchor_invalid');installed=installed.replace('if(groupArt.accept(b))','if(await groupArt.accept(b))');}
 if(!installed.includes('else if(data.generated_images?.length)')){const anchor='      else if(data.images?.items?.length)data.images.items.pop();';if(!installed.includes(anchor))throw Error('bounded_group_context_anchor_invalid');installed=installed.replace(anchor,anchor+'\n      else if(data.generated_images?.length)data.generated_images.shift();');}
 return Buffer.from(installed);
}
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));if(r.lifecycle!=='standalone'||r.host!=='127.0.0.1')throw Error('standalone_loopback_required');return r;}
async function api(route,body,method=body?'POST':'GET'){const r=runtime(),res=await fetch('http://127.0.0.1:'+r.port+route,{method,headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});if(!res.ok)throw Error('service_check_failed:'+route);return res.json();}
function alive(pid){try{process.kill(pid,0);return true;}catch{return false;}}
async function stop(){const old=runtime();execFileSync(node,[service,'stop'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'pipe',timeout:10000});for(let n=0;n<150;n++){if(!alive(old.pid))return;await new Promise(r=>setTimeout(r,100));}throw Error('service_shutdown_timeout');}
function start(){execFileSync(node,[service,'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'pipe',timeout:15000});}
async function idle(){const d=await api('/v1/dsh'),q=await api('/v1/qq');if(d.active||d.pending?.length||q.pending||q.group_art_pending||q.qq_voice_pending)throw Error('service_busy');const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{
 if(db.prepare("SELECT 1 FROM inbox WHERE state='processing' UNION ALL SELECT 1 FROM outbox WHERE state='sending' UNION ALL SELECT 1 FROM reply_batches WHERE state='pending' UNION ALL SELECT 1 FROM qq_speech_jobs WHERE state IN ('pending','preparing','sending') LIMIT 1").get())throw Error('delivery_busy');
 }finally{db.close();}return q;}
function archive(maxSeq){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{const max=maxSeq??db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n,h=crypto.createHash('sha256');for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max))h.update(JSON.stringify(row));return {max,sha256:h.digest('hex')};}finally{db.close();}}
(async()=>{
 const real=JSON.parse(fs.readFileSync(path.resolve(repo,'../macos-probe/qq-group-art-20261026/local-render-result.json')));if(!real.actual_local_comfy||real.images_delivered_to_mock!==1||real.actual_qq_messages_sent!==0)throw Error('local_render_validation_required');
 const q=await idle(),old=runtime(),history=archive();
 const content=new Map(files.map(file=>[file,deploymentContent(file)]));
 const protectedFiles=[...['config.json',...(replyOnly?['qq.json']:[]),'dsh-lilith/home/feiyu-mood/state.json','pet-interactions/state.json'].map(p=>path.join(data,p)),...['src/dsh-conversation.js','src/dsh-approvals.js','src/dsh-guard.mjs','src/meme-library.js','src/meme-interpretations.json'].map(p=>path.join(target,p)),path.join(game,'BepInEx/plugins/LilithMod.dll'),...['package.json','cordis.patch.yml'].map(p=>path.join(os.homedir(),'.dsh/profiles/desktop',p))].map(file=>({file,sha256:hash(file)}));
 backup=path.join(os.homedir(),'Library/Application Support/LilithModBackups','qq-group-art-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 for(const file of files){const dst=path.join(backup,file);fs.mkdirSync(path.dirname(dst),{recursive:true,mode:0o700});if(fs.existsSync(path.join(target,file)))fs.copyFileSync(path.join(target,file),dst,fs.constants.COPYFILE_EXCL);}
 fs.copyFileSync(path.join(data,'qq.json'),path.join(backup,'qq.json'));fs.chmodSync(path.join(backup,'qq.json'),0o600);
 const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{db.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));fs.chmodSync(path.join(backup,'conversations.sqlite'),0o600);}finally{db.close();}
 await idle();if(runtime().pid!==old.pid)throw Error('service_changed');await stop();stopped=true;changed=true;
 for(const file of files){const dst=path.join(target,file);fs.writeFileSync(dst+'.group-art-deploy',content.get(file));fs.renameSync(dst+'.group-art-deploy',dst);}
 start();stopped=false;await api('/v1/dsh/start',{});let qq=await api('/v1/qq');
 if(qq.local_build!==build||qq.group_art_budget_scope!=='per_group'||qq.group_art_daily_limit!==10||!qq.group_art_available)throw Error('group_art_not_loaded');
 for(const key of ['enabled','paused','group_enabled','group_ids','mirror_desktop','voice_enabled','private_stickers_enabled','min_interval_ms','max_per_minute'])if(JSON.stringify(qq[key])!==JSON.stringify(q[key]))throw Error('unrelated_qq_setting_changed:'+key);
 for(const p of protectedFiles)if(hash(p.file)!==p.sha256)throw Error('preserved_state_changed:'+path.basename(p.file));
 if(JSON.stringify(archive(history.max))!==JSON.stringify(history))throw Error('old_conversation_archive_changed');
 const d=await api('/v1/dsh');if(!d.running||d.purge?.status!=='loaded_this_run')throw Error('native_dsh_not_ready');
 if(replyOnly){for(const key of ['group_art_enabled','group_stickers_enabled','owner_stickers_enabled','stickers_enabled','group_art_groups'])if(JSON.stringify(qq[key])!==JSON.stringify(q[key]))throw Error('preserved_group_setting_or_budget_changed:'+key);}
 else {settingsChanged=true;await api('/v1/qq',{group_art_enabled:true,group_stickers_enabled:true,owner_stickers_enabled:true,stickers_enabled:true},'PATCH');qq=await api('/v1/qq');if(!qq.group_art_enabled||!qq.group_stickers_enabled||!qq.owner_stickers_enabled||!qq.stickers_enabled)throw Error('group_features_not_enabled');}
 const proof={at:new Date().toISOString(),build:qq.local_build,loaded:true,backup,semantic_acknowledgement:replyOnly,quota_scope:'per_group',daily_limit:10,timezone:'Asia/Shanghai',explicit_at_required:true,group_art_enabled:qq.group_art_enabled,group_stickers_enabled:qq.group_stickers_enabled,owner_library_enabled_for_whitelisted_groups:qq.owner_stickers_enabled,group_reply_enabled:qq.group_enabled,qq_paused:qq.paused,archive_preserved:true,mood_persona_and_approvals_preserved:true,voice_settings_preserved:true,game_restart_required:false,real_qq_test_messages_sent:0,local_render:real,files:files.map(file=>({file,sha256:hash(path.join(target,file))}))};
 fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});fs.writeFileSync(path.join(repo,replyOnly?'evidence/QQ群绘图语义反馈-20261026.json':'evidence/QQ群聊生图-20261026.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
})().catch(async e=>{
 console.error('QQ group art deployment failed: '+e.message);
 if(changed){try{if(fs.existsSync(path.join(data,'runtime.json')))await stop();}catch{console.error('Cannot verify shutdown; backup retained for manual recovery.');process.exitCode=1;return;}
  for(const file of files)if(fs.existsSync(path.join(backup,file)))fs.copyFileSync(path.join(backup,file),path.join(target,file));
  if(settingsChanged)fs.copyFileSync(path.join(backup,'qq.json'),path.join(data,'qq.json'));stopped=true;
 }
 if(stopped){try{start();console.error('Previous service restored and restarted.');}catch{console.error('Service restart requires attention.');}}
 process.exitCode=1;
});
