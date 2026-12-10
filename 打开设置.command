#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
/usr/bin/python3 - "$ROOT" <<'PY'
import json,os,subprocess,sys
from pathlib import Path
from urllib.parse import quote
try:
    runtime=json.loads((Path(sys.argv[1]).parent/'macos-probe/user-data/mod/LilithAI/runtime.json').read_text())
    os.kill(int(runtime['pid']),0)
    url=f'http://127.0.0.1:{int(runtime["port"])}/ui/settings#token={quote(runtime["token"])}'
    subprocess.run(['/usr/bin/open',url],check=True)
except (OSError,ValueError,KeyError,subprocess.CalledProcessError):
    raise SystemExit('请先启动 macOS Mod 开发版。')
PY
