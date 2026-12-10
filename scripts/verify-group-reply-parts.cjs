'use strict';
// Read-only replay: retain structural evidence only, never private group text.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {normalizeResponse}=require('../companion/src/server'),{fallbackParts}=require('../companion/src/reply-segmentation');
const home=path.join(os.homedir(),'Library/Application Support/LilithAI/dsh-lilith'),map=JSON.parse(fs.readFileSync(path.join(home,'sessions.json'))),base=path.join(home,'home/sessions'),results=[];
for(const [key,session]of Object.entries(map).filter(([k])=>k.startsWith('qq_group:'))){
 const file=fs.readdirSync(base).map(f=>path.join(base,f,session.id,'session.v4.jsonl.zstd')).find(fs.existsSync);if(!file)continue;
 const events=execFileSync('/opt/homebrew/bin/zstd',['-dc',file],{maxBuffer:64*1024*1024,encoding:'utf8'}).trim().split('\n').map(line=>JSON.parse(line));
 const replies=events.filter(e=>e.type==='assistant/message').map(e=>{const c=e.data?.message?.content||e.data?.content||[],raw=typeof c==='string'?c:c.filter(b=>b.type==='text').map(b=>b.text||'').join('\n');try{return JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g,''));}catch{return null;}}).filter(j=>j?.messages?.length===1).slice(-12);
 for(const j of replies){const r=normalizeResponse(j,'',240,false,'zh-CN','qq_group'),before=normalizeResponse(j,'',240),expected=fallbackParts(before.messages[0].text),actual=(r.messages||[]).map(p=>p.text);assert.deepEqual(actual,expected);results.push({case:results.length+1,chars:Array.from(before.messages[0].text).length,original_parts:1,recovered_parts:actual.length,content_preserved:JSON.stringify(actual)===JSON.stringify(expected),source:r.parts_source});}
}
const proof={at:new Date().toISOString(),read_only:true,real_qq_test_messages:0,recovered:results.filter(r=>r.recovered_parts>1).length,results};assert.ok(proof.recovered>=5,'representative production single-item cases required');fs.writeFileSync(path.resolve(__dirname,'../evidence/group-reply-parts-replay.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify({cases:results.length,recovered:proof.recovered,content_preserved:results.every(r=>r.content_preserved)}));
