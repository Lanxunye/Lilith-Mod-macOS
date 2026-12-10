'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');
const {ConversationStore}=require('../companion/src/conversation-store'),{createQQCapabilities}=require('../companion/src/qq-capabilities'),{intentFor}=require('../companion/src/sticker-selection');
const data=path.join(os.homedir(),'Library/Application Support/LilithAI'),q=JSON.parse(fs.readFileSync(path.join(data,'qq.json'))),root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-sticker-replay-'));
const source=new DatabaseSync(path.join(data,'conversations.sqlite'),{readOnly:true});source.prepare('VACUUM INTO ?').run(path.join(root,'conversations.sqlite'));source.close();
const store=new ConversationStore(root),oldFactory=require(path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith/BepInEx/plugins/companion/src/qq-capabilities')).createQQCapabilities;
const old=oldFactory({root,store,getConfig:()=>q}),next=createQQCapabilities({root,store,getConfig:()=>q,conversation:async()=>'{"sticker_id":null}'}),scope='private:'+q.owner_qq;
(async()=>{try{
 const rows=store.db.prepare("SELECT o.session,o.request_id,o.id,m.body FROM outbox o JOIN qq_delivery_meta m ON m.id=o.id WHERE o.state='sent' AND json_extract(m.body,'$.sticker_only')=1 ORDER BY o.rowid DESC LIMIT 40").all(),cases=[];
 const wrong='7092fd732f3692ba0b9b65078be642636815c550a9fed008ffcb76b2d6fe998c';let wrongExcluded=false;
 for(const row of rows){const meta=JSON.parse(row.body),request=(meta.burst_root||meta.delivery_root||meta.sticker_parent||row.id).replace(/^qq:/,'');
  const owner=store.db.prepare("SELECT seq,content FROM messages WHERE session=? AND request_id=? AND role='user'").get(row.session,request);if(!owner)continue;
  const recent=store.db.prepare('SELECT role,content AS text FROM messages WHERE session=? AND seq<=? ORDER BY seq DESC LIMIT 10').all(row.session,owner.seq).reverse();
  const batch=store.db.prepare('SELECT parts FROM reply_batches WHERE session=? AND request_id=?').get(row.session,request),reply=batch?JSON.parse(batch.parts).map(p=>p.text).join('\n'):store.db.prepare("SELECT content FROM messages WHERE session=? AND request_id=? AND role='assistant'").get(row.session,request)?.content||'';
  const intent=intentFor({current:owner.content,reply,recent});if(intent!=='bedtime')continue;
  const choices=next.stickers(scope,owner.content+' '+reply,{current:owner.content,reply,recent});
  if(meta.sticker_id===wrong){wrongExcluded=!choices.some(s=>s.id===wrong);assert.ok(wrongExcluded);}
  cases.push({index:cases.length+1,intent,candidates:choices.length,original_choice_still_eligible:choices.some(s=>s.id===meta.sticker_id)});
 }
 const previous=new Set(),current=new Set();for(let n=0;n<8;n++){
  old.stickers(scope,'').forEach(s=>previous.add(s.id));const choices=next.stickers(scope,'');choices.forEach(s=>current.add(s.id));await next.decidePrivate({current:{text:'聊聊吧'},reply:'嗯，想聊点什么？',stickers:choices});
 }
 assert.ok(current.size>previous.size*3);assert.ok(wrongExcluded,'actual bedtime surprise mismatch is reproduced and excluded');
 const proof={at:new Date().toISOString(),passed:true,read_only_production:true,real_qq_test_messages:0,library_imported:store.db.prepare('SELECT COUNT(*) n FROM qq_meme_assets WHERE enabled=1').get().n,bedtime_replay_cases:cases.length,wrong_surprise_excluded:wrongExcluded,unchanged_hint_rounds:8,old_candidate_union:previous.size,new_candidate_union:current.size,cases};
 fs.writeFileSync(path.resolve(__dirname,'../evidence/sticker-selection-replay.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify({...proof,cases:undefined}));
}finally{store.close();fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e.message);process.exitCode=1;});
