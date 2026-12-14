const {withDangerousMod}=require('expo/config-plugins');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
// Stable metadata must be embedded BEFORE native signing; no credentials in this file.
function identity(env){
 const channel=env.BEVANS_RELEASE_CHANNEL;
 if(!channel)return null;
 if(!['stable','experimental'].includes(channel))throw Error('Canal de release inválido.');
 if(env.EXPO_PUBLIC_APP_ENV!=='production'||!/^[a-f0-9]{40}$/.test(env.BEVANS_BUILD_SHA||'')||!/^[a-f0-9]{64}$/.test(env.BEVANS_RUNTIME_ID||''))
  throw Error('Release estável exige configuração de produção, SHA e fingerprint autorizados.');
 const der=Buffer.from(env.BEVANS_UPDATE_PUBLIC_KEY_DER_BASE64||'','base64');
 const key=crypto.createPublicKey({key:der,format:'der',type:'spki'});
 if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<2048)throw Error('Chave pública de manifesto incompatível.');
 if(!/^[1-9]\d*$/.test(env.GITHUB_RUN_ID||'')||!/^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT||''))throw Error('Proveniência GitHub ausente.');
 return {buildRunId:env.GITHUB_RUN_ID,buildRunAttempt:env.GITHUB_RUN_ATTEMPT,channel,commitSha:env.BEVANS_BUILD_SHA,runtimeId:env.BEVANS_RUNTIME_ID,publicKeySha256:crypto.createHash('sha256').update(der).digest('hex')};
}
module.exports=config=>withDangerousMod(config,['android',async c=>{
 const dir=path.join(c.modRequest.platformProjectRoot,'app','src','main','assets');
 const file=path.join(dir,'bevans-release.json'),data=identity(process.env);
 if(data){fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(file,JSON.stringify(data)+'\n');}
 else fs.rmSync(file,{force:true});
 return c;
}]);
module.exports.identity=identity;
