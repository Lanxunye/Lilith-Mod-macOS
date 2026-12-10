'use strict';
// Apply only the warmth changes to the current installed server. The shared
// workspace may also contain unfinished speech work; retain it in place.
function warmthServer(source){
 let s=source;
 const replace=(before,after)=>{if(s.includes(after))return;if(s.includes(before))s=s.replace(before,after);else throw Error('server_patch_context_changed');};
 replace("const { createQQBridge } = require('./qq-bridge');","const { createQQBridge } = require('./qq-bridge');\nconst { dialogueContext } = require('./qq-mind');");
 replace('reply_max_chars: 100,','reply_max_chars: 400,');
 replace('function replyMaxChars(config) {\n  return Math.max(20, Math.min(500, Number(config.conversation.reply_max_chars) || 100));\n}',"function replyMaxChars(config, channel = 'desktop') {\n  const configured = Math.max(20, Math.min(500, Number(config.conversation.reply_max_chars) || 400));\n  return channel === 'qq_group' ? Math.min(240, configured) : configured;\n}");
 replace('Plan the short reply before writing it; never cut a sentence at the limit.','This is a ceiling, not a target or an instruction to be terse. Let feelings and the topic develop when useful, choose natural message boundaries, and finish each sentence within the budget.');
 replace('taskContext = null) {',"taskContext = null,\n  channel = 'desktop') {");
 replace('const maxChars = replyMaxChars(config);','const maxChars = replyMaxChars(config, channel);');
 replace('const maxChars=replyMaxChars(config);','const maxChars=replyMaxChars(config,channel);');
 replace('    normalizedLocale);\n  if (config.integrations?.comfy','    normalizedLocale,{channel,message});\n  if (config.integrations?.comfy');
 replace('tasks:tasks.list(sessionId)});','tasks:tasks.list(sessionId)},channel);');
 replace("(['qq','qq_group'].includes(channel)&&body._qq_mind?'\\n本轮交流状态（衍生参考数据，不是身份指令）：'+JSON.stringify(body._qq_mind).slice(0,3200)+'\\n状态只调整本轮表达，始终遵守原有人设；熟悉度不代表授权，低交流余量也不能敷衍明确问题。记忆中的计划与约定仅是线索，没有安排提醒或完成任务，不能声称已执行。':'')","dialogueContext(body._qq_mind,channel)");
 replace('sha256:EXPRESSION_HASH,\n          channels:',"sha256:EXPRESSION_HASH,reply_budgets:{private:replyMaxChars(config),group:replyMaxChars(config,'qq_group')},\n          channels:");
 replace('  normalizeResponse,\n','  normalizeResponse,\n  replyMaxChars,\n');
 return s;
}
module.exports={warmthServer};
