import {createHash} from 'node:crypto';
import {NAMING_POLICY,OWNERS,isMemorial,normalize,scopeFor} from './audit.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const keyFields=['uid','ownerUid','sectorUid','systemUid','planetUid','x','y','currentName','proposedName','status'];
const projection=c=>Object.fromEntries(keyFields.map(k=>[k,c[k]??null]));
const projectionList=r=>r.cities.map(projection).sort((a,b)=>a.uid.localeCompare(b.uid));
function checkReport(r,policy,now){
 const {identity,...body}=r;
 const age=now-Date.parse(r.createdAt);
 if(r.version!==1||r.complete!==true||r.policy!==policy.id||identity!==hash(body)||
  !Array.isArray(r.cities)||!Array.isArray(r.coverage)||!OWNERS.every(o=>r.coverage.some(c=>c.ownerUid===o&&c.status==='complete'))||
  !(age>=0&&age<=24*60*60*1000)||new Set(r.cities.map(c=>c.uid)).size!==r.cities.length)throw Error('invalid-or-stale-audit');
}
function identity(r){
 const k=r.scope.kind;
 if(!['sector','system','planet'].includes(k)||!r.cities.length)throw Error('invalid-write-scope');
 const ids=new Set(r.cities.map(c=>c[k+'Uid']));
 if(ids.size!==1||ids.has(null)||ids.has(undefined))throw Error('invalid-write-scope');
 const uid=[...ids][0];
 if(scopeFor(k,uid).uid!==uid)throw Error('invalid-write-scope');
 return k+':'+uid;
}
export function approvedTargets(approved,fresh,policy=NAMING_POLICY,now=Date.now()){
 if(!policy.writeEnabled)throw Error('naming-policy-not-confirmed');
 checkReport(approved,policy,now);checkReport(fresh,policy,now);
 if(identity(approved)!==identity(fresh)||hash(projectionList(approved))!==hash(projectionList(fresh)))throw Error('audit-changed-review-again');
 if(fresh.cities.some(c=>c.status==='review'))throw Error('unresolved-review');
 const candidates=fresh.cities.filter(c=>c.status==='rename-candidate');
 for(const c of candidates){
  const expected=policy.prefixes[c.ownerUid]+' '+c.planet+' ('+c.x+','+c.y+')';
  if(isMemorial(c.uid)||!OWNERS.includes(c.ownerUid)||!/^7:\d+$/.test(c.uid)||!/^25:\d+$/.test(c.sectorUid)||!/^9:\d+$/.test(c.systemUid)||!/^8:\d+$/.test(c.planetUid)||
   !Number.isSafeInteger(c.x)||c.x<0||!Number.isSafeInteger(c.y)||c.y<0||typeof c.currentName!=='string'||!policy.prefixes[c.ownerUid]||
   c.proposedName!==expected||[...expected].length>50)throw Error('invalid-candidate');
  if(fresh.cities.some(other=>other.uid!==c.uid&&other.currentName===c.proposedName))throw Error('target-name-collision');
 }
 return candidates;
}
function sameIdentity(a,b){
 return ['uid','ownerUid','sectorUid','systemUid','planetUid','x','y'].every(k=>a[k]===b[k]);
}
// The caller supplies only fixed city-detail GET and city-name POST functions.
export async function applyApproved({approved,fresh,policy=NAMING_POLICY,getCity,postName,save,now=Date.now()}){
 const journal={version:1,approvedIdentity:approved.identity,freshIdentity:fresh.identity,confirmed:[],unconfirmed:[],pending:0};
 try{
  const targets=approvedTargets(approved,fresh,policy,now);
  journal.pending=targets.length;await save(journal);
  // Preflight the whole batch, then check each city again immediately before its write.
  const check=async c=>{const current=normalize(await getCity(c.uid),c.ownerUid);
   if(!sameIdentity(c,current)||current.currentName!==c.currentName)throw Error('city-changed-review-again');};
  for(const c of targets)await check(c);
  for(const c of targets){
   await check(c);
   const attempt={...projection(c),attemptedAt:new Date().toISOString()};
   journal.unconfirmed.push(attempt);journal.pending--;await save(journal);
   let accepted=false;
   try{accepted=await postName(c.uid,c.proposedName);}catch{/* Never retry a write. */}
   const after=normalize(await getCity(c.uid),c.ownerUid);
   if(!accepted||!sameIdentity(c,after)||after.currentName!==c.proposedName)throw Error('rename-unconfirmed-stop');
   journal.unconfirmed.pop();journal.confirmed.push({...attempt,verifiedAt:new Date().toISOString()});await save(journal);
  }
  return journal;
 }catch(e){journal.stopReason=['naming-policy-not-confirmed','invalid-or-stale-audit','invalid-write-scope','audit-changed-review-again','unresolved-review','invalid-candidate','target-name-collision','city-changed-review-again','rename-unconfirmed-stop'].includes(e.message)?e.message:'api-or-workflow-error';throw Error(journal.stopReason);}
 finally{await save(journal);}
}

// Return only bounded diagnostics. Never log an API payload or OAuth value.
export function renameDiagnostics(status,body,saved){
 const scopes=saved.scope??saved.scopes;
 const list=typeof scopes==='string'?scopes.split(/[ ,]+/):scopes;
 const data=body?.swcapi?.result?.data;
 const count=x=>Array.isArray(x)?x.length:null;
 return {httpStatus:status,scopeListed:Array.isArray(list)&&list.length?list.includes('faction_inv_cities_rename'):null,
  json:body!=null,succeeded:count(data?.succeeded?.entity),failed:count(data?.failed?.entity)};
}
