"""本机中文音色克隆页面；复用 MLX-Audio 的模型队列和标准语音接口。"""
from pathlib import Path
import asyncio
import atexit
import os
import json
import subprocess
import time
import uuid

import mlx.core as mx
import soundfile as sf
import uvicorn
from fastapi import File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from mlx_audio.server import app, setup_cors, SpeechRequest, tts_speech
from lilith_speech import install as install_lilith_speech
import lilith_speech
import mlx_audio.server as upstream
from voice_library_api import install_library

ROOT = Path(__file__).resolve().parents[1]
MODEL = ROOT / 'models/Qwen3-TTS-12Hz-0.6B-Base-8bit'
REFERENCES = ROOT / 'references'
OUTPUTS = ROOT / 'outputs'
for folder in (REFERENCES, OUTPUTS, ROOT / 'logs'):
    folder.mkdir(exist_ok=True)
setup_cors(app, ['http://127.0.0.1:8875', 'http://localhost:8875'])
def memory_status():
    return {'loaded':lilith_speech.model is not None or bool(upstream.model_provider.models),
            'lilith_loaded':lilith_speech.model is not None,'studio_loaded':bool(upstream.model_provider.models),
            'active_bytes':mx.get_active_memory(),'cache_bytes':mx.get_cache_memory()}

async def release_memory():
    before=memory_status()
    await asyncio.get_running_loop().run_in_executor(lilith_speech.worker,lilith_speech.unload)
    # Queue a barrier on the standard inference worker, so a disconnected
    # request cannot race model removal or retain the previous request model.
    broker=upstream.INFERENCE_BROKER
    if broker is not None:
        class Release(upstream.BaseModelExecutionAdapter):
            def run_serial(self,request):
                import gc
                upstream.model_provider.models.clear()
                gc.collect();mx.synchronize();mx.clear_cache()
                request.emit_done()
        broker.register_adapter('local_memory_release',Release())
        handle=broker.submit(endpoint_kind='local_memory_release',model_name='local-memory',payload=None)
        await upstream._await_inference_result(handle)
    return {'released':True,'before':before}

library=install_library(app,ROOT,memory_status,release_memory)
install_lilith_speech(app)
TEST_ROOT = ROOT / 'lilith-test-20261024'
if TEST_ROOT.is_dir():
    app.mount('/lilith-test', StaticFiles(directory=TEST_ROOT, html=True), name='lilith-test')
TRAINING_ROOT = ROOT / 'lilith-training-20261024'
if TRAINING_ROOT.is_dir():
    app.mount('/lilith-training', StaticFiles(directory=TRAINING_ROOT, html=True), name='lilith-training')
ORIGINAL_ROOT = ROOT / 'lilith-original-game-20261026'
if ORIGINAL_ROOT.is_dir():
    app.mount('/lilith-original', StaticFiles(directory=ORIGINAL_ROOT, html=True), name='lilith-original')

@app.get('/studio', response_class=HTMLResponse)
async def studio():
    page=(ROOT / 'local-deployment/studio.html').read_text().replace('__VOICE_LIBRARY_TOKEN__',json.dumps(app.state.voice_library_token))
    return HTMLResponse(page,headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer'})

@app.get('/local/health')
async def health():
    return {'status': 'ready' if (ROOT/'local-deployment/model-manifest.json').exists() else 'model_download_incomplete',
            'model': str(MODEL), 'device': str(mx.default_device()), 'language': '中文'}

@app.post('/local/synthesize')
async def synthesize(request: Request, text: str = Form(...), ref_text: str = Form(...),
                     reference: UploadFile = File(...)):
    text, ref_text = text.strip(), ref_text.strip()
    if not text or len(text) > 500 or not ref_text or len(ref_text) > 2000:
        raise HTTPException(400, '请填写参考音频原文和 1～500 字的待朗读文本。')
    uid = uuid.uuid4().hex
    source, reference_wav = REFERENCES/f'{uid}.upload', REFERENCES/f'{uid}.wav'
    uploaded = await reference.read(30*1024*1024 + 1)
    if not uploaded or len(uploaded) > 30*1024*1024:
        raise HTTPException(400, '参考音频不能为空，且应小于 30 MB。')
    source.write_bytes(uploaded)
    converted = await asyncio.to_thread(subprocess.run,
        ['/opt/homebrew/bin/ffmpeg','-v','error','-nostdin','-i',str(source),
         '-t','31','-ac','1','-ar','24000',str(reference_wav)],
        capture_output=True, text=True)
    source.unlink(missing_ok=True)
    if converted.returncode:
        raise HTTPException(400, '无法读取此音频，请换用 WAV、MP3 或 M4A 文件。')
    audio_info = sf.info(reference_wav)
    if audio_info.duration > 30:
        raise HTTPException(400, '参考音频超过 30 秒，请选择约 3～10 秒的片段。')
    if audio_info.duration < 1:
        raise HTTPException(400, '参考音频过短；建议选择约 3～10 秒的清晰人声。')
    started = time.monotonic()
    payload = SpeechRequest(model=str(MODEL), input=text, ref_audio=str(reference_wav),
                            ref_text=ref_text, lang_code='Chinese', voice=None,
                            response_format='wav', stream=False, max_tokens=1024)
    response = await tts_speech(payload, request)
    chunks = []
    async for chunk in response.body_iterator:
        chunks.append(chunk)
    data = b''.join(chunks)
    if len(data) < 44:
        raise HTTPException(500, '没有生成有效音频，请查看终端日志。')
    output = OUTPUTS / library.save(data,text,'studio',reference_file=str(reference_wav),reference_text=ref_text)
    info = sf.info(output)
    elapsed = time.monotonic() - started
    metadata = {'text': text, 'reference_text': ref_text, 'reference_file': str(reference_wav),
                'output_file': str(output), 'generation_seconds': round(elapsed, 3),
                'audio_seconds': round(info.duration, 3)}
    return {**metadata, 'url': '/local/output/'+output.name}

@app.get('/local/output/{name}')
async def output(name: str):
    if Path(name).name != name or not name.endswith('.wav'):
        raise HTTPException(404)
    try:path=library.audio(name)
    except Exception:raise HTTPException(404)
    return FileResponse(path, media_type='audio/wav', filename=name)

if __name__ == '__main__':
    pidfile = ROOT/'local-deployment/server.pid'
    pidfile.write_text(str(os.getpid()))
    def clear_pid():
        if pidfile.exists() and pidfile.read_text().strip() == str(os.getpid()):
            pidfile.unlink()
    atexit.register(clear_pid)
    uvicorn.run(app, host='127.0.0.1', port=8875, loop='asyncio')
