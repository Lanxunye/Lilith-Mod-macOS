'use strict';
// Disposable native profile, synthetic statements only. No actual QQ delivery
// or production archive writes. Authentication remains the native DSH reference.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {execFileSync}=require('node:child_process');
const {DshConversation}=require('../companion/src/dsh-conversation'),{safeConfig}=require('../companion/src/dsh-profile');
const {buildSystemPrompt}=require('../companion/src/server'),{conversationStyle}=require('../companion/src/lilith-style');
const {MemoryStore,readMemory,MEMORY_CONTRACT,MEMORY_OFF_CONTRACT}=require('../companion/src/dsh-memory'),{readMood}=require('../companion/src/dsh-mood');
const character=require('../character/lilith.json'),style=require('../character/lilith-style.json');
const version=require('../dsh-fish-memory-lilith/package.json').version;
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-memory-native-')),home=path.join(root,'dsh-lilith/home');
const production=path.join(os.homedir(),'Library/Application Support/LilithAI/dsh-lilith/home/profiles/lilith');
const profile=path.join(home,'profiles/lilith'),evidence=path.resolve(__dirname,'../evidence/dsh-memory-native-validation.json');
const record={at:new Date().toISOString(),synthetic:true,actual_qq_messages:0,production_history_written:false,root,outputs:[]};
let dsh,server;
(async()=>{try{
 fs.mkdirSync(path.join(profile,'node_modules'),{recursive:true});
 const manifest=JSON.parse(fs.readFileSync(path.join(production,'package.json')));
 manifest.dsh.profile.bundles=[...new Set([...manifest.dsh.profile.bundles,'dsh-fish-memory'])];
 fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify(manifest));
 const patch=fs.readFileSync(path.join(production,'cordis.patch.yml'),'utf8');if(!safeConfig(patch.split('\n').filter(x=>!x.trimStart().startsWith('#'))))throw Error('patch_requires_review');
 fs.writeFileSync(path.join(profile,'cordis.patch.yml'),patch);fs.writeFileSync(path.join(profile,'.lilith-native-seed.json'),'{"version":1}');
 for(const name of ['dsh-purge-community','dsh-feiyu-mood'])fs.symlinkSync(fs.realpathSync(path.join(production,'node_modules',name)),path.join(profile,'node_modules',name),'dir');
 execFileSync('/usr/bin/tar',['-xzf',path.resolve(__dirname,'../../purge-builds/dsh-fish-memory-'+version+'.tgz'),'-C',root]);
 fs.symlinkSync(path.join(root,'package'),path.join(profile,'node_modules/dsh-fish-memory'),'dir');
 server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"approved":false,"reason":"LILITH_TEST_TOOLS_DISABLED"}');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 function conversation(){return new DshConversation({root,workspace:path.join(root,'workspace'),
  getConfig:()=>({integrations:{dsh:{executable:'/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'}}}),
  getPersona:()=>JSON.stringify(character)+'\n'+conversationStyle(style,{baselineOnly:true}),getEndpoint:()=> 'http://127.0.0.1:'+server.address().port});}
 dsh=conversation();
 async function run(key,channel,message){
  let system=buildSystemPrompt(character,'你','in_character',[],[],150,null,false,'','zh-CN',{channel,message})+'\n本次隔离测试禁止工具。';
  if(['desktop','qq'].includes(channel))system+='\n'+(new MemoryStore(home).config().enabled?MEMORY_CONTRACT:MEMORY_OFF_CONTRACT);
  const raw=await dsh.complete({key,conversation:'memory-verification',channel,tools:false,system,prompt:JSON.stringify({current_user_message:message,current_memory_text:message,current_source_id:'synthetic:'+key+':user'})});
  const status=readMemory(home,dsh.runtime.child.pid),mood=readMood(home,dsh.runtime.child.pid);
  let reply;try{reply=JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g,''));}catch{reply={text:raw};}
  record.outputs.push({key,channel,input:message,reply,counts:status.counts,last_recall:status.last_recall});
  fs.writeFileSync(evidence,JSON.stringify(record,null,2));
  if(!status.loaded||!mood.loaded)throw Error('plugins_not_ready_together');
  if(status.counts.failures)throw Error('native_memory_failure:'+status.error);
  console.log(JSON.stringify({key,loaded:status.loaded,total:status.total,counts:status.counts}));return {status,reply};
 }
 let r=await run('desktop:first','desktop','请记住：我最喜欢的饮料是柠檬红茶，不喜欢甜咖啡。');
 if(!r.status.total||r.status.counts.stored<1)throw Error('model_did_not_store_proven_memory');
 r=await run('qq:fresh','qq','还记得我的饮料偏好吗？');
 if(!r.status.last_recall.picked?.length||!r.reply.text.includes('柠檬红茶'))throw Error('fresh_channel_recall_missing');
 const store=new MemoryStore(home),bytes=fs.readFileSync(store.file),observed=r.status.counts.observed;
 r=await run('qq_group:fresh','qq_group','你还记得我的饮料偏好吗？');
 if(r.status.counts.observed!==observed||!fs.readFileSync(store.file).equals(bytes))throw Error('group_memory_leak');
 store.patch({enabled:false});const disabled=fs.readFileSync(store.file);
 r=await run('desktop:disabled','desktop','我最喜欢的水果是石榴，请记住。');
 if(!fs.readFileSync(store.file).equals(disabled))throw Error('disabled_memory_written');
 store.patch({enabled:true});await dsh.close();dsh=conversation();
 r=await run('qq:after-restart','qq','我以前说最爱喝哪种饮料？');
 if(!r.status.last_recall.picked?.length||!r.reply.text.includes('柠檬红茶'))throw Error('restart_recall_missing');
 record.passed=true;record.version=version;record.extra_memory_model_calls=0;record.mood_and_memory_ready=true;
 record.cross_channel_recall=true;record.group_excluded=true;record.disabled_no_writes=true;record.restart_retained=true;
 fs.writeFileSync(evidence,JSON.stringify(record,null,2));console.log('Native memory acceptance passed.');
 }finally{await dsh?.close();if(server)await new Promise(r=>server.close(r));}
})().catch(e=>{record.error=e.message;fs.writeFileSync(evidence,JSON.stringify(record,null,2));console.error(e.message);console.error('Isolated diagnostics: '+root);process.exitCode=1;});
