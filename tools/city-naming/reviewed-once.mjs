import {createHash} from 'node:crypto';
import {approvedTargets} from './auto-fix.mjs';
import {audit,scopeFor} from './audit.mjs';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const requireOK=ok=>{if(!ok)throw Error('Mismatch');};
const memorial=r=>r.cities.filter(c=>isMemorial(c.uid));
function sector(r,id){
 const {identity,...body}=r;
 const view={...body,scope:scopeFor('sector',id),cities:r.cities.filter(x=>x.sectorUid===id)};
 return {...view,identity:digest(view)};
}
export function plan(prior,current){
 const {identity,...body}=prior;
 requireOK(digest(body)===identity&&identity==='01bbde13477b6ec1868a4989531e9c4afa0bf27fd080c208bdd795311a592185');
 requireOK(memorial(prior).length===1&&memorial(current).length===1&&digest(memorial(prior))===digest(memorial(current)));
 const batches=[];
 for(const [id,n,hash] of [["25:114",1,"3a34fe2fa03d8b048ce09402af1fa3cfee91341169c985c13a6386ea8d1eb522"],["25:102",10,"18c8888f61717d5ea7cc193c790a3246f3a42064d2d306562af95fd72d8378e1"],["25:359",11,"f34ac1dff2e72fe3bc9afe939d609eabe6c87e93004061426763ec876f82fcc5"],["25:310",23,"6a3563b88e9bd47b3870adcb2fd69dd313eaf669ba50435fb4a561f3c9fc7bc5"],["25:124",26,"a7c9f6ab284d21f9d7e56e9dc2f36f0a5d52a600dac4d73b6cd1ebb3a470a31a"],["25:312",37,"3ea85e2dab837e6b8a39e25d5dc9e0fc541c2921adf7be14a26cba81efeeeab3"],["25:292",46,"b4e9ad91ca41b55a5b8833d83adb3cdc202f65ed9bc127f155a284386d25af79"],["25:272",80,"8576f4b5c911aa22664abc882e070b6b60c6c1b4ff925e55b3c3dd8af70f0350"],["25:267",106,"bfe32ba1094f72351856f3a484b4e211527140cc7684e42a648b12baad0a39d4"]]){
  const approved=sector(prior,id),fresh=sector(current,id);
  const targets=approvedTargets(approved,fresh);
  requireOK(targets.length===n&&digest(targets.map(c=>[c.uid,c.ownerUid,c.planetUid,c.x,c.y,c.currentName,c.proposedName]).sort((a,b)=>a[0].localeCompare(b[0])))===hash);
  requireOK(targets.every(c=>!isMemorial(c.uid)&&!current.cities.some(r=>r.uid!==c.uid&&r.currentName===c.proposedName)));
  batches.push({approved,fresh,targets});
 }
 return batches;
}
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {ReadPacer} from '../api-parity/production-read-pacer.ts';
import {decrypt,encrypt} from '../api-parity/private-audit-envelope.mjs';
import {createMineRead} from '../mine-restart/discover.mjs';
import {applyApproved,renameDiagnostics} from './auto-fix.mjs';
import {NAMING_POLICY,isMemorial} from './audit.mjs';

const [priorPath,freshPath,credentialPath,output]=process.argv.slice(2);
let last;
try{
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_RUN_ATTEMPT!=='1'||process.env.CITY_AUTO_FIX!=='true')throw Error('explicit fresh main auto-fix required');
 const secret=process.env.SWC_API_SNAPSHOT_PRIVATE_KEY;
 const key=createPublicKey(secret);
 const open=path=>JSON.parse(decrypt(JSON.parse(readFileSync(path,'utf8')),secret));
 const approved=open(priorPath);
 const saved=JSON.parse(readFileSync(credentialPath,'utf8'));
 if(!saved.accessToken||!Number.isFinite(saved.expiresAt)||saved.expiresAt<Date.now()+5*60_000)throw Error('credential unavailable');
 const deadline=Math.min(saved.expiresAt-60000,Date.now()+68*60000);
 const pacer=new ReadPacer(undefined,undefined,6500,3660000,1000,deadline);
 async function paced(url,opts){
  await pacer.beforeRequest('inventory');
  const res=await fetch(url,opts);
  pacer.afterResponse('inventory',res.headers);
  return res;
 }
 const read=await createMineRead(saved.accessToken,deadline,paced);
 const fresh=await audit(read,scopeFor('all'));
 const batches=plan(approved,fresh);
 console.log('Verified exact batches',batches.map(b=>b.targets.length));
 let completed=0;
 const history=[];
 const save=async journal=>{last=journal;writeFileSync(output+'.tmp',JSON.stringify(encrypt(Buffer.from(JSON.stringify({completed,history,journal})),key)),{mode:0o600});renameSync(output+'.tmp',output);};
 const getCity=async uid=>{
  if(isMemorial(uid)||!/^7:\d+$/.test(uid))throw Error('invalid city UID');
  const r=await read.get('inventory/cities/'+uid+'/');
  if(!r.ok)throw Error('city detail failed');
  const e=(await r.json()).swcapi?.entity;return e?.value??e;
 };
 const postName=async(uid,name)=>{
  if(isMemorial(uid)||!/^7:\d+$/.test(uid)||typeof name!=='string'||[...name].length>50||Date.now()+95_000>=saved.expiresAt)throw Error('invalid write target or credential');
  requireOK((pacer.summary().quota.remaining??100)>7);
  const response=await paced('https://www.swcombine.com/ws/v2.0/inventory/cities/'+uid+'/name/',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(25_000),
   headers:{Accept:'application/json',Authorization:'OAuth '+saved.accessToken,'Content-Type':'application/json'},
   body:JSON.stringify({new_value:name})
  });
  const body=await response.json().catch(()=>null);
  console.log(JSON.stringify(renameDiagnostics(response.status,body,saved)));
  const data=body?.swcapi?.result?.data;

  return response.ok&&data?.succeeded?.entity?.length===1&&data.succeeded.entity[0]?.uid===uid&&data?.failed?.entity?.length===0;
 };
 for(const batch of batches){
  const result=await applyApproved({...batch,policy:NAMING_POLICY,getCity,postName,save});
  completed+=result.confirmed.length;
  history.push(result);
  console.log('Cumulative confirmed',completed);
 }
 const final=await audit(read,scopeFor('all'));
 const byId=new Map(final.cities.map(c=>[c.uid,c]));
 requireOK(digest(memorial(final))===digest(memorial(approved)));
 for(const c of batches.flatMap(b=>b.targets)){
  const now=byId.get(c.uid);
  requireOK(now?.currentName===c.proposedName&&now.ownerUid===c.ownerUid&&now.status==='compliant');
 }
 console.log(JSON.stringify({completed,memorialUnchanged:true,verified:true,counts:final.counts}));
}catch{process.exitCode=1;console.error('City auto-fix blocked or stopped; inspect encrypted journal.');}
finally{if(last)console.log(JSON.stringify({confirmed:last.confirmed.length,unconfirmed:last.unconfirmed.length,pending:last.pending,stopReason:last.stopReason}));}
