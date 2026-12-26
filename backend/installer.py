"""Private installer links derived from the service's own secret, never Locket auth."""
import hashlib
import hmac
import json
from pathlib import Path
import re

ROOT=Path(__file__).resolve().parents[1]
# Public assets are pinned independently of the private service configuration.
ASSET_COMMIT='c9cc607b7a971a2a59c7896bd2c4d89b5a8c3468'
CDN='https://cdn.jsdelivr.net/gh/nguyenloi2003/locket_module@'+ASSET_COMMIT+'/'

def install_key(token):
    return hmac.new(token.encode(),b'locket-photobooth-private-installer-v1',hashlib.sha256).hexdigest()

def install_resource(name,origin,token):
    script_url=origin+'/install/'+install_key(token)+'/photobooth.js?v=pb-contract-v3'
    if name=='force.js':
        return (ROOT/name).read_text(encoding='utf-8'),'application/javascript; charset=utf-8'
    if name=='photobooth.js':
        source=(ROOT/name).read_text(encoding='utf-8')
        source=source.replace('var PB_BACKEND_URL = "";', 'var PB_BACKEND_URL = '+json.dumps(origin)+';',1)
        source=source.replace('var PB_BACKEND_TOKEN = "";', 'var PB_BACKEND_TOKEN = '+json.dumps(token)+';',1)
        return source,'application/javascript; charset=utf-8'
    source=(ROOT/'locketv3.module').read_text(encoding='utf-8')
    source=re.sub(r'https://raw\.githubusercontent\.com/nguyenloi2003/locket_module/refs/heads/[^\s,]+/(force\.js|header\.js|locketfix\.js)(?:\?[^\s,]+)?',lambda m:CDN+m[1],source)
    source=re.sub(r'https://raw\.githubusercontent\.com/[^\s,]+/photobooth\.js(?:\?[^\s,]+)?',lambda _:script_url,source)
    source=source.replace(CDN+'force.js',origin+'/install/'+install_key(token)+'/force.js?v=rc-smiley-v3')
    # Status is a real upstream HTTP 200 and a response hook, not a fake CDN URL.
    status_pattern='^'+re.escape(origin).replace('/',r'\/')+r'\/locket-photobooth-status(?:\/reset)?(?:\?json(?:=1)?)?$'
    lines=[]
    for line in source.splitlines():
        if line.startswith('# locket_rc ='):
            continue
        if line.startswith('locket_pb_status ='):
            line='locket_pb_status = type=http-response, pattern='+status_pattern+', script-path='+script_url+', requires-body=true, timeout=10'
        if line.startswith('hostname ='):
            from urllib.parse import urlsplit
            line+=', '+urlsplit(origin).hostname
        lines.append(line)
    return '#!name=Locket Photobooth Server\n#!desc=Ban thu nghiem 4 anh; link module rieng, khong chia se.\n'+'\n'.join(lines)+'\n','text/plain; charset=utf-8'

def setup_page():
    return '''<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Locket Photobooth</title>
<style>body{font:16px system-ui;max-width:640px;margin:40px auto;padding:0 20px;line-height:1.6;background:#101827;color:#f1f5f9}input,button{box-sizing:border-box;width:100%;padding:14px;font:inherit;margin:8px 0;border-radius:8px}button{background:#8b5cf6;color:white;border:0;cursor:pointer}a{color:#c4b5fd;overflow-wrap:anywhere}small{color:#cbd5e1}#result{white-space:pre-wrap}</style>
<h1>Locket Photobooth</h1><p>Máy chủ đã thức. Có 10 khung ghép 4 ảnh. Tích hợp với Locket trên iPhone vẫn cần được kiểm chứng.</p>
<p>Đây là trang thiết lập một lần. Bản dùng hàng ngày cần hosting không ngủ và ổ đĩa bền vững; Render Free chỉ dành cho thử nghiệm, có thể timeout khi đang thức lại.</p>
<label for="token">Token riêng của bộ ghép</label><input id="token" type="password" autocomplete="off" placeholder="PHOTOBOOTH_TOKEN trong Render → Environment">
<small>Không nhập token hay mật khẩu Locket. Token chỉ gửi tới máy chủ đang mở, không lưu trong trình duyệt.</small>
<button id="install">Lấy link module riêng</button><p id="result" role="status"></p>
<p>Link module chứa quyền sử dụng bộ ghép: giữ riêng, không đăng lên GitHub. Đổi PHOTOBOOTH_TOKEN trong Render để thu hồi link cũ.</p>
<p>Ảnh nguồn được lưu tạm trong SQLite tối đa 10 phút không hoạt động; ảnh ghép tối đa 1 giờ. Ai có URL ảnh có thể xem trong thời gian đó. Giữ được dữ liệu qua restart cần ổ đĩa bền vững của hosting.</p>
<script>document.getElementById('install').onclick=async()=>{const out=document.getElementById('result'),input=document.getElementById('token');out.textContent='Đang tạo link…';try{const response=await fetch('/v1/install',{method:'POST',headers:{Authorization:'Bearer '+input.value}});input.value='';if(!response.ok)throw Error('Token không đúng hoặc máy chủ chưa sẵn sàng.');const data=await response.json();out.textContent='Thêm URL sau trong Shadowrocket → Module → dấu +. Link riêng của bạn: ';const a=document.createElement('a');a.href=data.moduleUrl;a.textContent=data.moduleUrl;out.append(a);}catch(e){out.textContent=e.message;}};</script></html>'''
