'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const home=path.join(data,'dsh-lilith/home'),profile=path.join(home,'profiles/lilith');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const target=path.join(game,'BepInEx/plugins/companion'),cli='/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh';
const version=require('../dsh-fish-memory-lilith/package.json').version;
const files=['src/dsh-memory.js','src/conversation-store.js','src/server.js','src/dsh-profile.js','src/dsh-conversation.js','src/qq-bridge.js','web/app.js','web/index.html'];
const hash=f=>fs.existsSync(f)?crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'):null;
const manifestPath=path.join(profile,'package.json'),desktop=path.join(os.homedir(),'.dsh/profiles/desktop/package.json');
let backup,stopped=false;
const savedFiles=[];
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));if(!['127.0.0.1','::1'].includes(r.host)||r.lifecycle!=='standalone')throw Error('verified_standalone_required');return r;}
async function api(route,post=false){const r=runtime(),res=await fetch(`http://127.0.0.1:${r.port}`+route,{method:post?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(post?{body:'{}'}:{}),signal:AbortSignal.timeout(post?60000:5000)});if(!res.ok)throw Error('service_check_failed:'+route);return res.json();}
function start(){execFileSync(path.join(game,'LilithMod/runtime/node/bin/node'),[path.join(game,'LilithMod/companion-service.cjs'),'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'inherit'});}
function archiveDigest(maxSeq){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{
 const max=maxSeq??db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n;
 const h=crypto.createHash('sha256');let count=0;for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){h.update(JSON.stringify(row));count++;}
 return {max_seq:max,count,sha256:h.digest('hex')};}finally{db.close();}}
function idle(s){if(s.engine!=='dsh'||s.active||s.pending?.length)throw Error('dsh_busy_or_pending');}
(async()=>{
 idle(await api('/v1/dsh'));
 for(const f of ['LilithMod/runtime/node/bin/node','LilithMod/companion-service.cjs'])if(!fs.statSync(path.join(game,f)).isFile())throw Error('launcher_missing');
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');backup=path.join(data,'dsh-lilith/deploy-backups/memory-'+stamp);fs.mkdirSync(backup,{recursive:true,mode:0o700});
 const beforeArchive=archiveDigest(),desktopHash=hash(desktop),qqBefore=await api('/v1/qq');
 const preserved=['config.json','qq.json','dsh-lilith/home/feiyu-mood/config.json','dsh-lilith/home/feiyu-mood/state.json'];
 const original=Object.fromEntries(preserved.map(f=>[f,hash(path.join(data,f))]));
 const profileBefore=fs.readFileSync(manifestPath);
 for(const f of ['package.json','pnpm-lock.yaml','cordis.patch.yml'])if(fs.existsSync(path.join(profile,f)))fs.copyFileSync(path.join(profile,f),path.join(backup,'profile-'+f));
 if(fs.existsSync(path.join(home,'fish-memory')))fs.cpSync(path.join(home,'fish-memory'),path.join(backup,'fish-memory'),{recursive:true,errorOnExist:true,force:false});
 const sourcePackage=path.resolve(repo,'../purge-builds/dsh-fish-memory-'+version+'.tgz'),packages=path.join(data,'dsh-lilith/packages');fs.mkdirSync(packages,{recursive:true,mode:0o700});
 const installedPackage=path.join(packages,path.basename(sourcePackage));if(fs.existsSync(installedPackage)&&hash(installedPackage)!==hash(sourcePackage))throw Error('package_hash_conflict');
 if(!fs.existsSync(installedPackage))fs.copyFileSync(sourcePackage,installedPackage,fs.constants.COPYFILE_EXCL);
 execFileSync(cli,['plugin','--profile','lilith','add',installedPackage],{env:{...process.env,DSH_HOME:home},stdio:'inherit'});
 const pkg=JSON.parse(fs.readFileSync(path.join(profile,'node_modules/dsh-fish-memory/package.json')));
 if(pkg.version!==version||pkg.lilithAdaptation?.adaptation!=='lilith-memory-sdk.1'||hash(path.join(profile,'node_modules/dsh-fish-memory/store.cjs'))!==hash(path.join(repo,'companion/src/dsh-memory.js')))throw Error('memory_package_invalid');
 idle(await api('/v1/dsh'));
 for(const f of files){const src=path.join(repo,'companion',f),dst=path.join(target,f),before=hash(dst),saved=path.join(backup,'companion',f);
  if(before){fs.mkdirSync(path.dirname(saved),{recursive:true});fs.copyFileSync(dst,saved);}savedFiles.push({file:f,before,after:hash(src)});
  fs.copyFileSync(src,dst+'.memory-deploy');fs.renameSync(dst+'.memory-deploy',dst);
 }
 idle(await api('/v1/dsh'));const r=runtime();process.kill(r.pid,'SIGTERM');stopped=true;
 let exited=false;for(let i=0;i<300;i++){try{process.kill(r.pid,0);}catch{exited=true;break;}await new Promise(q=>setTimeout(q,20));}if(!exited)throw Error('service_stop_timeout');
 start();stopped=false;await api('/v1/dsh/start',true);
 const [memory,mood,status,qqAfter]=await Promise.all([api('/v1/dsh/memory'),api('/v1/dsh/mood'),api('/v1/dsh'),api('/v1/qq')]);
 if(!memory.loaded||memory.version!==version||memory.error||memory.migration_error||!memory.legacy_imported)throw Error('memory_runtime_or_migration_failed');
 if(!mood.loaded||mood.version!=='0.7.0-lilith.2'||mood.style_version!=='2026.10.25.1'||status.purge?.status!=='loaded_this_run')throw Error('existing_plugins_not_ready');
 if(hash(desktop)!==desktopHash)throw Error('ordinary_desktop_changed');
 for(const [f,digest]of Object.entries(original))if(hash(path.join(data,f))!==digest)throw Error('preserved_data_changed:'+f);
 for(const k of ['enabled','paused','group_enabled','group_ids','participation_mode','mind_mode','collection_only','group_daily_limit','random_wake_enabled','idle_topic_enabled','stickers_enabled'])if(JSON.stringify(qqBefore[k])!==JSON.stringify(qqAfter[k]))throw Error('qq_setting_changed:'+k);
 const afterArchive=archiveDigest(beforeArchive.max_seq);if(JSON.stringify(beforeArchive)!==JSON.stringify(afterArchive))throw Error('existing_archive_changed');
 const proof={at:new Date().toISOString(),version,loaded:true,backup,package_sha256:hash(sourcePackage),imported_total:memory.total,
  legacy_imported:memory.legacy_imported,archive_preserved:true,mood_state_and_style_preserved:true,qq_settings_preserved:true,ordinary_dsh_unchanged:true,
  actual_test_messages_sent:0,files:savedFiles};
 fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});fs.writeFileSync(path.join(repo,'evidence/dsh-memory-deployment.json'),JSON.stringify(proof,null,2));
 console.log(JSON.stringify({version,loaded:true,imported_total:memory.total,archive_preserved:true,backup}));
})().catch(e=>{console.error('Memory deployment failed: '+e.message);if(stopped){try{start();}catch{console.error('Companion restart requires attention.');}}console.error('Backup: '+backup);process.exitCode=1;});
