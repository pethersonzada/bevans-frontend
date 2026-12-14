import {createCipheriv,createDecipheriv,createPublicKey,createPrivateKey,publicEncrypt,privateDecrypt,randomBytes,constants} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {open,stat,rename,rm,mkdir} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
const [mode,src,dst,...names]=process.argv.slice(2);
if(!['seal','open'].includes(mode)||!names.length||new Set(names).size!==names.length)throw Error('arguments');
const magic=Buffer.from('BEVANS02');
const key=mode==='seal'?createPublicKey(process.env.BEVANS_TRANSFER_PUBLIC_PEM||''):createPrivateKey(process.env.BEVANS_TRANSFER_PRIVATE_PEM||'');
if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<2048)throw Error('RSA key required');
const rsa={key,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING};
await mkdir(dst,{recursive:true,mode:0o700});
for(const name of names){
 if(!/^(bevans-(arm64|universal)\.apk|evidence-(arm64|universal)\.json|update-manifest\.json(\.sig)?|checksums\.sha256|release-notes\.md)$/.test(name))throw Error('filename');
 const input=path.join(src,name+(mode==='open'?'.enc':''));
 const output=path.join(dst,name+(mode==='seal'?'.enc':''));
 const tmp=output+'.tmp';
 try {
  if(mode==='seal'){
   const secret=randomBytes(32),nonce=randomBytes(12),wrapped=publicEncrypt(rsa,secret),len=Buffer.alloc(2);len.writeUInt16BE(wrapped.length);
   const header=Buffer.concat([magic,len,wrapped,nonce]);
   const file=await open(tmp,'wx',0o600);try{await file.writeFile(header);}finally{await file.close();}
   const cipher=createCipheriv('aes-256-gcm',secret,nonce);cipher.setAAD(Buffer.concat([header,Buffer.from(name)]));
   await pipeline(createReadStream(input),cipher,createWriteStream(tmp,{flags:'a'}));
   const tail=await open(tmp,'a');try{await tail.writeFile(cipher.getAuthTag());}finally{await tail.close();}
  }else{
   const size=(await stat(input)).size,fd=await open(input,'r');
   let header,tag,wrapped,nonce;
   try{
    const first=Buffer.alloc(10);if((await fd.read(first,0,10,0)).bytesRead!==10||!first.subarray(0,8).equals(magic))throw Error('header');
    const n=first.readUInt16BE(8);if(n<256||n>1024||size<10+n+12+16)throw Error('size');
    header=Buffer.alloc(10+n+12);if((await fd.read(header,0,header.length,0)).bytesRead!==header.length)throw Error('header');
    wrapped=header.subarray(10,10+n);nonce=header.subarray(10+n);tag=Buffer.alloc(16);if((await fd.read(tag,0,16,size-16)).bytesRead!==16)throw Error('tag');
   }finally{await fd.close();}
   const secret=privateDecrypt(rsa,wrapped),decipher=createDecipheriv('aes-256-gcm',secret,nonce);
   decipher.setAAD(Buffer.concat([header,Buffer.from(name)]));decipher.setAuthTag(tag);
   if(size===header.length+16){decipher.final();const empty=await open(tmp,'wx',0o600);await empty.close();}
   else await pipeline(createReadStream(input,{start:header.length,end:size-17}),decipher,createWriteStream(tmp,{flags:'wx',mode:0o600}));
  }
  await rename(tmp,output);
 }finally{await rm(tmp,{force:true});}
}
