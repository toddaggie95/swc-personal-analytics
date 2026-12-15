import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildReview} from './private-review.mjs';
test('review includes exceptions only and retains exact names and UID',()=>{
 const r={version:1,complete:true,createdAt:'2026-12-14T00:00:00Z',scope:{kind:'planet'},
 coverage:[{ownerUid:'20:1174',status:'complete'},{ownerUid:'20:1838',status:'complete'}],
 counts:{compliant:1,'rename-candidate':1,review:0},
 cities:[{uid:'7:1',status:'compliant',currentName:'Do not include'},
 {uid:'7:2',ownerUid:'20:1174',status:'rename-candidate',currentName:'Old',proposedName:'New',x:1,y:2}]};
 r.identity=createHash('sha256').update(JSON.stringify(r)).digest('hex');
 const out=buildReview(r,'123');
 assert.equal(out.entries.length,1);
 assert.equal(out.entries[0].currentName,'Old');
 assert.equal(out.entries[0].proposedName,'New');
 assert.equal(out.entries[0].uid,'7:2');
 assert.ok(!JSON.stringify(out).includes('Do not include'));
 assert.throws(()=>buildReview({...r,complete:false},'123'));
});
