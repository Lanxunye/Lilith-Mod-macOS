'use strict';
window.LilithMediaPanels=class{
 constructor({api,notice}){
  this.api=api;this.notice=notice;this.current='';this.epoch=0;this.pending=new Set();this.state={};this.$=id=>document.getElementById(id);
  this.fields={bili:{checks:['enabled','automatic'],text:[],numbers:['daily_rounds','per_round','interval_minutes','daily_model_calls','daily_requests','daily_shares','quiet_start','quiet_end']},music:{checks:['enabled','automatic'],text:['playlist_id','playlist_name'],numbers:['daily_analyses','daily_model_calls','daily_requests','daily_shares','stable_seconds','dice_percent','recommend_interval_minutes']}};
  for(const kind of ['bili','music']){
   this.$(kind+'-refresh').onclick=()=>this.act(kind,()=>this.load(kind));
   this.$(kind+'-form').onsubmit=e=>{e.preventDefault();return this.act(kind,()=>this.save(kind));};
  }
  this.$('bili-run-form').onsubmit=e=>{e.preventDefault();return this.act('bili',()=>this.run('bili',{bvid:this.$('bili-bvid').value.trim()}));};
  this.$('bili-login').onclick=()=>this.act('bili',()=>this.login());
  this.$('bili-check').onclick=()=>this.act('bili',async()=>{const r=await this.call('/v1/bili/check',{});this.$('bili-login-state').textContent=r.logged_in?'B 站登录有效':'未登录或登录已过期，请重新扫码';await this.load('bili');});
  this.$('music-current-refresh').onclick=()=>this.act('music',async()=>{await this.call('/v1/music/refresh',{});await this.load('music');});
  this.$('music-sync').onclick=()=>this.act('music',async()=>{await this.call('/v1/music/sync',{});await this.load('music');this.message('music','参考歌单缓存已同步。');});
  this.$('music-analyze').onclick=()=>this.act('music',()=>this.run('music',{kind:'current',channel:'desktop'}));
  this.$('music-recommend').onclick=()=>this.act('music',()=>this.run('music',{kind:'recommend',channel:'desktop'}));
 }
 call(route,body,method='POST'){return this.api(route,{method,body:JSON.stringify(body)});}
 message(kind,text){this.$(kind+'-message').textContent=text;}
 error(e){return ({music_current_unavailable:'未取得当前歌曲，请先在网易云播放后读取状态。',music_disabled:'请先开启音乐感知并检查主人绑定。',music_owner_binding_required:'请先在 QQ 桥接中配置并绑定主人账号。',music_playlist_not_cached:'网易云客户端尚未缓存此歌单，请先在客户端打开歌单。',music_busy:'已有音乐任务在进行，请完成后再试。',music_state_stale:'当前歌曲状态已过期，请重新读取。',no_system_media:'系统暂未提供播放信息，请在网易云正常播放后再读取。',bili_disabled:'请先开启 B 站阅读。',bili_dependencies_required:'缺少 B 站 Python 依赖，请先按使用说明准备环境。',bili_not_installed:'B 站扩展尚未准备好，请查看使用说明。',bili_busy:'已有阅读任务在进行，请稍后刷新。'})[e.message]||e.message;}
 async act(kind,fn){if(this.pending.has(kind))return;this.pending.add(kind);this.message(kind,'正在处理…');try{await fn();}catch(e){this.message(kind,this.error(e));}finally{this.pending.delete(kind);}}
 visit(name){if(this.current==='bili'&&name!=='bili'){this.epoch++;clearTimeout(this.timer);this.$('bili-qr').hidden=true;}this.current=name;return ['bili','music'].includes(name)?this.load(name):Promise.resolve();}
 async load(kind){
  const s=await this.api('/v1/'+kind);this.state[kind]=s;const c=s.config||{},u=s.usage||{},f=this.fields[kind];
  this.$(kind+'-controls').disabled=!s.installed;
  for(const key of f.checks)this.$(kind+'-'+key).checked=c[key]===true;
  for(const key of [...f.numbers,...f.text])this.$(kind+'-'+key).value=c[key]??'';
  const budgets=kind==='bili'?[['rounds','daily_rounds','阅读轮数'],['models','daily_model_calls','模型调用'],['requests','daily_requests','资料读取']]:[['analyses','daily_analyses','分析次数'],['models','daily_model_calls','模型调用'],['requests','daily_requests','资料读取']];
  const exhausted=budgets.find(([used,limit])=>Number.isFinite(c[limit])&&Number(u[used]||0)>=c[limit]);
  const quota=kind==='bili'?`今日阅读 ${u.rounds||0}/${c.daily_rounds??'—'} 轮`:`今日分析 ${u.analyses||0}/${c.daily_analyses??'—'} 次`;
  this.$(kind+'-state').textContent=!s.installed?'扩展尚未准备好，请先按 README 的依赖说明安装并连接 DSH。':`${c.enabled?'已开启':'已关闭'} · ${s.busy?'处理中':'空闲'} · 排队 ${s.pending||0} 项 · ${quota} · 模型调用 ${u.models||0}/${c.daily_model_calls??'—'} · 主动分享 ${u.shares||0}/${c.daily_shares??'—'}`+(s.error?' · '+this.error(Error(s.error)):'');
  if(exhausted)this.$(kind+'-state').textContent+=' · 今日'+exhausted[2]+'额度已用完，可等待北京时间换日或自行调整额度。';
  if(kind==='bili'){
   const missing=s.bridge?.dependencies_ready===false;
   this.$('bili-check').disabled=this.$('bili-login').disabled=!s.installed||missing;
   if(missing)this.$('bili-state').textContent+=' · 缺少 B 站 Python 依赖，请先按使用说明准备环境。';
   this.$('bili-run').disabled=!s.installed||missing||!!exhausted||!c.enabled||s.busy||!!s.pending||!s.bridge?.credential_present;
   if(this.$('bili-qr').hidden)this.$('bili-login-state').textContent=s.bridge?.credential_present?'已有本机登录凭据，可检查登录是否有效。':'尚无登录凭据，请扫码登录。';
  }else{
   const t=s.current||{};this.$('music-current').textContent=t.available?`${t.title||'未知曲名'} · ${(t.artists||[t.artist]).filter(Boolean).join(' / ')} · ${t.playing?'正在播放':'已暂停'}`:'当前歌曲不可用'+(t.error?'：'+this.error(Error(t.error)):'；请先开启本功能并在网易云播放。');
   const p=s.playlist;this.$('music-playlist').textContent=p?`参考歌单：${p.name} · 本地曲目资料 ${p.metadata_count}/${p.total} 首${p.complete?'':'（缓存不完整）'}`:'参考歌单尚未同步；请填写自己的歌单 ID 和名称，在网易云客户端打开后同步。';
   this.$('music-current-refresh').disabled=this.$('music-sync').disabled=!s.installed||!s.available;
   this.$('music-analyze').disabled=!s.installed||!s.available||!!exhausted||s.busy||!!s.pending||!t.available||!t.id;
   this.$('music-recommend').disabled=!s.installed||!s.available||!!exhausted||s.busy||!!s.pending;
  }
  const records=s.installed?await this.api('/v1/'+kind+'/records'):{jobs:[],interests:[]};this.records(kind,records);
 }
 async save(kind){const body={},f=this.fields[kind];for(const k of f.checks)body[k]=this.$(kind+'-'+k).checked;for(const k of f.numbers){const el=this.$(kind+'-'+k),n=Number(el.value);if(!el.value.trim()||!Number.isInteger(n)||n<Number(el.min)||n>Number(el.max))throw Error('请检查额度与定时设置的数值范围。');body[k]=n;}for(const k of f.text){const v=this.$(kind+'-'+k).value.trim();if(v)body[k]=v;}
  if(kind==='music'&&body.playlist_id&&!/^[1-9]\d{0,17}$/.test(body.playlist_id))throw Error('歌单 ID 应为数字，可从网易云歌单分享链接的 id 参数取得。');
  await this.call('/v1/'+kind,body,'PATCH');await this.load(kind);this.message(kind,'设置已保存。');
 }
 async run(kind,body){if(kind==='bili'&&body.bvid&&!/^BV[0-9A-Za-z]{10}$/.test(body.bvid))throw Error('请填写完整 BV 号，例如 BV 后的 10 位字符，或留空自主选题。');await this.call('/v1/'+kind+'/run',body);await this.load(kind);this.message(kind,'任务已排队，可继续聊天；点击刷新查看结果。');}
 records(kind,data){
  const jobs=this.$(kind+'-jobs'),interests=this.$(kind+'-interests');jobs.replaceChildren();interests.replaceChildren();
  const states={queued:'排队中',running:'进行中',completed:'已完成',failed:'失败',cancelled:'已取消'};
  for(const j of (data.jobs||[]).slice(0,20)){
   const article=document.createElement('article');article.className='media-record';const title=document.createElement('h4'),p=document.createElement('p');title.textContent=(states[j.state]||j.state||'任务')+' · '+new Date(j.updated_ms).toLocaleString('zh-CN');
   const body=j.body||{};p.textContent=kind==='bili'?(body.cards||[]).map(c=>[c.title,c.summary,c.thought].filter(Boolean).join('\n')).join('\n\n'):[body.song?.title,body.summary,body.thought].filter(Boolean).join('\n');if(!p.textContent)p.textContent=j.error?this.error(Error(j.error)):'等待任务结果。';article.append(title,p);jobs.append(article);
  }
  if(!(data.jobs||[]).length)jobs.textContent='还没有任务记录。';
  const names=new Map((data.jobs||[]).filter(j=>j.body?.song?.id).map(j=>[String(j.body.song.id),j.body.song.title]));
  for(const i of data.interests||[]){const p=document.createElement('p');p.className='media-record';p.textContent=`${i.topic||names.get(String(i.track_id))||i.track_id||'兴趣'} · ${{like:'喜欢',dislike:'不喜欢',curious:'好奇'}[i.stance]||i.stance||''}\n${i.reason||''}`;interests.append(p);}if(!(data.interests||[]).length)interests.textContent='还没有形成兴趣记录。';
 }
 async login(){
  this.epoch++;clearTimeout(this.timer);this.$('bili-qr').hidden=true;const epoch=this.epoch;const qr=await this.call('/v1/bili/login/start',{});if(epoch!==this.epoch||this.current!=='bili')return;
  if(typeof qr.image!=='string'||qr.image.length>1500000||!/^[-A-Za-z0-9+/=\r\n]+$/.test(qr.image))throw Error('登录二维码格式无效，请重新生成。');
  this.$('bili-qr').src='data:image/png;base64,'+qr.image;this.$('bili-qr').hidden=false;this.$('bili-login-state').textContent='请用手机 B 站扫码并确认登录。';this.message('bili','');const end=Date.now()+180000;
  const tick=async()=>{if(epoch!==this.epoch||this.current!=='bili')return;if(Date.now()>end){this.$('bili-qr').hidden=true;this.$('bili-login-state').textContent='二维码已过期，请重新生成。';return;}try{const s=await this.call('/v1/bili/login/poll',{id:qr.id});if(epoch!==this.epoch||this.current!=='bili')return;this.$('bili-login-state').textContent=({waiting:'等待扫码',scanned:'已扫码，请在手机确认',ok:'登录成功',expired:'二维码已过期，请重新生成'})[s.state]||'等待登录状态';if(['ok','expired'].includes(s.state)){this.$('bili-qr').hidden=true;if(s.state==='ok')await this.load('bili');return;}}catch(e){this.message('bili',this.error(e));return;}this.timer=setTimeout(tick,1800);};this.timer=setTimeout(tick,1000);
 }
};
