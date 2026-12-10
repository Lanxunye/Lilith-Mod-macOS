'use strict';
// Synthetic data in a disposable native SDK profile; never send real QQ.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{randomUUID}=require('node:crypto');
const {DshConversation}=require('../companion/src/dsh-conversation'),{safeConfig}=require('../companion/src/dsh-profile');
const {buildSystemPrompt}=require('../companion/src/server'),{conversationStyle}=require('../companion/src/lilith-style');
const {MemoryStore,readMemory}=require('../companion/src/dsh-memory'),{readMood}=require('../companion/src/dsh-mood');
const character=require('../character/lilith.json'),style=require('../character/lilith-style.json');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-parts-native-')),home=path.join(root,'dsh-lilith/home');
const production=path.join(os.homedir(),'Library/Application Support/LilithAI/dsh-lilith/home/profiles/lilith'),profile=path.join(home,'profiles/lilith');
const evidence=path.resolve(__dirname,'../evidence/reply-parts-native-validation.json');
const record={at:new Date().toISOString(),synthetic:true,actual_qq_messages:0,production_history_written:false,root};let dsh,server;
(async()=>{try{
 fs.mkdirSync(path.join(profile,'node_modules'),{recursive:true});
 const manifest=JSON.parse(fs.readFileSync(path.join(production,'package.json')));
 const packages=[['dsh-feiyu-mood','dsh-feiyu-mood-lilith'],['dsh-fish-memory','dsh-fish-memory-lilith'],['dsh-speak-up','dsh-speak-up-lilith']];
 manifest.dsh.profile.bundles=[...new Set([...manifest.dsh.profile.bundles,...packages.map(x=>x[0])])];fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify(manifest));
 const patch=fs.readFileSync(path.join(production,'cordis.patch.yml'),'utf8');assert.ok(safeConfig(patch.split('\n').filter(x=>!x.trimStart().startsWith('#'))));
 fs.writeFileSync(path.join(profile,'cordis.patch.yml'),patch);fs.writeFileSync(path.join(profile,'.lilith-native-seed.json'),'{"version":1}');
 fs.symlinkSync(fs.realpathSync(path.join(production,'node_modules/dsh-purge-community')),path.join(profile,'node_modules/dsh-purge-community'),'dir');
 for(const [name,source]of packages){const version=require('../'+source+'/package.json').version,unpack=path.join(root,name);fs.mkdirSync(unpack);
  execFileSync('/usr/bin/tar',['-xzf',path.resolve(__dirname,'../../purge-builds/'+name+'-'+version+'.tgz'),'-C',unpack]);fs.symlinkSync(path.join(unpack,'package'),path.join(profile,'node_modules',name),'dir');}
 server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"approved":false,"reason":"LILITH_TEST_TOOLS_DISABLED"}');});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 dsh=new DshConversation({root,workspace:path.join(root,'workspace'),getConfig:()=>({integrations:{dsh:{executable:'/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'}}}),getPersona:()=>JSON.stringify(character)+'\n'+conversationStyle(style,{baselineOnly:true}),getEndpoint:()=> 'http://127.0.0.1:'+server.address().port});
 const system=buildSystemPrompt(character,'主人','in_character',[],[],100,null,false,'','zh-CN',{channel:'desktop',message:'柠檬红茶'})+'\n隔离测试，禁止工具，memory_updates 和 memory_events 始终为空数组。';
 await dsh.complete({key:'desktop:verification',conversation:'verification',channel:'desktop',tools:false,system,prompt:JSON.stringify({current_user_message:'你好，今天随便聊一聊吧。'})});
 const store=new MemoryStore(home),quote='我最喜欢柠檬红茶';
 store.capture({version:1,id:randomUUID(),session:'verification',channel:'desktop',text:quote,at:Date.now(),source_id:'synthetic:memory'}, {memory_updates:[{key:'drink',evidence:quote,tags:['柠檬红茶']}]});
 const before=fs.readFileSync(store.file),moodBefore=readMood(home,dsh.runtime.child.pid);
 const raw=await dsh.complete({key:'desktop:verification',conversation:'verification',channel:'desktop',tools:false,proactive:true,
  system:system+'\n这是莉莉丝自己想起主人，主动来搭话，没有主人新发消息。这次隔离验收严格返回两条 messages：第一条自然提到柠檬红茶，第二条轻轻补一句关心。text 必须是两条合并。不要提到测试或触发器。',prompt:JSON.stringify({proactive_query:'柠檬红茶'})});
 const memory=readMemory(home,dsh.runtime.child.pid),mood=readMood(home,dsh.runtime.child.pid),speak=JSON.parse(fs.readFileSync(path.join(home,'speak-up/lilith-status.json')));
 assert.ok(memory.loaded&&mood.loaded&&speak.loaded&&speak.pid===dsh.runtime.child.pid);assert.equal(speak.version,'0.2.3-lilith.1');
 assert.equal(memory.counts.failures,0);assert.equal(mood.counts.failures,0);assert.equal(mood.counts.judged-moodBefore.counts.judged,1,'one emotional judgement per generation, not per bubble');
 const value=JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g,''));assert.ok(value.messages?.length>=2,'native model must produce semantic message boundaries in this fixture');
 assert.deepEqual(fs.readFileSync(store.file),before,'native self trigger must not capture/reinforce owner facts');assert.ok(memory.last_recall.picked.length);
 assert.equal(dsh.approvals.list().length,0);assert.ok(dsh.runtime.openedSessions.has(dsh.sessions['desktop:verification'].id));
 Object.assign(record,{passed:true,mood_version:mood.version,memory_version:memory.version,speak_version:speak.version,all_plugins_ready:true,proactive_memory_readonly:true,recall_count:memory.last_recall.picked.length,own_expression_judged:true,parts:value.messages.length,emotional_judgements_for_burst:1,tools_requested:0,reply:raw});
 fs.writeFileSync(evidence,JSON.stringify(record,null,2));console.log(JSON.stringify({passed:true,all_plugins_ready:true,proactive_memory_readonly:true,own_expression_judged:true,actual_qq_messages:0}));
}finally{await dsh?.close();if(server)await new Promise(r=>server.close(r));}})().catch(e=>{record.error=e.message;fs.writeFileSync(evidence,JSON.stringify(record,null,2));console.error(e.message);console.error('Isolated diagnostics: '+root);process.exitCode=1;});
