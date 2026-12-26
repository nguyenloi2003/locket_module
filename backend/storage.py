"""Single-instance durable state and idempotency for the Photobooth service."""
from io import BytesIO
from pathlib import Path
from contextlib import contextmanager
import json
import sqlite3
import threading
import time
import uuid
from PIL import Image
from compositor import CompositionError,compose

SESSION_TTL=600
RESULT_TTL=3600

class PhotoStore:
    def __init__(self,path):
        self.path=Path(path)
        self.path.parent.mkdir(parents=True,exist_ok=True)
        self.lock=threading.RLock()
        with self.connect() as db:
            db.executescript('''
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY, updated REAL NOT NULL, complete INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS shots (
                    session TEXT NOT NULL, ordinal INTEGER NOT NULL, body BLOB NOT NULL,
                    PRIMARY KEY(session,ordinal));
                CREATE TABLE IF NOT EXISTS requests (
                    session TEXT NOT NULL, id TEXT NOT NULL, response TEXT NOT NULL,
                    created REAL NOT NULL, PRIMARY KEY(session,id));
                CREATE TABLE IF NOT EXISTS results (
                    id TEXT PRIMARY KEY, created REAL NOT NULL, body BLOB NOT NULL);
            ''')

    @contextmanager
    def connect(self):
        db=sqlite3.connect(self.path,timeout=30)
        try:
            with db:yield db
        finally:db.close()

    def cleanup(self):
        with self.lock,self.connect() as db:
            now=time.time()
            db.execute('DELETE FROM shots WHERE session IN (SELECT id FROM sessions WHERE updated<?)',(now-SESSION_TTL,))
            db.execute('DELETE FROM sessions WHERE updated<?',(now-SESSION_TTL,))
            db.execute('DELETE FROM requests WHERE created<?',(now-SESSION_TTL,))
            db.execute('DELETE FROM results WHERE created<?',(now-RESULT_TTL,))

    def reset(self,session_id):
        # Session key is JSON [device session, frame ID], never an input URL.
        with self.lock,self.connect() as db:
            for (key,) in db.execute('SELECT id FROM sessions').fetchall():
                if json.loads(key)[0]==session_id:
                    db.execute('DELETE FROM shots WHERE session=?',(key,))
                    db.execute('DELETE FROM sessions WHERE id=?',(key,))
            # Preserve retry records until TTL: delayed network retries must not
            # resurrect a reset sequence or silently become the next photo.

    def result(self,image_id):
        with self.connect() as db:
            row=db.execute('SELECT body FROM results WHERE id=? AND created>?',(image_id,time.time()-RESULT_TTL)).fetchone()
            return row[0] if row else None

    def accept(self,payload,frame,downloader,origin):
        key=json.dumps([payload['sessionId'],payload['frameId']],separators=(',',':'))
        request_id=payload['requestId']
        self.cleanup()
        # One process/replica. This lock bounds photo decoding and guarantees a
        # single committed shot for concurrent retries. Persistent disks are
        # required for restart durability on managed hosts.
        with self.lock,self.connect() as db:
            row=db.execute('SELECT response FROM requests WHERE session=? AND id=?',(key,request_id)).fetchone()
            if row:return json.loads(row[0])
            if db.execute('SELECT COUNT(*) FROM results').fetchone()[0]>=128:
                raise CompositionError('too_many_results')
            current=db.execute('SELECT complete FROM sessions WHERE id=?',(key,)).fetchone()
            count=db.execute('SELECT COUNT(*) FROM sessions').fetchone()[0]
            if current is None and count>=8:raise CompositionError('too_many_sessions')
            if current and current[0]:db.execute('DELETE FROM shots WHERE session=?',(key,))
            photos=[]
            for (raw,) in db.execute('SELECT body FROM shots WHERE session=? ORDER BY ordinal',(key,)):
                with Image.open(BytesIO(raw)) as photo:photos.append(photo.convert('RGB'))
            photo=downloader(payload.get('imageUrl'))
            # Store full resized RGB losslessly so later crops match the input.
            encoded=BytesIO();photo.save(encoded,'PNG')
            photos.append(photo)
            complete=len(photos)==len(frame['cells'])
            body=compose(frame,photos,progress=not complete)
            now=time.time();image_id=uuid.uuid4().hex
            response={'version':1,'frameId':payload['frameId'],'received':len(photos),'required':len(frame['cells']),'complete':complete,'outputUrl':origin+'/results/'+image_id+'.jpg'}
            db.execute('INSERT OR REPLACE INTO sessions VALUES(?,?,?)',(key,now,int(complete)))
            db.execute('INSERT INTO shots VALUES(?,?,?)',(key,len(photos),encoded.getvalue()))
            if complete:db.execute('DELETE FROM shots WHERE session=?',(key,))
            db.execute('INSERT INTO results VALUES(?,?,?)',(image_id,now,body))
            db.execute('INSERT INTO requests VALUES(?,?,?,?)',(key,request_id,json.dumps(response),now))
            return response
