'use strict';
const fs=require('node:fs'),path=require('node:path');
function unavailable(code){return Object.assign(new Error(code),{code});}
// Only start the already configured local installation. Never install models,
// restart a live renderer, or retry a possibly accepted /prompt request.
function createArtReadiness({dataRoot,getConfig,fetch:request=fetch,startup}={}){
 let pending=null;
 async function ready(){
  const c=getConfig().integrations?.comfy||{};
  const base=require('./artwork').localBase(c.base_url);
  const probe=async()=>{try{const r=await request(base+'/system_stats',{headers:c.api_key?{Authorization:'Bearer '+c.api_key}:{},signal:AbortSignal.timeout(2500),redirect:'error'});return r.ok&&!!(await r.json()).system;}catch{return false;}};
  if(await probe())return;
  let settings;try{settings=JSON.parse(fs.readFileSync(path.join(dataRoot,'startup-services.json')));}catch{}
  if(settings?.comfy?.enabled!==true)throw unavailable('comfy_offline');
  let ensure=startup;
  if(!ensure){
   // Fixed source / installed layouts, never a path supplied by chat or config.
   const script=[path.resolve(__dirname,'../../scripts/startup-services.cjs'),path.resolve(__dirname,'../../../../LilithMod/startup-services.cjs')].find(f=>fs.existsSync(f));
   if(!script)throw unavailable('comfy_startup_unavailable');
   ensure=options=>require(script).ensureServices(options);
  }
  const report=await ensure({root:dataRoot,only:'comfy',waitMs:45000});
  if(!['started','reused'].includes(report?.services?.comfy?.state)||!await probe())throw unavailable('comfy_startup_failed');
 }
 return ()=>{if(!pending)pending=ready().finally(()=>{pending=null;});return pending;};
}
module.exports={createArtReadiness};
