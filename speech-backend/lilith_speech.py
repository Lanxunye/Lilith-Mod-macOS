"""固定加载用户验收的第三轮 160 步适配器；同一模型只在单个工作线程内执行。"""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import asyncio,hashlib,io,sys,json
from typing import Literal
import soundfile as sf
import numpy as np
import mlx.core as mx
from fastapi import HTTPException
from fastapi.responses import Response
from pydantic import BaseModel,Field
from voice_library import LibraryError

ROOT=Path(__file__).resolve().parents[1]
TRAIN=ROOT/'lilith-training-20261024'
ADAPTER=TRAIN/'runs/refined-round3-20261027/step-0160'
EXPECTED='88ed7342a214af49e52bc21b10c06aa1a48bc44af37f09aea7733362efe1b09b'
worker=ThreadPoolExecutor(max_workers=1,thread_name_prefix='lilith-speech')
model=None
library=None
class SpeechInput(BaseModel):
    text:str=Field(min_length=1,max_length=500)
    style:Literal['neutral','soft','calm','bright','serious','sad','angry']='neutral'
    ending:Literal['falling','rising','level']='level'
    source:Literal['desktop','qq','qq_group','studio','api']='api'
def digest():
    with (ADAPTER/'adapter.safetensors').open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def reference_for(style,ending):
    profiles=json.loads((ROOT/'local-deployment/lilith-prosody-references.json').read_text())
    key=('soft-question' if style in ('soft','calm','sad') else 'question') if ending=='rising' else style
    profile=profiles[key]
    audio=Path(profile['audio'])
    if not audio.is_relative_to(ROOT) or audio.is_symlink():raise RuntimeError('invalid_prosody_reference')
    with audio.open('rb') as f:value=hashlib.file_digest(f,'sha256').hexdigest()
    if value!=profile['sha256']:raise RuntimeError('prosody_reference_changed')
    return profile
def render(text,style='neutral',ending='level',source='api'):
    global model
    if digest()!=EXPECTED:raise RuntimeError('accepted_adapter_changed')
    if str(TRAIN) not in sys.path:sys.path.insert(0,str(TRAIN))
    from lilith_lora import load_model,load_adapter,BASE,REFERENCE,REF_TEXT
    if model is None:
        model=load_model(str(BASE));load_adapter(model,ADAPTER);model.eval()
    profile=reference_for(style,ending)
    chunks=[]
    for result in model.generate(text=text,lang_code='Chinese',ref_audio=profile['audio'],ref_text=profile['text'],
        max_tokens=512,temperature=.6 if style in ('soft','calm','sad','serious') else .7,
        top_k=40,top_p=.95,repetition_penalty=1.5,stream=False,verbose=False):
        mx.eval(result.audio);chunks.append(np.asarray(result.audio,dtype=np.float32))
    if not chunks:raise RuntimeError('no_audio')
    audio=np.concatenate(chunks)
    if not np.isfinite(audio).all():raise RuntimeError('invalid_audio')
    stream=io.BytesIO();sf.write(stream,audio,24000,format='WAV',subtype='PCM_16')
    data=stream.getvalue()
    if library is not None:
        try:library.save(data,text,source,style=style,ending=ending,adapter_id='lilith-round3-step0160')
        except (OSError,LibraryError):library.last_save_error='voice_archive_failed'
    return data
def unload():
    global model
    import gc
    model=None
    gc.collect();mx.synchronize();mx.clear_cache()
def install(app):
    global library
    library=app.state.voice_library
    @app.get('/local/lilith/health')
    async def health():
        try:value=digest()
        except OSError:raise HTTPException(503,'accepted_adapter_missing')
        return {'status':'ready' if value==EXPECTED else 'adapter_mismatch','adapter_sha256':value,
                'adapter_id':'lilith-round3-step0160','loaded':model is not None,'prosody_version':1}
    @app.post('/local/lilith/speech')
    async def speech(payload:SpeechInput):
        if not payload.text.strip():raise HTTPException(400,'empty_text')
        try:data=await asyncio.get_running_loop().run_in_executor(worker,render,payload.text.strip(),payload.style,payload.ending,payload.source)
        except Exception:raise HTTPException(503,'lilith_synthesis_unavailable')
        return Response(data,media_type='audio/wav',headers={'Cache-Control':'no-store','X-Lilith-Adapter-SHA256':EXPECTED,
                        'X-Lilith-Speech-Style':payload.style,'X-Lilith-Speech-Ending':payload.ending})
