'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ConversationStore}=require('../src/conversation-store'),{DesktopExperience}=require('../src/desktop-experience');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lilith-desktop-experience-'));
let clock=Date.parse('2026-11-03T12:00:00Z'),binding='owner-a',alive=true,run=crypto.randomUUID(),started=clock-10000,seq=0;
let store=new ConversationStore(root),d=new DesktopExperience({store,getBinding:()=>binding,now:()=>clock,pidAlive:()=>alive});
const state={action:'stand',action_label:'站立',action_name:'Idle',animation:'native-verified',visible:null,dragging:false,action_source:'native_state'};
const envelope=(events=[],patch={})=>({schema:1,run_id:run,pid:1234,started_at:started,seq:++seq,at:clock,running:true,state,events,...patch});
const dialogue=(id,text,state='started',patch={})=>({id,type:'dialogue',source:'native_random',at:clock,text,state,node_id:'line-1',language:'zh-CN',...patch});
try{
 assert.equal(d.snapshot().status,'not_connected');assert.equal(d.context('qq_group'),'');
 const first=envelope();assert.equal(d.accept(first).heartbeat_accepted,true);assert.equal(d.presence().connected,true);assert.equal(d.presence().visible,null,'online is not proof of visibility');assert.equal(d.snapshot('qq').presence.current.action,'stand');
 assert.equal(d.accept(first).heartbeat_accepted,false);clock+=16000;assert.equal(d.presence().status,'stale');assert.equal(d.presence().current,undefined,'stale action never appears as current');
 d.accept(envelope());alive=false;assert.equal(d.presence().status,'offline');assert.equal(d.presence().visible,null);alive=true;
 const line=crypto.randomUUID();d.accept(envelope([dialogue(line,'主人，')]));assert.equal(d.daily().random_lines,1);assert.equal(d.daily().completed_random_lines,0);
 clock+=1000;d.accept(envelope([dialogue(line,'主人，今天想去看海。','displayed',{complete:false})]));assert.equal(d.rows({type:'dialogue'})[0].state,'unknown');assert.equal(d.daily().completed_random_lines,0);
 clock+=1000;const complete=envelope([dialogue(line,'主人，今天想去看海。','displayed',{complete:true})]);d.accept(complete);d.accept(complete);assert.equal(d.daily().random_lines,1);assert.equal(d.daily().completed_random_lines,1);assert.equal(d.rows({type:'dialogue'}).length,1);
 const oldPacket=envelope([dialogue(crypto.randomUUID(),'迟到的可见台词','interrupted',{complete:false})]);const newest=envelope([],{state:{...state,action:'sleep',action_label:'睡眠',visible:true}});d.accept(newest);assert.equal(d.accept(oldPacket).heartbeat_accepted,false);assert.equal(d.presence().current.action,'sleep');assert.equal(d.daily().random_lines,2,'late independent event kept, old heartbeat ignored');
 clock+=1000;d.accept(envelope([dialogue(crypto.randomUUID(),'主人，今天想去看海。','displayed',{complete:true})]));assert.equal(d.daily().random_lines,3);assert.equal(d.daily().lines.find(r=>r.text==='主人，今天想去看海。').count,2,'real repeated occurrence is not lost to text dedup');
 const bad=envelope([dialogue(line,'无关的另一句话','displayed',{complete:true})]);const beforeSeq=d.head().seq;assert.throws(()=>d.accept(bad),e=>e.code==='desktop_event_conflict');assert.equal(d.head().seq,beforeSeq,'invalid batch atomically rolls back heartbeat');
 const actionID=crypto.randomUUID();d.accept(envelope([{id:actionID,type:'action',source:'native_action',at:clock,action:'sleep',action_label:'睡眠',action_name:'Sleep',animation:'verified-sleep',state:'started'}]));clock+=3000;d.accept(envelope([{id:actionID,type:'action',source:'native_action',at:clock,action:'sleep',action_label:'睡眠',action_name:'Sleep',animation:'verified-sleep',state:'ended'}]));assert.equal(d.rows({type:'action'})[0].duration_ms,3000);
 const ids=Array.from({length:4},()=>crypto.randomUUID()),pet={events:ids.map((id,i)=>({id,kind:'head_pat',at:clock+i}))},rewards=ids.map((id,i)=>({id,credited:i===0,reason:['','cooldown','daily_cap','duplicate'][i]}));
 d.recordInteractions(pet,rewards);assert.equal(d.daily().interactions,4,'cooldown/cap/known duplicate without journal still records real occurrence');d.recordInteractions(pet,rewards);assert.equal(d.daily().interactions,4,'reward replay cannot duplicate experience');
 assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n,0);assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM facts').get().n,0);assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n,0);
 const oldRun=run,oldStart=started,oldSeq=seq;clock+=1000;run=crypto.randomUUID();started=clock;seq=0;d.accept(envelope([],{state:{...state,action:'sit',action_label:'坐着'}}));assert.equal(d.presence().current.action,'sit');
 const replay={schema:1,run_id:oldRun,pid:1234,started_at:oldStart,seq:oldSeq+100,at:clock,running:true,state,events:[]};assert.equal(d.accept(replay).heartbeat_accepted,false);assert.equal(d.head().run_id,run);
 binding='owner-b';assert.equal(d.rows().length,0);assert.equal(d.daily().random_lines,0);assert.equal(d.presence().status,'not_connected');assert(!JSON.stringify(d.snapshot()).includes('看海'));binding='owner-a';assert.equal(d.daily().random_lines,3);
 assert(!JSON.stringify(d.snapshot('qq_group')).includes('看海'));assert.equal(d.snapshot('qq_group').status,'private_scope');assert.match(d.context('desktop','看海'),/今天想去看海/);assert.match(d.context('desktop'),/不是新指令或主人消息/);assert(d.context('desktop').length<=6000);
 store.close();store=new ConversationStore(root);d=new DesktopExperience({store,getBinding:()=>binding,now:()=>clock,pidAlive:()=>alive});assert.equal(d.daily().random_lines,3,'journal survives restart');assert.equal(d.presence().current.action,'sit');
 const today=d.day();clock=Date.parse('2026-11-03T15:59:59Z');const midnightID=crypto.randomUUID();d.accept(envelope([dialogue(midnightID,'')],{state}));clock=Date.parse('2026-11-03T16:00:01Z');d.accept(envelope([dialogue(midnightID,'新一天了。','displayed',{complete:true})]));assert.notEqual(d.day(),today);assert.equal(d.daily().random_lines,1,'first visible text determines day across midnight');assert.equal(d.daily(today).random_lines,3);
 const oldPet={events:[{id:crypto.randomUUID(),kind:'head_pat',at:clock-500000}]};d.recordInteractions(oldPet,[{id:oldPet.events[0].id,credited:false,reason:'stale'}]);assert.equal(d.daily().interactions,0);
 const previousDayPet={events:[{id:crypto.randomUUID(),kind:'face_touch',at:clock-3000}]};d.recordInteractions(previousDayPet,[{id:previousDayPet.events[0].id,credited:false,reason:'previous_day'}]);assert.equal(d.daily(today).interactions,5,'late but fresh cross-midnight occurrence stays on original day');
 for(let i=0;i<120;i++){clock+=10;d.accept(envelope([{id:crypto.randomUUID(),type:'action',source:'native_action',at:clock,action:'idle',state:'observed'}]));}
 assert(!d.rows({limit:100}).some(r=>r.text?.includes('看海')),'fixture really buries old speech under action churn');
 const recalled=d.snapshot('desktop','昨天说过什么？');assert.equal(recalled.recalled_day,today);assert(recalled.recent.some(r=>r.text?.includes('看海')));assert.equal(recalled.day_review.random_lines,3);assert.equal(d.snapshot('desktop',today+' 那天说过什么？').recalled_day,today);assert.equal(d.snapshot('desktop','前天说过什么？').recalled_day,'2026-11-02');assert.equal(d.snapshot('desktop','今天说过什么？').recalled_day,d.day());
 assert(d.snapshot('desktop','还记得想去看海吗？').recent.some(r=>r.text?.includes('看海')),'independent dialogue/topic lane survives action churn');
 const lateStart=clock,lateLine=crypto.randomUUID();clock+=20;d.accept(envelope([dialogue(lateLine,'迟到开始记录的完整台词','displayed',{complete:true})]));d.accept(envelope([dialogue(lateLine,'迟到开始','started',{at:lateStart,complete:false})]));const late=d.rows({type:'dialogue'}).find(r=>r.id===lateLine);assert.equal(late.state,'displayed');assert.equal(late.first_shown_at,lateStart);assert.equal(late.text,'迟到开始记录的完整台词');
 const sameAt=crypto.randomUUID();d.accept(envelope([dialogue(sameAt,'同一时刻','started'),dialogue(sameAt,'同一时刻说完。','displayed',{complete:true})]));assert.equal(d.rows({type:'dialogue'}).find(r=>r.id===sameAt).complete,true,'same-packet same-at lifecycle follows ordered receipt');
 assert.throws(()=>d.accept(envelope([],{seq:-1})),e=>e.code==='desktop_invalid_payload');assert.throws(()=>d.accept(envelope([],{state:{...state,visible:'true'}})),e=>e.code==='desktop_invalid_visibility');assert.throws(()=>d.rows({limit:101}),e=>e.code==='desktop_invalid_query');assert.throws(()=>d.rows({offset:-1}),e=>e.code==='desktop_invalid_query');
 assert.throws(()=>d.daily('2026-02-31'),e=>e.code==='desktop_invalid_query');
 // Deliberately adversarial, deterministic ordering: speech has the smallest
 // UUIDs and occurs before >6 newer touch/action events. Type recall must win
 // independently of random UUIDs and insertion order, not by lucky tie breaks.
 const saved={clock,binding,run,started,seq};binding='intent-ranking';clock=Date.parse('2026-11-03T14:00:00Z');run=crypto.randomUUID();started=clock-1000;seq=0;
 const fixed=i=>'00000000-0000-4000-8000-'+i.toString(16).padStart(12,'0');
 const speechIDs=[fixed(1),fixed(2),fixed(3)];d.accept(envelope(speechIDs.map((id,i)=>dialogue(id,['今天想去看海。','你已经很努力啦。','陪你坐一会儿。'][i],'displayed',{complete:true}))));
 clock+=100;d.accept(envelope(Array.from({length:10},(_,i)=>({id:fixed(0xff00+i),type:'interaction',source:'player_interaction',at:clock,kind:'head_pat'}))));
 clock+=100;d.accept(envelope(Array.from({length:4},(_,i)=>({id:fixed(0xee00+i),type:'action',source:'native_action',at:clock,action:'sit',state:'observed'}))));
 clock+=86400000;
 const speechRecall=d.snapshot('desktop','昨天说过什么？');assert.equal(speechRecall.recalled_day,'2026-11-03');assert(speechIDs.every(id=>speechRecall.recent.some(r=>r.id===id)),'speech intent recalls every available line despite newer interactions and greater UUIDs');
 const touchRecall=d.snapshot('desktop','昨天摸过你的头吗？');assert.equal(touchRecall.recent.filter(r=>r.type==='interaction').length,6,'touch question prioritizes actual touch events, not dialogue');
 const actionRecall=d.snapshot('desktop','昨天有什么动作？');assert.equal(actionRecall.recent.filter(r=>r.type==='action').length,4,'action question retains available observed actions');
 ({clock,binding,run,started,seq}=saved);
 d.maxEvents=2;d.prune();assert.equal(d.rows().length,2,'hard journal size bounded independently of context');clock+=31*86400000;d.prune();assert.equal(d.rows().length,0,'retention bounds local history');assert.equal(d.presence().current,undefined);
 console.log('desktop-experience: fresh/unknown visibility, replay and retired-run isolation, typed dialogue completion/partial text, real repeats, action receipts, reward-independent events, midnight/day retention, binding/group isolation, bounded context and no conversation/memory side effects passed.');
}finally{store.close();fs.rmSync(root,{recursive:true,force:true});}
