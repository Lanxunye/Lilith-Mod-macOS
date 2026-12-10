#!/usr/bin/env node
'use strict';
// Update only Companion code, with an idle-service check and recoverable backup.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const target=path.join(game,'BepInEx/plugins/companion'),node=path.join(game,'LilithMod/runtime/node/bin/node'),service=path.join(game,'LilithMod/companion-service.cjs');
const files=['src/dsh-approvals.js','src/dsh-conversation.js','src/server.js','release-info.json'];
const hash=file=>fs.existsSync(file)?crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'):null;
function patchServer(installed,source){
 const start='  async function nativeReply(',end='  async function generateChat(';
 const section=text=>{const a=text.indexOf(start),b=text.indexOf(end,a);if(a<0||b<a||text.indexOf(start,a+1)!==-1)throw Error('native_reply_patch_anchor_invalid');return {a,b};};
 const a=section(installed),b=section(source);
 return installed.slice(0,a.a)+source.slice(b.a,b.b)+installed.slice(a.b);
}
let backup,old,stopped=false,changed=false;
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));if(r.lifecycle!=='standalone'||r.host!=='127.0.0.1')throw Error('standalone_loopback_required');return r;}
async function api(route,body){const r=runtime(),res=await fetch('http://127.0.0.1:'+r.port+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});if(!res.ok)throw Error('service_check_failed:'+route);return res.json();}
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
async function waitExit(pid){for(let n=0;n<150;n++){if(!alive(pid))return;await new Promise(r=>setTimeout(r,100));}throw Error('service_stop_timeout');}
function start(){execFileSync(node,[service,'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'pipe',timeout:15000});}
function archive(maxSeq){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{const max=maxSeq??db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n,h=crypto.createHash('sha256');let count=0;for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){h.update(JSON.stringify(row));count++;}return {max,count,sha256:h.digest('hex')};}finally{db.close();}}
async function idle(){const s=await api('/v1/dsh'),q=await api('/v1/qq');if(s.active||s.pending?.length||q.pending)throw Error('service_busy');const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{if(db.prepare("SELECT 1 FROM inbox WHERE state='processing' UNION ALL SELECT 1 FROM outbox WHERE state='sending' UNION ALL SELECT 1 FROM reply_batches WHERE state='pending' LIMIT 1").get())throw Error('delivery_busy');}finally{db.close();}return q;}
(async()=>{
 const qqBefore=await idle(),before=archive();old=runtime();
 const content=new Map(files.map(f=>[f,fs.readFileSync(path.join(repo,'companion',f))]));
 // Other source features may be in development. Ship only this handler patch.
 content.set('src/server.js',Buffer.from(patchServer(fs.readFileSync(path.join(target,'src/server.js'),'utf8'),content.get('src/server.js').toString())));
 const resolve=require('node:module').createRequire(path.join(target,'src/server.js'));
 for(const f of files.filter(f=>f.endsWith('.js')))for(const m of content.get(f).toString().matchAll(/require\(['"](\.[^'"]+)['"]\)/g))resolve.resolve(m[1]);
 const preserved=[...['config.json','qq.json','dsh-lilith/home/feiyu-mood/config.json','dsh-lilith/home/feiyu-mood/state.json','pet-interactions/state.json'].map(p=>path.join(data,p)),path.join(game,'BepInEx/plugins/LilithMod.dll'),path.join(game,'Lilith.app/Contents/MacOS/Lilith'),path.join(game,'BepInEx/plugins/character/lilith-expression.json'),...['package.json','cordis.patch.yml'].map(p=>path.join(os.homedir(),'.dsh/profiles/desktop',p))].map(file=>({file,sha256:hash(file)}));
 backup=path.join(os.homedir(),'Library/Application Support/LilithModBackups','approval-fix-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 for(const f of files){const dst=path.join(backup,f);fs.mkdirSync(path.dirname(dst),{recursive:true,mode:0o700});fs.copyFileSync(path.join(target,f),dst,fs.constants.COPYFILE_EXCL);}
 const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{db.prepare('VACUUM INTO ?').run(path.join(backup,'conversations.sqlite'));fs.chmodSync(path.join(backup,'conversations.sqlite'),0o600);}finally{db.close();}
 await idle();if(runtime().pid!==old.pid)throw Error('service_changed');
 execFileSync(node,[service,'stop'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'pipe',timeout:10000});stopped=true;await waitExit(old.pid);
 // No running process can load a mixture of old and new modules.
 changed=true;for(const f of files){const dst=path.join(target,f);fs.writeFileSync(dst+'.approval-deploy',content.get(f));fs.renameSync(dst+'.approval-deploy',dst);}
 start();stopped=false;await api('/v1/dsh/start',{});
 const status=await api('/v1/dsh'),qq=await api('/v1/qq');
 if(runtime().pid===old.pid||qq.local_build!=='0.3.4-macos.dev10.1'||!status.running||status.purge?.status!=='loaded_this_run')throw Error('updated_service_not_ready');
 for(const p of preserved)if(hash(p.file)!==p.sha256)throw Error('preserved_state_changed:'+path.basename(p.file));
 for(const key of ['enabled','paused','group_enabled','group_ids','collection_only','mirror_desktop','stickers_enabled','private_stickers_enabled','owner_stickers_enabled'])if(JSON.stringify(qq[key])!==JSON.stringify(qqBefore[key]))throw Error('qq_setting_changed:'+key);
 if(JSON.stringify(archive(before.max))!==JSON.stringify(before))throw Error('archive_changed');
 const instructions=fs.readFileSync(path.join(status.workspace,'AGENTS.md'),'utf8');if(!instructions.includes('LILITH_NOOP_TOOL_REJECTED')||!instructions.includes('闲聊'))throw Error('new_workspace_rules_missing');
 const proof={at:new Date().toISOString(),build:qq.local_build,loaded:true,backup,game_restart_required:false,conversation_archive_preserved:true,protected_settings_and_state_preserved:true,qq_settings_preserved:true,native_dsh_connected:true,purge_loaded:true,workspace_rules_updated:true,test_messages_sent:0,files:files.map(f=>({file:f,sha256:hash(path.join(target,f))}))};
 fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2),{mode:0o600});fs.writeFileSync(path.join(repo,'evidence/DSH审批提醒修复-20261026.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
})().catch(async e=>{
 console.error('Approval fix deployment failed: '+e.message);
 // Restore code only; never roll back conversations or user settings.
 if(changed){try{let r;if(fs.existsSync(path.join(data,'runtime.json')))r=runtime();if(r&&alive(r.pid)){execFileSync(node,[service,'stop'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'pipe',timeout:10000});await waitExit(r.pid);}}catch{console.error('Cannot verify service shutdown; backup retained for manual recovery.');process.exitCode=1;return;}
  for(const f of files)fs.copyFileSync(path.join(backup,f),path.join(target,f));stopped=true;
 }
 if(stopped){try{if(old&&alive(old.pid))throw Error('old_process_still_running');start();console.error('Previous service code restored and restarted.');}catch{console.error('Service restart requires attention.');}}
 process.exitCode=1;
});
