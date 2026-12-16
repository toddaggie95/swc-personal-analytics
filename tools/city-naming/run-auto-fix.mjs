import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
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
 const approved=open(priorPath),fresh=open(freshPath);
 const saved=JSON.parse(readFileSync(credentialPath,'utf8'));
 if(!saved.accessToken||!Number.isFinite(saved.expiresAt)||saved.expiresAt<Date.now()+5*60_000)throw Error('credential unavailable');
 const read=await createMineRead(saved.accessToken,Math.min(saved.expiresAt-60_000,Date.now()+15*60_000));
 const save=async journal=>{last=journal;writeFileSync(output+'.tmp',JSON.stringify(encrypt(Buffer.from(JSON.stringify(journal)),key)),{mode:0o600});renameSync(output+'.tmp',output);};
 const getCity=async uid=>{
  if(isMemorial(uid)||!/^7:\d+$/.test(uid))throw Error('invalid city UID');
  const r=await read.get('inventory/cities/'+uid+'/');
  if(!r.ok)throw Error('city detail failed');
  const e=(await r.json()).swcapi?.entity;return e?.value??e;
 };
 const postName=async(uid,name)=>{
  if(isMemorial(uid)||!/^7:\d+$/.test(uid)||typeof name!=='string'||[...name].length>50||Date.now()+95_000>=saved.expiresAt)throw Error('invalid write target or credential');
  await delay(1000);
  const response=await fetch('https://www.swcombine.com/ws/v2.0/inventory/cities/'+uid+'/name/',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(25_000),
   headers:{Accept:'application/json',Authorization:'OAuth '+saved.accessToken,'Content-Type':'application/json'},
   body:JSON.stringify({new_value:name})
  });
  const body=await response.json().catch(()=>null);
  console.log(JSON.stringify(renameDiagnostics(response.status,body,saved)));
  const data=body?.swcapi?.result?.data;
  await delay(1000);
  return response.ok&&data?.succeeded?.entity?.length===1&&data.succeeded.entity[0]?.uid===uid&&data?.failed?.entity?.length===0;
 };
 await applyApproved({approved,fresh,policy:NAMING_POLICY,getCity,postName,save});
}catch{process.exitCode=1;console.error('City auto-fix blocked or stopped; inspect encrypted journal.');}
finally{if(last)console.log(JSON.stringify({confirmed:last.confirmed.length,unconfirmed:last.unconfirmed.length,pending:last.pending,stopReason:last.stopReason}));}
