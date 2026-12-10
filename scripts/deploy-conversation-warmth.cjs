'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const {warmthServer}=require('./stage-conversation-warmth.cjs');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith'),plugins=path.join(game,'BepInEx/plugins');
const home=path.join(data,'dsh-lilith/home'),profile=path.join(home,'profiles/lilith');
const baseline=require('../companion/test/fixtures/lilith-core-20261025.json'),expression=require('../character/lilith-expression.json'),moodVersion=require('../dsh-feiyu-mood-lilith/package.json').version;
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const hash=file=>fs.existsSync(file)?digest(fs.readFileSync(file)):null;let backup,stopped=false;
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));if(r.lifecycle!=='standalone'||!['127.0.0.1','::1'].includes(r.host))throw Error('standalone_required');return r;}
async function api(route,post=false){const r=runtime(),res=await fetch('http://127.0.0.1:'+r.port+route,{method:post?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(post?{body:'{}'}:{}),signal:AbortSignal.timeout(post?60000:5000)});if(!res.ok)throw Error('service_check_failed:'+route);return res.json();}
function coreTarget(file){return file.startsWith('dsh-feiyu-mood-lilith/')?path.join(profile,'node_modules/dsh-feiyu-mood',file.slice('dsh-feiyu-mood-lilith/'.length)):path.join(plugins,file);}
function checkCore(){for(const [f,h]of Object.entries(baseline))if(hash(path.join(repo,f))!==h||hash(coreTarget(f))!==h)throw Error('accepted_core_changed:'+f);}
function archive(maxSeq){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{const max=maxSeq??db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n,h=crypto.createHash('sha256');let count=0;for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){h.update(JSON.stringify(row));count++;}return {max,count,sha256:h.digest('hex')};}finally{db.close();}}
async function idle(){const state=await api('/v1/dsh');if(state.active||state.pending?.length)throw Error('dsh_busy');const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{if(db.prepare("SELECT 1 FROM inbox WHERE state='processing' UNION ALL SELECT 1 FROM outbox WHERE state='sending' UNION ALL SELECT 1 FROM reply_batches WHERE state='pending' LIMIT 1").get())throw Error('delivery_busy');}finally{db.close();}}
function start(){execFileSync(path.join(game,'LilithMod/runtime/node/bin/node'),[path.join(game,'LilithMod/companion-service.cjs'),'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'inherit'});}
(async()=>{
 const acceptance=JSON.parse(fs.readFileSync(path.join(repo,'evidence/conversation-warmth-validation.json'))),native=JSON.parse(fs.readFileSync(path.join(repo,'evidence/lilith-warmth-native-validation.json')));
 if(!acceptance.passed||!native.passed||native.expression_version!==expression.version||native.mood_version!==moodVersion)throw Error('acceptance_required');
 for(const [f,h]of Object.entries(acceptance.sources))if(hash(path.join(repo,f))!==h)throw Error('validated_source_changed:'+f);
 const serverFile=path.join(plugins,'companion/src/server.js'),serverBefore=hash(serverFile),serverText=warmthServer(fs.readFileSync(serverFile,'utf8'));
 if(digest(serverText)!==acceptance.staged_server_sha256)throw Error('installed_server_changed_since_staged_validation');
 await idle();checkCore();const before=archive(),qqBefore=await api('/v1/qq');
 const configFile=path.join(data,'config.json'),configBefore=JSON.parse(fs.readFileSync(configFile));
 const protectedFiles=['qq.json','dsh-lilith/home/speak-up/lilith-config.json','dsh-lilith/home/feiyu-mood/config.json','dsh-lilith/home/feiyu-mood/state.json','dsh-lilith/home/fish-memory/lilith-config.json','dsh-lilith/home/fish-memory/lilith-owner.json'];
 const originals=protectedFiles.map(f=>({file:path.join(data,f),sha256:hash(path.join(data,f))}));
 // Keep all current voice modules byte-identical; only patch the server hooks
 // concerned with budgets, expression, and QQ relationship projection.
 for(const f of ['chat-speech.js','speech-prosody.js','qq-speech.js','qq-bridge.js','qq-capabilities.js','reply-parts.js']){const file=path.join(plugins,'companion/src',f);originals.push({file,sha256:hash(file)});}
 for(const f of ['package.json','cordis.patch.yml']){const file=path.join(os.homedir(),'.dsh/profiles/desktop',f);originals.push({file,sha256:hash(file)});}
 backup=path.join(data,'dsh-lilith/deploy-backups/conversation-warmth-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 const snapshot=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{snapshot.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));}finally{snapshot.close();}
 fs.copyFileSync(configFile,path.join(backup,'config.json'));
 for(const f of ['package.json','pnpm-lock.yaml','cordis.patch.yml'])if(fs.existsSync(path.join(profile,f)))fs.copyFileSync(path.join(profile,f),path.join(backup,'profile-'+f));
 fs.cpSync(path.join(profile,'node_modules/dsh-feiyu-mood'),path.join(backup,'mood-package'),{recursive:true,dereference:true});
 const sourcePackage=path.resolve(repo,'../purge-builds/dsh-feiyu-mood-'+moodVersion+'.tgz'),packageDir=path.join(data,'dsh-lilith/packages'),packageTarget=path.join(packageDir,path.basename(sourcePackage));
 fs.mkdirSync(packageDir,{recursive:true,mode:0o700});if(fs.existsSync(packageTarget)&&hash(packageTarget)!==hash(sourcePackage))throw Error('package_target_conflict');if(!fs.existsSync(packageTarget))fs.copyFileSync(sourcePackage,packageTarget,fs.constants.COPYFILE_EXCL);
 execFileSync('/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh',['plugin','--profile','lilith','add',packageTarget],{env:{...process.env,DSH_HOME:home},stdio:'inherit'});
 const installed=JSON.parse(fs.readFileSync(path.join(profile,'node_modules/dsh-feiyu-mood/package.json')));if(installed.version!==moodVersion)throw Error('mood_package_not_installed');
 for(const f of ['index.mjs','mood-background.cjs','pet-affection-view.cjs'])if(hash(path.join(profile,'node_modules/dsh-feiyu-mood',f))!==hash(path.join(repo,'dsh-feiyu-mood-lilith',f)))throw Error('mood_package_source_mismatch');
 await idle();if(hash(serverFile)!==serverBefore)throw Error('concurrent_server_deployment');
 const files=['companion/src/server.js','companion/src/qq-mind.js','companion/src/dsh-mood.js','character/lilith-expression.json','character/qq-group-style.json'],changed=[];
 for(const f of files){const dst=path.join(plugins,f),saved=path.join(backup,f);fs.mkdirSync(path.dirname(saved),{recursive:true});if(fs.existsSync(dst))fs.copyFileSync(dst,saved);fs.writeFileSync(dst+'.warmth-deploy',f==='companion/src/server.js'?serverText:fs.readFileSync(path.join(repo,f)));fs.renameSync(dst+'.warmth-deploy',dst);changed.push({file:f,sha256:hash(dst)});}
 const latestConfig=JSON.parse(fs.readFileSync(configFile));if(JSON.stringify(latestConfig)!==JSON.stringify(configBefore))throw Error('config_changed_during_deployment');
 const next={...latestConfig,conversation:{...latestConfig.conversation,reply_max_chars:400}};fs.writeFileSync(configFile+'.warmth-deploy',JSON.stringify(next,null,2)+'\n',{mode:0o600});fs.renameSync(configFile+'.warmth-deploy',configFile);
 await idle();const old=runtime();process.kill(old.pid,'SIGTERM');stopped=true;let exited=false;
 for(let n=0;n<300;n++){try{process.kill(old.pid,0);}catch(e){if(e.code!=='ESRCH')throw e;exited=true;break;}await new Promise(r=>setTimeout(r,20));}if(!exited)throw Error('service_stop_timeout');start();stopped=false;
 await api('/v1/dsh/start',true);const [status,mood,memory,speak,qq,parts]=await Promise.all([api('/v1/dsh/expression'),api('/v1/dsh/mood'),api('/v1/dsh/memory'),api('/v1/dsh/speak-up'),api('/v1/qq'),api('/v1/dsh/reply-parts')]);
 if(status.version!==expression.version||status.sha256!==hash(path.join(repo,'character/lilith-expression.json'))||status.reply_budgets?.private!==400||status.reply_budgets?.group!==240)throw Error('expression_or_budget_not_loaded');
 if(!mood.loaded||mood.version!==moodVersion||!mood.background_each_turn||!memory.loaded||!speak.loaded||mood.style_version!==expression.base_style_version||parts.fallback!=='sentence_and_paragraph_v1')throw Error('plugins_not_ready');checkCore();
 for(const {file,sha256}of originals)if(hash(file)!==sha256)throw Error('protected_state_changed:'+path.basename(file));
 if(JSON.stringify(before)!==JSON.stringify(archive(before.max)))throw Error('archive_changed');
 const actual=JSON.parse(fs.readFileSync(configFile));if(JSON.stringify(actual)!==JSON.stringify(next))throw Error('unintended_config_change');
 for(const k of ['enabled','paused','group_enabled','group_ids','mind_mode','group_stickers_enabled','stickers_enabled','private_stickers_enabled','owner_stickers_enabled','meme_library_count','meme_library_animated','min_interval_ms','max_per_minute','voice_enabled'])if(JSON.stringify(qq[k])!==JSON.stringify(qqBefore[k]))throw Error('qq_setting_changed:'+k);
 const proof={at:new Date().toISOString(),loaded:true,expression_version:status.version,mood_version:mood.version,reply_budgets:status.reply_budgets,background_each_turn:true,event_quota_per_day:mood.config.injectPerDay,backup,host_test_groups:acceptance.host_test_groups,mood_tests:acceptance.mood_tests,staged_tests:acceptance.staged_tests,synthetic_native_cases:native.cases.length,accepted_core_byte_identical:true,archive_preserved:true,mood_state_preserved:true,memory_preserved:true,qq_and_meme_library_preserved:true,voice_modules_preserved:true,ordinary_dsh_unchanged:true,game_restart_required:false,real_qq_test_messages:0,files:changed};
 fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});fs.writeFileSync(path.join(repo,'evidence/conversation-warmth-deployment.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
})().catch(e=>{console.error('Warmth deployment failed: '+e.message);if(stopped){try{start();}catch{console.error('Service needs attention.');}}console.error('Backup: '+backup);process.exitCode=1;});
