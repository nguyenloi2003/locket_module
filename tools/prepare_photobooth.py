"""Replace dead Photobooth assets; keep existing filter IDs and non-PB entries."""
import argparse
from io import BytesIO
import json
from pathlib import Path
import urllib.request

from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
SOURCE_REPO='anhtuan1402/aqua-patches'
SOURCE_REF='locket-frames'
MAPPING=[
    ('frame_berry_days','008.webp','Nơ hồng','#EAB0C6'),
    ('frame_happy_snap','038.webp','Locket đen','#303038'),
    ('frame_sky_diary','075.webp','Instagram','#94B9DD'),
    ('photobooth_4cut','058.webp','Locket vàng','#E6B54B'),
    ('photobooth_cute','367.webp','Hello Kitty hồng','#E99BBB'),
    ('pb_holo_4cut','180.webp','Matcha Latte','#A3BA88'),
    ('pb_scrapbook_ripped_4cut','230.webp','My Melody','#D5A5C6'),
    ('pb_ripped_paper_4cut','166.webp','Sinh nhật bóng bay','#C8AFD1'),
    ('pb_denim_ripped_2x2','251.webp','Denim 4 ô','#88A8C8'),
    ('frame_classic_pb','272.webp','Thư Giáng Sinh','#8CA896'),
]

def get(url):
    req=urllib.request.Request(url,headers={'User-Agent':'LocketPhotoboothRepair/1.0'})
    with urllib.request.urlopen(req,timeout=30) as res:
        return res.read()

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--ref',default='codex/photobooth-repair',help='Branch used by published raw URLs')
    args=parser.parse_args()
    metadata_url='https://raw.githubusercontent.com/'+SOURCE_REPO+'/b36ae1079afcb169758ea97b85b2023b71144a2e/patches/src/main/resources/locket/elingo/frames.json'
    metadata=json.loads(get(metadata_url))
    lookup={x['file']:x for x in metadata}
    commit=json.loads(get(f'https://api.github.com/repos/{SOURCE_REPO}/commits/{SOURCE_REF}'))['sha']
    dest=ROOT/'assets/photobooth'
    dest.mkdir(parents=True,exist_ok=True)
    entries=[]
    for ident,file,label,color in MAPPING:
        source=f'https://raw.githubusercontent.com/{SOURCE_REPO}/{commit}/elingo/{file}'
        original=get(source)
        image=Image.open(BytesIO(original)).convert('RGBA')
        image.save(dest/(ident+'.png'),optimize=True)
        thumb=image.copy();thumb.thumbnail((240,320))
        thumb.save(dest/(ident+'-thumb.png'),optimize=True)
        cells=lookup[file]['cells']
        if len(cells)!=4:
            raise ValueError('Expected exactly four cells: '+file)
        entries.append({'id':ident,'name':'Photobooth '+label,'color':color,'image':'assets/photobooth/'+ident+'.png','thumbnail':'assets/photobooth/'+ident+'-thumb.png','width':image.width,'height':image.height,'cells':cells,'source':source,'sourceName':lookup[file]['name']})
    manifest={'version':1,'sourceRepo':SOURCE_REPO,'sourceCommit':commit,'frames':entries}
    (dest/'frames.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    force=ROOT/'force.js'
    text=force.read_text(encoding='utf-8')
    start=text.index('[',text.index('var customPhotoboothFilters'))
    catalog,end=json.JSONDecoder().raw_decode(text[start:])
    by_id={x['id']:x for x in entries}
    base='https://raw.githubusercontent.com/nguyenloi2003/locket_module/refs/heads/'+args.ref+'/'
    replaced=[]
    for item in catalog:
        if item.get('category')!='Photobooth':
            continue
        entry=by_id[item['id']]
        image_url=base+entry['image']
        icon_url=base+entry['thumbnail']
        item['name']=entry['name']
        for key in ['imageUrl','overlayImageUrl','overlayImageURL']:
            item[key]=image_url
        item['iconUrl']=icon_url
        for key in ['url','iconUrl','remoteImage']:
            item.setdefault('icon',{})[key]=icon_url
        item['tintColor']=entry['color']
        item['colors']=[entry['color'],'#FFFFFF']
        item['captureButtonColors']=[entry['color'],'#FFFFFF']
        replaced.append(item['id'])
    assert set(replaced)==set(by_id)
    # Replace only PB object spans; preserve formatting of unrelated catalog entries.
    cursor=start+1
    replacements=[]
    decoder=json.JSONDecoder()
    for item in catalog:
        while text[cursor].isspace() or text[cursor]==',':
            cursor+=1
        _,used=decoder.raw_decode(text[cursor:])
        if item.get('category')=='Photobooth':
            replacements.append((cursor,cursor+used,json.dumps(item,ensure_ascii=False)))
        cursor+=used
    for left,right,replacement in reversed(replacements):
        text=text[:left]+replacement+text[right:]
    force.write_text(text,encoding='utf-8',newline='\n')
    module=ROOT/'locketv3.module'
    module_text=module.read_text(encoding='utf-8').replace('force.js?v=diag-refresh-off-1','force.js?v=photobooth-assets-20261226-1')
    module.write_text(module_text,encoding='utf-8',newline='\n')
    print(json.dumps({'replaced':len(replaced),'sourceCommit':commit,'assetRef':args.ref,'assets':str(dest)},ensure_ascii=False))

if __name__=='__main__':
    main()
