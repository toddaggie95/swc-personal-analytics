import test from 'node:test';
import assert from 'node:assert/strict';
import {audit,scopeFor,normalize,preparePlan,scanOwner,OWNERS,NAMING_POLICY} from './audit.mjs';
const confirmed={id:'test-confirmed',prefixes:{'20:1174':'TFF','20:1838':'TJO'},writeEnabled:true};
const ref=(id,value)=>({attributes:{uid:id},value});
const city=(id,owner=OWNERS[0],name='TFF Kashyyyk (0,10)',x=0,y=10)=>({uid:id,name,owner:ref(owner,owner===OWNERS[0]?'The Faerytail Family':'The Je’daii Order'),location:{sector:ref('25:1','Example Sector'),planet:ref('8:1','Kashyyyk'),system:ref('9:104','Kashyyyk'),coordinates:{surface:{attributes:{x,y}},ground:{attributes:{x:9,y:9}}}}});
const response=(rows,start=1,total=rows.length)=>({ok:true,json:async()=>({swcapi:{entities:{attributes:{start,total,count:rows.length},entity:rows}}})});
test('all owner inventory, exact name and surface coordinates',async()=>{
 const read={get:async path=>response(path.includes(OWNERS[0])?[city('7:1'),city('7:2',OWNERS[0],'Old name',1,2)]:[city('7:3',OWNERS[1],'TJO Kashyyyk (3,4)',3,4)])};
 const scope=scopeFor('planet','Kashyyyk'),r=await audit(read,scope,confirmed);
 assert.deepEqual(r.counts,{compliant:2,'rename-candidate':1,review:0});
 assert.equal(preparePlan(r,scope).candidates[0].proposedName,'TFF Kashyyyk (1,2)');
 assert.throws(()=>preparePlan(r,scopeFor('all')),/Global/);
 assert.throws(()=>preparePlan({...r,complete:false},scope),/Invalid/);
});
test('owner error prevents complete plan',async()=>{
 await assert.rejects(audit({get:async path=>path.includes(OWNERS[0])?response([]):{ok:false,status:403}},scopeFor('all')),/403/);
});
test('pagination, duplicate and wrong owner fail closed',async()=>{
 const s=scopeFor('all');let n=0;
 const r=await scanOwner({get:async()=>++n===1?response([city('7:1')],1,2):response([city('7:2')],2,2)},OWNERS[0],s);
 assert.equal(r.length,2);
 await assert.rejects(scanOwner({get:async()=>response([city('7:1'),city('7:1')])},OWNERS[0],s),/scope mismatch/);
 assert.throws(()=>normalize(city('7:1',OWNERS[1]),OWNERS[0]),/identity/);
});
test('new planet names need no hardcoded registry',async()=>{
 const c=city('7:1',OWNERS[0],'legacy',2,3);
 c.location.planet=ref('8:22','Seltaine IV');
 c.location.system=ref('9:22','Example');
 const r=await audit({get:async p=>response(p.includes(OWNERS[0])?[c]:[])},scopeFor('planet','Seltaine IV'));
 assert.equal(r.cities[0].proposedName,'TFF Seltaine IV (2,3)');
});

test('sector covers all owned cities across systems and planets; missing sector fails closed',async()=>{
 const a=city('7:1'), b=city('7:2',OWNERS[0],'old',2,3), other=city('7:3',OWNERS[1],'old',4,5);
 b.location.system=ref('9:2','Elsewhere'); b.location.planet=ref('8:2','Other Planet');
 other.location.sector=ref('25:2','Other Sector');
 const read={get:async(p,q)=>{assert.equal(q['filter_type[0]'],undefined);return response(p.includes(OWNERS[0])?[a,b]:[other]);}};
 for(const target of ['Example Sector','25:1']){
  const r=await audit(read,scopeFor('sector',target));
  assert.equal(r.cities.length,2);assert.equal(Object.keys(r.planets).length,2);assert.equal(Object.keys(r.systems).length,2);
 }
 delete other.location.sector;
 await assert.rejects(audit(read,scopeFor('sector','Example Sector')),/coverage incomplete/);
});
test('all ignores target and bounded scopes preserve the memorial across owners',async()=>{
 const memorial=city('7:181421',OWNERS[0],'Memorial');
 const legacy=city('7:2',OWNERS[1],'TJO Kashyyyk (1,2)',1,2);
 legacy.owner.value='Renamed faction';
 const read={get:async p=>response(p.includes(OWNERS[0])?[memorial]:[legacy])};
 for(const target of ['Kashyyyk','25:42','   ',''])assert.deepEqual(scopeFor('all',target),{kind:'all',target:null,uid:null});
 for(const [kind,target] of [['all','Kashyyyk'],['planet','Kashyyyk'],['system','Kashyyyk'],['sector','Example Sector']]){
  const scope=scopeFor(kind,target),r=await audit(read,scope);
  assert.deepEqual(r.counts,{compliant:1,'rename-candidate':1,review:0});
  assert.equal(r.cities.find(c=>c.uid===memorial.uid).proposedName,null);
  assert.equal(r.cities.find(c=>c.uid===legacy.uid).proposedName,'TFF Kashyyyk (1,2)');
  if(kind!=='all')assert.deepEqual(preparePlan(r,scope).candidates.map(c=>c.uid),[legacy.uid]);
 }
});
