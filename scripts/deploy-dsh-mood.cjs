'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const home=path.join(data,'dsh-lilith/home'),profile=path.join(home,'profiles/lilith');
const installed=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const target=path.join(installed,'BepInEx/plugins/companion');
const cli='/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh';
const files=['src/dsh-mood.js','src/server.js','src/lilith-style.js'];
const characterFiles=['lilith.json','lilith-style.json','locales/en/lilith.json','locales/ja/lilith.json','locales/zh-TW/lilith.json'];
const version=require('../dsh-feiyu-mood-lilith/package.json').version;
const style=require('../character/lilith-style.json');
const digest=f=>fs.existsSync(f)?crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'):null;
const desktop=path.join(os.homedir(),'.dsh/profiles/desktop/package.json');
let backup,stopped=false;
async function endpoint(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json'),'utf8'));if(!['127.0.0.1','::1'].includes(r.host)||r.lifecycle!=='standalone')throw Error('verified_standalone_required');return r;}
async function api(route){const r=await endpoint(),res=await fetch(`http://${r.host==='::1'?'[::1]':r.host}:${r.port}`+route,{headers:{Authorization:'Bearer '+r.token},signal:AbortSignal.timeout(5000)});if(!res.ok)throw Error('service_preflight_failed');return res.json();}
function start(){const script=path.join(installed,'LilithMod/companion-service.cjs');const node=path.join(installed,'LilithMod/runtime/node/bin/node');execFileSync(node,[script,'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'inherit'});}
(async()=>{
 const state=await api('/v1/dsh');if(state.engine!=='dsh'||state.active||state.pending?.length)throw Error('dsh_busy_or_pending');
 for(const file of ['LilithMod/companion-service.cjs','LilithMod/runtime/node/bin/node'])if(!fs.statSync(path.join(installed,file)).isFile())throw Error('service_launcher_missing');
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');backup=path.join(data,'dsh-lilith/deploy-backups/mood-'+stamp);fs.mkdirSync(backup,{recursive:true,mode:0o700});
 const desktopBefore=digest(desktop),profileFiles=['package.json','pnpm-lock.yaml','cordis.patch.yml'];
 const preserved=['config.json','qq.json','dsh-lilith/home/feiyu-mood/config.json'];
 const originalSettings=Object.fromEntries(preserved.map(f=>[f,digest(path.join(data,f))]));
 const qqBefore=await api('/v1/qq');
 for(const f of profileFiles)if(fs.existsSync(path.join(profile,f)))fs.copyFileSync(path.join(profile,f),path.join(backup,'profile-'+f));
 for(const f of ['state.json','config.json','lilith-status.json']){const source=path.join(home,'feiyu-mood',f);if(fs.existsSync(source))fs.copyFileSync(source,path.join(backup,'mood-'+f));}
 const sourcePackage=path.resolve(repo,'../purge-builds/dsh-feiyu-mood-'+version+'.tgz');
 const packageDir=path.join(data,'dsh-lilith/packages');fs.mkdirSync(packageDir,{recursive:true,mode:0o700});
 const packageTarget=path.join(packageDir,path.basename(sourcePackage));
 if(fs.existsSync(packageTarget)&&digest(packageTarget)!==digest(sourcePackage))throw Error('package_target_conflict');
 if(!fs.existsSync(packageTarget))fs.copyFileSync(sourcePackage,packageTarget,fs.constants.COPYFILE_EXCL);
 execFileSync(cli,['plugin','--profile','lilith','add',packageTarget],{env:{...process.env,DSH_HOME:home},stdio:'inherit'});
 const manifest=JSON.parse(fs.readFileSync(path.join(profile,'package.json'),'utf8'));
 if(!manifest.dsh.profile.bundles.includes('dsh-feiyu-mood'))throw Error('plugin_bundle_missing');
 const pkg=JSON.parse(fs.readFileSync(path.join(profile,'node_modules/dsh-feiyu-mood/package.json'),'utf8'));
 if(pkg.version!==version||pkg.lilithAdaptation?.adaptation!=='lilith-sdk.1')throw Error('plugin_identity_invalid');
 if(digest(path.join(profile,'node_modules/dsh-feiyu-mood/lilith-style.json'))!==digest(path.join(repo,'character/lilith-style.json')))throw Error('packaged_style_mismatch');
 const fresh=await api('/v1/dsh');if(fresh.active||fresh.pending?.length)throw Error('dsh_became_busy');
 // Stage all small files before stopping. The running modules stay in memory;
 // the short handover avoids giving the game watchdog a long restart window.
 const changed=[];
 const mappings=[...files.map(f=>['companion/'+f,path.join(repo,'companion',f),path.join(target,f)]),
  ...characterFiles.map(f=>['character/'+f,path.join(repo,'character',f),path.join(target,'../character',f)])];
 for(const [f,src,dst]of mappings){const old=digest(dst);
  if(old){const saved=path.join(backup,f);fs.mkdirSync(path.dirname(saved),{recursive:true});fs.copyFileSync(dst,saved);}
  fs.mkdirSync(path.dirname(dst),{recursive:true});
  const tmp=dst+'.mood-deploy';fs.copyFileSync(src,tmp);fs.renameSync(tmp,dst);changed.push({file:f,before:old,after:digest(dst)});
 }
 const last=await api('/v1/dsh');if(last.active||last.pending?.length)throw Error('dsh_became_busy_before_restart');
 const moodStateBefore=digest(path.join(home,'feiyu-mood/state.json'));
 const r=await endpoint();process.kill(r.pid,'SIGTERM');stopped=true;
 let exited=false;for(let i=0;i<300;i++){try{process.kill(r.pid,0);}catch{exited=true;break;}await new Promise(q=>setTimeout(q,20));}if(!exited)throw Error('service_stop_timeout');
 start();stopped=false;
 const r2=await endpoint();const response=await fetch(`http://127.0.0.1:${r2.port}/v1/dsh/start`,{method:'POST',headers:{Authorization:'Bearer '+r2.token,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(60000)});
 const loaded=await response.json();if(!response.ok||!loaded.mood?.installed)throw Error('native_mood_start_failed');
 const mood=await api('/v1/dsh/mood');if(!mood.loaded||mood.version!==version||mood.style_version!==style.version||mood.style_sha256!==digest(path.join(repo,'character/lilith-style.json')))throw Error('mood_runtime_style_not_loaded');
 if(desktopBefore!==digest(desktop))throw Error('ordinary_desktop_profile_changed');
 for(const [f,hash]of Object.entries(originalSettings))if(digest(path.join(data,f))!==hash)throw Error('settings_changed:'+f);
 const qqAfter=await api('/v1/qq');
 for(const key of ['enabled','paused','group_enabled','group_ids','participation_mode','mind_mode','collection_only','group_daily_limit','min_interval_ms','random_wake_enabled','idle_topic_enabled','stickers_enabled','private_stickers_enabled','owner_stickers_enabled'])
  if(JSON.stringify(qqBefore[key])!==JSON.stringify(qqAfter[key]))throw Error('qq_setting_changed:'+key);
 const historyFile=path.join(home,'feiyu-mood/state.json');
 const oldState=JSON.parse(fs.readFileSync(path.join(backup,'mood-state.json'),'utf8')).moods?.['lilith-owner'];
 const newState=JSON.parse(fs.readFileSync(historyFile,'utf8')).moods?.['lilith-owner'];
 if(oldState?.timeline?.length&&(!Array.isArray(newState?.timeline)||newState.timeline.length<oldState.timeline.length))throw Error('mood_history_lost');
 const stateUnchanged=moodStateBefore===digest(historyFile);
 if(!mood.counts.observed&&!stateUnchanged)throw Error('idle_mood_state_changed');
 const evidence={at:new Date().toISOString(),profile,backup,package_sha256:digest(sourcePackage),installed:pkg.version,loaded:mood.loaded,style_version:mood.style_version,style_sha256:mood.style_sha256,regular_desktop_profile_unchanged:true,game_restarted:false,qq_configuration_unchanged:true,mood_history_retained:true,idle_mood_state_unchanged:stateUnchanged,files:changed};
 fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(evidence,null,2),{mode:0o600});
 fs.writeFileSync(path.join(repo,'evidence/dsh-mood-deployment.json'),JSON.stringify(evidence,null,2));
 console.log(JSON.stringify({installed:pkg.version,loaded:mood.loaded,style_version:mood.style_version,backup,profile}));
})().catch(e=>{console.error('Deployment failed: '+e.message);if(stopped){try{start();}catch{console.error('Companion restart requires attention.');}}console.error('Backup: '+backup);process.exitCode=1;});
