"""Actual Chromium rendering tests; does NOT certify iOS/Shadowrocket behavior."""
from html import unescape
import json
from pathlib import Path
import re
import subprocess

ROOT=Path(__file__).resolve().parents[1]
CHROME=Path('C:/Program Files/Google/Chrome/Application/chrome.exe')
OUTPUT=ROOT/'test-output/browser'
OUTPUT.mkdir(parents=True,exist_ok=True)
server=subprocess.Popen(['node','tools/probe_browser_harness.js'],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
try:
    ready=json.loads(server.stdout.readline())
    base=f"http://127.0.0.1:{ready['port']}"
    cases=[('hooks-off',ready['base']+'status.txt?mode=off'),('hooks-on',ready['base']+'status.txt?mode=on'),('image-hook-off',ready['base']+'status.txt?mode=image-off'),('browser-canvas','/browser-runtime.html')]
    results=[]
    for name,route in cases:
        args=[str(CHROME),'--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-default-apps','--disable-sync','--disable-extensions','--disable-component-update','--metrics-recording-only','--window-size=500,1100','--virtual-time-budget=4000','--user-data-dir='+str(OUTPUT/('profile-'+name)),'--screenshot='+str(OUTPUT/(name+'.png')),'--dump-dom',base+route]
        done=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=35,encoding='utf-8',errors='replace')
        if done.returncode!=0:
            raise AssertionError(name+' browser exited '+str(done.returncode)+': '+done.stderr[-1000:])
        html=done.stdout
        (OUTPUT/(name+'.html')).write_text(html,encoding='utf-8')
        if name=='hooks-off':
            assert 'SHADOWROCKET_PROBE_NOT_APPLIED' in html
            result={'case':name,'fallbackMarkerVisible':True}
        elif name=='browser-canvas':
            match=re.search(r'<pre id="report">(.*?)</pre>',html,re.S)
            report=json.loads(unescape(match[1]))
            assert report['canvas2d'] and report['pngEncode'] and report['imageSource']=='script_canvas',report
            assert report['width']==256 and report['height']==256,report
            assert report['topLeft']==[239,68,68,255] and report['bottomRight']==[234,179,8,255],report
            result={'case':name,'report':report}
        else:
            match=re.search(r'<textarea id="report" readonly="">(.*?)</textarea>',html,re.S)
            if not match:
                raise AssertionError('No rendered report for '+name+': '+html[:400])
            report=json.loads(unescape(match[1]))
            assert report['htmlHookApplied'] is True,report
            assert report['scriptRuntime']['canvas2d'] is False,report
            assert report['imageHookApplied']==(name=='hooks-on'),report
            assert report['width']==(2 if name=='hooks-on' else 1),report
            result={'case':name,'report':report}
        results.append(result)
        print('PASS',name,flush=True)
    (OUTPUT/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
    print('4 real Chromium rendering checks passed. Shadowrocket/iOS is not tested.',flush=True)
finally:
    server.terminate()
    server.wait(timeout=10)
