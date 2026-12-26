"""HTTP-level deployment checks. Uses generated photos, never a Locket account."""
from contextlib import contextmanager
from http.client import HTTPConnection
from io import BytesIO
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'backend'))
import installer
import server

TOKEN='test-only-token-never-use-for-a-real-deployment'
ORIGIN='https://photos.example.com'

class HostingTests(unittest.TestCase):
    def setUp(self):
        self.saved_token,self.saved_origin=server.TOKEN,server.PUBLIC_URL
        server.TOKEN,server.PUBLIC_URL=TOKEN,ORIGIN
        self.previous_store=server.STORE;self.storage_dir=tempfile.TemporaryDirectory();server.STORE=server.PhotoStore(Path(self.storage_dir.name)/'test.sqlite3')
        self.http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        self.thread=threading.Thread(target=self.http.serve_forever,daemon=True)
        self.thread.start()

    def tearDown(self):
        self.http.shutdown();self.http.server_close();self.thread.join()
        server.STORE=self.previous_store;self.storage_dir.cleanup()
        server.TOKEN,server.PUBLIC_URL=self.saved_token,self.saved_origin

    def request(self,method,path,payload=None,authorized=False):
        headers={'Authorization':'Bearer '+TOKEN} if authorized else {}
        body=json.dumps(payload) if payload is not None else None
        if body: headers['Content-Type']='application/json'
        conn=HTTPConnection('127.0.0.1',self.http.server_port,timeout=20)
        conn.request(method,path,body,headers)
        response=conn.getresponse()
        result=response.status,dict(response.getheaders()),response.read()
        conn.close()
        return result

    def test_private_installer_and_public_status(self):
        for path in ['/','/health','/locket-photobooth-status']:
            status,headers,body=self.request('GET',path)
            self.assertEqual(status,200)
            self.assertNotIn(TOKEN.encode(),body)
        self.assertEqual(self.request('POST','/v1/install')[0],401)
        status,headers,raw=self.request('POST','/v1/install',authorized=True)
        self.assertEqual(status,200)
        module_url=json.loads(raw)['moduleUrl']
        path=module_url.removeprefix(ORIGIN)
        status,headers,raw=self.request('GET',path)
        module=raw.decode()
        self.assertEqual(status,200)
        self.assertIn('type=http-response, pattern=^https:',module)
        self.assertIn('/locket-photobooth-status',module.replace('\\',''))
        self.assertNotIn('cdn.jsdelivr.net\\/locket-photobooth-status',module)
        self.assertNotIn('script-path=https://raw.githubusercontent.com',module)
        self.assertEqual(headers['Referrer-Policy'],'no-referrer')
        self.assertIn('hostname = %APPEND% api.revenuecat.com',module)
        self.assertIn('/force.js?v=rc-smiley-v3',module)
        force_path=path.replace('Locket-Photobooth.module','force.js')+'?v=rc-smiley-v3'
        force_status,_,force=self.request('GET',force_path)
        self.assertEqual(force_status,200)
        self.assertIn(b'obj.state = "UPDATE";',force)
        status,headers,raw=self.request('GET',path.replace('Locket-Photobooth.module','photobooth.js'))
        self.assertEqual(status,200)
        self.assertIn(('var PB_BACKEND_URL = '+json.dumps(ORIGIN)).encode(),raw)
        self.assertIn(('var PB_BACKEND_TOKEN = '+json.dumps(TOKEN)).encode(),raw)
        self.assertEqual(self.request('GET','/install/'+'0'*64+'/photobooth.js')[0],404)
        with patch.object(server,'TOKEN',TOKEN+'rotated'):
            self.assertEqual(self.request('GET',path)[0],404)

    def test_four_shots_over_http_and_download_final_jpeg(self):
        colors=['#EF4444','#22C55E','#3B82F6','#EAB308']
        for i,color in enumerate(colors):
            stream=BytesIO();Image.new('RGB',(360,640),color).save(stream,'PNG')
            data=stream.getvalue()
            class Response(BytesIO):
                headers={'Content-Length':str(len(data))}
            class Opener:
                def open(self,request,timeout):
                    self_test.assertNotIn('Authorization',request.headers)
                    self_test.assertNotIn('Cookie',request.headers)
                    return Response(data)
            self_test=self
            with patch('urllib.request.build_opener',return_value=Opener()):
                status,headers,raw=self.request('POST','/v1/shot',{
                    'frameId':'frame_happy_snap','sessionId':'http_session_test',
                    'requestId':'http_request_'+str(i),
                    'imageUrl':'https://storage.googleapis.com/test/photo.png'
                },authorized=True)
            self.assertEqual(status,200,raw)
            out=json.loads(raw)
            self.assertEqual(out['received'],i+1)
            self.assertEqual(out['complete'],i==3)
        status,headers,raw=self.request('GET',out['outputUrl'].removeprefix(ORIGIN))
        self.assertEqual(status,200)
        self.assertEqual(headers['Content-Type'],'image/jpeg')
        photo=Image.open(BytesIO(raw))
        self.assertEqual(photo.width,1080)
        for cell,color in zip(server.FRAMES['frame_happy_snap']['cells'],colors):
            x,y,w,h=cell
            actual=photo.getpixel((round((x+w/2)*photo.width),round((y+h/2)*photo.height)))
            expected=Image.new('RGB',(1,1),color).getpixel((0,0))
            self.assertLess(max(abs(a-b) for a,b in zip(actual,expected)),12)

    def test_health_does_not_wait_for_photo_processing_lock(self):
        with server.get_store().lock:
            status,_,body=self.request('GET','/health')
        self.assertEqual(status,200)
        self.assertEqual(json.loads(body)['service'],'locket-photobooth')

    def test_public_origin_uses_provider_config_not_request_headers(self):
        self.assertEqual(server.public_url({'NF_HOSTS':'app.example.code.run'}),'https://app.example.code.run')
        self.assertEqual(server.public_url({'PHOTOBOOTH_PUBLIC_URL':ORIGIN,'NF_HOSTS':'other.code.run'}),ORIGIN)
        for value in ['bad/path','user@host.test','host.test:80','host.test,other.test','https://host.test']:
            self.assertEqual(server.public_url({'NF_HOSTS':value}),'')

if __name__=='__main__':unittest.main()
