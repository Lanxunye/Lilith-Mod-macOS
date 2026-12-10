'use strict';
// Local release only. Keep written files on failure, as requested by the owner.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith'),target=path.join(game,'BepInEx/plugins');
const node=path.join(game,'LilithMod/runtime/node/bin/node'),service=path.join(game,'LilithMod/companion-service.cjs'),build='0.3.4-macos.dev12';
const files=['companion/src/server.js','companion/src/art-scene.js','companion/src/artwork.js','companion/src/qq-group-art.js','companion/src/qq-bridge.js','companion/src/qq-capabilities.js','companion/src/qq-speech.js','companion/src/speech-prosody.js','companion/src/qq-commands.js','companion/web/app.js','companion/package.json','companion/release-info.json'];
const hash=p=>fs.existsSync(p)?crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'):null;
let backup,stopped=false;
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));if(r.lifecycle!=='standalone'||r.host!=='127.0.0.1')throw Error('standalone_loopback_required');return r;}
async function api(route,body,method=body?'POST':'GET'){const r=runtime(),res=await fetch('http://127.0.0.1:'+r.port+route,{method,headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});if(!res.ok)throw Error('service_check_failed:'+route+':'+res.status);return res.json();}
function start(){execFileSync(node,[service,'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'pipe',timeout:15000});}
function archive(max){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{max??=db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n;const h=crypto.createHash('sha256');let count=0;for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){h.update(JSON.stringify(row));count++;}return {max,count,sha256:h.digest('hex')};}finally{db.close();}}
async function idle(){const [d,q,s,p]=await Promise.all([api('/v1/dsh'),api('/v1/qq'),api('/v1/speech'),api('/v1/dsh/reply-parts')]);if(d.active||d.pending?.length||q.pending||q.group_art_pending||q.qq_voice_pending||p.pending||['playing','preparing'].includes(s.status))throw Error('service_busy');const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{if(db.prepare("SELECT 1 FROM inbox WHERE state='processing' UNION ALL SELECT 1 FROM outbox WHERE state IN ('pending','sending') UNION ALL SELECT 1 FROM qq_speech_jobs WHERE state IN ('pending','preparing','sending') LIMIT 1").get())throw Error('delivery_busy');}finally{db.close();}return q;}
(async()=>{
 const log=fs.readFileSync(path.join(repo,'evidence/dev12-release-regression.log'),'utf8');for(const marker of ['art-scene:','qq-command-help:','qq-voice-modes:','qq-group-art:','qq-group-art-reply:','shared-chat-bridge:'])if(!log.includes(marker))throw Error('release_regression_required:'+marker);
 const health=await(await fetch('http://127.0.0.1:8875/local/lilith/health',{signal:AbortSignal.timeout(3000)})).json();if(health.prosody_version!==1||health.adapter_sha256!=='301dc9b1c30ad2b426cd1ea85fee55fcfb0db08a81e696472a527617fc79accb')throw Error('accepted_speech_backend_required');
 const beforeStatus=await idle(),old=runtime(),buffers=new Map(files.map(f=>[f,fs.readFileSync(path.join(repo,f))]));
 const records=files.map(file=>({file,before_sha256:hash(path.join(target,file)),after_sha256:crypto.createHash('sha256').update(buffers.get(file)).digest('hex')}));
 backup=path.join(os.homedir(),'Library/Application Support/LilithModBackups','dev12-release-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 for(const file of files){const src=path.join(target,file),dst=path.join(backup,'installed',file);if(fs.existsSync(src)){fs.mkdirSync(path.dirname(dst),{recursive:true,mode:0o700});fs.copyFileSync(src,dst);}}
 for(const file of ['qq.json','config.json','speech-settings.json','dsh-lilith/home/feiyu-mood/config.json','dsh-lilith/home/feiyu-mood/state.json']){const src=path.join(data,file),dst=path.join(backup,'data',file);if(fs.existsSync(src)){fs.mkdirSync(path.dirname(dst),{recursive:true,mode:0o700});fs.copyFileSync(src,dst);fs.chmodSync(dst,0o600);}}
 const qqBefore=JSON.parse(fs.readFileSync(path.join(data,'qq.json'))),protectedFiles=['config.json','speech-settings.json','dsh-lilith/home/profiles/lilith/package.json','dsh-lilith/home/profiles/lilith/cordis.patch.yml','dsh-lilith/home/feiyu-mood/config.json','dsh-lilith/home/fish-memory/lilith-config.json','dsh-lilith/home/fish-memory/lilith-owner.json','dsh-lilith/home/speak-up/lilith-config.json'].map(f=>path.join(data,f));
 for(const f of ['LilithMod.dll','liblilith_macos.dylib'])protectedFiles.push(path.join(target,f));
 for(const dir of ['character','companion/src'])for(const e of fs.readdirSync(path.join(target,dir),{withFileTypes:true}))if(e.isFile()&&!files.includes(dir+'/'+e.name))protectedFiles.push(path.join(target,dir,e.name));
 for(const dir of ['dsh-feiyu-mood','dsh-fish-memory','dsh-speak-up','dsh-purge-community']){const folder=path.join(data,'dsh-lilith/home/profiles/lilith/node_modules',dir);for(const e of fs.readdirSync(folder,{withFileTypes:true}))if(e.isFile()&&/\.(?:m?js|cjs|json)$/.test(e.name))protectedFiles.push(path.join(folder,e.name));}
 const protectedHashes=protectedFiles.map(file=>({file,sha256:hash(file)})),before=archive();
 const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{db.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));fs.chmodSync(path.join(backup,'conversations.sqlite'),0o600);}finally{db.close();}
 await idle();if(runtime().pid!==old.pid)throw Error('service_changed');
 const cmd=execFileSync('/bin/ps',['-p',String(old.pid),'-o','command='],{encoding:'utf8'});if(!cmd.includes(path.join(target,'companion/src/server.js')))throw Error('service_identity_mismatch');
 for(const r of records)if(hash(path.join(target,r.file))!==r.before_sha256)throw Error('concurrent_deployment:'+r.file);
 process.kill(old.pid,'SIGTERM');stopped=true;
 let exited=false;for(let i=0;i<200;i++){try{process.kill(old.pid,0);}catch(e){if(e.code!=='ESRCH')throw e;exited=true;break;}await new Promise(r=>setTimeout(r,50));}if(!exited)throw Error('service_shutdown_timeout');
 for(const file of files){const dst=path.join(target,file);fs.writeFileSync(dst+'.dev12-release',buffers.get(file));fs.renameSync(dst+'.dev12-release',dst);}
 start();stopped=false;
 let qq=await api('/v1/qq');if(qq.local_build!==build||!qq.qq_command_help?.includes('/lls tts all')||qq.qq_group_voice_delivery!=='whitelisted_groups_voice_only')throw Error('new_capabilities_not_loaded');
 qq=await api('/v1/qq',{group_voice_enabled:true,voice_mode:'gentle'},'PATCH');
 if(!qq.group_voice_enabled||qq.voice_mode!=='gentle'||qq.voice_enabled!==beforeStatus.voice_enabled)throw Error('voice_settings_verification_failed');
 const qqAfter=JSON.parse(fs.readFileSync(path.join(data,'qq.json')));for(const key of Object.keys(qqBefore))if(!['group_voice_enabled','voice_mode'].includes(key)&&JSON.stringify(qqBefore[key])!==JSON.stringify(qqAfter[key]))throw Error('unrelated_qq_setting_changed:'+key);
 await api('/v1/dsh/start',{});
 const [dsh,mood,memory,speak,parts]=await Promise.all([api('/v1/dsh'),api('/v1/dsh/mood'),api('/v1/dsh/memory'),api('/v1/dsh/speak-up'),api('/v1/dsh/reply-parts')]);
 if(!dsh.running||!mood.loaded||!memory.loaded||!speak.loaded||parts.group_single_part_fallback!=='sentence_and_paragraph_v1')throw Error('existing_features_not_ready');
 for(const p of protectedHashes)if(hash(p.file)!==p.sha256)throw Error('protected_file_changed:'+path.basename(p.file));
 if(JSON.stringify(archive(before.max))!==JSON.stringify(before))throw Error('old_archive_changed');
 for(const record of records)if(hash(path.join(target,record.file))!==record.after_sha256)throw Error('installed_hash_mismatch:'+record.file);
 const proof={at:new Date().toISOString(),build,loaded:true,backup,game_restart_required:false,group_voice_enabled:qq.group_voice_enabled,private_voice_enabled:qq.voice_enabled,voice_mode:qq.voice_mode,help_loaded:true,group_art_enabled:qq.group_art_enabled,group_stickers_enabled:qq.group_stickers_enabled,persona_and_mood_preserved:true,mood_version:mood.version,memory_preserved:true,old_archive_preserved:true,unrelated_settings_preserved:true,native_bridge_and_plugin_preserved:true,real_qq_test_messages_sent:0,files:records};
 fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});fs.writeFileSync(path.join(repo,'evidence/dev12-release-deployment.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
})().catch(e=>{console.error('dev12 deployment stopped: '+e.message);if(stopped){try{start();}catch{console.error('Service restart needs attention.');}}if(backup)console.error('Backup: '+backup);process.exitCode=1;});
