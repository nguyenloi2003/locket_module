"""Small private Photobooth service; deploy behind an HTTPS reverse proxy.

Set PHOTOBOOTH_TOKEN and PHOTOBOOTH_PUBLIC_URL before starting. Locket account
headers are never needed. Results and shots expire in a local SQLite database.
"""
import hmac
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from io import BytesIO
import json
import os
from pathlib import Path
import re
import threading
import time
import urllib.parse
import urllib.request
import uuid

from compositor import CompositionError,compose,decode_photo,read_frames
from installer import install_key,install_resource,setup_page
from storage import PhotoStore

MAX_BYTES=12*1024*1024
LOCK=threading.RLock()
STORE=None

def get_store():
    global STORE
    with LOCK:
        if STORE is None:
            STORE=PhotoStore(Path(os.environ.get('PHOTOBOOTH_DATA_DIR','runtime-data'))/'photobooth.sqlite3')
        return STORE

FRAMES=read_frames()
TOKEN=os.environ.get('PHOTOBOOTH_TOKEN','')

def public_url(environ):
    explicit=environ.get('PHOTOBOOTH_PUBLIC_URL') or environ.get('RENDER_EXTERNAL_URL')
    if explicit:return explicit.rstrip('/')
    # Northflank supplies the public hostname for a service with one public port.
    # Never derive installation links from untrusted Host/X-Forwarded-Host input.
    host=environ.get('NF_HOSTS','').strip()
    if re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}',host):
        return 'https://'+host
    return ''

PUBLIC_URL=public_url(os.environ)
IMAGE_HOSTS=set(x.strip().lower() for x in os.environ.get('PHOTOBOOTH_IMAGE_HOSTS','firebasestorage.googleapis.com,storage.googleapis.com').split(',') if x.strip())
SAFE_KEY=re.compile(r'^[A-Za-z0-9_-]{8,100}$')

class DownloadError(ValueError):
    pass

def validate_image_url(url):
    if not isinstance(url,str) or len(url)>12000:
        raise DownloadError('invalid_image_url')
    parsed=urllib.parse.urlsplit(url)
    if parsed.scheme!='https' or parsed.username or parsed.password or parsed.port not in (None,443) or (parsed.hostname or '').lower() not in IMAGE_HOSTS:
        raise DownloadError('image_host_not_allowed')
    return url

class RestrictedRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        validate_image_url(newurl)
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def download_photo(url):
    validate_image_url(url)
    request=urllib.request.Request(url,headers={'User-Agent':'LocketPhotobooth/1.0','Accept':'image/*'})
    # No Authorization/Cookie from Locket is forwarded.
    with urllib.request.build_opener(RestrictedRedirect()).open(request,timeout=15) as response:
        if int(response.headers.get('Content-Length','0'))>MAX_BYTES:
            raise DownloadError('image_too_large')
        raw=response.read(MAX_BYTES+1)
        if len(raw)>MAX_BYTES:
            raise DownloadError('image_too_large')
    return decode_photo(raw)

def cleanup():
    get_store().cleanup()

def accept_shot(payload,downloader=None):
    frame_id=payload.get('frameId')
    if frame_id not in FRAMES:
        raise CompositionError('unknown_frame')
    for field in ('sessionId','requestId'):
        if not isinstance(payload.get(field),str) or not SAFE_KEY.fullmatch(payload[field]):
            raise CompositionError('invalid_'+('session_id' if field=='sessionId' else 'request_id'))
    return get_store().accept(payload,FRAMES[frame_id],downloader or download_photo,PUBLIC_URL)

