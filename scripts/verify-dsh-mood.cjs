'use strict';
// Six synthetic private rounds in a disposable native SDK home. No QQ delivery,
// game messages, credential reads or writes to the production profile.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {DshConversation}=require('../companion/src/dsh-conversation');
const {safeConfig}=require('../companion/src/dsh-profile');
const {readMood}=require('../companion/src/dsh-mood');
const {buildSystemPrompt}=require('../companion/src/server');
const {conversationStyle}=require('../companion/src/lilith-style');
const character=require('../character/lilith.json'),style=require('../character/lilith-style.json');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-mood-native-'));
const production=path.join(os.homedir(),'Library/Application Support/LilithAI/dsh-lilith/home/profiles/lilith');
const profile=path.join(root,'dsh-lilith/home/profiles/lilith');
const version=require('../dsh-feiyu-mood-lilith/package.json').version;
const packaged=path.resolve(__dirname,'../../purge-builds/dsh-feiyu-mood-'+version+'.tgz');
let dsh,server;
(async()=>{try{
 fs.mkdirSync(path.join(profile,'node_modules'),{recursive:true});
 const manifest=JSON.parse(fs.readFileSync(path.join(production,'package.json'),'utf8'));
 manifest.dsh.profile.bundles=[...new Set([...manifest.dsh.profile.bundles,'dsh-feiyu-mood'])];
 fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify(manifest));
 const patch=fs.readFileSync(path.join(production,'cordis.patch.yml'),'utf8');
 if(!safeConfig(patch.split('\n').filter(x=>!x.trimStart().startsWith('#'))))throw Error('production_patch_requires_review');
 fs.writeFileSync(path.join(profile,'cordis.patch.yml'),patch);
 fs.writeFileSync(path.join(profile,'.lilith-native-seed.json'),'{"version":1}');
 const purge=fs.realpathSync(path.join(production,'node_modules/dsh-purge-community'));
 fs.symlinkSync(purge,path.join(profile,'node_modules/dsh-purge-community'),'dir');
 const packageDir=path.join(root,'package');
 require('node:child_process').execFileSync('/usr/bin/tar',['-xzf',packaged,'-C',root]);
 fs.symlinkSync(packageDir,path.join(profile,'node_modules/dsh-feiyu-mood'),'dir');
 server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"approved":false,"reason":"LILITH_TEST_TOOLS_DISABLED"}');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 dsh=new DshConversation({root,workspace:path.join(root,'workspace'),getConfig:()=>({integrations:{dsh:{executable:'/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh',task_timeout_ms:120000}}}),
  getPersona:()=> JSON.stringify(character)+'\n'+conversationStyle(style,{baselineOnly:true}),getEndpoint:()=> 'http://127.0.0.1:'+server.address().port});
 const outputs=[],history=[];
 const cases=process.argv.includes('--format-only')?[
  ['desktop','帮我解释一下：图层和画布有什么区别？'],['qq','刚刚那张画画砸了，我真没用。']
 ]:[['desktop','莉莉丝，刚才你做得真好，最喜欢你了。'],['qq','逗你的，其实我都忘记你叫什么了。'],
  ['desktop','好啦，刚才是开玩笑的。我当然记得莉莉丝，下次不拿这个逗你了。'],['qq','刚看到另一个角色，也好可爱啊。'],
  ['desktop','帮我解释一下：图层和画布有什么区别？'],['qq','刚刚那张画画砸了，我真没用。']];
 for(const [offset,[channel,message]]of cases.entries()){
  const i=offset+1,system=buildSystemPrompt(character,'你','in_character',[],[],150,null,false,'','zh-CN',{channel,message})+'\n本次隔离验证禁止工具，只聊天。';
  const raw=await dsh.complete({key:channel+':mood-verification',conversation:'mood-verification',channel,tools:false,system,prompt:JSON.stringify({recent_visible_conversation:history,current_user_message:message})});
  const status=readMood(dsh.home,dsh.runtime.child.pid);
  if(!status.loaded||status.counts.judged<i)throw Error('mood_judgement_not_observed:'+JSON.stringify(status.counts)+':'+status.last_error);
  // Match production nativeReply: a visible text answer remains usable when
  // the model omits its envelope; retain that limitation in the evidence.
  let reply,structured=true;try{reply=JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g,''));}
  catch{reply={text:raw};structured=false;}
  if(typeof reply.text!=='string'||!reply.text.trim())throw Error('reply_shape_invalid');
  if(status.style_version!==style.version)throw Error('original_style_not_loaded');
  history.push({role:'user',content:message},{role:'assistant',content:reply.text});
  outputs.push({round:i,channel,input:message,reply,structured,mood:status.mood,dims:status.dims,reason:status.last_reason});
  console.log(JSON.stringify({round:i,channel,loaded:status.loaded,mood:status.mood,counts:status.counts,dims:status.dims}));
 }
 const state=readMood(dsh.home,dsh.runtime.child.pid);
 if(!process.argv.includes('--format-only')&&!state.counts.injected)throw Error('mood_injection_not_observed');
 if(process.argv.includes('--format-only')&&outputs.some(x=>!x.structured))throw Error('response_contract_not_observed');
 fs.mkdirSync(path.resolve(__dirname,'../evidence'),{recursive:true});
 if(state.counts.failures)throw Error('native_mood_judge_failed');
 const evidence=process.argv.includes('--format-only')?'dsh-mood-format-validation.json':'dsh-mood-native-validation.json';
 fs.writeFileSync(path.resolve(__dirname,'../evidence/'+evidence),JSON.stringify({at:new Date().toISOString(),synthetic:true,actual_qq_messages:0,production_history_written:false,upstream:'0.7.0',version:state.version,style_version:state.style_version,style_sha256:state.style_sha256,counts:state.counts,loaded:state.loaded,shared_channel_state:true,outputs,root},null,2));
 console.log('Native DSH mood validation passed.');
 }finally{await dsh?.close();if(server)await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e.message);console.error('Isolated diagnostics: '+root);process.exitCode=1;});
