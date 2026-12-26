from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys,tempfile,unittest
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'backend'))
from compositor import read_frames
from storage import PhotoStore

class StorageTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.path=Path(self.temp.name)/'state.sqlite3'
        self.store=PhotoStore(self.path)
        self.frame=read_frames()['frame_happy_snap']
        self.payload={'sessionId':'test_session_123','frameId':self.frame['id'],'requestId':'test_request_001','imageUrl':'unused'}
        self.photo=Image.new('RGB',(120,160),'#ff3344')
    def tearDown(self):self.temp.cleanup()
    def shot(self,request_id,store=None):
        return (store or self.store).accept(dict(self.payload,requestId=request_id),self.frame,lambda _:self.photo,'https://photos.example.com')
    def test_late_retry_does_not_add_another_photo(self):
        first=self.shot('request_0001');self.shot('request_0002')
        self.assertEqual(self.shot('request_0001'),first)
        self.assertEqual(self.shot('request_0003')['received'],3)
    def test_new_store_instance_recovers_session_result_and_retry(self):
        first=self.shot('request_0001')
        other=PhotoStore(self.path)
        self.assertEqual(self.shot('request_0001',other),first)
        self.assertEqual(self.shot('request_0002',other)['received'],2)
        image_id=first['outputUrl'].split('/')[-1].split('.')[0]
        self.assertTrue(other.result(image_id).startswith(b'\xff\xd8'))
    def test_concurrent_retries_commit_one_shot(self):
        with ThreadPoolExecutor(max_workers=4) as pool:
            outputs=list(pool.map(lambda _:self.shot('request_0001'),range(4)))
        self.assertTrue(all(x==outputs[0] for x in outputs))
        self.assertEqual(self.shot('request_0002')['received'],2)
    def test_failed_download_is_atomic(self):
        def fail(_):raise ValueError('simulated failure')
        with self.assertRaises(ValueError):
            self.store.accept(self.payload,self.frame,fail,'https://photos.example.com')
        self.assertEqual(self.shot(self.payload['requestId'])['received'],1)
    def test_reset_discards_unfinished_photos(self):
        self.shot('request_0001');self.store.reset(self.payload['sessionId'])
        self.assertEqual(self.shot('request_0002')['received'],1)
    def test_expired_results_are_unavailable(self):
        first=self.shot('request_0001');image_id=first['outputUrl'].split('/')[-1].split('.')[0]
        with self.store.connect() as db:db.execute('UPDATE results SET created=0')
        self.assertIsNone(self.store.result(image_id))
        self.store.cleanup()
        with self.store.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM results').fetchone()[0],0)

if __name__=='__main__':unittest.main()
