import {readFileSync,writeFileSync} from 'node:fs';
import {createHash,createPublicKey} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {decrypt,encrypt} from '../api-parity/private-audit-envelope.mjs';

export function buildReview(report,sourceRunId){
 const {identity,...body}=report;
 const digest=createHash('sha256').update(JSON.stringify(body)).digest('hex');
 if(report.version!==1||report.complete!==true||digest!==identity||
   !/^\d+$/.test(sourceRunId)||!Array.isArray(report.cities)||
   !['20:1174','20:1838'].every(o=>report.coverage.some(c=>c.ownerUid===o&&c.status==='complete')))throw Error('Invalid city report');
 const entries=report.cities.filter(c=>c.status!=='compliant').map(c=>({
   uid:c.uid,ownerUid:c.ownerUid,ownerName:c.ownerName,systemUid:c.systemUid,system:c.system,
   planetUid:c.planetUid,planet:c.planet,sectorUid:c.sectorUid,sector:c.sector,x:c.x,y:c.y,currentName:c.currentName,
   proposedName:c.proposedName,status:c.status,reasons:c.reasons}));
 if(entries.some(c=>!['rename-candidate','review'].includes(c.status))||
   entries.length!==report.counts['rename-candidate']+report.counts.review||
   report.cities.length!==entries.length+report.counts.compliant)throw Error('Invalid audit counts');
 return {version:1,sourceRunId,auditIdentity:identity,createdAt:report.createdAt,scope:report.scope,
   policy:report.policy,counts:report.counts,planets:report.planets,systems:report.systems,sectors:report.sectors,entries};
}
export function recoverReview(input,privateKey,sourceRunId){
 let envelope,report,bytes;
 if(!privateKey)throw Error('missing-key');
 try{createPublicKey(privateKey);}catch{throw Error('invalid-key');}
 try{envelope=JSON.parse(input);}catch{throw Error('invalid-envelope');}
 try{bytes=decrypt(envelope,privateKey);}catch{throw Error('decrypt-failed');}
 try{report=JSON.parse(bytes);}catch{throw Error('invalid-report-json');}
 try{return buildReview(report,sourceRunId);}catch{throw Error('report-validation-failed');}
}
export function recipientKey(encoded){
 // Explicit alias for a public-only, pinned review recipient; no private key in GitHub.
 if(encoded==='chat')encoded=readFileSync(new URL('./chat-review-public-key.txt',import.meta.url),'utf8').trim();
 if(typeof encoded!=='string'||encoded.length>2048||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw Error('invalid-recipient-key');
 try{
  const der=Buffer.from(encoded,'base64');
  if(der.toString('base64')!==encoded)throw Error();
  const key=createPublicKey({key:der,format:'der',type:'spki'});
  if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<2048||key.asymmetricKeyDetails.modulusLength>4096)throw Error();
  return key;
 }catch{throw Error('invalid-recipient-key');}
}
export function sealReview(input,hostPrivateKey,sourceRunId,recipient){
 const key=recipientKey(recipient);
 const review=recoverReview(input,hostPrivateKey,sourceRunId);
 return encrypt(Buffer.from(JSON.stringify(review)),key);
}
const stages=new Set(['missing-key','invalid-key','invalid-envelope','decrypt-failed','invalid-report-json','report-validation-failed','input-read-failed','output-write-failed','missing-input','invalid-recipient-key']);
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [input,output,sourceRunId]=process.argv.slice(2);
  if(!input||!output||!sourceRunId)throw Error('missing-input');
  let bytes;
  try{bytes=readFileSync(input,'utf8');}catch{throw Error('input-read-failed');}
  const review=sealReview(bytes,process.env.SWC_API_SNAPSHOT_PRIVATE_KEY,sourceRunId,process.env.CITY_REVIEW_PUBLIC_KEY);
  try{writeFileSync(output,JSON.stringify(review,null,2)+'\n',{flag:'wx',mode:0o600});}catch{throw Error('output-write-failed');}
  console.log('Prepared recipient-encrypted city review.');
 }catch(e){console.error('Private review preparation failed: '+(stages.has(e.message)?e.message:'unknown-stage'));process.exitCode=1;}
}
