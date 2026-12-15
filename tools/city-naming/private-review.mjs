import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {decrypt} from '../api-parity/private-audit-envelope.mjs';

export function buildReview(report,sourceRunId){
 const {identity,...body}=report;
 const digest=createHash('sha256').update(JSON.stringify(body)).digest('hex');
 if(report.version!==1||report.complete!==true||digest!==identity||
   !/^\d+$/.test(sourceRunId)||!Array.isArray(report.cities)||
   !['20:1174','20:1838'].every(o=>report.coverage.some(c=>c.ownerUid===o&&c.status==='complete')))throw Error('Invalid city report');
 const entries=report.cities.filter(c=>c.status!=='compliant').map(c=>({
   uid:c.uid,ownerUid:c.ownerUid,ownerName:c.ownerName,systemUid:c.systemUid,system:c.system,
   planetUid:c.planetUid,planet:c.planet,x:c.x,y:c.y,currentName:c.currentName,
   proposedName:c.proposedName,status:c.status,reasons:c.reasons}));
 if(entries.some(c=>!['rename-candidate','review'].includes(c.status))||
   entries.length!==report.counts['rename-candidate']+report.counts.review||
   report.cities.length!==entries.length+report.counts.compliant)throw Error('Invalid audit counts');
 return {version:1,sourceRunId,auditIdentity:identity,createdAt:report.createdAt,scope:report.scope,
   counts:report.counts,entries};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [input,output,sourceRunId]=process.argv.slice(2);
  if(!process.env.SWC_API_SNAPSHOT_PRIVATE_KEY||!input||!output)throw Error('Missing input');
  const report=JSON.parse(decrypt(JSON.parse(readFileSync(input,'utf8')),process.env.SWC_API_SNAPSHOT_PRIVATE_KEY));
  writeFileSync(output,JSON.stringify(buildReview(report,sourceRunId),null,2)+'\n',{flag:'wx',mode:0o600});
  console.log('Prepared private city review.');
 }catch{console.error('Private review preparation failed.');process.exitCode=1;}
}
