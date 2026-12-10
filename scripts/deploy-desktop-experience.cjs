'use strict';
// Local first-stage deployment. No chat turns or synthetic production events.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI'),game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const files=['src/server.js','src/host-capabilities.js','src/desktop-experience.js','web/app.js','web/index.html'].map(f=>({src:path.join(repo,'companion',f),dst:path.join(game,'BepInEx/plugins/companion',f),key:'companion/'+f}));
files.push({src:path.join(repo,'plugin/bin/Release/net6.0/LilithMod.dll'),dst:path.join(game,'BepInEx/plugins/LilithMod.dll'),key:'LilithMod.dll'});
const hash=f=>fs.existsSync(f)?crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'):null;
const alive=pid=>{try{process.kill(pid,0);return true;}catch(e){if(e.code==='ESRCH')return false;throw e;}};
const runtime=()=>JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));
async function api(route,body){const r=runtime(),res=await fetch(`http://127.0.0.1:${r.port}${route}`,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});if(!res.ok)throw Error('service_check_failed:'+route);return res.json();}
function start(){execFileSync(path.join(game,'LilithMod/runtime/node/bin/node'),[path.join(game,'LilithMod/companion-service.cjs'),'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'pipe',timeout:20000});}
async function stopIdle(){
 const r=runtime();if(!alive(r.pid))return;
 const [d,q,b,m]=await Promise.all(['/v1/dsh','/v1/qq','/v1/bili','/v1/music'].map(route=>api(route)));
 const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});let pending;
 try{pending=db.prepare("SELECT 1 FROM inbox WHERE state IN ('pending','processing') UNION ALL SELECT 1 FROM outbox WHERE state IN ('pending','sending') UNION ALL SELECT 1 FROM reply_batches WHERE state='pending' LIMIT 1").get();}finally{db.close();}
 if(d.active||d.pending?.length||q.pending||q.qq_voice_pending||q.private_art_pending||q.group_art_pending||b.busy||b.pending||m.busy||m.pending||pending)throw Error('service_busy');
 process.kill(r.pid,'SIGTERM');for(let i=0;i<300&&alive(r.pid);i++)await new Promise(r=>setTimeout(r,20));if(alive(r.pid))throw Error('service_stop_timeout');
}
let backup,changed=false,started=false,previousRunning=false;
(async()=>{
 const ps=execFileSync('/bin/ps',['-axo','pid=,comm='],{encoding:'utf8'});if(ps.split('\n').some(s=>/\/Lilith\.app\/Contents\/MacOS\/Lilith\s*$/.test(s)))throw Error('exit_game_before_deploy');
 const old=runtime();if(old.lifecycle!=='standalone'||old.host!=='127.0.0.1')throw Error('unexpected_service');previousRunning=alive(old.pid);await stopIdle();
 const baseline=require('../companion/test/fixtures/lilith-core-20261025.json'),protect=[];
 for(const [f,digest]of Object.entries(baseline)){const dst=f.startsWith('dsh-feiyu-mood-lilith/')?path.join(data,'dsh-lilith/home/profiles/lilith/node_modules/dsh-feiyu-mood',f.slice('dsh-feiyu-mood-lilith/'.length)):path.join(game,'BepInEx/plugins',f);if(hash(dst)!==digest)throw Error('original_persona_changed');protect.push({file:dst,sha256:digest});}
 for(const f of ['config.json','qq.json','startup-services.json','dsh-lilith/home/profiles/lilith/package.json','dsh-lilith/home/speak-up/lilith-config.json','dsh-lilith/home/bili-duty/lilith-config.json','dsh-lilith/home/music-duty/lilith-config.json','dsh-lilith/home/feiyu-mood/config.json','dsh-lilith/home/fish-memory/lilith-config.json'])protect.push({file:path.join(data,f),sha256:hash(path.join(data,f))});
 backup=path.join(data,'dsh-lilith/deploy-backups/desktop-experience-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});let history;
 try{history=db.prepare('SELECT COALESCE(MAX(seq),0) AS max,COUNT(*) AS count FROM messages').get();db.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));}finally{db.close();}
 for(const f of files){f.before=hash(f.dst);f.after=hash(f.src);if(!f.after)throw Error('missing_source:'+f.key);const saved=path.join(backup,f.key);fs.mkdirSync(path.dirname(saved),{recursive:true});if(f.before)fs.copyFileSync(f.dst,saved);fs.copyFileSync(f.src,f.dst+'.experience-stage');}
 changed=true;for(const f of files)fs.renameSync(f.dst+'.experience-stage',f.dst);
 start();started=true;let dshStartAvailable=true;try{await api('/v1/dsh/start',{});}catch{dshStartAvailable=false;}
 const [snapshot,mood,memory,speak,parts,cap]=await Promise.all(['/v1/pet/experience','/v1/dsh/mood','/v1/dsh/memory','/v1/dsh/speak-up','/v1/dsh/reply-parts','/v1/context/capabilities'].map(r=>api(r)));
 if(snapshot.status!=='not_connected'||!cap.capabilities.desktop_self.supported||parts.mode!=='single_generation')throw Error('runtime_verification_failed');
 for(const p of protect)if(hash(p.file)!==p.sha256)throw Error('protected_state_changed:'+path.basename(p.file));
 const afterDb=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{const after=afterDb.prepare('SELECT COUNT(*) AS count FROM messages WHERE seq<=?').get(history.max);if(after.count!==history.count)throw Error('history_changed');if(afterDb.prepare('SELECT COUNT(*) AS n FROM desktop_events').get().n!==0)throw Error('unexpected_synthetic_events');}finally{afterDb.close();}
 const proof={at:new Date().toISOString(),deployed:true,backup,game_reload_required:true,desktop_state:snapshot.status,real_game_receipts_verified:false,original_persona_and_settings_preserved:true,dsh_runtime_start_available:dshStartAvailable,existing_plugins_loaded:!!mood.loaded&&!!memory.loaded&&!!speak.loaded,official_model_generation_tested:false,manual_qq_test_messages:0,synthetic_production_events:0,files:files.map(({key,before,after})=>({key,before,after}))};
 fs.writeFileSync(path.join(repo,'evidence/desktop-experience-deployment.json'),JSON.stringify(proof,null,2)+'\n');fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(proof));
})().catch(async e=>{console.error('Desktop experience deployment: '+e.message);if(changed){try{if(started){const r=runtime();if(alive(r.pid)){process.kill(r.pid,'SIGTERM');for(let i=0;i<300&&alive(r.pid);i++)await new Promise(r=>setTimeout(r,20));if(alive(r.pid))throw Error('stop_timeout');}}for(const f of files){if(f.before)fs.copyFileSync(path.join(backup,f.key),f.dst);else if(fs.existsSync(f.dst))fs.unlinkSync(f.dst);}if(started)start();console.error('Previous files restored');}catch{console.error('Recovery backup: '+backup);}}if(!changed&&previousRunning){try{start();}catch{console.error('Restart previous service manually');}}process.exitCode=1;});
