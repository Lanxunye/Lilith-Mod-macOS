'use strict';
// Apply only the desktop presentation changes to the installed server, preserving
// unrelated source/installed differences (including prompts and QQ artwork).
function patchServer(source){
 const edits=[
  ['const speech = createChatSpeech({root:DATA_ROOT,store,...options.speechOptions});',"const speech = createChatSpeech({root:DATA_ROOT,store,onTextReady:()=>projectSharedChat('desktop-pet'),...options.speechOptions});"],
  ["function projectSharedChat(sessionId) {\n    if(sessionId!=='desktop-pet')return;\n    const messages=store.recent(sessionId,100);","function projectSharedChat(sessionId) {\n    if(sessionId!=='desktop-pet')return;\n    const messages=speech.visibleMessages(store.recent(sessionId,100));"],
  ["const messages=store.messages(sessionId,after);\n        sendJson(res,200,{messages,cursor:messages.at(-1)?.seq||after});","const rows=store.messages(sessionId,after);\n        const messages=sessionId==='desktop-pet'?speech.visibleMessages(rows):rows;\n        sendJson(res,200,{messages,cursor:messages.at(-1)?.seq||after});"],
  ['const recent=store.recent(sessionId,100);\n        sendJson(res, 200, {',"const rows=store.recent(sessionId,100);\n        const recent=sessionId==='desktop-pet'?speech.visibleMessages(rows):rows;\n        sendJson(res, 200, {"],
  ["sendJson(res,200,await chat(sessionId,body,'desktop'));",`const result=await chat(sessionId,body,'desktop');
        if(sessionId==='desktop-pet'){
          const row=store.db.prepare("SELECT id FROM messages WHERE session=? AND request_id=? AND role='assistant' ORDER BY seq LIMIT 1").get(sessionId,result.request_id);
          if(row)await speech.waitForText(row.id);
        }
        sendJson(res,200,result);`]
 ];
 for(const [before,after]of edits){if(source.split(before).length!==2)throw Error('desktop_presentation_patch_context_changed');source=source.replace(before,after);}
 return source;
}
module.exports={patchServer};
