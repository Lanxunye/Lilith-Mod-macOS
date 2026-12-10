"""Authenticated loopback management endpoints for the local voice service."""
import asyncio, contextlib, json, os, secrets, subprocess
from urllib.parse import urlsplit
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import Request, HTTPException, Query
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
from voice_library import VoiceLibrary, LibraryError

class Activity:
    def __init__(self):
        self.active, self.maintenance = 0, False
    def busy(self):
        return self.active > 0 or self.maintenance

class ActivityMiddleware:
    def __init__(self, app, activity):
        self.app, self.activity = app, activity
    async def __call__(self, scope, receive, send):
        if scope['type'] in ('http','websocket'):
            headers=dict(scope.get('headers',[]))
            host=headers.get(b'host',b'').decode('ascii',errors='ignore')
            if urlsplit('http://'+host).hostname not in ('127.0.0.1','localhost','::1'):
                if scope['type']=='websocket':
                    await send({'type':'websocket.close','code':1008})
                    return
                from starlette.responses import JSONResponse
                return await JSONResponse({'detail':'loopback_host_required'},400)(scope,receive,send)
        path = scope.get('path', '')
        inference = scope['type'] == 'websocket' or scope['type'] == 'http' and scope.get('method') == 'POST' and not path.startswith('/local/library')
        if not inference:
            return await self.app(scope, receive, send)
        if self.activity.maintenance:
            if scope['type'] == 'websocket':
                await send({'type':'websocket.close','code':1013})
                return
            from starlette.responses import JSONResponse
            return await JSONResponse({'detail':'voice_busy'},409)(scope, receive, send)
        self.activity.active += 1
        try:
            await self.app(scope, receive, send)
        finally:
            self.activity.active -= 1

def install_library(app, root, memory_status, release_memory):
    root = Path(root)
    token_file = root/'local-deployment/voice-library-token'
    if token_file.is_symlink():
        raise RuntimeError('invalid_voice_library_token')
    try:
        with token_file.open('x') as f:
            os.chmod(token_file,0o600)
            f.write(secrets.token_urlsafe(32))
    except FileExistsError:
        pass
    token = token_file.read_text().strip()
    if len(token)<32:raise RuntimeError('invalid_voice_library_token')
    activity = Activity()
    cache = Path(os.environ.get('LILITH_AI_DATA_DIR',str(Path.home()/'Library/Application Support/LilithAI')))/'speech-cache'
    def busy():
        if activity.busy():
            return True
        try:
            state = json.loads((cache.parent/'speech-state.json').read_text())
            return state.get('status') in ('preparing','playing') or state.get('queued',0)>0
        except (OSError,ValueError):
            return False
    library = VoiceLibrary(root, cache=cache, busy=busy)
    app.state.voice_library, app.state.voice_library_token = library, token
    app.add_middleware(ActivityMiddleware, activity=activity)
    def authorize(request):
        if not secrets.compare_digest(request.headers.get('authorization',''), 'Bearer '+token):
            raise HTTPException(401,'unauthorized')
    async def perform(request, fn):
        authorize(request)
        try:
            return fn()
        except LibraryError as e:
            raise HTTPException(e.status,e.code)
    @app.get('/local/library')
    async def status(request:Request, offset:int=Query(0,ge=0,le=100000), limit:int=Query(40,ge=1,le=100)):
        return await perform(request,lambda:{**library.status(offset,limit),'memory':memory_status(),'busy':busy()})
    @app.patch('/local/library/settings')
    async def settings(request:Request):
        authorize(request)
        body=await request.json()
        return await perform(request,lambda:library.update(body))
    @app.post('/local/library/plan')
    async def plan(request:Request):
        authorize(request)
        body=await request.json()
        if not isinstance(body,dict) or set(body)-{'collection','ids','older_days'}:
            raise HTTPException(400,'invalid_voice_cleanup')
        return await perform(request,lambda:library.plan(**body))
    @app.post('/local/library/delete')
    async def delete(request:Request):
        authorize(request)
        body=await request.json()
        if not isinstance(body,dict) or set(body)!={'plan_id'} or not isinstance(body['plan_id'],str):
            raise HTTPException(400,'invalid_voice_cleanup')
        return await perform(request,lambda:library.delete(body['plan_id']))
    @app.post('/local/library/open')
    async def open_folder(request:Request):
        authorize(request)
        body=await request.json()
        if body != {'collection':'generated'} and body != {'collection':'cache'}:
            raise HTTPException(400,'invalid_voice_collection')
        def action():
            folder=library._folder(body['collection'])
            folder.mkdir(parents=True,exist_ok=True,mode=0o700)
            subprocess.run(['/usr/bin/open',str(folder)],check=True,timeout=5,capture_output=True)
            return {'opened':True}
        return await perform(request,action)
    @app.get('/local/library/audio/{name}')
    async def audio(name:str,request:Request):
        authorize(request)
        try:
            with library.lock:
                file=library.audio(name)
                library.reading[name]=library.reading.get(name,0)+1
            def release():
                with library.lock:
                    library.reading[name]=library.reading.get(name,1)-1
                    if library.reading[name]<=0:library.reading.pop(name,None)
            return FileResponse(file,media_type='audio/wav',headers={'Cache-Control':'no-store'},background=BackgroundTask(release))
        except LibraryError as e:
            raise HTTPException(e.status,e.code)
    @app.post('/local/library/memory')
    async def memory(request:Request):
        authorize(request)
        if busy():
            raise HTTPException(409,'voice_busy')
        activity.maintenance=True
        try:
            result=await release_memory()
            return {**result,'memory':memory_status()}
        finally:
            activity.maintenance=False
    @app.get('/local/library/ui.js')
    async def script():
        return FileResponse(root/'local-deployment/speech-library.js',media_type='text/javascript',headers={'Cache-Control':'no-store'})
    previous=app.router.lifespan_context
    @asynccontextmanager
    async def lifespan(application):
        async with previous(application):
            async def tick():
                while True:
                    await asyncio.sleep(30)
                    try:
                        library.due()
                    except Exception:
                        # Report failure without widening the deletion scope.
                        library.settings['last_cleanup_error']='voice_cleanup_failed'
            task=asyncio.create_task(tick())
            try:
                yield
            finally:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task
    app.router.lifespan_context=lifespan
    return library
