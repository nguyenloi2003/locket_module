"""Deterministic photo/frame composition using Aqua's normalized cell layout.

No camera control or AI inference. The service receives shots taken by Locket.
"""
from io import BytesIO
import json
from pathlib import Path
import warnings

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT=Path(__file__).resolve().parents[1]
Image.MAX_IMAGE_PIXELS=30_000_000

class CompositionError(ValueError):
    pass

def read_frames():
    manifest=json.loads((ROOT/'assets/photobooth/frames.json').read_text(encoding='utf-8'))
    return {f['id']:f for f in manifest['frames']}

def decode_photo(raw):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error',Image.DecompressionBombWarning)
            with Image.open(BytesIO(raw)) as original:
                if original.width*original.height>Image.MAX_IMAGE_PIXELS:
                    raise CompositionError('photo_too_large')
                photo=ImageOps.exif_transpose(original).convert('RGB')
                photo.thumbnail((2048,2048),Image.Resampling.LANCZOS)
                return photo
    except CompositionError:
        raise
    except (OSError,ValueError,Image.DecompressionBombWarning,Image.DecompressionBombError) as exc:
        raise CompositionError('invalid_photo') from exc

def compose(frame,shots,*,progress=False):
    cells=frame['cells']
    if not shots or len(shots)>len(cells) or (not progress and len(shots)!=len(cells)):
        raise CompositionError('expected_'+str(len(cells))+'_distinct_shots')
    image_path=(ROOT/frame['image']).resolve()
    asset_root=(ROOT/'assets/photobooth').resolve()
    if not image_path.is_relative_to(asset_root):
        raise CompositionError('invalid_frame_path')
    with Image.open(image_path) as source:
        overlay=source.convert('RGBA')
    width=1080
    height=max(1080,round(width*overlay.height/overlay.width))
    overlay=overlay.resize((width,height),Image.Resampling.LANCZOS)
    canvas=Image.new('RGBA',(width,height),(25,25,30,255))
    for i,(x,y,w,h) in enumerate(cells):
        left=max(0,round(x*width)-3);top=max(0,round(y*height)-3)
        right=min(width,round((x+w)*width)+3);bottom=min(height,round((y+h)*height)+3)
        if right<=left or bottom<=top:
            raise CompositionError('invalid_frame_cell')
        if i<len(shots):
            fitted=ImageOps.fit(shots[i].convert('RGB'),(right-left,bottom-top),method=Image.Resampling.LANCZOS)
            canvas.paste(fitted,(left,top))
        else:
            draw=ImageDraw.Draw(canvas)
            draw.rectangle((left,top,right,bottom),fill=(45,46,54,255))
            draw.text(((left+right)//2,(top+bottom)//2),str(i+1),fill='white',anchor='mm',font=ImageFont.load_default(size=60))
    canvas.alpha_composite(overlay)
    output=canvas.convert('RGB')
    if progress:
        # A progress card, not a fake successful four-shot result.
        card=Image.new('RGB',(width,height+150),(18,19,24))
        card.paste(output,(0,0))
        draw=ImageDraw.Draw(card)
        draw.text((width//2,height+43),f"Da nhan {len(shots)}/{len(cells)} anh",anchor='mm',fill='white',font=ImageFont.load_default(size=35))
        draw.text((width//2,height+100),'Bam X, giu nguyen khung, chup anh tiep theo',anchor='mm',fill='#CACBD2',font=ImageFont.load_default(size=26))
        output=card
    stream=BytesIO()
    output.save(stream,format='JPEG',quality=92,optimize=True)
    return stream.getvalue()