class Handler(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'

    def setup(self):
        super().setup()
        self.connection.settimeout(20)

    def log_message(self,*args):
        # Do not log signed input URLs, request bodies, or output URLs.
        pass

    def send_json(self,status,payload):
        raw=json.dumps(payload,separators=(',',':')).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(raw)))
        self.send_header('Cache-Control','no-store')
        if status>=400:
            self.close_connection=True
            self.send_header('Connection','close')
        self.end_headers();self.wfile.write(raw)

    def send_resource(self,body,content_type):
        raw=body.encode('utf-8') if isinstance(body,str) else body
        self.send_response(200)
        self.send_header('Content-Type',content_type)
        self.send_header('Content-Length',str(len(raw)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Robots-Tag','noindex, nofollow')
        self.end_headers();self.wfile.write(raw)

    def authorized(self):
        return hmac.compare_digest(self.headers.get('Authorization',''),'Bearer '+TOKEN)

    def do_GET(self):
        path=urllib.parse.urlsplit(self.path).path
        if path=='/health':
            return self.send_json(200,{'service':'locket-photobooth','frames':len(FRAMES),'version':1})
        cleanup()
        if path=='/':
            return self.send_resource(setup_page(),'text/html; charset=utf-8')
        if path.startswith('/locket-photobooth-status'):
            return self.send_resource('SHADOWROCKET_HOOK_NOT_APPLIED\nServer is awake. Enable the Photobooth module and HTTPS decryption for this hostname.','text/plain; charset=utf-8')
        private=re.fullmatch(r'/install/([0-9a-f]{64})/(Locket-Photobooth\.module|photobooth\.js|force\.js)',path)
        if private and len(TOKEN)>=24 and hmac.compare_digest(private[1],install_key(TOKEN)):
            body,kind=install_resource(private[2],PUBLIC_URL,TOKEN)
            return self.send_resource(body,kind)
        match=re.fullmatch(r'/results/([0-9a-f]{32})\.jpg',path)
        if match:
            body=get_store().result(match[1])
            if body is not None:
                self.send_response(200)
                self.send_header('Content-Type','image/jpeg')
                self.send_header('Content-Length',str(len(body)))
                self.send_header('Cache-Control','no-store')
                self.send_header('X-Content-Type-Options','nosniff')
                self.end_headers();self.wfile.write(body)
                return
        self.send_json(404,{'error':'not_found'})

    def do_POST(self):
        path=urllib.parse.urlsplit(self.path).path
        if path not in ('/v1/shot','/v1/install'):
            return self.send_json(404,{'error':'not_found'})
        if not TOKEN or not self.authorized():
            return self.send_json(401,{'error':'unauthorized'})
        if path=='/v1/install':
            # No request body is needed. Close rather than leaving unread bytes.
            self.close_connection=True
            return self.send_json(200,{'moduleUrl':PUBLIC_URL+'/install/'+install_key(TOKEN)+'/Locket-Photobooth.module'})
        if self.headers.get('Transfer-Encoding'):
            return self.send_json(400,{'error':'transfer_encoding_not_supported'})
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=20000:
                return self.send_json(413,{'error':'invalid_body_size'})
            payload=json.loads(self.rfile.read(size))
            if not isinstance(payload,dict):
                raise CompositionError('invalid_body')
            if payload.get('reset') is True:
                get_store().reset(payload.get('sessionId'))
                return self.send_json(200,{'reset':True})
            self.send_json(200,accept_shot(payload))
        except (CompositionError,DownloadError) as exc:
            self.send_json(400,{'error':str(exc)})
        except (ValueError,json.JSONDecodeError):
            self.send_json(400,{'error':'invalid_body'})
        except Exception:
            self.send_json(502,{'error':'image_processing_failed'})

def housekeeping():
    while True:
        time.sleep(60);cleanup()

if __name__=='__main__':
    parsed=urllib.parse.urlsplit(PUBLIC_URL)
    if len(TOKEN)<24 or parsed.scheme!='https' or not parsed.netloc or parsed.username or parsed.query or parsed.fragment or parsed.path not in ('','/'):
        raise SystemExit('Set PHOTOBOOTH_TOKEN (24+ characters) and PHOTOBOOTH_PUBLIC_URL (HTTPS origin).')
    threading.Thread(target=housekeeping,daemon=True).start()
    host=os.environ.get('PHOTOBOOTH_BIND','127.0.0.1')
    port=int(os.environ.get('PORT','8080'))
    print('Photobooth backend listening; place behind HTTPS reverse proxy.',flush=True)
    ThreadingHTTPServer((host,port),Handler).serve_forever()
