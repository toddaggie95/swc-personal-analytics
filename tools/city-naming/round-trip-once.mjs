import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {createMineRead} from '../mine-restart/discover.mjs';
import {scanOwner,normalize,isMemorial} from './audit.mjs';

const owner='20:1174';
const fingerprint=c=>createHash('sha256').update(JSON.stringify([c.uid,c.ownerUid,c.planetUid,c.x,c.y,c.currentName])).digest('hex');
const guard=ok=>{if(!ok)throw Error('guard');};
async function run(){
 const env=process.env;
 guard(env.GITHUB_EVENT_NAME==='push'&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_RUN_ATTEMPT==='1');
 const saved=JSON.parse(readFileSync(env.RUNNER_TEMP+'/swc-city-private/tokens.json','utf8'));
 const read=await createMineRead(saved.accessToken,Math.min(Date.now()+600000,saved.expiresAt-90000));
 const rows=await scanOwner(read,owner,{kind:'all'});
 const matches=rows.filter(c=>fingerprint(c)==='8983b4c053b8c4b3b4d40c923913eada53c0e824d5f924290cadb3357044f1d5');
 guard(matches.length===1);
 const c=matches[0],id=c.uid,original=c.currentName;
 const temporary='TFF '+c.planet+' ('+c.x+','+c.y+')';
 guard(!isMemorial(id)&&c.ownerUid===owner&&original===temporary.replace(',',', ')&&original.length<=50);
 guard(!rows.some(r=>r.uid!==id&&[original,temporary].includes(r.currentName)));
 const endpoint='inventory/cities/'+id+'/';
 async function detail(){
  const res=await read.get(endpoint);
  guard(res.ok);
  const row=normalize((await res.json()).swcapi.entity,owner);
  guard(['uid','ownerUid','systemUid','planetUid','planet','x','y'].every(k=>row[k]===c[k]));
  return row.currentName;
 }
 async function post(name){
  guard(!isMemorial(id)&&[original,temporary].includes(name));
  await wait(1100);
  try{
   const res=await fetch('https://www.swcombine.com/ws/v2.0/'+endpoint+'name/',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),
    headers:{Accept:'application/json',Authorization:'OAuth '+saved.accessToken,'Content-Type':'application/json'},
    body:JSON.stringify({new_value:name})});
   const data=(await res.json().catch(()=>null))?.swcapi?.result?.data;
   console.log(JSON.stringify({http:res.status,ack:data?.succeeded?.entity?.[0]?.uid===id,failed:data?.failed?.entity?.length??null}));
  }catch{console.log('Response uncertain. Checking actual state.');}
 }
 async function observe(expected){
  for(const ms of [1500,3000,6000,10000]){
   await wait(ms);
   let value;
   try{value=await detail();}catch{continue;}
   guard(value===original||value===temporary);
   if(value===expected)return true;
  }
  return false;
 }
 guard(await detail()===original&&saved.expiresAt>Date.now()+600000);
 console.log('Exact TFF original verified');
 await post(temporary);
 guard(await observe(temporary));
 console.log('Temporary name verified by GET');
 await post(original);
 guard(await observe(original));
 console.log('Exact original restored by GET');
 await wait(4000);
 guard(await detail()===original);
 console.log('Final independent GET confirmed restoration');
}
run().catch(()=>{console.error('Round trip incomplete. Check state before further action.');process.exitCode=1;});
