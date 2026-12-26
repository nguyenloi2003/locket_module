"""Embed an original tiny color chart; no network or image dependencies at runtime."""
import base64
from io import BytesIO
from pathlib import Path
from PIL import Image

path=Path(__file__).resolve().parents[1]/'photobooth-local-probe.js'
image=Image.new('RGB',(2,2))
image.putdata([(239,68,68),(34,197,94),(59,130,246),(234,179,8)])
out=BytesIO();image.save(out,format='PNG')
text=path.read_text(encoding='utf-8')
if '__PNG_FIXTURE__' in text:
    path.write_text(text.replace('__PNG_FIXTURE__',base64.b64encode(out.getvalue()).decode('ascii')),encoding='utf-8')
upstream=path.parent/'probe/color-chart.png'
upstream.parent.mkdir(exist_ok=True)
Image.new('RGB',(1,1),(128,128,128)).save(upstream)
