'use strict';
// Patch only group normalization, preserving other ongoing workspace features.
function groupReplyPartsServer(source){
 let s=source;
 const replace=(before,after)=>{if(s.includes(after))return;if(!s.includes(before))throw Error('group_parts_patch_context_changed');s=s.replace(before,after);};
 replace('  allowParentheticalActions = false,\n  locale = DEFAULT_LOCALE) {',"  allowParentheticalActions = false,\n  locale = DEFAULT_LOCALE,\n  channel = 'desktop') {");
 replace('  const recovered=parts.length?[]:fallbackParts(text);',`  // Group models sometimes put several complete sentences into one valid item.
  // Recover that case locally too, while respecting authored multi-part plans.
  const groupRecovered=channel==='qq_group'&&parts.length===1?fallbackParts(parts[0].text):[];
  if(groupRecovered.length>1){const original=parts[0];parts.splice(0,1,...groupRecovered.map(text=>({...original,text,duration_ms:readingDurationMs(text)})));}
  const recovered=parts.length?[]:fallbackParts(text);`);
 replace("{messages:parts,parts_source:'model'}","{messages:parts,parts_source:groupRecovered.length>1?'local_group_fallback':'model'}");
 replace("normalizeResponse(value,'',maxChars,config.conversation.allow_parenthetical_actions===true,locale);","normalizeResponse(value,'',maxChars,config.conversation.allow_parenthetical_actions===true,locale,channel);");
 replace('        config.conversation.allow_parenthetical_actions === true,\n        normalizedLocale);','        config.conversation.allow_parenthetical_actions === true,\n        normalizedLocale,channel);');
 replace("mode:'single_generation',fallback:'sentence_and_paragraph_v1',pending:","mode:'single_generation',fallback:'sentence_and_paragraph_v1',group_single_part_fallback:'sentence_and_paragraph_v1',pending:");
 return s;
}
module.exports={groupReplyPartsServer};
