#!/usr/bin/env python3
"""Inspect originals and create sampled contact sheets for description only."""
import hashlib,json,unicodedata
from pathlib import Path
from PIL import Image,ImageDraw,ImageOps
ROOT=Path(__file__).resolve().parents[1]/'private-source/meme-packs'
def clean(s):return ''.join(c for c in unicodedata.normalize('NFKC',s) if unicodedata.category(c)!='Cf')
def main():
 d=json.loads((ROOT/'catalog.json').read_text());assets={};repos={r['repo']:r for r in d['repositories']}
 for x in d['selected']:
  raw=Path(x['local']).read_bytes();assert hashlib.sha256(raw).hexdigest()==x['sha256']
  with Image.open(x['local']) as im:fmt=im.format;w,h=im.size;frames=getattr(im,'n_frames',1)
  a=assets.setdefault(x['sha256'],{'id':x['sha256'],'path':x['local'],'mime':Image.MIME[fmt],'bytes':len(raw),'width':w,'height':h,'frames':frames,'animated':frames>1,'sources':[],'categories':[]})
  repo=repos[x['repo']];categories={clean(k):v['description'] for k,v in repo['manifest']['categories'].items()}
  aliases=[e['path'] for e in repo['entries'] if e['sha']==x['sha']]
  a['sources'].append({'repo':x['repo'],'commit':x['commit'],'pack':repo['manifest']['name'],'pack_id':repo['manifest']['id'],'paths':aliases,'license':repo['manifest'].get('license'),'url':x['url']})
  for p in aliases:
   key=clean(p.split('/')[1]);tag={'key':key,'description':categories.get(key,'分类用途待核对')}
   if tag not in a['categories']:a['categories'].append(tag)
 ordered=sorted(assets.values(),key=lambda a:(not a['animated'],not any('deepseek' in s['repo'] for s in a['sources']),a['id']))
 batches=[];out=ROOT/'inspection';out.mkdir(exist_ok=True)
 for start in range(0,len(ordered),6):
  rows=ordered[start:start+6];sheet=Image.new('RGB',(1080,6*180),'#eeeef4');draw=ImageDraw.Draw(sheet)
  for index,a in enumerate(rows):
   a['label']=start+index+1;draw.text((6,index*180+4),str(a['label'])+'  '+','.join(c['key'] for c in a['categories']),fill='black')
   with Image.open(a['path']) as im:
    for j,frame in enumerate(sorted(set([0,a['frames']//2,max(0,a['frames']-1)]))):
     im.seek(frame);pic=im.convert('RGBA');thumb=Image.new('RGBA',pic.size,'white');thumb.alpha_composite(pic);thumb=ImageOps.contain(thumb.convert('RGB'),(340,150));sheet.paste(thumb,(j*355+5+(340-thumb.width)//2,index*180+25))
  file=out/f'batch-{start//6:02d}.png';sheet.save(file)
  batches.append({'file':str(file),'assets':[{'label':a['label'],'id':a['id'],'animated':a['animated']} for a in rows]})
 result={'repositories':[{k:v for k,v in r.items() if k not in {'entries'}} for r in d['repositories']],'assets':ordered,'batches':batches,'persona':d['persona']}
 (ROOT/'prepared.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
 print(json.dumps({'assets':len(ordered),'animated':sum(a['animated'] for a in ordered),'bytes':sum(a['bytes'] for a in ordered),'larger_than_6mb':sum(a['bytes']>6*1024*1024 for a in ordered),'sheets':len(batches)},ensure_ascii=False))
if __name__=='__main__':main()
