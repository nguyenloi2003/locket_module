"""Small private Photobooth service; deploy behind an HTTPS reverse proxy.

Set PHOTOBOOTH_TOKEN and PHOTOBOOTH_PUBLIC_URL before starting. Locket account
headers are never needed. Results expire; uploaded source images stay in RAM.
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

MAX_BYTES=12*1024*1024
MAX_SESSIONS=8
MAX_RESULTS=64
SESSION_TTL=600
RESULT_TTL=3600
LOCK=threading.RLock()
SESSIONS={}
RESULTS={}
FRAMES=read_frames()
TOKEN=os.environ.get('PHOTOBOOTH_TOKEN','')
PUBLIC_URL=os.environ.get('PHOTOBOOTH_PUBLIC_URL',os.environ.get('RENDER_EXTERNAL_URL','')).rstrip('/')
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
    now=time.time()
    with LOCK:
        for key in list(SESSIONS):
            if now-SESSIONS[key]['updated']>SESSION_TTL:
                del SESSIONS[key]
        for key in list(RESULTS):
            if now-RESULTS[key]['created']>RESULT_TTL:
                del RESULTS[key]

def accept_shot(payload,downloader=download_photo):
    frame_id=payload.get('frameId')
    session_id=payload.get('sessionId')
    request_id=payload.get('requestId')
    if frame_id not in FRAMES:
        raise CompositionError('unknown_frame')
    if not isinstance(session_id,str) or not SAFE_KEY.fullmatch(session_id):
        raise CompositionError('invalid_session_id')
    if not isinstance(request_id,str) or not SAFE_KEY.fullmatch(request_id):
        raise CompositionError('invalid_request_id')
    key=(session_id,frame_id)
    cleanup()
    with LOCK:
        current=SESSIONS.get(key)
        if current and current['lastRequestId']==request_id:
            return current['lastResponse']
    photo=downloader(payload.get('imageUrl'))
    with LOCK:
        current=SESSIONS.get(key)
        if current and current['lastRequestId']==request_id:
            return current['lastResponse']
        if current and current['complete']:
            current=None
        if current is None:
            if key not in SESSIONS and len(SESSIONS)>=MAX_SESSIONS:
                raise CompositionError('too_many_sessions')
            current={'shots':[],'updated':time.time(),'complete':False,'lastRequestId':None}
        shots=current['shots']+[photo]
        complete=len(shots)==len(FRAMES[frame_id]['cells'])
        encoded=compose(FRAMES[frame_id],shots,progress=not complete)
        if len(RESULTS)>=MAX_RESULTS:
            oldest=min(RESULTS,key=lambda k:RESULTS[k]['created'])
            del RESULTS[oldest]
        image_id=uuid.uuid4().hex
        RESULTS[image_id]={'body':encoded,'created':time.time()}
        result={'version':1,'frameId':frame_id,'received':len(shots),'required':4,'complete':complete,'outputUrl':PUBLIC_URL+'/results/'+image_id+'.jpg'}
        current.update({'shots':[] if complete else shots,'updated':time.time(),'complete':complete,'lastRequestId':request_id,'lastResponse':result})
        SESSIONS[key]=current
        return result

class Handler(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'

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
        cleanup()
        path=urllib.parse.urlsplit(self.path).path
        if path=='/health':
            return self.send_json(200,{'service':'locket-photobooth','frames':len(FRAMES),'version':1})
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
            with LOCK:
                result=RESULTS.get(match[1])
                body=result['body'] if result else None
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
                session=payload.get('sessionId')
                with LOCK:
                    for key in list(SESSIONS):
                        if key[0]==session:
                            del SESSIONS[key]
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
