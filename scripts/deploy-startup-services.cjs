'use strict';
// Local deployment of launcher support only; no service restart or game writes.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI');
const game=path.join(os.homedir(),'Library/Application Support/Steam/steamapps/common/The NOexistenceN of Lilith'),support=path.join(game,'LilithMod');
const digest=f=>fs.existsSync(f)?crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'):null;
const settings=path.join(data,'startup-services.json'),stamp=new Date().toISOString().replace(/[:.]/g,'-');
const backup=path.join(data,'dsh-lilith/deploy-backups/startup-'+stamp),staged=[],changed=[];
const wrapper='#!/bin/bash\nset -euo pipefail\nHERE="$(cd "$(dirname "$0")" && pwd)"\nif [ "${1:-start}" = "start" ]; then\n  exec "$HERE/LilithMod/runtime/node/bin/node" "$HERE/LilithMod/startup-services.cjs"\nfi\nexec "$HERE/LilithMod/runtime/node/bin/node" "$HERE/LilithMod/companion-service.cjs" "${1:-start}"\n';
(async()=>{
 const qqRoot=path.join(repo,'../macos-probe/qq-dev'),comfyRoot=path.join(os.homedir(),'ComfyUI-Installs/ComfyUI (1)');
 for(const f of [path.join(qqRoot,'LilithQQ.app/Contents/MacOS/QQ'),path.join(qqRoot,'napcat/napcat.mjs'),path.join(comfyRoot,'ComfyUI/main.py'),path.join(comfyRoot,'ComfyUI/.venv/bin/python')])if(!fs.statSync(f).isFile())throw Error('existing_dependency_missing');
 const protectedFiles=[path.join(data,'config.json'),path.join(data,'qq.json'),path.join(game,'Lilith.app/Contents/MacOS/Lilith')];
 const baseline=require('../companion/test/fixtures/lilith-core-20261025.json');
 for(const [f,hash]of Object.entries(baseline)){const target=f.startsWith('dsh-feiyu-mood-lilith/')?path.join(data,'dsh-lilith/home/profiles/lilith/node_modules/dsh-feiyu-mood',f.slice('dsh-feiyu-mood-lilith/'.length)):path.join(game,'BepInEx/plugins',f);if(digest(target)!==hash)throw Error('persona_baseline_mismatch');protectedFiles.push(target);}
 const protectedHashes=Object.fromEntries(protectedFiles.map(f=>[f,digest(f)]));
 const previousSettings=fs.existsSync(settings)?JSON.parse(fs.readFileSync(settings)):{};
 const config={...previousSettings,version:1,qq:{...previousSettings.qq,enabled:true,root:path.resolve(qqRoot)},comfy:{...previousSettings.comfy,enabled:true,installation:comfyRoot}};
 const entries=['startup-services.cjs','launch-installed-macos.cjs','open-console.cjs'].map(name=>({name:'LilithMod/'+name,target:path.join(support,name),body:fs.readFileSync(path.join(repo,'scripts',name)),mode:0o644}));
 entries.push({name:'莉莉丝常驻服务.command',target:path.join(game,'莉莉丝常驻服务.command'),body:Buffer.from(wrapper),mode:0o755},{name:'startup-services.json',target:settings,body:Buffer.from(JSON.stringify(config,null,2)+'\n'),mode:0o600});
 fs.mkdirSync(backup,{recursive:true,mode:0o700});
 for(const item of entries){item.before=digest(item.target);item.saved=path.join(backup,item.name);fs.mkdirSync(path.dirname(item.saved),{recursive:true,mode:0o700});if(item.before)fs.copyFileSync(item.target,item.saved);item.temp=item.target+'.startup-stage';fs.writeFileSync(item.temp,item.body,{mode:item.mode});staged.push(item);}
 // Stage the dependency module before replacing either caller. Running games stay untouched.
 for(const item of entries){if(digest(item.target)!==item.before)throw Error('concurrent_launcher_change');fs.renameSync(item.temp,item.target);changed.push(item);}
 for(const [f,hash]of Object.entries(protectedHashes))if(digest(f)!==hash)throw Error('protected_configuration_changed');
 const node=path.join(support,'runtime/node/bin/node');execFileSync(node,[path.join(support,'launch-installed-macos.cjs'),'--check'],{stdio:'pipe',timeout:10000});
 const report=await require(path.join(support,'startup-services.cjs')).ensureServices({root:data,support,log:console.log});
 const proof={at:new Date().toISOString(),deployed:true,backup,files:entries.map(x=>({target:x.name,before:x.before,after:digest(x.target)})),services:report.services,persona_and_original_config_preserved:true,real_qq_test_messages:0,game_restarted:false,system_login_item_installed:false};
 fs.writeFileSync(path.join(repo,'evidence/startup-services-deployment.json'),JSON.stringify(proof,null,2)+'\n');fs.writeFileSync(path.join(backup,'deployment.json'),JSON.stringify(proof,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify(proof));
})().catch(e=>{
 console.error('启动服务部署失败：'+e.message);
 // Restore only this deployment's launcher/config files, never kill service processes.
 for(const item of changed.reverse())try{if(item.before)fs.copyFileSync(item.saved,item.target);else fs.unlinkSync(item.target);}catch{}
 for(const item of staged)try{if(fs.existsSync(item.temp))fs.unlinkSync(item.temp);}catch{}
 console.error('备份：'+backup);process.exitCode=1;
});
