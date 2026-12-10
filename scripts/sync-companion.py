#!/usr/bin/env python3
"""Atomically sync Companion files without touching any mapped native/managed plugin."""
from pathlib import Path
import shutil
root=Path(__file__).resolve().parents[1]
destination=root.parent/'macos-probe/game/BepInEx/plugins/companion'
for source in (root/'companion').rglob('*'):
 if not source.is_file() or any(p=='node_modules' or p.startswith('.test-') for p in source.parts):continue
 target=destination/source.relative_to(root/'companion');target.parent.mkdir(parents=True,exist_ok=True)
 temporary=target.with_name(target.name+'.new');shutil.copy2(source,temporary);temporary.replace(target)
print('Companion 文件已同步。运行中的服务需重启以读取代码；未覆盖插件 DLL/dylib。')
