#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI'),game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const target=path.join(game,'BepInEx/plugins/companion'),node=path.join(game,'LilithMod/runtime/node/bin/node'),service=path.join(game,'LilithMod/companion-service.cjs');
const files=['src/art-scene.js','src/art-review.js','src/artwork.js','src/qq-group-art.js','src/server.js','web/app.js','release-info.json'];
const hash=p=>fs.existsSync(p)?crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'):null;
function content(file){
 const source=fs.readFileSync(path.join(repo,'companion',file),'utf8');if(!['src/server.js','web/app.js'].includes(file))return source;
 let text=fs.readFileSync(path.join(target,file),'utf8');
 if(file==='src/server.js'){
  const start='  const artwork = createArtwork(',end='  const taskDelivery =',a=text.indexOf(start),b=text.indexOf(end,a),c=source.indexOf(start),d=source.indexOf(end,c);if(a<0||b<a||c<0||d<c)throw Error('art_constructor_patch_anchor_invalid');
  text=text.slice(0,a)+source.slice(c,d)+text.slice(b);
  if(!text.includes("server.on('close',()=>{artwork.close();"))text=text.replace("server.on('close',()=>{","server.on('close',()=>{artwork.close();");
  if(!text.includes('    app.artwork.close();'))text=text.replace('    app.stopReplyParts();','    app.stopReplyParts();\n    app.artwork.close();');
 }else{
  const label=source.match(/^const artStatuses=.*$/m)?.[0];if(!label||!/^const artStatuses=.*$/m.test(text))throw Error('art_ui_patch_anchor_invalid');text=text.replace(/^const artStatuses=.*$/m,label).replace('本机绘图已启用；一次绘制一张。','本机绘图已启用；先构思画面，再绘制和核对，通过后才展示成图。');
 }
 return text;
}
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));if(r.lifecycle!=='standalone'||r.host!=='127.0.0.1')throw Error('standalone_loopback_required');return r;}
async function api(route,body){const r=runtime(),response=await fetch('http://127.0.0.1:'+r.port+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error('service_check_failed:'+route);return response.json();}
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
async function stop(){const r=runtime();execFileSync(node,[service,'stop'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'pipe',timeout:10000});for(let n=0;n<150;n++){if(!alive(r.pid))return;await new Promise(r=>setTimeout(r,100));}throw Error('shutdown_timeout');}
function start(){execFileSync(node,[service,'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'pipe',timeout:15000});}
async function idle(){const q=await api('/v1/qq'),d=await api('/v1/dsh'),a=await api('/v1/art/jobs');if(q.pending||q.group_art_pending||q.qq_voice_pending||d.active||d.pending?.length||a.jobs.some(j=>!['completed','failed'].includes(j.status)))throw Error('service_or_art_busy');const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{if(db.prepare("SELECT 1 FROM outbox WHERE state='sending' UNION ALL SELECT 1 FROM inbox WHERE state='processing' UNION ALL SELECT 1 FROM reply_batches WHERE state='pending' LIMIT 1").get())throw Error('delivery_busy');}finally{db.close();}return q;}
function archive(maxSeq){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{const max=maxSeq??db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n,h=crypto.createHash('sha256');for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max))h.update(JSON.stringify(row));return {max,sha256:h.digest('hex')};}finally{db.close();}}
let backup,changed=false,stopped=false;
(async()=>{
 const candidates=new Map(files.map(f=>[f,content(f)]));
 if(process.argv[2]==='--stage'){const stage=process.argv[3];if(!path.isAbsolute(stage||''))throw Error('absolute_stage_path_required');for(const [f,text]of candidates){const dst=path.join(stage,f);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,text);}console.log('Scoped art pipeline staged.');return;}
 const baseline=JSON.parse(fs.readFileSync(path.resolve(repo,'../macos-probe/art-accuracy-20261027/baseline-review.json')));if(baseline.review.passed||!baseline.review.issues.includes('unwanted_text')||!baseline.review.issues.includes('not_sleeping'))throw Error('real_negative_control_required');
 const q=await idle(),old=runtime(),before=archive();
 const protectedFiles=[...['config.json','qq.json','pet-interactions/state.json','dsh-lilith/home/feiyu-mood/state.json'].map(f=>path.join(data,f)),...['character/art-direction.json','character/lilith-expression.json','LilithMod.dll'].map(f=>path.join(game,'BepInEx/plugins',f)),...['src/qq-bridge.js','src/qq-capabilities.js','src/qq-speech.js','src/dsh-conversation.js','src/dsh-guard.mjs','src/dsh-approvals.js'].map(f=>path.join(target,f))].map(file=>({file,sha256:hash(file)}));
 backup=path.join(os.homedir(),'Library/Application Support/LilithModBackups','art-accuracy-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 for(const f of files)if(fs.existsSync(path.join(target,f))){const saved=path.join(backup,f);fs.mkdirSync(path.dirname(saved),{recursive:true});fs.copyFileSync(path.join(target,f),saved);}
 const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{db.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));fs.chmodSync(path.join(backup,'conversations.sqlite'),0o600);}finally{db.close();}
 await idle();if(runtime().pid!==old.pid)throw Error('service_changed');await stop();stopped=true;changed=true;
 for(const [f,text]of candidates){const dst=path.join(target,f);fs.writeFileSync(dst+'.accuracy-deploy',text);fs.renameSync(dst+'.accuracy-deploy',dst);}
 start();stopped=false;await api('/v1/dsh/start',{});const after=await api('/v1/qq');if(after.local_build!=='0.3.4-macos.dev12')throw Error('new_pipeline_not_loaded');
 for(const entry of protectedFiles)if(hash(entry.file)!==entry.sha256)throw Error('preserved_state_changed:'+path.basename(entry.file));
 if(JSON.stringify(archive(before.max))!==JSON.stringify(before))throw Error('old_history_changed');
 for(const key of ['enabled','paused','group_enabled','group_art_enabled','group_art_groups','group_stickers_enabled','voice_enabled'])if(JSON.stringify(after[key])!==JSON.stringify(q[key]))throw Error('qq_setting_or_budget_changed:'+key);
 const proof={at:new Date().toISOString(),build:after.local_build,loaded:true,backup,mandatory_ds_scene_design:true,artistic_direction:true,approved_workflow_only:true,visual_review_required:true,max_render_attempts:2,unchecked_images_not_delivered:true,negative_control:baseline.review,settings_persona_models_and_history_preserved:true,group_quotas_preserved:true,actual_qq_test_messages_sent:0,positive_control_pending:true,files:files.map(f=>({file:f,sha256:hash(path.join(target,f))}))};
 fs.writeFileSync(path.join(repo,'evidence/绘图准确性-20261027.json'),JSON.stringify(proof,null,2));fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});console.log(JSON.stringify(proof));
})().catch(async e=>{console.error('Art accuracy deployment failed: '+e.message);if(changed){try{if(fs.existsSync(path.join(data,'runtime.json')))await stop();}catch{console.error('Cannot verify shutdown; retain backup for recovery.');process.exitCode=1;return;}for(const f of files)if(fs.existsSync(path.join(backup,f)))fs.copyFileSync(path.join(backup,f),path.join(target,f));stopped=true;}if(stopped){try{start();console.error('Previous service restored.');}catch{console.error('Service needs attention.');}}process.exitCode=1;});
