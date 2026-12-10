'use strict';
// Real local synthesis, isolated journal and fake OneBot: never sends QQ messages.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const source=process.env.LILITH_VERIFY_INSTALLED_ROOT||path.resolve(__dirname,'../companion/src');
const {ConversationStore}=require(path.join(source,'conversation-store')),{createQQBridge}=require(path.join(source,'qq-bridge'));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-real-voice-test-')),store=new ConversationStore(root);let bridge;
(async()=>{try{
 const sent=[];let bytes=0,clock=Date.now();
 bridge=createQQBridge({root,store,autoTick:false,now:()=>new Date(clock),getPlayerName:()=>'',chat:async()=>{throw Error('no model expected');},
  request:async(url,options)=>{const action=new URL(url).pathname.slice(1);if(action==='get_login_info')return Response.json({status:'ok',retcode:0,data:{user_id:222222}});
   if(action==='can_send_record')return Response.json({status:'ok',retcode:0,data:{yes:true}});
   assert.ok(['send_private_msg','send_group_msg'].includes(action));sent.push({action,...JSON.parse(options.body)});return Response.json({status:'ok',retcode:0,data:{message_id:sent.length}});},
  capabilitiesOptions:{voiceSynthesizer:async(text,context)=>{const r=await fetch('http://127.0.0.1:8875/local/lilith/speech',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,...context.speech}),signal:AbortSignal.timeout(60000)});assert.equal(r.status,200);assert.equal(r.headers.get('x-lilith-speech-style'),'soft');const audio=Buffer.from(await r.arrayBuffer());bytes=audio.length;return {bytes:audio,type:'audio/wav'};}}});
 bridge.configure({enabled:true,paused:false,voice_enabled:true,group_voice_enabled:true,group_enabled:true,group_ids:['444444'],voice_mode:'gentle',bot_qq:'222222',owner_qq:'111111',event_secret:'fixture',api_token:'fixture',api_url:'http://127.0.0.1:3000'});
 for(const group of [false,true]){
  const request='real-synthesis-'+(group?'group':'private'),session=group?'qq-group:222222:444444':'fixture';
  store.enqueue(session,request,group?'group:444444':'111111','晚安，安心睡吧。我会在这里陪着你。');
  store.db.prepare('INSERT INTO qq_delivery_meta VALUES (?,?)').run('qq:'+request,JSON.stringify({scope:group?'group:444444':'private:111111',member:group?'333333':'111111',reply_id:group?'88':null,created_ms:clock,observed_watermark:0}));
  store.db.prepare('INSERT INTO reply_parts VALUES (?,?)').run(session+':'+request+':assistant',JSON.stringify({speech:{style:'soft',ending:'falling'}}));
  clock+=61000;await bridge.tick();assert.deepEqual(sent.at(-1).message.map(s=>s.type),['record']);assert.equal(sent.at(-1).action,group?'send_group_msg':'send_private_msg');assert.equal(store.db.prepare('SELECT state FROM outbox WHERE id=?').get('qq:'+request).state,'sent');
 }
 assert.equal(sent.length,2);assert.equal(bridge.status().group_daily_used,1);
 const report={at:new Date().toISOString(),passed:true,installed_source:!!process.env.LILITH_VERIFY_INSTALLED_ROOT,real_local_synthesis:true,channels:['private','group'],protocol:'fake OneBot',real_qq_messages_sent:0,delivery_segments:['record'],synthesized_bytes:bytes,style:'soft',ending:'falling',production_history_written:false};
 fs.writeFileSync(path.resolve(__dirname,'../evidence/qq-voice-only-local-integration.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await bridge?.close();store.close();fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e.message);process.exitCode=1;});
