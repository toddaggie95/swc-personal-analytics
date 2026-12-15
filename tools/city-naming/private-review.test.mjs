import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,createPublicKey} from 'node:crypto';
import {encrypt} from '../api-parity/private-audit-envelope.mjs';
import {buildReview,recoverReview} from './private-review.mjs';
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

test('hosted key round trip and fixed failure diagnostics',()=>{
 const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const pem=privateKey.export({type:'pkcs8',format:'pem'});
 const r={version:1,complete:true,createdAt:'2026-12-14T00:00:00Z',scope:{kind:'planet'},
 coverage:[{ownerUid:'20:1174',status:'complete'},{ownerUid:'20:1838',status:'complete'}],
 counts:{compliant:0,'rename-candidate':1,review:0},
 cities:[{uid:'7:2',ownerUid:'20:1174',status:'rename-candidate',currentName:'Old',proposedName:'New',x:1,y:2}]};
 r.identity=createHash('sha256').update(JSON.stringify(r)).digest('hex');
 const envelope=JSON.stringify(encrypt(Buffer.from(JSON.stringify(r)),createPublicKey(pem)));
 assert.equal(recoverReview(envelope,pem,'123').entries[0].uid,'7:2');
 assert.throws(()=>recoverReview(envelope,'','123'),/missing-key/);
 assert.throws(()=>recoverReview(envelope,'invalid','123'),/invalid-key/);
 assert.throws(()=>recoverReview('not json',pem,'123'),/invalid-envelope/);
 const wrong=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
 assert.throws(()=>recoverReview(envelope,wrong,'123'),/decrypt-failed/);
 assert.throws(()=>recoverReview(envelope,pem,'bad'),/report-validation-failed/);
});
