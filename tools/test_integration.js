// Real HTTP + separate backend process + script VM, not native Locket/iOS.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const http=require('node:http');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const state=fs.mkdtempSync(path.join(fs.mkdirSync(path.join(root,'test-output'),{recursive:true})||path.join(root,'test-output'),'integration-'));
const token='integration-test-only-secret-123456789';
const origin='https://photos.example.com';
const memory={};let child,port;
async function start(){
  child=spawn('python',['tests/backend_harness.py'],{cwd:root,env:{...process.env,PHOTOBOOTH_DATA_DIR:state,PHOTOBOOTH_TOKEN:token,PHOTOBOOTH_PUBLIC_URL:origin},stdio:['ignore','pipe','pipe']});
  port=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('backend startup timeout')),10000);
    let text='';child.stdout.on('data',b=>{text+=b;if(text.includes('\n')){clearTimeout(timer);resolve(Number(text.split('\n')[0].trim()));}});
    child.once('error',reject);child.once('exit',code=>{if(!port)reject(Error('backend exit '+code));});
  });
}
async function stop(){if(child && child.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill();});}
function request(url,method='GET',headers={},body){
  assert.equal(new URL(url).origin,origin);
  return new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port,path:new URL(url).pathname+new URL(url).search,method,headers},res=>{
      const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks)}));
    });req.setTimeout(10000,()=>req.destroy(Error('HTTP timeout')));req.on('error',reject);if(body)req.write(body);req.end();
  });
}
const bridge=fs.readFileSync(path.join(root,'photobooth.js'),'utf8').replace('var PB_BACKEND_URL = "";',`var PB_BACKEND_URL = ${JSON.stringify(origin)};`).replace('var PB_BACKEND_TOKEN = "";',`var PB_BACKEND_TOKEN = ${JSON.stringify(token)};`);
async function shot(index){
  return new Promise((resolve,reject)=>{
    const watchdog=setTimeout(()=>reject(Error('bridge completion timeout')),12000);
    vm.runInNewContext(bridge,{
      setTimeout,clearTimeout,
      $request:{url:'https://api.locketcamera.com/generateFilteredImage',method:'POST',headers:{Authorization:'Bearer ACCOUNT_MUST_NOT_LEAK'},body:JSON.stringify({data:{filterId:'frame_happy_snap',imageUrl:'https://storage.googleapis.com/fixture/'+index+'.png'}})},
      $persistentStore:{read:k=>memory[k]||null,write:(v,k)=>{memory[k]=v;}},
      $httpClient:{post:(req,callback)=>{
        assert.ok(!JSON.stringify(req).includes('ACCOUNT_MUST_NOT_LEAK'));
        const headers={...req.headers,'Content-Length':Buffer.byteLength(req.body)};
        request(req.url,'POST',headers,req.body).then(r=>callback(null,{status:r.status},r.body.toString()),e=>callback(String(e),null,null));
      }},
      $done:result=>{clearTimeout(watchdog);try{assert.equal(result.response.status,200);resolve(JSON.parse(result.response.body).result);}catch(e){reject(e);}}
    },{timeout:1000});
  });
}
(async()=>{
 try{
  await start();const first=await shot(1);assert.equal(first.photobooth.received,1);
  assert.equal((await shot(2)).photobooth.received,2);
  assert.equal((await shot(1)).outputUrl,first.outputUrl); // delayed retry
  await stop();port=null;await start(); // actual backend process restart
  assert.equal((await request(first.outputUrl)).status,200);
  assert.equal((await shot(3)).photobooth.received,3);
  const final=await shot(4);assert.equal(final.photobooth.complete,true);
  const image=await request(final.outputUrl);assert.equal(image.status,200);assert.equal(image.body.subarray(0,2).toString('hex'),'ffd8');
  fs.writeFileSync(path.join(state,'final.jpg'),image.body);
  console.log(JSON.stringify({passed:true,checks:['bridge to backend over HTTP','four generated shots','late retry deduplicated','actual backend process restart after shot 2','earlier result survives restart','final JPEG downloaded','account header not forwarded'],nativeLocketVerified:false,output:path.join(state,'final.jpg')},null,2));
 }finally{await stop();}
})().catch(e=>{console.error(e);process.exitCode=1;});
