'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {ConversationStore}=require('../src/conversation-store'),{createQQPrivateArt,privateMention}=require('../src/qq-private-art');
const {classifyPrivateArtIntent}=require('../src/private-art-intent');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-art-intent-'));let store,service,clock=Date.UTC(2026,10,1,12),serial=0,submitted=[],classification=[],result='draw',during,ack=0;
let cfg={enabled:true,paused:false,collection_only:false,private_art_enabled:true,owner_qq:'111111',bot_qq:'222222',session_id:'desktop-pet'};
function input(text,extra={}){const mention=privateMention([],text,cfg.bot_qq);return {request_id:'fixture-'+ ++serial,message:text,text,force:mention.force,drawing_text:mention.text,owner:'111111',bot:'222222',session:'desktop-pet',has_image:false,unsupported:false,...extra};}
async function processInput(b){store.db.prepare("INSERT INTO inbox VALUES (?,?,'processing',?)").run(b.request_id,JSON.stringify(b),new Date(clock).toISOString());const accepted=await service.accept(b);store.db.prepare("UPDATE inbox SET state='done' WHERE id=?").run(b.request_id);clock+=1000;return accepted;}
function latestState(state){store.db.prepare('UPDATE qq_private_art_jobs SET state=? WHERE request_id=?').run(state,submitted.at(-1).request);}
(async()=>{try{
 store=new ConversationStore(root);
 service=createQQPrivateArt({store,getConfig:()=>cfg,now:()=>new Date(clock),respond:async()=>{ack++;},classifyIntent:async p=>{classification.push(p);during?.();if(result==='error')throw Error('fixture failure');return {action:result};},artwork:{submit(action,context){assert.equal(context.authorizePrivate(),true);const id='job-'+(submitted.length+1);const row=store.db.prepare('SELECT request_id FROM qq_private_art_jobs WHERE state=? ORDER BY rowid DESC LIMIT 1').get('reserving');submitted.push({action,request:row.request_id});return {id,status:'rendering'};}}});
 assert.equal(privateMention([],'@LilithOther 画一张','222222').force,false);assert.equal(privateMention([],'@2222229画一张','222222').force,false);
 const exact=input('@莉莉丝想看你画你刚洗完澡头发湿湿，穿上睡衣吹干头发的样子');assert.equal(exact.force,true);assert.equal(await processInput(exact),true);assert.equal(submitted.length,1);assert.doesNotMatch(submitted[0].action.scene,/^@/);
 assert.equal(await processInput(input('再试一试？我现在修好啦')),true);assert.equal(submitted.length,1,'active picture is never resubmitted');
 latestState('failed');const retry=input('再试一试？我现在修好啦');assert.equal(await processInput(retry),true);assert.equal(submitted.length,2);assert.equal(submitted[1].action.scene,submitted[0].action.scene);const beforeAck=ack;await service.accept(retry);assert.equal(ack,beforeAck,'same retry id is idempotent');
 latestState('sent');await processInput(input('再试一试'));assert.equal(submitted.length,2,'confirmed delivery is not resent');latestState('unknown');await processInput(input('再试一试'));assert.equal(submitted.length,2,'uncertain delivery is not resent');
 assert.equal(await processInput(input('画一张花园里的莉莉丝',{owner:'333333'})),false);assert.equal(await processInput(input('画一张花园里的莉莉丝',{group:'444444'})),false);
 assert.equal(await processInput(input('想看你在温室里喝茶的模样')),true);assert.equal(submitted.length,3);assert.equal(classification.length,1,'only ambiguous picture intent calls model');
 result='none';assert.equal(await processInput(input('你能画画吗')),false);assert.equal(await processInput(input('我想聊聊忘记保存的画稿')),false);assert.equal(submitted.length,3);
 latestState('failed');result='retry';assert.equal(await processInput(input('再来一次，工具修好了')),true);assert.equal(submitted.length,4,'semantic retry inherits recent owner request');
 result='draw';during=()=>{cfg={...cfg,private_art_enabled:false};};assert.equal(await processInput(input('想看你在窗边的模样')),false);assert.equal(submitted.length,4,'off during decision prevents submission');during=null;cfg={...cfg,private_art_enabled:true};
 result='error';assert.equal(await processInput(input('想看你在窗边的模样')),true);assert.equal(submitted.length,4);result='none';clock+=3600001;assert.equal(await processInput(input('再试一试')),false,'expired drawing context is not inherited');
 let observed;const client={complete:async o=>{observed=o;return '{"action":"draw"}';}};assert.deepEqual(await classifyPrivateArtIntent(client,{text:'想看你在花园里的模样'}),{action:'draw'});assert.equal(observed.maxTokens,512);assert.equal(observed.tools,false);assert.equal(observed.key,'private-art-intent');client.complete=async()=>'{"action":"execute"}';await assert.rejects(classifyPrivateArtIntent(client,{}),/dsh_art_intent_invalid/);
 assert.equal(service.status().private_art_trigger,'semantic_request');
 console.log('qq-private-art-intent: no-at/no-space requests, semantic decision, owner-only retry context, dedup, active/sent/unknown protection, expiry and in-flight disable passed');
}finally{service?.close();store?.close();fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
