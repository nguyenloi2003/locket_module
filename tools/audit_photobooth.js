// Fault simulation for the current bridge. Not an iOS or Shadowrocket emulator.
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../photobooth.js'), 'utf8')
  .replace('var PB_BACKEND_URL = "";', 'var PB_BACKEND_URL = "https://backend.example.com";')
  .replace('var PB_BACKEND_TOKEN = "";', 'var PB_BACKEND_TOKEN = "audit-own-token-long-enough-123456";');
const input = {url:'https://api.locketcamera.com/generateFilteredImage',method:'POST',headers:{},body:JSON.stringify({data:{filterId:'photobooth_4cut',imageUrl:'https://storage.googleapis.com/audit.jpg'}})};
function simulate(kind, sharedStore={}) {
  const sent=[],done=[];
  vm.runInNewContext(source, {$request:input,$persistentStore:{read:k=>sharedStore[k]||null,write:(v,k)=>{sharedStore[k]=v;}},$done:r=>done.push(r),$httpClient:{post:(req,cb)=>{
    sent.push(req);
    if(kind==='warm') cb(null,{status:200},JSON.stringify({version:1,received:1,required:4,complete:false,outputUrl:'https://backend.example.com/results/'+'a'.repeat(32)+'.jpg'}));
    if(kind==='cold-timeout') cb('timeout',null,null);
    // missing-callback deliberately never calls back: check for a deadline guard.
  }}}, {timeout:1000});
  return {sent,done};
}
const warm=simulate('warm'),cold=simulate('cold-timeout'),missing=simulate('missing-callback');
const store={},retry1=simulate('warm',store),retry2=simulate('warm',store);
const a=JSON.parse(retry1.sent[0].body),b=JSON.parse(retry2.sent[0].body);
console.log(JSON.stringify({
  scope:'Node VM fault simulation; no native Locket execution',
  warmBackend:{completed:warm.done.length===1,returnsSyntheticResponse:!!warm.done[0]?.response},
  coldTimeout:{configuredSeconds:cold.sent[0].timeout,passesToOriginalLocket:cold.done[0]?.url===input.url,returnsComposite:!!cold.done[0]?.response},
  missingCallback:{doneCalls:missing.done.length,hasIndependentDeadline:/setTimeout\s*\(/.test(source)},
  repeatedIdenticalInput:{sameSession:a.sessionId===b.sessionId,sameRequestId:a.requestId===b.requestId},
  nativeLocketSchemaVerified:false
},null,2));
