import {readFileSync,writeFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {parseArgs} from 'node:util';
import {createMineRead} from '../mine-restart/discover.mjs';
import {encrypt} from '../api-parity/private-audit-envelope.mjs';
import {audit,scopeFor} from './audit.mjs';
const {values}=parseArgs({options:{scope:{type:'string',default:'planet'},target:{type:'string',default:'Kashyyyk'},output:{type:'string'},encrypted:{type:'boolean',default:false},credential:{type:'string'}}});
if(!values.output)throw Error('An output path is required');
const saved=values.credential?JSON.parse(readFileSync(values.credential,'utf8')):null;
const accessToken=saved?.accessToken??process.env.SWC_ACCESS_TOKEN;
const deadline=Math.min(Date.now()+30*60_000,saved?saved.expiresAt-60_000:Infinity);
if(!Number.isFinite(deadline)||deadline<=Date.now())throw Error('Access credential expired or invalid');
let publicKey;
if(values.encrypted){
 if(process.env.SWC_API_SNAPSHOT_PRIVATE_KEY){
  try{publicKey=createPublicKey(process.env.SWC_API_SNAPSHOT_PRIVATE_KEY);}catch{throw Error('Hosted audit encryption key invalid');}
 }else if(process.env.GITHUB_ACTIONS==='true')throw Error('Hosted audit encryption key missing');
 else publicKey=readFileSync(new URL('../planet-api/snapshot-analysis-public-key.pem',import.meta.url));
}
const report=await audit(await createMineRead(accessToken,deadline),scopeFor(values.scope,values.target));
const bytes=Buffer.from(JSON.stringify(report,null,2)+'\n');
const output=values.encrypted?JSON.stringify(encrypt(bytes,publicKey)):bytes;
writeFileSync(values.output,output,{flag:'wx',mode:0o600});
console.log(JSON.stringify({complete:report.complete,scope:report.scope.kind,counts:report.counts,planetCount:Object.keys(report.planets).length,systemCount:Object.keys(report.systems).length,sectorCount:Object.keys(report.sectors).length}));
