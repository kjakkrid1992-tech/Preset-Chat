import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHmac} from 'node:crypto';
import {compose,deliver,pair,mount} from './knowledge-sync.mjs';

const url='https://script.google.com/macros/s/'+'x'.repeat(40)+'/exec';
const secret='a'.repeat(72);
const link=await pair(url+'#'+secret);
const row={titleTH:'ราคา',contentTH:'คืนละ 500 บาท',prop:'a'};
const biz=[{id:'a',nameTH:'ที่พัก',slipTemplateTH:'excluded'}];
test('public data only, fresh rebuild on deletion',()=>{
    const {body,omitted}=compose([row,{...row,titleTH:'บัญชี'}, {...row,contentEN:'[private]'}, {...row,prop:'missing'}],biz);
    assert.match(body,/ที่พัก.*500/s);
    assert.doesNotMatch(body,/excluded|บัญชีธนาคาร|private/);
    assert.equal(omitted,3);
    assert.doesNotMatch(compose([],biz).body,/500/);
});
test('reject arbitrary destinations and unconfirmed writes',async()=>{
    assert.equal(link.key.extractable,false);
    await assert.rejects(pair('https://example.org/#'+secret));
    await assert.rejects(deliver(link,'example',async()=>({ok:true,json:async()=>({ok:false})})));
});
test('Apps Script accepts signed Thai content once, rejects tamper and replay',async()=>{
    let text='',payload;
    const props={key:secret,doc:'doc'};
    const env={PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v})},
        LockService:{getScriptLock:()=>({waitLock(){},hasLock:()=>false})},
        DocumentApp:{openById:()=>({getBody:()=>({getText:()=>text,setText:v=>text=v}),saveAndClose(){}})},
        Utilities:{Charset:{UTF_8:'utf8'},base64Encode:x=>x.toString('base64'),computeHmacSha256Signature:(m,k)=>createHmac('sha256',k).update(m).digest()},
        ContentService:{MimeType:{},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})}};
    vm.runInNewContext(readFileSync(new URL('./apps-script/Code.gs',import.meta.url),'utf8'),env);
    const run=p=>env.doPost({postData:{contents:JSON.stringify(p)}});
    const body=compose([row],biz).body;
    await deliver(link,body,async(u,opts)=>{
        payload=JSON.parse(opts.body);
        assert.equal(run({...payload,body:body+'!'}).ok,false);
        return {ok:true,json:async()=>run(payload)};
    });
    assert.equal(text,body);
    assert.equal(run(payload).ok,false);
});
test('offline, burst, no change, retry after reopen, delete and manual sync',async()=>{
    let data=null,saved=link,attempts=0,fail=false;
    const controls={};
    const root={querySelector:k=>controls[k]??={querySelector:()=>({})}};
    const wait=()=>new Promise(r=>setTimeout(r,40));
    const open=()=>mount(root,()=>({id:'u',data}),async(id,value)=>{
        if(value) saved=value;
        return structuredClone(saved);
    },async()=>{attempts++;if(fail)throw Error();},2);
    let signal=open();await wait();assert.equal(attempts,0);
    data={presets:[row],businesses:biz};
    signal();signal();await wait();signal();await wait();assert.equal(attempts,1);
    data.presets=[{...row,contentTH:'600'}];fail=true;signal();await wait();
    assert.equal(attempts,2);
    fail=false;signal=open();await wait();assert.equal(attempts,3);
    data.presets=[];signal();await wait();assert.equal(attempts,4);
    controls['[data-send]'].onclick();await wait();assert.equal(attempts,5);
});
