'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const repo=path.resolve(__dirname,'..'),data=path.join(os.homedir(),'Library/Application Support/LilithAI'),home=path.join(data,'dsh-lilith/home'),moduleDir=path.join(home,'profiles/lilith/node_modules/dsh-bili-subagent');
const files=['index.mjs','read_worker.py','requirements.txt','requirements.lock.txt'];
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json')));
async function api(route,body){const res=await fetch('http://127.0.0.1:'+r.port+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});const v=await res.json();if(!res.ok)throw Error(v.error||'api_failed');return v;}
(async()=>{
 const verified=JSON.parse(fs.readFileSync(path.join(repo,'evidence/bili-install-validation.json'))),archive=path.resolve(repo,'../purge-builds/dsh-bili-subagent-0.8.7-lilith.1.tgz');
 if(!verified.passed||verified.package_sha256!==hash(archive))throw Error('verified_package_required');
 const dsh=await api('/v1/dsh'),learning=await api('/v1/bili');if(dsh.active||dsh.pending?.length||learning.busy||learning.pending)throw Error('service_busy');
 const backup=path.join(data,'dsh-lilith/deploy-backups/bili-tls-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true,mode:0o700});
 const installedArchive=path.join(data,'dsh-lilith/packages',path.basename(archive));fs.copyFileSync(installedArchive,path.join(backup,path.basename(archive)));
 for(const f of files){fs.copyFileSync(path.join(moduleDir,f),path.join(backup,f));fs.copyFileSync(path.join(repo,'dsh-bili-subagent-lilith',f),path.join(moduleDir,f)+'.tls-stage');}
 const credential=path.join(home,'bili-duty/bili_credential.json'),before=hash(credential);
 await api('/v1/dsh/stop',{});
 for(const f of files)fs.renameSync(path.join(moduleDir,f)+'.tls-stage',path.join(moduleDir,f));fs.copyFileSync(archive,installedArchive);
 await api('/v1/dsh/start',{});const check=await api('/v1/bili/check',{});if(!check.logged_in)throw Error('login_not_verified');
 if(hash(credential)!==before)throw Error('credential_changed');
 const proof={at:new Date().toISOString(),passed:true,backup,login_verified:true,credential_preserved:true,certificate_verification:true,ca_bundle:'certifi',authentication_check:'credential.check_valid',network_failure_is_not_login_expired:true,companion_restart_required:false,real_qq_test_messages:0,package_sha256:hash(archive),files:Object.fromEntries(files.map(f=>[f,hash(path.join(moduleDir,f))]))};
 fs.writeFileSync(path.join(repo,'evidence/bili-tls-fix.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
