'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync,spawn}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');

const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const home=path.join(data,'dsh-lilith/home'),profile=path.join(home,'profiles/lilith');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith'),target=path.join(game,'BepInEx/plugins/companion');
const cli='/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh';
const files=['src/reply-parts.js','src/dsh-memory.js','src/conversation-store.js','src/server.js','src/dsh-profile.js','src/dsh-conversation.js','src/qq-bridge.js','web/app.js','web/index.html'];
const packages=[['dsh-feiyu-mood','dsh-feiyu-mood-lilith','lilith-sdk.1'],['dsh-fish-memory','dsh-fish-memory-lilith','lilith-memory-sdk.1']];
const hash=f=>fs.existsSync(f)?crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'):null;
let backup,stopped=false,wasGameRunning=false;
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));if(!['127.0.0.1','::1'].includes(r.host)||r.lifecycle!=='standalone')throw Error('verified_standalone_required');return r;}
async function api(route,post=false){const r=runtime(),res=await fetch(`http://127.0.0.1:${r.port}`+route,{method:post?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(post?{body:'{}'}:{}),signal:AbortSignal.timeout(post?60000:5000)});if(!res.ok)throw Error('service_check_failed:'+route);return res.json();}
function start(){execFileSync(path.join(game,'LilithMod/runtime/node/bin/node'),[path.join(game,'LilithMod/companion-service.cjs'),'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'inherit'});}
function archiveDigest(maxSeq){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{
 const max=maxSeq??db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n,h=crypto.createHash('sha256');let count=0;
 for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){h.update(JSON.stringify(row));count++;}return {max_seq:max,count,sha256:h.digest('hex')};}finally{db.close();}}
function idle(s){if(s.engine!=='dsh'||s.active||s.pending?.length)throw Error('dsh_busy_or_pending');}
function gamePid(){const line=execFileSync('/bin/ps',['-axo','pid=,comm='],{encoding:'utf8'}).split('\n').find(x=>x.includes(game+'/Lilith.app/Contents/MacOS/Lilith'));return line?Number(line.trim().split(/\s+/)[0]):0;}
async function stopGame(){const pid=gamePid();if(!pid)return;wasGameRunning=true;
 const app=path.join(game,'Lilith.app').replace(/\\/g,'\\\\').replace(/"/g,'\\"');
 execFileSync('/usr/bin/osascript',['-e','tell application "'+app+'" to quit'],{timeout:10000,stdio:'pipe'});
 for(let n=0;n<100;n++){if(!gamePid())return;await new Promise(r=>setTimeout(r,100));}throw Error('game_graceful_quit_timeout');}
function startGame(){if(!wasGameRunning||gamePid())return;const fd=fs.openSync(path.join(backup,'desktop-launch.log'),'a',0o600);
 const child=spawn('/bin/bash',[path.join(game,'启动莉莉丝Mod.command')],{cwd:game,detached:true,stdio:['ignore',fd,fd]});fs.closeSync(fd);child.unref();}
function preserveFile(src,label){if(fs.existsSync(src)){const dst=path.join(backup,label);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.copyFileSync(src,dst);}}
(async()=>{
 const acceptance=JSON.parse(fs.readFileSync(path.join(repo,'evidence/reply-parts-native-validation.json')));if(!acceptance.passed)throw Error('native_acceptance_required');
 idle(await api('/v1/dsh'));
 const binary=path.join(repo,'plugin/bin/Release/net6.0/LilithMod.dll');if(!fs.statSync(binary).isFile())throw Error('desktop_build_missing');
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');backup=path.join(data,'dsh-lilith/deploy-backups/reply-parts-'+stamp);fs.mkdirSync(backup,{recursive:true,mode:0o700});
 const snapshot=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{snapshot.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));}finally{snapshot.close();}
 const archiveBefore=archiveDigest(),qqBefore=await api('/v1/qq'),memoryBefore=await api('/v1/dsh/memory');
 if(!qqBefore.enabled||qqBefore.paused||!qqBefore.owner_qq||!qqBefore.api_token_configured)throw Error('owner_qq_not_ready');
 const preserved=[path.join(data,'config.json'),path.join(data,'qq.json'),path.join(home,'feiyu-mood/config.json'),path.join(home,'feiyu-mood/state.json'),
  path.join(home,'speak-up/lilith-config.json'),path.join(home,'fish-memory/lilith-config.json'),path.join(home,'fish-memory/lilith-owner.json'),path.join(target,'../character/lilith.json'),path.join(target,'../character/lilith-style.json'),
  path.join(os.homedir(),'.dsh/profiles/desktop/package.json'),path.join(os.homedir(),'.dsh/profiles/desktop/cordis.patch.yml')];
 const originals=preserved.map(file=>({file,sha256:hash(file)}));
 for(const file of ['package.json','pnpm-lock.yaml','cordis.patch.yml'])preserveFile(path.join(profile,file),'profile/'+file);
 for(const dir of ['feiyu-mood','fish-memory','speak-up'])if(fs.existsSync(path.join(home,dir)))fs.cpSync(path.join(home,dir),path.join(backup,dir),{recursive:true,errorOnExist:true,force:false});
 const artifacts=[];const packageDir=path.join(data,'dsh-lilith/packages');fs.mkdirSync(packageDir,{recursive:true,mode:0o700});
 for(const [name,source,adaptation]of packages){const version=require('../'+source+'/package.json').version,tar=path.resolve(repo,'../purge-builds/'+name+'-'+version+'.tgz'),dst=path.join(packageDir,path.basename(tar));
  if(fs.existsSync(dst)&&hash(dst)!==hash(tar))throw Error('package_hash_conflict:'+name);if(!fs.existsSync(dst))fs.copyFileSync(tar,dst,fs.constants.COPYFILE_EXCL);
  execFileSync(cli,['plugin','--profile','lilith','add',dst],{env:{...process.env,DSH_HOME:home},stdio:'inherit'});
  const installed=JSON.parse(fs.readFileSync(path.join(profile,'node_modules',name,'package.json')));if(installed.version!==version||installed.lilithAdaptation?.adaptation!==adaptation)throw Error('package_identity_invalid:'+name);
  artifacts.push({name,version,sha256:hash(tar)});
 }
 if(hash(path.join(profile,'node_modules/dsh-fish-memory/store.cjs'))!==hash(path.join(repo,'companion/src/dsh-memory.js')))throw Error('memory_module_mismatch');
 if(hash(path.join(profile,'node_modules/dsh-feiyu-mood/lilith-style.json'))!==hash(path.join(repo,'character/lilith-style.json')))throw Error('style_mismatch');
 idle(await api('/v1/dsh'));await stopGame();
 const mappings=[...files.map(f=>({label:'companion/'+f,src:path.join(repo,'companion',f),dst:path.join(target,f)})),{label:'LilithMod.dll',src:binary,dst:path.join(game,'BepInEx/plugins/LilithMod.dll')}],changed=[];
 for(const {label,src,dst}of mappings){const before=hash(dst);preserveFile(dst,label);fs.copyFileSync(src,dst+'.speak-deploy');fs.renameSync(dst+'.speak-deploy',dst);changed.push({file:label,before,after:hash(dst)});}
 idle(await api('/v1/dsh'));const r=runtime();process.kill(r.pid,'SIGTERM');stopped=true;
 let exited=false;for(let i=0;i<300;i++){try{process.kill(r.pid,0);}catch{exited=true;break;}await new Promise(q=>setTimeout(q,20));}if(!exited)throw Error('service_stop_timeout');
 start();stopped=false;await api('/v1/dsh/start',true);
 const [speak,mood,memory,status,qqAfter,preview]=await Promise.all([api('/v1/dsh/speak-up'),api('/v1/dsh/mood'),api('/v1/dsh/memory'),api('/v1/dsh'),api('/v1/qq'),api('/v1/dsh/speak-up/preview',true)]);
 if(!speak.loaded||speak.version!=='0.2.3-lilith.1'||!speak.config.enabled||speak.config.dry_run||JSON.stringify(speak.config.targets)!=='["desktop","qq"]')throw Error('speak_runtime_failed');
 if(!mood.loaded||mood.version!=='0.7.0-lilith.4'||mood.style_version!=='2026.10.25.1'||mood.style_sha256!==hash(path.join(repo,'character/lilith-style.json')))throw Error('mood_runtime_style_failed');
 if(!memory.loaded||memory.version!=='1.2.6-lilith.3'||memory.error||memory.migration_error||memory.total<memoryBefore.total||!memory.legacy_imported)throw Error('memory_runtime_failed');
 if(status.purge?.status!=='loaded_this_run')throw Error('purge_not_ready');
 for(const entry of originals)if(hash(entry.file)!==entry.sha256)throw Error('preserved_file_changed:'+path.basename(entry.file));
 for(const k of ['enabled','paused','group_enabled','group_ids','participation_mode','mind_mode','collection_only','group_daily_limit','random_wake_enabled','idle_topic_enabled','stickers_enabled','private_stickers_enabled','min_interval_ms'])if(JSON.stringify(qqBefore[k])!==JSON.stringify(qqAfter[k]))throw Error('qq_setting_changed:'+k);
 if(JSON.stringify(archiveBefore)!==JSON.stringify(archiveDigest(archiveBefore.max_seq)))throw Error('existing_archive_changed');
 const proof={at:new Date().toISOString(),loaded:true,backup,artifacts,config:speak.config,next_check_at:speak.next_check_at,current_gate:preview.reason,
  mood_version:mood.version,memory_version:memory.version,style_version:mood.style_version,memory_total:memory.total,
  archive_preserved:true,mood_state_and_style_preserved:true,memory_index_preserved:true,qq_settings_preserved:true,ordinary_dsh_unchanged:true,
  desktop_binary_installed:true,game_restarted:wasGameRunning,reply_mode:'single_generation_parts_v1',actual_test_messages_sent:0,files:changed};
 fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});fs.writeFileSync(path.join(repo,'evidence/reply-parts-deployment.json'),JSON.stringify(proof,null,2));
 startGame();console.log(JSON.stringify({loaded:true,mode:'single_generation_parts_v1',game_restarted:wasGameRunning,memory_total:memory.total,archive_preserved:true,backup}));
})().catch(e=>{console.error('Reply parts deployment failed: '+e.message);if(stopped){try{start();}catch{console.error('Companion restart requires attention.');}}if(wasGameRunning){try{startGame();}catch{console.error('Desktop restart needs attention.');}}console.error('Backup: '+backup);process.exitCode=1;});
