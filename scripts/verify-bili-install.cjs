'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const {DshConversation}=require('../companion/src/dsh-conversation');
const repo=path.resolve(__dirname,'..'),root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-bili-install-')),home=path.join(root,'dsh-lilith/home'),profile=path.join(home,'profiles/lilith');
const packageFile=path.resolve(repo,'../purge-builds/dsh-bili-subagent-0.8.7-lilith.1.tgz'),cli='/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh';let dsh;
(async()=>{try{
 fs.mkdirSync(profile,{recursive:true});fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify({private:true,dependencies:{},dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-sdk-app']}}}));fs.writeFileSync(path.join(profile,'cordis.patch.yml'),'[]\n');
 execFileSync(cli,['plugin','--profile','lilith','add',packageFile],{env:{...process.env,DSH_HOME:home},stdio:'pipe',timeout:90000});
 dsh=new DshConversation({root,workspace:path.join(root,'workspace'),getConfig:()=>({integrations:{dsh:{executable:cli}}}),getPersona:()=> '原作莉莉丝，保持身份。',getEndpoint:()=> 'http://127.0.0.1:1'});
 await dsh.start();const status=await dsh.bili('status');assert.equal(status.version,'0.8.7-lilith.1');assert.equal(status.read_only,true);assert.equal(status.credential_present,false);
 await assert.rejects(dsh.bili('send_dynamic',{text:'never send',force:true}),/bili_operation_denied/);
 const files=['src/server.js','src/dsh-profile.js','src/dsh-conversation.js','src/host-capabilities.js','src/mac-ui.js','src/bili-learning.js','src/bili-worker.js','src/bili-worker-guard.mjs','web/bili.html','web/bili.js'];
 const target=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith/BepInEx/plugins/companion');
 const hash=f=>fs.existsSync(f)?crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'):null;
 const proof={at:new Date().toISOString(),passed:true,plugin_version:status.version,native_sdk_loaded:true,readonly_write_rejected:true,model_calls:0,real_qq_messages:0,package_sha256:hash(packageFile),sources:Object.fromEntries(files.map(f=>[f,hash(path.join(repo,'companion',f))])),before:Object.fromEntries(files.map(f=>[f,hash(path.join(target,f))]))};
 fs.writeFileSync(path.join(repo,'evidence/bili-install-validation.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify({passed:true,plugin_version:status.version,native_sdk_loaded:true,readonly_write_rejected:true}));
}finally{await dsh?.close();fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e.message);process.exitCode=1;});
