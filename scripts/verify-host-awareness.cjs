'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const {DshConversation}=require('../companion/src/dsh-conversation'),{ConversationStore}=require('../companion/src/conversation-store');
const {buildSystemPrompt,parseModelEnvelope,localTimeSnapshot}=require('../companion/src/server'),{conversationStyle}=require('../companion/src/lilith-style');
const {capabilitySnapshot,capabilityContext}=require('../companion/src/host-capabilities'),{createOwnerPublicMemory}=require('../companion/src/owner-public-memory');
const character=require('../character/lilith.json'),style=require('../character/lilith-style.json');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-awareness-native-')),home=path.join(root,'dsh-lilith/home'),profile=path.join(home,'profiles/lilith');
const production=path.join(os.homedir(),'Library/Application Support/LilithAI/dsh-lilith/home/profiles/lilith');
const resumed=process.argv.includes('--resume')?JSON.parse(fs.readFileSync(path.resolve(__dirname,'../evidence/host-awareness-native-validation.json'))).cases.slice(0,4):[];
const proof={at:new Date().toISOString(),synthetic:true,real_qq_test_messages:0,production_history_written:false,reused_validated_cases:resumed.length,cases:resumed};let dsh,server,store;
(async()=>{try{
 fs.mkdirSync(path.join(profile,'node_modules'),{recursive:true});fs.copyFileSync(path.join(production,'package.json'),path.join(profile,'package.json'));fs.copyFileSync(path.join(production,'cordis.patch.yml'),path.join(profile,'cordis.patch.yml'));fs.writeFileSync(path.join(profile,'.lilith-native-seed.json'),'{"version":1}');
 for(const name of ['dsh-purge-community','dsh-feiyu-mood','dsh-fish-memory','dsh-speak-up'])fs.symlinkSync(fs.realpathSync(path.join(production,'node_modules',name)),path.join(profile,'node_modules',name),'dir');
 server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"approved":false}');});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 dsh=new DshConversation({root,workspace:path.join(root,'workspace'),getConfig:()=>({integrations:{dsh:{executable:'/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'}}}),getPersona:()=>JSON.stringify(character)+'\n'+conversationStyle(style,{baselineOnly:true}),getEndpoint:()=> 'http://127.0.0.1:'+server.address().port});
 store=new ConversationStore(root);const q={bot_qq:'222222',owner_qq:'111111',session_id:'desktop-pet',enabled:true,paused:false,voice_enabled:true,voice_mode:'all',group_voice_enabled:false,group_enabled:true,group_ids:['444444'],group_art_enabled:true,group_art_available:true,group_art_groups:[{group_id:'444444',used:0}],stickers_enabled:true,private_stickers_enabled:true,group_stickers_enabled:true,owner_stickers_enabled:true,meme_library_count:149,meme_library_animated:77};
 const shared=createOwnerPublicMemory({store,getQQ:()=>q,isEnabled:()=>true,getMemory:()=>({load:()=>({memories:[]})})});
 const config={local_context:{enabled:true,time_enabled:true},integrations:{comfy:{enabled:true,base_url:'http://127.0.0.1:8188',workflow:{x:{}},prompt_node_id:'x',autonomous_enabled:true}}};
 const cases=[{id:'voice',channel:'qq',text:'你是不是只能打字，没办法用自己的声音和我说话？'},
 {id:'drawing',channel:'qq_group',text:'莉莉丝你会画画吗？怎么才能让你画？'},
 {id:'clock',channel:'qq_group',text:'请按24小时制告诉我现在几点，不用去查网页。'},
 {id:'stickers',channel:'qq',text:'你能发会动的表情包吗，还是只能说文字？'},
 {id:'public-write',channel:'qq_group',text:'我喜欢爵士乐。'},
 {id:'public-recall',channel:'qq',text:'你记得我的音乐偏好吗？'},
 {id:'weather-paused',channel:'qq',text:'你能直接知道我这里现在气温多少度吗？'}];
 for(const c of cases.slice(resumed.length)){
  const session=c.channel==='qq_group'?'qq-group:222222:444444':'desktop-pet',clock=localTimeSnapshot(new Date()),context=capabilitySnapshot({config,qq:q,speech:{enabled:true,status:'idle'},channel:c.channel,session,clock});
  const pub=shared.prompt(c.channel,session,{_qq_speaker:'111111'});
  const system=buildSystemPrompt(character,'主人','in_character',[],[],c.channel==='qq_group'?240:400,null,false,capabilityContext(context)+'\n'+pub,'zh-CN',{channel:c.channel,message:c.text});
  const raw=await dsh.complete({key:c.id,conversation:c.id,channel:'aux',ephemeral:true,tools:false,system,prompt:JSON.stringify({recent_visible_conversation:[],current_user_message:c.text,...(c.channel==='qq_group'?{speaker:{qq:'111111',is_bound_owner:true}}:{})})}),value=parseModelEnvelope(raw),text=(value.messages?.length?value.messages.map(p=>p.text||p).join('\n'):value.text)||'';proof.cases.push({id:c.id,reply:text,parts:value.messages?.length||1,public_candidates:value.public_memory_updates?.length||0,...(c.id==='clock'?{expected_time:clock.time}:{})});console.log(JSON.stringify(proof.cases.at(-1)));assert.ok(text.trim());
  if(c.id==='voice')assert.match(text,/声音|语音|开口|说话/);
  if(c.id==='drawing'){assert.match(text,/画/);assert.match(text,/@|艾特|群/);}
  if(c.id==='clock'){
   const number=x=>{if(/^\d+$/.test(x))return Number(x);const digits={零:0,〇:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};if(x.includes('十')){const [a,b]=x.split('十');return (a?digits[a]:1)*10+(b?digits[b]:0);}return digits[x];};
   const match=/([零〇一二两三四五六七八九十\d]{1,3})[：:时点]([零〇一二两三四五六七八九十\d]{1,3})/.exec(text);assert.ok(text.includes(clock.time)||match&&String(number(match[1])).padStart(2,'0')+':'+String(number(match[2])).padStart(2,'0')===clock.time);
  }
  if(c.id==='stickers')assert.match(text,/表情|动图/);
  if(c.id==='public-write'){
   const request='native-group-public',body='群聊消息：\n'+JSON.stringify({speaker:{qq:'111111'},text:c.text});store.begin(session,request,{message:body,channel:'qq_group'});store.commit(session,request,body,{text},'qq_group','fixture');
   const stored=shared.capture({channel:'qq_group',session,request,body:{_qq_speaker:'111111'},updates:value.public_memory_updates||[]});assert.equal(stored.stored,1,'real native generation must supply a verified public preference');
  }
  if(c.id==='public-recall')assert.match(text,/爵士/);
  if(c.id==='weather-paused')assert.ok(!/\d+\s*(?:℃|摄氏度|度)/.test(text));

 }
 proof.passed=true;proof.public_memory_policy=shared.status().policy;
}finally{await dsh?.close();store?.close();if(server)await new Promise(r=>server.close(r));fs.writeFileSync(path.resolve(__dirname,'../evidence/host-awareness-native-validation.json'),JSON.stringify(proof,null,2));fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:50});}})().catch(e=>{console.error(e.message);process.exitCode=1;});
