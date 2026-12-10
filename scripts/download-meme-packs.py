#!/usr/bin/env python3
"""Fetch pinned public meme assets as data only; never execute repository files."""
import concurrent.futures,hashlib,json,time,urllib.request,urllib.parse,subprocess
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]/'private-source/meme-packs'
REPOS=['astrbot-deepseek-meme-pack','astrbot-Aemeath-meme-pack','astrbot-Phoebe-meme-pack']
EXT={'.png','.jpg','.jpeg','.gif','.webp','.apng'}
def get(url):
    for attempt in range(4):
        try:
            return subprocess.check_output(['/usr/bin/curl','--fail','--silent','--show-error','--location','--proto','=https','--max-time','45','--max-filesize',str(24*1024*1024),'--header','User-Agent: Lilith-local-meme-import/1','--header','Accept: application/vnd.github+json',url])
        except Exception:
            if attempt==3:raise
            time.sleep(1+attempt)
def js(url):return json.loads(get(url).decode('utf-8-sig'))
def save(file,raw):
    file.parent.mkdir(parents=True,exist_ok=True)
    if file.exists():
        if file.read_bytes()!=raw:raise ValueError('existing_file_changed:'+str(file))
    else:file.write_bytes(raw)
def download(item):
    repo,commit,entry=item;url=f'https://raw.githubusercontent.com/shirachino/{repo}/{commit}/'+urllib.parse.quote(entry['path'])
    file=ROOT/repo/'blobs'/(entry['sha']+Path(entry['path']).suffix.lower())
    raw=file.read_bytes() if file.exists() else get(url)
    if len(raw)>24*1024*1024:raise ValueError('asset_too_large')
    digest=hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()
    if digest!=entry['sha']:raise ValueError('git_blob_hash_mismatch')
    save(file,raw)
    return {**entry,'repo':repo,'commit':commit,'local':str(file),'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw),'url':url}
def main():
    ROOT.mkdir(parents=True,exist_ok=True);catalog={'at':time.time(),'repositories':[],'selected':[]}
    jobs=[]
    for repo in REPOS:
        base='https://api.github.com/repos/shirachino/'+repo
        commit=js(base+'/commits/main')['sha'];tree=js(base+'/git/trees/'+commit+'?recursive=1')
        if tree.get('truncated'):raise ValueError('truncated_tree')
        manifest_raw=get(f'https://raw.githubusercontent.com/shirachino/{repo}/{commit}/manifest.json');manifest=json.loads(manifest_raw.decode('utf-8-sig'))
        save(ROOT/repo/'manifest.json',manifest_raw);save(ROOT/repo/'tree.json',json.dumps(tree,ensure_ascii=False,indent=2).encode())
        entries=[e for e in tree['tree'] if e['type']=='blob' and e['path'].startswith('memes/') and Path(e['path']).suffix.lower() in EXT]
        record={'repo':repo,'commit':commit,'manifest':manifest,'entries':entries,'categories':len(manifest['categories']),'image_entries':len(entries),'unique_blobs':len({e['sha'] for e in entries})}
        catalog['repositories'].append(record)
        candidates=[e for e in entries if repo==REPOS[0] or Path(e['path']).suffix.lower() in {'.gif','.webp','.apng'}]
        # Preserve all category aliases, download each Git blob only once.
        unique={}
        for e in candidates:unique.setdefault(e['sha'],e)
        jobs.extend((repo,commit,e) for e in unique.values())
        print(json.dumps({k:v for k,v in record.items() if k not in {'manifest','entries'}},ensure_ascii=False),flush=True)
    jobs.sort(key=lambda j:(Path(j[2]['path']).suffix.lower() not in {'.gif','.webp','.apng'},j[0]!=REPOS[0]))
    # Finish animated-format candidates first, before the remaining fish pack.
    for animated in [True,False]:
        batch=[j for j in jobs if (Path(j[2]['path']).suffix.lower() in {'.gif','.webp','.apng'})==animated]
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            for row in pool.map(download,batch):catalog['selected'].append(row)
        print(json.dumps({'phase':'animated_formats' if animated else 'fish_static','downloaded':len(batch)}),flush=True)
    # Source prompt is read-only reference data.
    repo='astrbot-persona-prompts';commit=js('https://api.github.com/repos/shirachino/'+repo+'/commits/main')['sha']
    name='deepseek/大肥鱼群友提示词 Beta.docx';raw=get(f'https://raw.githubusercontent.com/shirachino/{repo}/{commit}/'+urllib.parse.quote(name))
    target=ROOT/repo/name;save(target,raw)
    catalog['persona']={'repo':repo,'commit':commit,'path':name,'local':str(target),'sha256':hashlib.sha256(raw).hexdigest()}
    save(ROOT/'catalog.json',json.dumps(catalog,ensure_ascii=False,indent=2).encode())
    print(json.dumps({'downloaded_unique':len(catalog['selected']),'persona_downloaded':True}),flush=True)
if __name__=='__main__':main()
