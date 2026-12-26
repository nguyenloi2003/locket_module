from io import BytesIO
import json
from pathlib import Path
import sys
import tempfile
import unittest

from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'backend'))
import compositor
import server

COLORS=['#EF4444','#22C55E','#3B82F6','#EAB308']

class CompositionTests(unittest.TestCase):
    def setUp(self):
        self.previous_store=server.STORE;self.storage_dir=tempfile.TemporaryDirectory();server.STORE=server.PhotoStore(Path(self.storage_dir.name)/'test.sqlite3')
        server.PUBLIC_URL='https://photos.example.com'
        self.frames=compositor.read_frames()
        self.photos=[Image.new('RGB',(400,600),c) for c in COLORS]

    def tearDown(self):
        server.STORE=self.previous_store;self.storage_dir.cleanup()

    def test_all_assets_decode_and_have_four_cells(self):
        self.assertEqual(len(self.frames),10)
        for f in self.frames.values():
            self.assertEqual(len(f['cells']),4)
            with Image.open(compositor.ROOT/f['image']) as image:
                self.assertEqual(image.mode,'RGBA')
                self.assertLess(image.getchannel('A').getextrema()[0],255)

    def test_requires_four_shots_for_final(self):
        f=self.frames['photobooth_4cut']
        with self.assertRaises(compositor.CompositionError):
            compositor.compose(f,self.photos[:1])

    def test_four_different_photos_are_positioned_in_correct_cells(self):
        f=self.frames['frame_happy_snap']
        raw=compositor.compose(f,self.photos)
        result=Image.open(BytesIO(raw))
        for i,(x,y,w,h) in enumerate(f['cells']):
            actual=result.getpixel((round((x+w/2)*result.width),round((y+h/2)*result.height)))
            expected=self.photos[i].getpixel((0,0))
            self.assertLess(max(abs(a-b) for a,b in zip(actual,expected)),12)

    def test_four_requests_progress_then_complete_and_fifth_starts_again(self):
        f='frame_happy_snap'
        for i in range(5):
            out=server.accept_shot({'frameId':f,'sessionId':'session_test_123','requestId':f'request_test_{i}','imageUrl':'ignored'},downloader=lambda _:self.photos[i%4])
            self.assertEqual(out['received'],i%4+1)
            self.assertEqual(out['complete'],i==3)
            self.assertIn('/results/',out['outputUrl'])

    def test_request_retry_does_not_add_an_extra_shot(self):
        payload={'frameId':'frame_happy_snap','sessionId':'session_test_123','requestId':'request_test_123','imageUrl':'ignored'}
        one=server.accept_shot(payload,downloader=lambda _:self.photos[0])
        two=server.accept_shot(payload,downloader=lambda _:self.fail('retry should not download'))
        self.assertEqual(one,two)
        self.assertEqual(one['received'],1)

    def test_image_url_allowlist_blocks_private_urls(self):
        for url in ['http://127.0.0.1/a','https://127.0.0.1/a','https://storage.googleapis.com.evil.test/a','https://user:pass@storage.googleapis.com/a','https://storage.googleapis.com:444/a']:
            with self.assertRaises(server.DownloadError):
                server.validate_image_url(url)

    def test_bad_image_bytes_rejected(self):
        with self.assertRaises(compositor.CompositionError):
            compositor.decode_photo(b'not an image')

    def test_render_each_frame(self):
        for frame in self.frames.values():
            for progress,photos in [(False,self.photos),(True,self.photos[:1])]:
                raw=compositor.compose(frame,photos,progress=progress)
                image=Image.open(BytesIO(raw))
                self.assertEqual(image.format,'JPEG')
                self.assertEqual(image.width,1080)

if __name__=='__main__':
    unittest.main()
