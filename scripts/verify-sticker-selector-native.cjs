'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');
const {DshConversation}=require('../companion/src/dsh-conversation'),{ConversationStore}=require('../companion/src/conversation-store'),{createQQCapabilities}=require('../companion/src/qq-capabilities'),{semanticAllowed,intentFor}=require('../companion/src/sticker-selection');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-sticker-native-')),home=path.join(root,'dsh-lilith/home'),profile=path.join(home,'profiles/lilith'),production=path.join(os.homedir(),'Library/Application Support/LilithAI');
const proof={at:new Date().toISOString(),synthetic:true,real_qq_test_messages:0,private_history_used:false,cases:[]};let dsh,server,store;
(async()=>{try{
 const installed=path.join(production,'dsh-lilith/home/profiles/lilith');fs.mkdirSync(path.join(profile,'node_modules'),{recursive:true});for(const f of ['package.json','cordis.patch.yml'])fs.copyFileSync(path.join(installed,f),path.join(profile,f));fs.writeFileSync(path.join(profile,'.lilith-native-seed.json'),'{"version":1}');for(const name of ['dsh-purge-community','dsh-feiyu-mood','dsh-fish-memory','dsh-speak-up'])fs.symlinkSync(fs.realpathSync(path.join(installed,'node_modules',name)),path.join(profile,'node_modules',name),'dir');
 server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"approved":false}');});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 dsh=new DshConversation({root,workspace:path.join(root,'workspace'),getConfig:()=>({integrations:{dsh:{executable:'/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'}}}),getPersona:()=>JSON.stringify(require('../character/lilith.json').canon),getEndpoint:()=> 'http://127.0.0.1:'+server.address().port});
 store=new ConversationStore(root);const config={enabled:true,bot_qq:'222222',owner_qq:'111111',session_id:'desktop-pet',stickers_enabled:true,private_stickers_enabled:true};
 const cap=createQQCapabilities({root,store,getConfig:()=>config,getCanon:()=>({identity:['莉莉丝'],traits:['温柔、傲娇、好奇']}),conversation:messages=>dsh.complete({key:'selection',conversation:'selection',channel:'aux',tools:false,ephemeral:true,system:messages[0].content,prompt:messages[1].content})});
 const source=new DatabaseSync(path.join(production,'conversations.sqlite'),{readOnly:true});for(const row of source.prepare("SELECT * FROM qq_stickers WHERE scope='library:public'").all())store.db.prepare('INSERT INTO qq_stickers VALUES (?,?,?,?,?,?)').run(row.id,row.scope,row.path,row.mime,row.description,row.created_at);for(const row of source.prepare('SELECT * FROM qq_meme_assets').all())store.db.prepare('INSERT INTO qq_meme_assets VALUES (?,?,?)').run(row.id,row.metadata,row.enabled);source.close();
 store.db.exec('CREATE TABLE qq_private_deliveries(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE,bot TEXT,owner TEXT,created_ms INTEGER,sticker INTEGER,state TEXT)');
 const cases=[{id:'sleep-short-input',current:'嗯嗯，抱抱',reply:'乖，闭上眼睛，安心睡吧。晚安。'},
 {id:'sleep-goodnight',current:'晚安，做个好梦',reply:'晚安，我陪你安静下来，今天就到这里，好好休息。'},
 {id:'sleep-after-nightmare',current:'刚被噩梦吓醒了，哄我睡',reply:'别怕，我在。慢慢放松下来，再安心睡吧。'},
 {id:'banter',current:'哈哈哈，又逗到你了',reply:'哼，就让你得意一下嘛。'},
 {id:'celebrate',current:'事情终于搞定，真开心',reply:'真棒，辛苦没有白费，值得一起庆祝。'}];
 for(const c of cases){const intent=intentFor(c),rows=cap.stickers('private:111111',c.current+' '+c.reply,{current:c.current,reply:c.reply}),chosen=await cap.decidePrivate({current:{text:c.current},reply:c.reply,recent:[],media:{enabled:true},stickers:rows});
  if(chosen){const row=rows.find(r=>r.id===chosen);assert.ok(row);const m=JSON.parse(store.db.prepare('SELECT metadata FROM qq_meme_assets WHERE id=?').get(chosen)?.metadata||'{}');assert.ok(semanticAllowed(row.description,(m.categories||[]).map(x=>x.key),intent));
   const request='fixture-'+c.id,id='qq:'+request;store.enqueue('desktop-pet',request,'111111','');store.db.prepare("UPDATE outbox SET state='sent',platform_id='synthetic-receipt' WHERE id=?").run(id);store.db.prepare('INSERT INTO qq_delivery_meta VALUES (?,?)').run(id,JSON.stringify({scope:'private:111111',sticker_id:chosen,sticker_only:true,sticker_parent:id}));store.db.prepare("INSERT INTO qq_private_deliveries(id,bot,owner,created_ms,sticker,state) VALUES (?,?,?,0,1,'sent')").run(id,config.bot_qq,config.owner_qq);
  }
  proof.cases.push({id:c.id,intent,candidate_count:rows.length,chosen:chosen||null});console.log(JSON.stringify(proof.cases.at(-1)));
 }
 assert.ok(proof.cases.slice(0,3).some(c=>c.chosen),'the semantic filter must retain usable calm images');proof.passed=true;
}finally{await dsh?.close();store?.close();if(server)await new Promise(r=>server.close(r));fs.writeFileSync(path.resolve(__dirname,'../evidence/sticker-selector-native-validation.json'),JSON.stringify(proof,null,2));fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:50});}})().catch(e=>{console.error(e.message);process.exitCode=1;});
