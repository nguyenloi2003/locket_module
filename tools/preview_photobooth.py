"""Render the actual compositor with four generated, labeled test cards."""
from pathlib import Path
import sys,time,json
from io import BytesIO
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'backend'))
from compositor import read_frames,compose
import server
out=ROOT/'test-output'/'audit';out.mkdir(parents=True,exist_ok=True)
shots=[]
for i,color in enumerate(['#e45a70','#459d86','#508bd3','#d9a144'],1):
    photo=Image.new('RGB',(720,960),color);d=ImageDraw.Draw(photo)
    d.ellipse((190,220,530,560),fill='#f8efe0')
    d.text((360,390),str(i),anchor='mm',fill='#172033',font=ImageFont.load_default(size=150))
    d.text((360,780),'TEST SHOT '+str(i),anchor='mm',fill='white',font=ImageFont.load_default(size=45))
    shots.append(photo)
frames=read_frames();timings=[]
sheet=Image.new('RGB',(1500,720),'#121a2a');draw=ImageDraw.Draw(sheet)
for index,frame in enumerate(frames.values()):
    start=time.perf_counter();raw=compose(frame,shots);timings.append(time.perf_counter()-start)
    image=Image.open(BytesIO(raw));image.save(out/(frame['id']+'.jpg'))
    image.thumbnail((270,290));x=(index%5)*300+(300-image.width)//2;y=(index//5)*360
    sheet.paste(image,(x,y));draw.text(((index%5)*300+12,y+305),frame['id'],fill='white',font=ImageFont.load_default(size=13))
sheet.save(out/'all-frames.jpg')
Image.open(BytesIO(compose(frames['frame_happy_snap'],shots[:1],progress=True))).save(out/'progress-1-of-4.jpg')
server.PUBLIC_URL='https://backend.example.com'
import tempfile
temp=tempfile.TemporaryDirectory()
server.STORE=server.PhotoStore(Path(temp.name)/'preview.sqlite3')
payload={'frameId':'frame_happy_snap','sessionId':'audit_session_123','requestId':'audit_request_123','imageUrl':'unused'}
first=server.accept_shot(payload,downloader=lambda _:shots[0])
second=server.accept_shot(dict(payload,requestId='audit_request_456'),downloader=lambda _:shots[1])
late_retry=server.accept_shot(payload,downloader=lambda _:shots[0])
server.STORE=server.PhotoStore(Path(temp.name)/'preview.sqlite3')
recovered=server.accept_shot(payload,downloader=lambda _:shots[0])
report={'framesRendered':len(frames),'composeSecondsMax':round(max(timings),3),'composeSecondsMean':round(sum(timings)/len(timings),3),'lateRetryCountsAgain':late_retry['received']==3,'retryRecoveredAfterReload':recovered==first,'preview':str(out/'all-frames.jpg'),'limitations':'Generated cards; local CPU; no iPhone/Locket runtime; no cloud latency'}
(out/'compositor-audit.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
temp.cleanup()
