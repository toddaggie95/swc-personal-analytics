import {createHash} from 'node:crypto';
export const OWNERS = ['20:1174','20:1838'];
const uid = r => r?.attributes?.uid;
const refName = r => typeof r?.value === 'string' ? r.value : null;
const integer = v => (typeof v === 'number' || typeof v === 'string' && /^\d+$/.test(v)) && Number.isSafeInteger(Number(v)) && Number(v)>=0 ? Number(v) : null;
const patterns={planet:/^8:\d+$/,system:/^9:\d+$/,sector:/^25:\d+$/};
// Permanent Kashyyyk memorial exception, independent of owner, name and policy version.
export const isMemorial = uid => /^7:0*181421$/.test(uid);
export const NAMING_POLICY=Object.freeze({id:'owner-uid-planet-surface-v3-tff-memorial',prefixes:Object.freeze({'20:1174':'TFF','20:1838':'TFF'}),writeEnabled:true});
const norm = v => typeof v === 'string' ? v.trim().toLowerCase().replace(/[’‘]/g,"'") : '';
const digest = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function scopeFor(kind,target=''){
  if(kind==='all')return {kind,target:null,uid:null};
  if(!Object.hasOwn(patterns,kind)||typeof target!=='string'||!target.trim())throw Error('Invalid scope');
  target=target.trim();
  if(/^\d+:/.test(target)&&!patterns[kind].test(target))throw Error('Invalid scope UID');
  return {kind,target,uid:patterns[kind].test(target)?target:null};
}
export function normalize(raw,ownerUid){
  const r=raw?.value&&typeof raw.value==='object'?raw.value:raw;
  if(!/^7:\d+$/.test(r?.uid??'')||uid(r.owner)!==ownerUid)throw Error('City identity mismatch');
  const l=r.location, s=l?.coordinates?.surface;
  const systemUid=uid(l?.system),planetUid=uid(l?.planet);
  if(!patterns.system.test(systemUid??'')||!patterns.planet.test(planetUid??''))throw Error('City location identity missing');
  return {uid:r.uid,ownerUid,ownerName:refName(r.owner),systemUid,system:refName(l.system),
    planetUid,planet:refName(l.planet),sectorUid:patterns.sector.test(uid(l?.sector)??'')?uid(l.sector):null,sector:refName(l?.sector),x:integer(s?.attributes?.x??s?.x),y:integer(s?.attributes?.y??s?.y),
    currentName:typeof r.name==='string'?r.name:null};
}
export async function scanOwner(read,ownerUid,scope){
  if(!OWNERS.includes(ownerUid))throw Error('Unsupported owner');
  const rows=[],seen=new Set();let total,start=1;
  for(let page=0;page<100;page++){
    const query={start_index:start,item_count:200};
    if(scope.uid&&scope.kind!=='sector')Object.assign(query,{'filter_type[0]':scope.kind,'filter_value[0]':scope.uid,'filter_inclusion[0]':'includes'});
    const res=await read.get('inventory/'+ownerUid+'/cities/owner/',query);
    if(!res.ok)throw Error('City inventory HTTP '+res.status);
    const e=(await res.json()).swcapi?.entities,a=e?.attributes,n=integer(a?.total);
    const items=e?.entity??(n===0?[]:null);
    if(n===null||integer(a?.start)!==start||!Array.isArray(items)||items.length>200||
      (a.count!=null&&integer(a.count)!==items.length)||(total!==undefined&&n!==total)||
      start-1+items.length>n||(n>0&&!items.length))throw Error('City inventory pagination mismatch');
    total=n;
    for(const raw of items){
      const c=normalize(raw,ownerUid);
      if(seen.has(c.uid)||scope.uid&&scope.kind!=='sector'&&c[scope.kind+'Uid']!==scope.uid)throw Error('City inventory identity/scope mismatch');
      seen.add(c.uid);rows.push(c);
    }
    if(rows.length===total)return rows;
    start+=items.length;
  }
  throw Error('City inventory page limit reached');
}
export function selectScope(rows,scope){
  if(scope.kind==='all')return rows;
  if(scope.kind==='sector'&&rows.some(c=>!c.sectorUid||!c.sector))throw Error('Sector coverage incomplete: missing sector reference');
  if(scope.uid)return rows.filter(c=>c[scope.kind+'Uid']===scope.uid);
  if(rows.some(c=>!c[scope.kind]))throw Error('Cannot resolve scope with missing location names');
  const selected=rows.filter(c=>norm(c[scope.kind])===norm(scope.target));
  const ids=new Set(selected.map(c=>c[scope.kind+'Uid']));
  if(ids.size!==1)throw Error('Named scope missing or ambiguous; use exact UID');
  return selected;
}
export function classify(rows,policy=NAMING_POLICY){
  const cells=new Map(),names=new Map();
  for(const c of rows){
    if(c.x!==null&&c.y!==null){
      const k=[c.planetUid,c.x,c.y].join(':');cells.set(k,(cells.get(k)??0)+1);
    }
    const p=policy.prefixes[c.ownerUid]??null;
    if(p&&c.planet&&c.x!==null&&c.y!==null){
      const key=c.planetUid+'|'+p+' '+c.planet+' ('+c.x+','+c.y+')';
      names.set(key,(names.get(key)??0)+1);
    }
  }
  return rows.map(c=>{
    if(isMemorial(c.uid))return {...c,proposedName:null,status:'compliant',reasons:['Protected Kashyyyk memorial']};
    const p=policy.prefixes[c.ownerUid]??null, reasons=[];
    if(!p)reasons.push('faction prefix policy pending confirmation');
    if(!c.planet||c.x===null||c.y===null)reasons.push('missing planet name or surface coordinates');
    if(c.currentName===null)reasons.push('missing current name');
    const proposedName=p&&c.planet&&c.x!==null&&c.y!==null?p+' '+c.planet+' ('+c.x+','+c.y+')':null;
    if(proposedName&&[...proposedName].length>50)reasons.push('proposed name exceeds 50 characters');
    if(cells.get([c.planetUid,c.x,c.y].join(':'))>1||names.get(c.planetUid+'|'+proposedName)>1)reasons.push('conflicting city identity or proposed name');
    return {...c,proposedName,status:reasons.length?'review':c.currentName===proposedName?'compliant':'rename-candidate',reasons};
  }).sort((a,b)=>a.systemUid.localeCompare(b.systemUid)||a.planetUid.localeCompare(b.planetUid)||(a.y??-1)-(b.y??-1)||(a.x??-1)-(b.x??-1)||a.uid.localeCompare(b.uid));
}
export async function audit(read,scope,policy=NAMING_POLICY){
  const all=[],coverage=[];
  for(const owner of OWNERS){
    const rows=await scanOwner(read,owner,scope);
    all.push(...rows);coverage.push({ownerUid:owner,status:'complete',count:rows.length});
  }
  if(new Set(all.map(c=>c.uid)).size!==all.length)throw Error('Duplicate city UID across owners');
  const cities=classify(selectScope(all,scope),policy);
  const counts={compliant:0,'rename-candidate':0,review:0};
  const planets={},systems={},sectors={};
  for(const c of cities){
    counts[c.status]++;
    if(c.sectorUid){const t=sectors[c.sectorUid]??={sector:c.sector,compliant:0,'rename-candidate':0,review:0};t[c.status]++;}
    const p=planets[c.planetUid]??={planet:c.planet,system:c.system,systemUid:c.systemUid,compliant:0,'rename-candidate':0,review:0};
    p[c.status]++;
    const s=systems[c.systemUid]??={system:c.system,compliant:0,'rename-candidate':0,review:0};
    s[c.status]++;
  }
  const report={version:1,policy:policy.id,createdAt:new Date().toISOString(),scope,complete:true,coverage,counts,sectors,systems,planets,cities};
  return {...report,identity:digest(report)};
}
// Generate an exact review plan; deliberately does not perform writes.
export function preparePlan(report,scope){
  const {identity,...body}=report;
  if(report.version!==1||report.complete!==true||identity!==digest(body)||!OWNERS.every(o=>report.coverage.some(c=>c.ownerUid===o&&c.status==='complete')))throw Error('Invalid audit');
  if(scope.kind==='all')throw Error('Global rename approval prohibited');
  const age=Date.now()-Date.parse(report.createdAt);
  if(!(age>=0&&age<=24*60*60*1000))throw Error('Stale audit');
  if(report.scope.uid&&scope.uid&&report.scope.kind===scope.kind&&report.scope.uid!==scope.uid)throw Error('Outside audit scope');
  const depth={all:0,sector:1,system:2,planet:3};
  if(depth[scope.kind]<depth[report.scope.kind])throw Error('Requested plan exceeds audit scope');
  const cities=selectScope(report.cities,scope);
  if(!cities.length)throw Error('Empty or unobserved scope');
  if(cities.some(c=>c.status==='review'))throw Error('Resolve review entries before preparing plan');
  const candidates=cities.filter(c=>c.status==='rename-candidate'&&!isMemorial(c.uid)).map(({uid,ownerUid,systemUid,planetUid,x,y,currentName,proposedName})=>({uid,ownerUid,systemUid,planetUid,x,y,currentName,proposedName}));
  const plan={version:1,auditIdentity:identity,scope,createdAt:new Date().toISOString(),candidates};
  return {...plan,identity:digest(plan)};
}
