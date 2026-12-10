'use strict';
// Update semantic sticker selection and rotation without changing library assets or settings.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith'),plugins=path.join(game,'BepInEx/plugins');
const baseline=require('../companion/test/fixtures/lilith-core-20261025.json'),expression=require('../character/lilith-expression.json');
const hash=file=>fs.existsSync(file)?crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'):null;let backup,stopped=false;
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));if(r.lifecycle!=='standalone'||!['127.0.0.1','::1'].includes(r.host))throw Error('standalone_required');return r;}
async function api(route,post=false){const r=runtime(),res=await fetch('http://127.0.0.1:'+r.port+route,{method:post?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(post?{body:'{}'}:{}),signal:AbortSignal.timeout(post?60000:5000)});if(!res.ok)throw Error('service_check_failed:'+route);return res.json();}
function coreTarget(file){return file.startsWith('dsh-feiyu-mood-lilith/')?path.join(data,'dsh-lilith/home/profiles/lilith/node_modules/dsh-feiyu-mood',file.slice('dsh-feiyu-mood-lilith/'.length)):path.join(plugins,file);}
function checkCore(){for(const [f,digest]of Object.entries(baseline))if(hash(path.join(repo,f))!==digest||hash(coreTarget(f))!==digest)throw Error('accepted_core_changed:'+f);}
function archive(maxSeq){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{const max=maxSeq??db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n,h=crypto.createHash('sha256');let count=0;for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){h.update(JSON.stringify(row));count++;}return {max,count,sha256:h.digest('hex')};}finally{db.close();}}
function derivedDigest(){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{const out={};for(const table of ['qq_stickers','qq_meme_assets','owner_public_facts']){const h=crypto.createHash('sha256');for(const row of db.prepare('SELECT * FROM '+table+' ORDER BY 1,2').iterate())h.update(JSON.stringify(row));out[table]=h.digest('hex');}return out;}finally{db.close();}}
async function idle(){const state=await api('/v1/dsh');if(state.active||state.pending?.length)throw Error('dsh_busy');const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{
 if(db.prepare("SELECT 1 FROM inbox WHERE state='processing' UNION ALL SELECT 1 FROM outbox WHERE state='sending' UNION ALL SELECT 1 FROM reply_batches WHERE state='pending' LIMIT 1").get())throw Error('delivery_busy');}finally{db.close();}}
