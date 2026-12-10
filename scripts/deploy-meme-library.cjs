'use strict';
// Formal host-only fix. No test message is sent to real QQ.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const source=path.join(repo,'companion/src/qq-capabilities.js'),target=path.join(game,'BepInEx/plugins/companion/src/qq-capabilities.js');
const {importLibrary}=require('./import-meme-library.cjs');
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');let backup,stopped=false;
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));if(r.lifecycle!=='standalone'||!['127.0.0.1','::1'].includes(r.host))throw Error('standalone_required');return r;}
async function api(route,post=false){const r=runtime(),res=await fetch('http://127.0.0.1:'+r.port+route,{method:post?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(post?{body:'{}'}:{}),signal:AbortSignal.timeout(post?60000:5000)});if(!res.ok)throw Error('service_failed:'+route);return res.json();}
function archive(maxSeq){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{
 const max=maxSeq??db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n,h=crypto.createHash('sha256');let count=0;
 for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){h.update(JSON.stringify(row));count++;}return {max,count,sha256:h.digest('hex')};}finally{db.close();}}
async function idle(){const s=await api('/v1/dsh');if(s.active||s.pending?.length)throw Error('dsh_busy');const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{
 if(db.prepare("SELECT 1 FROM inbox WHERE state='processing' UNION ALL SELECT 1 FROM outbox WHERE state='sending' LIMIT 1").get())throw Error('qq_busy');}finally{db.close();}}
function start(){execFileSync(path.join(game,'LilithMod/runtime/node/bin/node'),[path.join(game,'LilithMod/companion-service.cjs'),'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'inherit'});}
(async()=>{
 await idle();const before=archive(),qqBefore=await api('/v1/qq'),qOriginal=JSON.parse(fs.readFileSync(path.join(data,'qq.json')));
 const groupBefore=qOriginal.group_stickers_enabled??qOriginal.stickers_enabled;
 const protectedDb=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});const oldStickers=protectedDb.prepare("SELECT * FROM qq_stickers WHERE scope<>'library:public' ORDER BY id,scope").all();protectedDb.close();
 const protectedFiles=['config.json','qq.json','dsh-lilith/home/speak-up/lilith-config.json','dsh-lilith/home/feiyu-mood/config.json','dsh-lilith/home/feiyu-mood/state.json','dsh-lilith/home/fish-memory/lilith-owner.json','dsh-lilith/home/fish-memory/lilith-config.json'];
 const originals=Object.fromEntries(protectedFiles.map(f=>[f,hash(path.join(data,f))]));
 backup=path.join(data,'dsh-lilith/deploy-backups/meme-library-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});fs.copyFileSync(path.join(data,'qq.json'),path.join(backup,'qq.json'));
 const snapshot=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{snapshot.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));}finally{snapshot.close();}
 const files=['src/qq-capabilities.js','src/meme-library.js','src/qq-bridge.js','web/app.js'];for(const file of files){const src=path.join(repo,'companion',file),dst=path.join(game,'BepInEx/plugins/companion',file),saved=path.join(backup,file);fs.mkdirSync(path.dirname(saved),{recursive:true});if(fs.existsSync(dst))fs.copyFileSync(dst,saved);fs.copyFileSync(src,dst+'.meme-deploy');fs.renameSync(dst+'.meme-deploy',dst);}
 const srcRoot=path.join(repo,'private-source/meme-packs'),prepared=JSON.parse(fs.readFileSync(path.join(srcRoot,'prepared.json'))),visual=JSON.parse(fs.readFileSync(path.join(srcRoot,'descriptions.json')));
 const imported=importLibrary(data,prepared,visual);await idle();const old=runtime();process.kill(old.pid,'SIGTERM');stopped=true;
 let exited=false;for(let n=0;n<300;n++){try{process.kill(old.pid,0);}catch{exited=true;break;}await new Promise(r=>setTimeout(r,20));}if(!exited)throw Error('service_stop_timeout');start();stopped=false;
 await api('/v1/dsh/start',true);const r=runtime(),patch=await fetch('http://127.0.0.1:'+r.port+'/v1/qq',{method:'PATCH',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},body:JSON.stringify({stickers_enabled:true,private_stickers_enabled:true,group_stickers_enabled:groupBefore}),signal:AbortSignal.timeout(5000)});if(!patch.ok)throw Error('private_sticker_enable_failed');
 const [qq,mood,memory,speak]=await Promise.all([api('/v1/qq'),api('/v1/dsh/mood'),api('/v1/dsh/memory'),api('/v1/dsh/speak-up')]);
 if(qq.sticker_delivery_mode!=='standalone_unquoted'||hash(source)!==hash(target))throw Error('delivery_fix_not_loaded');if(!mood.loaded||!memory.loaded||!speak.loaded)throw Error('existing_plugin_not_ready');
 for(const [f,digest]of Object.entries(originals))if(f!=='qq.json'&&hash(path.join(data,f))!==digest)throw Error('configuration_changed:'+f);
 if(JSON.stringify(before)!==JSON.stringify(archive(before.max)))throw Error('old_archive_changed');
 for(const k of ['enabled','paused','group_enabled','group_ids','group_daily_limit','owner_stickers_enabled','min_interval_ms','max_per_minute'])if(JSON.stringify(qq[k])!==JSON.stringify(qqBefore[k]))throw Error('qq_setting_changed:'+k);
 if(!qq.private_stickers_enabled||!qq.stickers_enabled||qq.group_stickers_enabled!==groupBefore||qq.meme_library_count<imported.total)throw Error('library_or_scope_not_ready');
 const qAfter=JSON.parse(fs.readFileSync(path.join(data,'qq.json')));for(const key of ['stickers_enabled','private_stickers_enabled','group_stickers_enabled']){delete qAfter[key];delete qOriginal[key];}if(JSON.stringify(qAfter)!==JSON.stringify(qOriginal))throw Error('unrequested_qq_setting_changed');
 const check=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{if(JSON.stringify(oldStickers)!==JSON.stringify(check.prepare("SELECT * FROM qq_stickers WHERE scope<>'library:public' ORDER BY id,scope").all()))throw Error('old_sticker_library_changed');}finally{check.close();}
 const proof={at:new Date().toISOString(),loaded:true,mode:qq.sticker_delivery_mode,backup,imported,private_auto_stickers:true,group_stickers:groupBefore,old_stickers_preserved:true,persona_changed:false,source_sha256:hash(source),archive_preserved:true,unrequested_settings_preserved:true,existing_plugins_ready:true,game_restart_required:false,real_qq_test_messages:0};
 fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});fs.writeFileSync(path.join(repo,'evidence/meme-library-deployment.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
})().catch(e=>{console.error('Meme library deployment failed: '+e.message);if(stopped){try{start();}catch{console.error('Service needs attention.');}}console.error('Backup: '+backup);process.exitCode=1;});
