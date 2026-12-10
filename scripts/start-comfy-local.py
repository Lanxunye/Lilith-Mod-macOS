#!/usr/bin/env python3
"""Start the already installed local ComfyUI; never install nodes, models or updates."""
import argparse,json,os,urllib.request
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--installation',type=Path,default=Path.home()/'ComfyUI-Installs/ComfyUI (1)');a=p.parse_args()
try:
 info=json.load(urllib.request.urlopen('http://127.0.0.1:8188/system_stats',timeout=2))
 if 'system' in info:
  print('本机 ComfyUI 已在 127.0.0.1:8188 运行。');raise SystemExit(0)
except (OSError,ValueError):pass
root=a.installation/'ComfyUI';python=root/'.venv/bin/python'
if not python.is_file() or not (root/'main.py').is_file():raise SystemExit('未找到已有 ComfyUI；请用 --installation 指定安装目录。不会自动下载。')
os.chdir(root)
os.execv(str(python),[str(python),'main.py','--listen','127.0.0.1','--port','8188','--disable-all-custom-nodes','--disable-api-nodes','--preview-method','none'])
