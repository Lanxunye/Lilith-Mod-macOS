"""Local generated-audio library. Never scans models, references or training data."""
from pathlib import Path
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import contextlib, json, math, os, re, secrets, stat, threading, time

ZONE = ZoneInfo('Asia/Shanghai')
AUDIO = re.compile(r'^\d{8}-\d{6}-[a-f0-9]{8,32}\.wav$')
CACHE = re.compile(r'^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.wav$')

class LibraryError(Exception):
    def __init__(self, code, status=400):
        super().__init__(code)
        self.code, self.status = code, status

class VoiceLibrary:
    def __init__(self, root, cache=None, clock=time.time, busy=lambda: False):
        self.root = Path(root)
        self.outputs = self.root / 'outputs'
        if self.outputs.is_symlink():
            raise LibraryError('invalid_voice_collection')
        self.outputs.mkdir(exist_ok=True)
        self.cache = Path(cache) if cache else None
        self.settings_file = self.root / 'local-deployment/voice-library-settings.json'
        self.clock, self.busy = clock, busy
        self.lock = threading.RLock()
        self.plans, self.reading = {}, {}
        self.last_save_error=''
        self.settings = dict(auto_delete=False, retention_days=7, cleanup_time='03:00', timezone='Asia/Shanghai', next_cleanup_at=None, last_cleanup=None)
        if self.settings_file.is_file():
            try:
                saved=json.loads(self.settings_file.read_text())
                if self._valid_policy({k:saved.get(k) for k in ('auto_delete','retention_days','cleanup_time')}):
                    self.settings.update({k:saved[k] for k in self.settings if k in saved})
                    when=self.settings['next_cleanup_at']
                    if when is not None and (type(when) not in (int,float) or not math.isfinite(when) or when<0):
                        self.settings.update(auto_delete=False,next_cleanup_at=None)
            except (ValueError,OSError,TypeError):
                pass

    def _write_settings(self):
        self.settings_file.parent.mkdir(exist_ok=True)
        self._atomic(self.settings_file, json.dumps(self.settings, ensure_ascii=False).encode())

    @staticmethod
    def _atomic(file, data):
        temp = file.with_name(file.name + '.' + secrets.token_hex(6) + '.part')
        try:
            with temp.open('xb') as f:
                os.chmod(temp, 0o600)
                f.write(data)
            os.replace(temp, file)
        finally:
            temp.unlink(missing_ok=True)

    def save(self, data, text, source='api', **metadata):
        with self.lock:
            self._folder('generated')
            name = datetime.fromtimestamp(self.clock(), ZONE).strftime('%Y%m%d-%H%M%S-') + secrets.token_hex(12) + '.wav'
            file = self.outputs / name
            info = {**metadata, 'text': text[:500], 'source': source, 'created_at': self.clock()}
            try:
                self._atomic(file.with_suffix('.json'), json.dumps(info, ensure_ascii=False).encode())
                self._atomic(file, data)
                self.last_save_error=''
            except OSError:
                self.last_save_error='voice_archive_failed'
                if not file.exists():file.with_suffix('.json').unlink(missing_ok=True)
                raise
            return name

    def _folder(self, collection):
        folder = {'generated': self.outputs, 'cache': self.cache}.get(collection)
        if folder is None or folder.is_symlink():
            raise LibraryError('invalid_voice_collection')
        return folder

    def _files(self, collection):
        folder = self._folder(collection)
        if not folder.exists():
            return []
        pattern = AUDIO if collection == 'generated' else CACHE
        return [(p, p.stat()) for p in folder.iterdir() if pattern.fullmatch(p.name) and not p.is_symlink() and p.is_file()]

    def status(self, offset=0, limit=40):
        with self.lock:
            files = sorted(self._files('generated'), key=lambda x: x[1].st_mtime_ns, reverse=True)
            items = []
            for p, s in files[offset:offset+limit]:
                metadata, sidecar = {}, p.with_suffix('.json')
                if sidecar.is_file() and not sidecar.is_symlink() and sidecar.stat().st_size < 65536:
                    try:
                        metadata = json.loads(sidecar.read_text())
                        if not isinstance(metadata,dict):metadata={}
                    except (ValueError, OSError):
                        pass
                items.append({'id': p.name, 'bytes': s.st_size, 'created_at': s.st_mtime,
                              'text': str(metadata.get('text', ''))[:500], 'source': str(metadata.get('source', 'studio'))[:30]})
            caches = self._files('cache') if self.cache else []
            return {'items': items, 'count': len(files), 'bytes': sum(s.st_size for _, s in files),
                    'cache_count': len(caches), 'cache_bytes': sum(s.st_size for _, s in caches),
                    'offset': offset, 'limit': limit, 'settings': dict(self.settings),'last_save_error':self.last_save_error}

    def update(self, body):
        if not self._valid_policy(body):
            raise LibraryError('invalid_voice_library_settings')
        with self.lock:
            self.settings.update(body)
            now = datetime.fromtimestamp(self.clock(), ZONE)
            hour, minute = map(int, body['cleanup_time'].split(':'))
            next_time = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
            if next_time <= now:
                next_time += timedelta(days=1)
            self.settings['next_cleanup_at'] = next_time.timestamp() if body['auto_delete'] else None
            self._write_settings()
            return dict(self.settings)

    @staticmethod
    def _valid_policy(body):
        return isinstance(body,dict) and set(body)=={'auto_delete','retention_days','cleanup_time'} and type(body['auto_delete']) is bool and type(body['retention_days']) is int and 1<=body['retention_days']<=365 and isinstance(body['cleanup_time'],str) and re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d',body['cleanup_time']) is not None

    @staticmethod
    def _fingerprint(s):
        return (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns)

    def plan(self, collection='generated', ids=None, older_days=None):
        if collection not in ('generated', 'cache') or ids is not None and (not isinstance(ids, list) or not 1 <= len(ids) <= 200 or not all(isinstance(i, str) for i in ids)) or older_days is not None and (type(older_days) is not int or not 0 <= older_days <= 365):
            raise LibraryError('invalid_voice_cleanup')
        with self.lock:
            pattern = AUDIO if collection == 'generated' else CACHE
            if ids is not None and any(not pattern.fullmatch(i) for i in ids):
                raise LibraryError('invalid_voice_id')
            selected = set(ids) if ids is not None else None
            cutoff = self.clock() - older_days * 86400 if older_days is not None else None
            files = []
            for p, s in self._files(collection):
                if p.name in self.reading or selected is not None and p.name not in selected or cutoff is not None and s.st_mtime >= cutoff:
                    continue
                files.append((p.name, self._fingerprint(s)))
            token = secrets.token_urlsafe(24)
            self.plans = {k: v for k, v in self.plans.items() if v['expires'] > self.clock()}
            if len(self.plans) >= 64:
                self.plans.pop(next(iter(self.plans)))
            self.plans[token] = {'collection': collection, 'files': files, 'expires': self.clock()+600}
            return {'plan_id': token, 'count': len(files), 'bytes': sum(s[2] for _, s in files), 'collection': collection}

    def delete(self, token):
        with self.lock:
            if self.busy():
                raise LibraryError('voice_busy', 409)
            plan = self.plans.pop(token, None)
            if not plan or plan['expires'] <= self.clock():
                raise LibraryError('voice_cleanup_plan_expired', 409)
            folder = self._folder(plan['collection'])
            removed, skipped, size = 0, 0, 0
            if not folder.exists():
                return {'deleted': 0, 'skipped': len(plan['files']), 'bytes': 0}
            fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                for name, fingerprint in plan['files']:
                    try:
                        current = os.stat(name, dir_fd=fd, follow_symlinks=False)
                        if name in self.reading or not stat.S_ISREG(current.st_mode) or self._fingerprint(current) != fingerprint:
                            skipped += 1
                            continue
                        os.unlink(name, dir_fd=fd)
                        removed += 1
                        size += current.st_size
                        if plan['collection'] == 'generated':
                            sidecar = str(Path(name).with_suffix('.json'))
                            with contextlib.suppress(FileNotFoundError):
                                if stat.S_ISREG(os.stat(sidecar, dir_fd=fd, follow_symlinks=False).st_mode):
                                    os.unlink(sidecar, dir_fd=fd)
                    except FileNotFoundError:
                        skipped += 1
            finally:
                os.close(fd)
            return {'deleted': removed, 'skipped': skipped, 'bytes': size}

    def due(self):
        with self.lock:
            when = self.settings.get('next_cleanup_at')
            if not self.settings['auto_delete'] or when is None or self.clock() < when or self.busy():
                return None
            result = self.delete(self.plan(older_days=self.settings['retention_days'])['plan_id'])
            self.settings['last_cleanup'] = {**result, 'at': self.clock()}
            self.settings.pop('last_cleanup_error',None)
            now = datetime.fromtimestamp(self.clock(), ZONE)
            hour, minute = map(int, self.settings['cleanup_time'].split(':'))
            next_time = now.replace(hour=hour, minute=minute, second=0, microsecond=0)+timedelta(days=1)
            self.settings['next_cleanup_at'] = next_time.timestamp()
            self._write_settings()
            return result

    def audio(self, name):
        if not AUDIO.fullmatch(name):
            raise LibraryError('invalid_voice_id')
        file = self.outputs / name
        if file.is_symlink() or not file.is_file():
            raise LibraryError('voice_file_missing', 404)
        return file
