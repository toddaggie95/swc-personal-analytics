import test from 'node:test';
import assert from 'node:assert/strict';
import {audit,scopeFor,OWNERS} from './audit.mjs';
import {applyApproved,approvedTargets} from './auto-fix.mjs';
const policy={id:'confirmed-test',prefixes:{'20:1174':'TFF','20:1838':'TJO'},writeEnabled:true};
const ref=(uid,value)=>({attributes:{uid},value});
const city=(i,name,x)=>({uid:'7:'+i,name,owner:ref(OWNERS[0],'Display label'),location:{sector:ref('25:1','S'),system:ref('9:1','Sys'),planet:ref('8:1','P'),coordinates:{surface:{attributes:{x,y:0}}}}});
async function snapshot(rows){
 return audit({get:async p=>{const data=p.includes(OWNERS[0])?rows:[];return {ok:true,json:async()=>({swcapi:{entities:{attributes:{total:data.length,start:1,count:data.length},entity:data}}})};}},scopeFor('sector','S'),policy);
}
test('explicit reviewed exact sector, preflight, one POST per target and readback',async()=>{
 const rows=[city(1,'old',1),city(2,'TFF P (2,0)',2)],r=await snapshot(rows);let writes=0;const saved=[];
 const out=await applyApproved({approved:r,fresh:r,policy,getCity:async uid=>rows.find(c=>c.uid===uid),
 postName:async(uid,name)=>{writes++;rows.find(c=>c.uid===uid).name=name;return true;},save:async j=>saved.push(structuredClone(j))});
 assert.equal(writes,1);assert.equal(out.confirmed.length,1);assert.equal(out.unconfirmed.length,0);
 assert.ok(saved.some(s=>s.unconfirmed.length===1));
});
test('policy pending, changed candidates and collisions never write',async()=>{
 const r=await snapshot([city(1,'old',1)]);
 assert.throws(()=>approvedTargets(r,r,{...policy,writeEnabled:false}),/policy-not-confirmed/);
 const changed=await snapshot([city(1,'different',1)]);
 assert.throws(()=>approvedTargets(r,changed,policy),/audit-changed/);
 const collision=await snapshot([city(1,'old',1),city(2,'TFF P (1,0)',2)]);
 assert.throws(()=>approvedTargets(collision,collision,policy),/collision/);
});
test('ambiguous POST stops without retry and leaves encrypted-journal data for caller',async()=>{
 const rows=[city(1,'old',1),city(2,'old2',2)],r=await snapshot(rows);let writes=0,last;
 await assert.rejects(applyApproved({approved:r,fresh:r,policy,getCity:async uid=>rows.find(c=>c.uid===uid),
 postName:async()=>{writes++;return false;},save:async j=>{last=structuredClone(j);}}),/unconfirmed/);
 assert.equal(writes,1);assert.equal(last.unconfirmed.length,1);assert.equal(last.pending,1);
});

test('protected UID cannot be authorized even by matching rehashed candidate reports',async()=>{
 const {createHash}=await import('node:crypto');
 for(const id of ['181421','0181421']){
  const r=await snapshot([city(id,'Tribute',1),city(2,'Old',2)]);
  assert.deepEqual(approvedTargets(r,r,policy).map(c=>c.uid),['7:2']);
  const {identity,...body}=r;
  Object.assign(body.cities.find(c=>c.uid==='7:'+id),{status:'rename-candidate',proposedName:'TFF P (1,0)'});
  const forged={...body,identity:createHash('sha256').update(JSON.stringify(body)).digest('hex')};
  assert.throws(()=>approvedTargets(forged,forged,policy),/invalid-candidate/);
 }
});

test('production policy accepts only reviewed bounded writes and skips the memorial',async()=>{
 const tribute=city(181421,'Memorial',1),legacy=city(3,'Old',3);
 legacy.owner=ref(OWNERS[1],'Different label');
 const read={get:async p=>({ok:true,json:async()=>({swcapi:{entities:{attributes:{total:1,start:1,count:1},entity:[p.includes(OWNERS[0])?tribute:legacy]}}})})};
 for(const [kind,target] of [['all','P'],['planet','P'],['system','Sys'],['sector','S']]){
  legacy.name='Old';
  const scope=scopeFor(kind,target),approved=await audit(read,scope),fresh=await audit(read,scope);
  if(kind==='all'){assert.throws(()=>approvedTargets(approved,fresh),/invalid-write-scope/);continue;}
  const calls=[];
  const journal=await applyApproved({approved,fresh,getCity:async uid=>uid===legacy.uid?legacy:tribute,
   postName:async(uid,name)=>{calls.push([uid,name]);legacy.name=name;return true;},save:async()=>{}});
  assert.deepEqual(calls,[['7:3','TFF P (3,0)']]);
  assert.equal(journal.confirmed.length,1);
  assert.equal(tribute.name,'Memorial');
 }
});

import {renameDiagnostics} from './auto-fix.mjs';
test('rename logs contain only status, scope membership and result counts',()=>{
 assert.deepEqual(renameDiagnostics(403,{message:'private'},{accessToken:'private',scope:'read'}),{httpStatus:403,scopeListed:false,json:true,succeeded:null,failed:null});
 assert.equal(renameDiagnostics(500,null,{}).scopeListed,null);
 assert.deepEqual(renameDiagnostics(200,{swcapi:{result:{data:{succeeded:{entity:[{uid:'private'}]},failed:{entity:[]}}}}},{scopes:['faction_inv_cities_rename']}),{httpStatus:200,scopeListed:true,json:true,succeeded:1,failed:0});
});
