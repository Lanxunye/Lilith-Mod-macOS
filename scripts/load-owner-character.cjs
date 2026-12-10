'use strict';
// Install private owner-card support without rewriting chat or memory stores.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith');
const target=path.join(game,'BepInEx/plugins/companion'),node=path.join(game,'LilithMod/runtime/node/bin/node');
const cardFile=path.join(data,'owner-character.json'),files=['src/owner-character.js','src/server.js'];
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const hash=f=>fs.existsSync(f)?digest(fs.readFileSync(f)):null;
let backup,changed=[],restartNeeded=false;
function runtime(){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));
  if(r.lifecycle!=='standalone'||r.host!=='127.0.0.1')throw Error('standalone_loopback_required');return r;}
async function api(route,method='GET') {const r=runtime();
  const res=await fetch(`http://127.0.0.1:${r.port}${route}`,{method,headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{}),signal:AbortSignal.timeout(45000)});
  if(!res.ok)throw Error('service_check_failed:'+route+':'+res.status);return res.json();}
async function idle(){const s=await api('/v1/dsh');if(s.active||s.pending?.length)throw Error('dsh_busy');
  const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{
    if(db.prepare("SELECT 1 FROM inbox WHERE state='processing' UNION ALL SELECT 1 FROM outbox WHERE state='sending' UNION ALL SELECT 1 FROM reply_batches WHERE state='pending' LIMIT 1").get())throw Error('delivery_busy');
  }finally{db.close();}}
function archive(maxSeq){const db=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});try{
  const max=maxSeq??db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM messages').get().n,h=crypto.createHash('sha256');let count=0;
  for(const row of db.prepare('SELECT * FROM messages WHERE seq<=? ORDER BY seq').iterate(max)){h.update(JSON.stringify(row));count++;}
  return {max,count,sha256:h.digest('hex')};
}finally{db.close();}}
function atomic(file,bytes){fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});fs.writeFileSync(file+'.owner-card-tmp',bytes,{mode:0o600});fs.renameSync(file+'.owner-card-tmp',file);}
function start(){execFileSync(node,[path.join(game,'LilithMod/companion-service.cjs'),'start'],{env:{...process.env,LILITH_AI_DATA_DIR:data},stdio:'pipe',timeout:20000});}
async function stop(){const r=runtime();process.kill(r.pid,'SIGTERM');restartNeeded=true;
  for(let i=0;i<500;i++){try{process.kill(r.pid,0);}catch(e){if(e.code==='ESRCH')return;throw e;}await new Promise(r=>setTimeout(r,20));}
  throw Error('service_stop_timeout');}
(async()=>{
  const source=path.resolve(process.argv[2]||'');if(!process.argv[2])throw Error('card_file_argument_required');
  const text=fs.readFileSync(source,'utf8');if(!text.trim()||[...text].length>6000)throw Error('invalid_card_text');
  const state=await api('/v1/game-state'),player=state.player_name;if(typeof player!=='string'||!player.trim())throw Error('player_name_required');
  if(!text.includes(player))throw Error('card_player_name_not_found');
  const card={schema_version:1,player_name:player,text};const cardBytes=JSON.stringify(card,null,2)+'\n';
  if(Buffer.byteLength(cardBytes)>24000)throw Error('card_too_large');
  await idle();
  const processCommand=execFileSync('ps',['-p',String(runtime().pid),'-o','command='],{encoding:'utf8'});
  if(!processCommand.includes(path.join(target,'src/server.js')))throw Error('unexpected_service_process');
  const beforeArchive=archive(),protectedFiles=['config.json','qq.json','dsh-lilith/home/fish-memory/lilith-owner.json','dsh-lilith/home/fish-memory/lilith-config.json'];
  const protectedHashes=Object.fromEntries(protectedFiles.map(f=>[f,hash(path.join(data,f))]));
  backup=path.join(data,'deploy-backups','owner-character-'+new Date().toISOString().replace(/[:.]/g,'-'));
  fs.mkdirSync(backup,{recursive:true,mode:0o700});
  if(fs.existsSync(cardFile))fs.copyFileSync(cardFile,path.join(backup,'owner-character.json'));
  for(const f of files){const src=path.join(repo,'companion',f),dst=path.join(target,f);if(hash(src)===hash(dst))continue;
    const saved=path.join(backup,'companion',f);if(fs.existsSync(dst)){fs.mkdirSync(path.dirname(saved),{recursive:true,mode:0o700});fs.copyFileSync(dst,saved);}
    changed.push({file:f,had_previous:fs.existsSync(dst)});
  }
  if(changed.length){
    await idle();await stop();
    for(const f of changed)atomic(path.join(target,f.file),fs.readFileSync(path.join(repo,'companion',f.file)));
  }
  atomic(cardFile,cardBytes);
  if(restartNeeded){start();restartNeeded=false;}
  await api('/v1/dsh/start','POST');
  const status=await api('/v1/context/owner-character');
  if(!status.loaded||status.player_name!==player||status.sha256!==digest(text))throw Error('owner_card_not_loaded');
  const memory=await api('/v1/dsh/memory');if(!memory.loaded)throw Error('memory_not_loaded');
  for(const [f,h]of Object.entries(protectedHashes))if(hash(path.join(data,f))!==h)throw Error('protected_data_changed:'+f);
  if(JSON.stringify(archive(beforeArchive.max))!==JSON.stringify(beforeArchive))throw Error('existing_archive_changed');
  const proof={loaded:true,...status,backup,card_file:cardFile,existing_archive_preserved:true,existing_memory_preserved:true,game_restart_required:false,real_test_messages:0};
  fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify(proof));
})().catch(async e=>{
  console.error('角色卡载入失败：'+e.message);
  // Restore the previous code/card if the deployment did not verify.
  if(backup){try{
    if(changed.length&&!restartNeeded)await stop();
    for(const f of changed)if(f.had_previous)atomic(path.join(target,f.file),fs.readFileSync(path.join(backup,'companion',f.file)));
    const previous=path.join(backup,'owner-character.json');
    if(fs.existsSync(previous))atomic(cardFile,fs.readFileSync(previous));
    else if(fs.existsSync(cardFile))fs.renameSync(cardFile,path.join(backup,'failed-owner-character.json'));
    if(restartNeeded){start();restartNeeded=false;}
    console.error('已恢复先前运行文件；备份：'+backup);
  }catch(restore){console.error('恢复需要处理：'+restore.message+'；备份：'+backup);}}
  process.exitCode=1;
});
