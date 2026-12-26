"""Local integration harness. Generated input cards; no real account or photos."""
import os,sys
from pathlib import Path
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'backend'))
import server

def fixture_download(url):
    server.validate_image_url(url)
    ordinal=int(url.rsplit('/',1)[1].split('.')[0])
    return Image.new('RGB',(720,960),['#e45a70','#459d86','#508bd3','#d9a144'][ordinal-1])

server.download_photo=fixture_download
server.get_store()
http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
print(http.server_port,flush=True)
http.serve_forever()
