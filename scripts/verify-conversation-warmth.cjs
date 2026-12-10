'use strict';
// Small synthetic native check, with no production conversations or QQ sends.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {dialogueContext}=require('../companion/src/qq-mind');
const {DshConversation}=require('../companion/src/dsh-conversation'),{safeConfig}=require('../companion/src/dsh-profile');
const {buildSystemPrompt,normalizeResponse}=require('../companion/src/server'),{conversationStyle}=require('../companion/src/lilith-style');
const {readMood}=require('../companion/src/dsh-mood'),{readMemory}=require('../companion/src/dsh-memory');
const character=require('../character/lilith.json'),style=require('../character/lilith-style.json'),expression=require('../character/lilith-expression.json');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-warmth-native-')),home=path.join(root,'dsh-lilith/home'),profile=path.join(home,'profiles/lilith');
const production=path.join(os.homedir(),'Library/Application Support/LilithAI/dsh-lilith/home/profiles/lilith');
const evidence=path.resolve(__dirname,'../evidence/lilith-warmth-native-validation.json'),record={at:new Date().toISOString(),synthetic:true,real_qq_test_messages:0,production_history_written:false,root,cases:[]};let dsh,server;
(async()=>{try{
 const baseline=require('../companion/test/fixtures/lilith-core-20261025.json');for(const [f,hash]of Object.entries(baseline))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.resolve(__dirname,'..',f))).digest('hex'),hash);
 fs.mkdirSync(path.join(profile,'node_modules'),{recursive:true});const manifest=JSON.parse(fs.readFileSync(path.join(production,'package.json')));fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify(manifest));
 const patch=fs.readFileSync(path.join(production,'cordis.patch.yml'),'utf8');assert.ok(safeConfig(patch.split('\n').filter(l=>!l.trimStart().startsWith('#'))));fs.writeFileSync(path.join(profile,'cordis.patch.yml'),patch);fs.writeFileSync(path.join(profile,'.lilith-native-seed.json'),'{"version":1}');
 for(const name of ['dsh-purge-community','dsh-feiyu-mood','dsh-fish-memory','dsh-speak-up'])fs.symlinkSync(name==='dsh-feiyu-mood'?path.resolve(__dirname,'../dsh-feiyu-mood-lilith'):fs.realpathSync(path.join(production,'node_modules',name)),path.join(profile,'node_modules',name),'dir');
 server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"approved":false}');});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 dsh=new DshConversation({root,workspace:path.join(root,'workspace'),getConfig:()=>({integrations:{dsh:{executable:'/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'}}}),getPersona:()=>JSON.stringify(character)+'\n'+conversationStyle(style,{baselineOnly:true}),getEndpoint:()=> 'http://127.0.0.1:'+server.address().port});
 const cases=[{id:'private-jealous',channel:'qq',text:'今天有人夸我可爱，你会有一点吃醋吗？'},{id:'private-greeting',channel:'desktop',text:'我回来了。'},{id:'group-banter',channel:'qq_group',text:'你刚才明明挺开心，还嘴硬。'},{id:'group-help',channel:'qq_group',text:'有人说数组长度是3时可以用下标3，为什么不对？请把合法下标和理由讲清楚。'},{id:'private-tired',channel:'qq',text:'今天忙了一整天，有点累，想安静待一会儿。'}];
 for(const c of cases){
  const system=buildSystemPrompt(character,c.channel==='qq_group'?'群友':'你','in_character',[],[],c.channel==='qq_group'?240:400,null,false,(c.channel==='qq'?dialogueContext({state:{mood:{kind:'calm'},relation:{tier:'familiar'},energy:1}},'qq'):c.channel==='qq_group'?JSON.stringify(require('../character/qq-group-style.json').rules):''),'zh-CN',{channel:c.channel,message:c.text});
  assert.ok(system.includes('LILITH EXPRESSION '+expression.version));
  const raw=await dsh.complete({key:c.id,conversation:c.id,channel:'aux',ephemeral:true,tools:false,system,prompt:JSON.stringify({recent_visible_conversation:[],current_user_message:c.text,...(c.channel==='qq_group'?{speaker:{qq:'333333',name:'群友',is_bound_owner:false}}:{})})});
  const value=JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g,'')),reply=normalizeResponse(value,'',c.channel==='qq_group'?240:400);
  assert.ok(reply.text.trim());assert.ok(Array.isArray(value.messages)&&value.messages.length>=1);assert.doesNotMatch(reply.text,/Deepseek|鲸鱼娘|碳基生物思维|作为AI/i);
  if(c.channel==='qq_group')assert.doesNotMatch(reply.text,/主人|伴侣|亲爱的|想你了|爱你/);
  record.cases.push({...c,reply:reply.text,parts:reply.messages?.length||1});fs.writeFileSync(evidence,JSON.stringify(record,null,2));console.log(JSON.stringify({id:c.id,reply:reply.text,parts:reply.messages?.length||1}));
 }
 const mood=readMood(home,dsh.runtime.child.pid),memory=readMemory(home,dsh.runtime.child.pid);assert.ok(mood.loaded&&memory.loaded);assert.equal(mood.counts.observed,0);assert.equal(memory.counts.observed,0);
 Object.assign(record,{passed:true,expression_version:expression.version,base_style_version:style.version,accepted_core_unchanged:true,all_plugins_ready:true,mood_version:mood.version});fs.writeFileSync(evidence,JSON.stringify(record,null,2));
}finally{await dsh?.close();if(server)await new Promise(r=>server.close(r));}})().catch(e=>{record.error=e.message;fs.writeFileSync(evidence,JSON.stringify(record,null,2));console.error(e.message);process.exitCode=1;});
