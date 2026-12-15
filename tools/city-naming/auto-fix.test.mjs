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
 assert.throws(()=>approvedTargets(r,r),/policy-not-confirmed/);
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