function start(){execFileSync(path.join(game,'LilithMod/runtime/node/bin/node'),[path.join(game,'LilithMod/companion-service.cjs'),'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'inherit'});}
(async()=>{
 const staged=JSON.parse(fs.readFileSync(path.join(repo,'evidence/sticker-selection-staged-validation.json'))),validation=JSON.parse(fs.readFileSync(path.join(repo,'evidence/sticker-selection-validation.json'))),native=JSON.parse(fs.readFileSync(path.join(repo,'evidence/sticker-selector-native-validation.json')));
 if(!staged.passed||!validation.passed||!native.passed||native.cases.length!==5)throw Error('awareness_acceptance_required');
 for(const [f,h]of Object.entries(staged.sources))if(hash(path.join(repo,f))!==h)throw Error('validated_source_changed:'+f);
 for(const [f,h]of Object.entries(staged.before))if(hash(path.join(plugins,f))!==h)throw Error('concurrent_deployment:'+f);
 await idle();checkCore();const before=archive(),qqBefore=await api('/v1/qq');
 const catalogueBefore=derivedDigest();
 const protectedFiles=['config.json','qq.json','dsh-lilith/home/speak-up/lilith-config.json','dsh-lilith/home/feiyu-mood/config.json','dsh-lilith/home/feiyu-mood/state.json','dsh-lilith/home/fish-memory/lilith-config.json','dsh-lilith/home/fish-memory/lilith-owner.json','dsh-lilith/home/profiles/lilith/package.json'];
 const originals=protectedFiles.map(f=>({file:path.join(data,f),sha256:hash(path.join(data,f))}));
 for(const entry of fs.readdirSync(path.join(plugins,'companion/src'),{withFileTypes:true}).filter(e=>e.isFile()&&!['server.js','qq-bridge.js','qq-capabilities.js','sticker-selection.js'].includes(e.name))){const file=path.join(plugins,'companion/src',entry.name);originals.push({file,sha256:hash(file)});}
 for(const name of ['lilith-expression.json','qq-group-style.json']){const file=path.join(plugins,'character',name);originals.push({file,sha256:hash(file)});}
 originals.push({file:path.join(plugins,'character/lilith-expression.json'),sha256:hash(path.join(plugins,'character/lilith-expression.json'))});
 for(const f of ['package.json','cordis.patch.yml']){const file=path.join(os.homedir(),'.dsh/profiles/desktop',f);originals.push({file,sha256:hash(file)});}
 backup=path.join(data,'dsh-lilith/deploy-backups/sticker-selection-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 const snapshot=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{snapshot.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));}finally{snapshot.close();}
 const files=Object.keys(staged.sources),changed=[];
 for(const file of files){const src=path.join(repo,file),dst=path.join(plugins,file),saved=path.join(backup,file);fs.mkdirSync(path.dirname(saved),{recursive:true});if(fs.existsSync(dst))fs.copyFileSync(dst,saved);if(hash(dst)!==staged.before[file])throw Error('concurrent_file_deployment');fs.copyFileSync(src,dst+'.awareness-deploy');fs.renameSync(dst+'.awareness-deploy',dst);changed.push({file,sha256:hash(dst)});}
 await idle();const old=runtime();process.kill(old.pid,'SIGTERM');stopped=true;let exited=false;
 for(let n=0;n<300;n++){try{process.kill(old.pid,0);}catch(e){if(e.code!=='ESRCH')throw e;exited=true;break;}await new Promise(r=>setTimeout(r,20));}if(!exited)throw Error('service_stop_timeout');start();stopped=false;
 await api('/v1/dsh/start',true);const capabilityInfo=await api('/v1/context/capabilities');const [parts,status,mood,memory,speak,qq]=await Promise.all([api('/v1/dsh/reply-parts'),api('/v1/dsh/expression'),api('/v1/dsh/mood'),api('/v1/dsh/memory'),api('/v1/dsh/speak-up'),api('/v1/qq')]);
 if(capabilityInfo.version!=='2026.10.27.1'||capabilityInfo.capabilities.weather.status!=='paused_by_owner')throw Error('existing_capability_not_loaded');
 if(qq.sticker_selection_version!=='2026.10.27.1'||qq.sticker_selection_policy!=='meaning_then_variety'||qq.sticker_selection_timing!=='after_private_reply')throw Error('selection_not_loaded');
 if(parts.mode!=='single_generation'||parts.fallback!=='sentence_and_paragraph_v1'||parts.group_single_part_fallback!=='sentence_and_paragraph_v1')throw Error('fallback_not_loaded');
 if(status.version!==expression.version||status.sha256!==hash(path.join(repo,'character/lilith-expression.json'))||status.base_style_version!==expression.base_style_version)throw Error('expression_not_loaded');
 if(!mood.loaded||!memory.loaded||!speak.loaded||mood.style_version!==expression.base_style_version)throw Error('existing_plugins_not_ready');checkCore();
 for(const {file,sha256}of originals)if(hash(file)!==sha256)throw Error('protected_state_changed:'+path.basename(file));
 if(JSON.stringify(before)!==JSON.stringify(archive(before.max)))throw Error('archive_changed');
 if(JSON.stringify(catalogueBefore)!==JSON.stringify(derivedDigest()))throw Error('library_or_public_memory_changed');
 for(const k of ['enabled','paused','group_enabled','group_ids','group_stickers_enabled','stickers_enabled','private_stickers_enabled','owner_stickers_enabled','meme_library_count','meme_library_animated','min_interval_ms','max_per_minute','voice_enabled','group_voice_enabled','voice_mode','group_art_enabled'])if(JSON.stringify(qq[k])!==JSON.stringify(qqBefore[k]))throw Error('qq_setting_changed:'+k);
 const proof={at:new Date().toISOString(),loaded:true,capability_version:capabilityInfo.version,expression_version:status.version,base_style_version:status.base_style_version,
 backup,node_test_groups:validation.node_test_groups,native_cases:native.cases.length,staged_test_groups:staged.tests.length,sticker_selection_version:qq.sticker_selection_version,selection_timing:qq.sticker_selection_timing,candidate_union_before:validation.candidate_union_before,candidate_union_after:validation.candidate_union_after,bedtime_replay_cases:validation.bedtime_replay_cases,
 private_events_shared:false,weather_location_paused:true,location_helper_deployed:false,accepted_core_byte_identical:true,archive_preserved:true,mood_state_preserved:true,memory_preserved:true,qq_and_meme_library_preserved:true,voice_and_drawing_settings_preserved:true,ordinary_dsh_unchanged:true,game_restart_required:false,real_qq_test_messages:0,files:changed};
 fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});fs.writeFileSync(path.join(repo,'evidence/sticker-selection-deployment.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
})().catch(e=>{console.error('Sticker selection deployment failed: '+e.message);if(stopped){try{start();}catch{console.error('Service needs attention.');}}console.error('Backup: '+backup);process.exitCode=1;});
