'use strict';
// Formal host-only fix. No test message is sent to real QQ.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const source=path.join(repo,'companion/src/qq-bridge.js'),target=path.join(game,'BepInEx/plugins/companion/src/qq-bridge.js');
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
 await idle();const before=archive(),qqBefore=await api('/v1/qq');
 const protectedFiles=['config.json','qq.json','dsh-lilith/home/speak-up/lilith-config.json','dsh-lilith/home/feiyu-mood/config.json','dsh-lilith/home/fish-memory/lilith-config.json'];
 const originals=Object.fromEntries(protectedFiles.map(f=>[f,hash(path.join(data,f))]));
 backup=path.join(data,'dsh-lilith/deploy-backups/qq-stickers-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});fs.copyFileSync(target,path.join(backup,'qq-bridge.js'));
 fs.copyFileSync(source,target+'.sticker-deploy');fs.renameSync(target+'.sticker-deploy',target);await idle();const old=runtime();process.kill(old.pid,'SIGTERM');stopped=true;
 let exited=false;for(let n=0;n<300;n++){try{process.kill(old.pid,0);}catch{exited=true;break;}await new Promise(r=>setTimeout(r,20));}if(!exited)throw Error('service_stop_timeout');start();stopped=false;
 await api('/v1/dsh/start',true);const [qq,mood,memory,speak]=await Promise.all([api('/v1/qq'),api('/v1/dsh/mood'),api('/v1/dsh/memory'),api('/v1/dsh/speak-up')]);
 if(qq.sticker_delivery_mode!=='standalone_unquoted'||hash(source)!==hash(target))throw Error('delivery_fix_not_loaded');if(!mood.loaded||!memory.loaded||!speak.loaded)throw Error('existing_plugin_not_ready');
 for(const [f,digest]of Object.entries(originals))if(hash(path.join(data,f))!==digest)throw Error('configuration_changed:'+f);
 if(JSON.stringify(before)!==JSON.stringify(archive(before.max)))throw Error('old_archive_changed');
 for(const k of ['enabled','paused','group_enabled','group_ids','group_daily_limit','private_stickers_enabled','stickers_enabled','owner_stickers_enabled','min_interval_ms','max_per_minute'])if(JSON.stringify(qq[k])!==JSON.stringify(qqBefore[k]))throw Error('qq_setting_changed:'+k);
 const proof={at:new Date().toISOString(),loaded:true,mode:qq.sticker_delivery_mode,backup,source_sha256:hash(source),archive_preserved:true,settings_preserved:true,existing_plugins_ready:true,game_restart_required:false,real_qq_test_messages:0};
 fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});fs.writeFileSync(path.join(repo,'evidence/qq-sticker-delivery-deployment.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
})().catch(e=>{console.error('QQ sticker deployment failed: '+e.message);if(stopped){try{start();}catch{console.error('Service needs attention.');}}console.error('Backup: '+backup);process.exitCode=1;});
