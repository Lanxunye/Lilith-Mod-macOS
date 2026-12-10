'use strict';
// One real autonomous reading. No fake owner turns and no QQ sending API calls.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const bvid=process.argv.find(a=>a.startsWith('--bvid='))?.slice(7)||'';
if(bvid&&!/^BV[0-9A-Za-z]{10}$/.test(bvid))throw Error('invalid_bvid');
const data=path.join(os.homedir(),'Library/Application Support/LilithAI'),file=path.resolve(__dirname,bvid?'../evidence/bili-subtitle-live-validation.json':'../evidence/bili-live-validation.json');
const request='acceptance:'+crypto.randomUUID(),proof={at:new Date().toISOString(),requested:bvid||'autonomous_topic',manual_qq_test_messages:0};
async function api(route,body){const r=JSON.parse(fs.readFileSync(path.join(data,'runtime.json'))),res=await fetch('http://127.0.0.1:'+r.port+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+r.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(45000)});const v=await res.json();if(!res.ok)throw Error(v.error||'api_failed');return v;}
function save(){fs.writeFileSync(file,JSON.stringify(proof,null,2));}
(async()=>{try{
 const login=await api('/v1/bili/check',{});assert.equal(login.logged_in,true);proof.login_verified=true;
 const previous=await api('/v1/bili'),oldIds=new Set((await api('/v1/bili/records')).jobs.map(j=>j.id));
 const job=await api('/v1/bili/run',{request_id:request,bvid});proof.job_id=job.id;proof.status=job.state;save();console.log(JSON.stringify({login_verified:true,job_id:job.id,state:job.state}));
 let last='',found;
 for(let i=0;i<100;i++){
  const status=await api('/v1/bili'),records=await api('/v1/bili/records');found=records.jobs.find(j=>j.id===job.id);
  const progress=JSON.stringify({state:found?.state,requests:status.usage.requests-previous.usage.requests,models:status.usage.models-previous.usage.models});if(progress!==last){console.log(progress);last=progress;}
  if(found&&['completed','failed','cancelled'].includes(found.state)){
   proof.status=found.state;proof.error=found.error||null;proof.usage_delta=Object.fromEntries(Object.keys(status.usage).map(k=>[k,status.usage[k]-previous.usage[k]]));
   if(found.state!=='completed')throw Error(found.error||'bili_not_completed');
   const cards=found.body.cards||[];assert.ok(cards.length>=1&&cards.length<=2);assert.equal(oldIds.has(found.id),false);
   for(const c of cards){assert.match(c.bvid,/^BV[0-9A-Za-z]{10}$/);assert.equal(c.url,'https://www.bilibili.com/video/'+c.bvid);assert.equal(c.evidence.video_pixels,false);assert.ok(c.title);assert.ok(c.summary);}
   if(bvid)assert.ok(cards.some(c=>c.evidence.subtitle==='complete'&&c.source_excerpts?.subtitle?.length>0),'specified-video acceptance requires actual complete subtitles');
   proof.topic=found.body.topic;proof.cards=cards.map(c=>({bvid:c.bvid,title:c.title,url:c.url,evidence:c.evidence,summary_chars:c.summary.length,thought_chars:c.thought.length,subtitle_excerpt_chars:c.source_excerpts?.subtitle?.length||0}));
   proof.interests=records.interests.filter(i=>i.evidence.some(id=>cards.some(c=>c.bvid===id))).map(i=>({topic:i.topic,stance:i.stance,reason:i.reason,evidence:i.evidence}));
   proof.passed=true;proof.actual_bili_video_read_verified=true;proof.completed_at=new Date().toISOString();save();console.log(JSON.stringify(proof));return;
  }
  await new Promise(r=>setTimeout(r,2000));
 }
 throw Error('bili_live_validation_timeout');
}catch(e){proof.passed=false;proof.error=e.message;save();throw e;}})().catch(e=>{console.error(e.message);process.exitCode=1;});
