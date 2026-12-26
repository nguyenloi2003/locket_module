"use strict";
// Source-derived compatibility fixtures. These are NOT captured Locket traffic.
const test=require('node:test'),assert=require('node:assert/strict');
const bridge=require('../photobooth.js');
const input='https://storage.googleapis.com/fixture/photo.jpg';
test('explicit field variants from Xwuan photobooth.go parse without recursive guessing',()=>{
  for(const filterKey of ['filterId','filter_id','filterUid','filter_uid','filter']) {
    for(const imageKey of ['imageUrl','image_url','inputUrl','input_url','url','downloadUrl','download_url']) {
      for(const nested of [false,true]) {
        const fields={[filterKey]:'photobooth_4cut',[imageKey]:input};
        const result=bridge.extractShot(nested?{data:fields}:fields);
        assert.equal(result?.frameId,'photobooth_4cut',filterKey+' '+imageKey);
        assert.equal(result.imageUrl,input);
      }
    }
  }
});
test('response exposes the reference result/status/URL contract using the composite URL',()=>{
  const output='https://photos.example.com/results/'+'c'.repeat(32)+'.jpg';
  const result=JSON.parse(bridge.resultPayload({outputUrl:output,received:4,required:4,complete:true})).result;
  assert.equal(result.status,200);
  for(const key of ['outputUrl','output_url','url','imageUrl','image_url']) {
    assert.equal(result[key],output);
    assert.equal(result.data[key],output);
  }
  assert.equal(result.photobooth.complete,true);
  assert.ok(!JSON.stringify(result).includes(input));
});
test('unknown filters and icon-only payloads are not treated as photo inputs',()=>{
  assert.equal(bridge.extractShot({data:{filter:'unsupported',url:input}}),null);
  assert.equal(bridge.extractShot({data:{filter:'photobooth_4cut',iconUrl:input}}),null);
});
