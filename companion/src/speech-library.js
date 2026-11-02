'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fault}=require('./conversation-store');
function createSpeechLibrary({speech,isBusy=()=>false,request=fetch,tokenFile=path.join(os.homedir(),'Applications/Qwen3-TTS-MLX/local-deployment/voice-library-token')}){
 async function route(req,res,url,parseBody,sendJson){
  const prefix='/v1/speech/library';if(url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/'))return false;
  const action=url.pathname.slice(prefix.length),allowed={'' :['GET'],'/settings':['PATCH'],'/plan':['POST'],'/delete':['POST'],'/open':['POST'],'/memory':['POST']};
  const audio=action.match(/^\/audio\/(\d{8}-\d{6}-[a-f0-9]{8,32}\.wav)$/);
  if(!(audio?req.method==='GET':allowed[action]?.includes(req.method)))throw fault('invalid_voice_library_action');
  if(['/memory','/delete'].includes(action)&&isBusy()){sendJson(res,409,{error:'voice_busy'});return true;}
  await speech.wake();
  if(!fs.existsSync(tokenFile)||fs.lstatSync(tokenFile).isSymbolicLink()||fs.statSync(tokenFile).size>1024)throw fault('speech_library_unavailable');
  const token=fs.readFileSync(tokenFile,'utf8').trim();let body;
  if(['POST','PATCH'].includes(req.method))body=await parseBody(req);
  const query=new URLSearchParams();if(action==='')for(const k of ['offset','limit'])if(url.searchParams.has(k))query.set(k,url.searchParams.get(k));
  let response;try{response=await request('http://127.0.0.1:8875/local/library'+action+(query.size?'?'+query:''),{method:req.method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});}catch{throw fault('speech_library_unavailable');}
  if(audio&&response.ok){const parts=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>16*1024*1024)throw fault('speech_audio_too_large');parts.push(chunk);}res.writeHead(200,{'Content-Type':'audio/wav','Cache-Control':'no-store'});res.end(Buffer.concat(parts));return true;}
  const value=await response.json();sendJson(res,response.status,response.ok?value:{error:typeof value.detail==='string'?value.detail:'speech_library_unavailable'});return true;
 }
 return {route};
}
module.exports={createSpeechLibrary};
