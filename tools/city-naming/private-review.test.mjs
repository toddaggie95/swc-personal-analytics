import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,createPublicKey} from 'node:crypto';
import {encrypt,decrypt} from '../api-parity/private-audit-envelope.mjs';
import {buildReview,recoverReview,sealReview,recipientKey} from './private-review.mjs';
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

test('explicit reveal uses a different recipient key and contains only exceptions',()=>{
 const host=generateKeyPairSync('rsa',{modulusLength:2048});
 const recipient=generateKeyPairSync('rsa',{modulusLength:2048});
 const hostPem=host.privateKey.export({type:'pkcs8',format:'pem'});
 const recipientPem=recipient.privateKey.export({type:'pkcs8',format:'pem'});
 const pub=recipient.publicKey.export({type:'spki',format:'der'}).toString('base64');
 const r={version:1,complete:true,createdAt:'2026-12-14T00:00:00Z',scope:{kind:'planet'},
 coverage:[{ownerUid:'20:1174',status:'complete'},{ownerUid:'20:1838',status:'complete'}],
 counts:{compliant:1,'rename-candidate':1,review:0},
 cities:[{uid:'7:1',status:'compliant',currentName:'excluded'}, {uid:'7:2',status:'rename-candidate',currentName:'Old',proposedName:'New'}]};
 r.identity=createHash('sha256').update(JSON.stringify(r)).digest('hex');
 const input=JSON.stringify(encrypt(Buffer.from(JSON.stringify(r)),host.publicKey));
 const sealed=sealReview(input,hostPem,'123',pub);
 const clear=JSON.parse(decrypt(sealed,recipientPem));
 assert.equal(clear.sourceRunId,'123');
 assert.equal(clear.auditIdentity,r.identity);
 assert.equal(clear.entries[0].currentName,'Old');
 assert.ok(!JSON.stringify(clear).includes('excluded'));
 assert.throws(()=>decrypt(sealed,hostPem));
 assert.throws(()=>recipientKey(''),/invalid-recipient-key/);
 assert.throws(()=>recipientKey('not a key'),/invalid-recipient-key/);
 assert.throws(()=>recipientKey(generateKeyPairSync('ec',{namedCurve:'prime256v1'}).publicKey.export({type:'spki',format:'der'}).toString('base64')),/invalid-recipient-key/);
});

test('chat alias resolves to a valid pinned public key',()=>{
 const key=recipientKey('chat');
 assert.equal(key.asymmetricKeyType,'rsa');
 assert.equal(key.asymmetricKeyDetails.modulusLength,2048);
 assert.equal(key.export({type:'spki',format:'der'}).toString('base64'),"MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA2pkYaQi4FHy7imoFYrTtMvShDbTZ3cfFBSBb7LsWK5eT+lvw/u7l8EjRPv4pzS8SwP1Jdvs2y/2FcW/oYRw7FrSPwgS9HZqz5ibnBPXj67CxSyyVvjKYk9YvHwkc5OB5+knyow2yteoKvHso2eiUdWPTLKH7JAOo0olnx2aSAoBWEKhFbl/M5IchgE+7/rF97zhug7JOT28Xoq3+SDaqVI0ycVQ+SCXS0jAF3LxC5ZI+OStGvgEGtZcVDkpxiPSpyYToJpcBb1K6mhe61bRj1iy9UJXHut1ZM3XB8KOv7McTLCH/bQ64bzaNhJ6UnxIJvayNWvjDc8um7+7Nj7B5/wIDAQAB");
});
