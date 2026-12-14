// Verifica o tarball produzido pelo MESMO gerador local do EAS CLI.
// Sem login, GraphQL, build remoto, upload, assinatura ou alteração de versionCode.
// API interna fixada em eas-cli 27.11.0; falhar se o contrato deixar de existir.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const mobile = path.join(root,'apps/mobile');
const cli = path.resolve(process.argv[2] || '');
const eas = require(path.join(mobile,'eas.json'));
const installed = require(path.join(cli,'package.json'));
assert.equal(installed.version,'27.11.0');
const GitClient = require(path.join(cli,'build/vcs/clients/git')).default;
const {makeProjectTarballAsync} = require(path.join(cli,'build/build/utils/repository'));
async function main(){
 const files = execFileSync('git',['ls-files','-z','packages/maps','packages/navigation','packages/types','packages/api','packages/auth','packages/tracking','packages/operations','packages/notifications','packages/updates','apps/mobile/modules/bevans-updates','apps/mobile/plugins/withReleaseIdentity.cjs','apps/mobile/metro.config.js','apps/mobile/package.json','apps/mobile/package-lock.json','apps/mobile/eas.json'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
 for(const required of ['packages/maps/index.ts','packages/navigation/index.ts','packages/navigation/roteiro.ts','packages/navigation/direcoes.ts','packages/navigation/economia.ts','packages/types/index.ts','packages/types/validation.ts','packages/api/index.ts','packages/auth/index.ts','packages/tracking/index.ts','packages/operations/turmas/index.ts','packages/operations/passageiros/index.ts','packages/operations/enderecos/index.ts','packages/operations/rotas/index.ts','packages/operations/rotas/types.ts','packages/operations/rotas/catalogo.ts','packages/operations/coleta/index.ts','packages/operations/viagens/index.ts','packages/operations/presenca/index.ts','packages/operations/presenca/alteracao.ts','packages/operations/excursoes/index.ts','packages/operations/excursoes/navegacao.ts','packages/operations/excursoes/passageiro.ts','packages/operations/excursoes/mapa.ts','packages/operations/excursoes/formulario.ts','packages/operations/excursoes/validacao.ts','packages/operations/excursoes/types.ts','packages/operations/historico/index.ts','packages/operations/enderecos/favoritos.ts','packages/notifications/index.ts','packages/updates/index.ts','packages/updates/classify.ts','packages/updates/controller.ts','apps/mobile/plugins/withReleaseIdentity.cjs','apps/mobile/modules/bevans-updates/expo-module.config.json','apps/mobile/package.json','apps/mobile/package-lock.json','apps/mobile/eas.json'])
  assert.ok(files.includes(required),'Arquivo necessário não versionado: '+required);
 const vcs = new GitClient({maybeCwdOverride:mobile,requireCommit:eas.cli?.requireCommit===true});
 let arquivo;
 try{
  arquivo=await makeProjectTarballAsync(vcs);
  const nomes=execFileSync('tar',['-tzf',arquivo.path],{encoding:'utf8',maxBuffer:16*1024*1024}).split('\n').map(n=>n.replace(/^\.\//,'').replace(/\/\.$/,''));
  const presentes=new Set(nomes.map(n=>n.replace(/^project\/\.\//,'project/')));
  for(const file of files){
   const member=nomes.find(n=>n==='project/'+file||n==='project/./'+file);
   assert.ok(member&&presentes.has('project/'+file),'Ausente do tarball EAS: '+file);
   const bytes=execFileSync('tar',['-xOzf',arquivo.path,member],{maxBuffer:32*1024*1024});
   assert.deepEqual(bytes,fs.readFileSync(path.join(root,file)),'Conteúdo divergente: '+file);
  }
  assert.ok(!nomes.some(n=>/(^|\/)(node_modules|\.env|google-services\.json)(\/|$)|\.(jks|p12|p8|key|mobileprovision)$/.test(n)),'Arquivo local ou sensível no contexto');
  console.log('EAS CLI '+installed.version+' tarball local: '+files.length+' arquivos conferidos byte a byte; '+arquivo.size+' bytes; HEAD '+execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim());
 }finally{if(arquivo?.path)fs.rmSync(arquivo.path,{force:true});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
