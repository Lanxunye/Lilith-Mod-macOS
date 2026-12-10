'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {ConversationStore}=require('../companion/src/conversation-store'),{createQQCapabilities,DEFAULTS}=require('../companion/src/qq-capabilities'),{importLibrary}=require('./import-meme-library.cjs');
const source=path.resolve(__dirname,'../private-source/meme-packs'),prepared=JSON.parse(fs.readFileSync(path.join(source,'prepared.json'))),visual=JSON.parse(fs.readFileSync(path.join(source,'descriptions.json')));
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-meme-verify-')),store=new ConversationStore(temp);
try{
 const c={...DEFAULTS,owner_qq:'111111',stickers_enabled:true,private_stickers_enabled:true,group_stickers_enabled:false,owner_stickers_enabled:false};
 const cap=createQQCapabilities({root:temp,store,getConfig:()=>c}),result=importLibrary(temp,prepared,visual);
 for(const asset of prepared.assets){const segment=cap.stickerSegment(asset.id,'private:111111');assert.ok(segment,'missing imported asset');assert.ok(Buffer.from(segment.data.file.slice(9),'base64').equals(fs.readFileSync(asset.path)),'original bytes changed');assert.equal(cap.stickerSegment(asset.id,'group:444444'),null);}
 assert.equal(importLibrary(temp,prepared,visual).added,0);assert.equal(cap.status().meme_library_count,prepared.assets.length);assert.ok(cap.stickers('private:111111','开心 哈哈 快乐').length);
 const proof={at:new Date().toISOString(),passed:true,...result,byte_exact_round_trips:prepared.assets.length,group_sending_enabled:false,real_qq_test_messages:0,private_source_only:true};
 fs.writeFileSync(path.resolve(__dirname,'../evidence/meme-library-staged-validation.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
}finally{store.close();fs.rmSync(temp,{recursive:true,force:true});}
