'use strict';
// Replay only bound get_msg/get_image reads and the configured vision endpoint.
// Never generate a chat turn or send a QQ message.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),https=require('node:https'),{DatabaseSync}=require('node:sqlite');
const repo=path.resolve(__dirname,'..'),root=path.join(os.homedir(),'Library/Application Support/LilithAI'),dir=path.join(repo,'evidence/qq-image-flow-20261028');
const source=process.env.LILITH_VERIFY_INSTALLED_ROOT||path.join(repo,'companion/src');
const {ConversationStore}=require(path.join(source,'conversation-store')),{createQQCapabilities}=require(path.join(source,'qq-capabilities')),{createProviderRequester}=require(path.join(source,'provider-request')),{publicGet}=require(path.join(source,'qq-public-web'));
const cfg=JSON.parse(fs.readFileSync(path.join(root,'qq.json'))),provider=JSON.parse(fs.readFileSync(path.join(root,'config.json'))),privateReference=JSON.parse(fs.readFileSync(path.join(dir,'failed-image-private.json')));
const db=new DatabaseSync(path.join(root,'conversations.sqlite'),{readOnly:true});const b=JSON.parse(db.prepare('SELECT body FROM inbox WHERE rowid=?').get(privateReference.inbox_row).body);db.close();
const original=privateReference.image.file,hash=()=>crypto.createHash('sha256').update(fs.readFileSync(original)).digest('hex'),before=hash(),temporary=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-real-image-')),store=new ConversationStore(temporary);
const proof={at:new Date().toISOString(),installed_source:!!process.env.LILITH_VERIFY_INSTALLED_ROOT,source_bytes:fs.statSync(original).size,read_only_protocol_actions:[],real_qq_messages_sent:0,production_history_written:false};
async function api(action,body){
 if(!['get_msg','get_image'].includes(action))throw Error('read_only_action_required');
 if(!['127.0.0.1','localhost','[::1]'].includes(new URL(cfg.api_url).hostname))throw Error('unexpected_protocol_host');
 proof.read_only_protocol_actions.push(action);
 const r=await fetch(cfg.api_url.replace(/\/$/,'')+'/'+action,{method:'POST',headers:{Authorization:'Bearer '+cfg.api_token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});const j=await r.json();if(!r.ok||j.retcode!==0)throw Error('protocol_read_failed');return j.data;
}
const request=createProviderRequester(20000,provider.network);
const cap=createQQCapabilities({root:temporary,store,getConfig:()=>({...cfg,stickers_enabled:false}),getProvider:()=>provider,
 fetchPublic:async(url,options)=>{const start=performance.now();proof.download_timeout=options.timeout;proof.download_events=[];proof.download_received=0;proof.url_matches_initial=url===(privateReference.image.url||privateReference.segment.data.url);try{const r=await publicGet(url,{...options,send:(u,opts,callback)=>{const req=https.get(u,opts,res=>{proof.download_events.push({status:res.statusCode,length:res.headers['content-length']});res.on('data',c=>proof.download_received+=c.length);res.on('error',e=>proof.download_events.push({stream_error:e.code||e.name}));callback(res);});req.on('error',e=>proof.download_events.push({request_error:e.code||e.name}));return req;}});proof.download_bytes=r.bytes.length;return r;}finally{proof.download_ms=performance.now()-start;}},
 requestJson:async(url,payload,headers)=>{const image=payload.messages[1].content.find(p=>p.type==='image_url').image_url.url;proof.model_payload_bytes=Buffer.from(image.split(',')[1],'base64').length;proof.model_payload_type=image.slice(5,image.indexOf(';'));return request(url,payload,headers);}
});
(async()=>{try{
 const result=await cap.describeMessage(b.message_id,'private:'+cfg.owner_qq,null,cfg.owner_qq,api);proof.status=result.status;proof.recognized_images=result.items.length;proof.description_characters=result.items[0]?.description.length||0;proof.original_preserved=hash()===before;
 proof.passed=result.status==='recognized'&&result.items.length>0&&proof.model_payload_bytes<=6*1024*1024&&proof.original_preserved;
 fs.writeFileSync(path.join(dir,proof.installed_source?'installed-real-read.json':'real-read.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));if(!proof.passed)process.exitCode=1;
}finally{store.close();fs.rmSync(temporary,{recursive:true,force:true});}})().catch(e=>{console.error(e.code||e.name);process.exitCode=1;});
