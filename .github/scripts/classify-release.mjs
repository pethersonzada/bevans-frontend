import {execFileSync} from 'node:child_process';
import {classifyChanges} from '../../packages/updates/classify.ts';
const [base,head]=process.argv.slice(2);
if(![base,head].every(s=>/^[a-f0-9]{40}$/.test(s||'')))throw Error('SHAs completos obrigatórios.');
const names=execFileSync('git',['diff','--name-only','--no-renames','-z',base,head],{encoding:'utf8'}).split('\0').filter(Boolean);
console.log(JSON.stringify({base,head,paths:names,...classifyChanges(names),publicationAllowed:false,otaEnabled:false},null,2));
