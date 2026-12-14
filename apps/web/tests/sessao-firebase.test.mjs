import test from 'node:test';
import assert from 'node:assert/strict';
import {criarAcesso} from '../app/lib/acesso-autenticado.mjs';
import {ApiError} from '../app/lib/bevans-api.mjs';

function ambiente(getIdToken, request=async token=>token) {
 const user={uid:'sintetico',getIdToken};
 let atual=user;
 const sair=async candidato=>{if(candidato===atual)atual=null;};
 return {user,sair,ativo:()=>atual===user,...criarAcesso({contaAtual:u=>u===atual,sair,request})};
}
test('20 consultas simultâneas compartilham o token obtido pelo SDK',async()=>{
 let chamadas=0;
 const auth=ambiente(async()=>{chamadas++;return 'valido';});
 const respostas=await Promise.all(Array.from({length:20},()=>auth.consultar(auth.user,'/perfil')));
 assert.deepEqual([...new Set(respostas)],['valido']);
 assert.equal(chamadas,1);
});
test('resposta pendente de outra conta é descartada após logout',async()=>{
 const resposta=Promise.withResolvers(),iniciada=Promise.withResolvers();
 const auth=ambiente(async()=>'antigo',async()=>{iniciada.resolve();return resposta.promise;});
 const leitura=auth.consultar(auth.user,'/perfil');
 await iniciada.promise;
 await auth.sair(auth.user);
 resposta.resolve({nome:'Pessoa anterior'});
 await assert.rejects(leitura,/conta mudou/);
});
test('revogação pede novo login e falha de rede permite tentar de novo',async()=>{
 for(const [code,permanece] of [['auth/user-token-expired',false],['auth/invalid-refresh-token',false],['auth/network-request-failed',true]]){
  const auth=ambiente(async()=>{throw Object.assign(Error(),{code});});
  await assert.rejects(auth.obterToken(auth.user));
  assert.equal(auth.ativo(),permanece);
 }
});
test('401 força renovação antes de repetir uma consulta',async()=>{
 const tokens=[];
 const auth=ambiente(async forcar=>forcar?'novo':'antigo',async token=>{
  tokens.push(token);
  if(token==='antigo')throw new ApiError('Expirado',401);
  return 'perfil';
 });
 assert.equal(await auth.consultar(auth.user,'/perfil'),'perfil');
 assert.deepEqual(tokens,['antigo','novo']);
});
test('escrita rejeitada não é repetida automaticamente',async()=>{
 let chamadas=0;
 const auth=ambiente(async()=> 'valido',async()=>{chamadas++;throw new ApiError('Recusado',401);});
 await assert.rejects(auth.consultar(auth.user,'/turmas',{method:'POST'}),e=>e.status===401);
 assert.equal(chamadas,1);
});
test('403 preserva a identidade e não dispara renovação',async()=>{
 const renovacoes=[];
 const auth=ambiente(async forcar=>{renovacoes.push(forcar);return 'valido';},async()=>{throw new ApiError('Acesso restrito',403);});
 await assert.rejects(auth.consultar(auth.user,'/restrito'),e=>e.status===403);
 assert.deepEqual(renovacoes,[false]);
 assert.equal(auth.ativo(),true);
});

// Exercita o transporte HTTP real: um Response 401 não é uma exceção de fetch.
import {consultarDirectionsAutenticado} from '../app/lib/directions-transport.mjs';
test('Directions 401 renova token sem repetir POST e preserva resposta original',async t=>{
 const anterior=process.env.NEXT_PUBLIC_BEVANS_API_URL;process.env.NEXT_PUBLIC_BEVANS_API_URL='https://api.example.test';
 t.after(()=>{if(anterior===undefined)delete process.env.NEXT_PUBLIC_BEVANS_API_URL;else process.env.NEXT_PUBLIC_BEVANS_API_URL=anterior;});
 let token='antigo',forcadas=0,posts=0;
 const auth=ambiente(async force=>{if(force){forcadas++;token='novo';}return token;});
 const fetcher=async(_,o)=>{posts++;assert.equal(o.headers.get('Authorization'),'Bearer antigo');assert.equal(o.method,'POST');return Response.json({codigo:'ID_TOKEN_EXPIRED'},{status:401});};
 const result=await consultarDirectionsAutenticado(auth,auth.user,'/viagens/42/directions',{method:'POST',body:'{}'},fetcher);
 assert.equal(result.status,401);assert.equal(forcadas,1);assert.equal(posts,1);assert.equal(await auth.consultar(auth.user,'/perfil'),'novo');
});
test('Directions descarta 401 em trânsito após invalidação da conta',async t=>{
 const anterior=process.env.NEXT_PUBLIC_BEVANS_API_URL;process.env.NEXT_PUBLIC_BEVANS_API_URL='https://api.example.test';
 t.after(()=>{if(anterior===undefined)delete process.env.NEXT_PUBLIC_BEVANS_API_URL;else process.env.NEXT_PUBLIC_BEVANS_API_URL=anterior;});
 const gate=Promise.withResolvers(),iniciada=Promise.withResolvers();let forcadas=0,posts=0;
 const auth=ambiente(async force=>{if(force)forcadas++;return 'antigo';});
 const pending=consultarDirectionsAutenticado(auth,auth.user,'/viagens/42/directions',{method:'POST',body:'{}'},async()=>{posts++;iniciada.resolve();return gate.promise;});
 const rejected=assert.rejects(pending,/conta mudou/);
 await iniciada.promise;auth.invalidar(auth.user);await auth.sair(auth.user);gate.resolve(Response.json({codigo:'ID_TOKEN_EXPIRED'},{status:401}));
 await rejected;assert.equal(posts,1);assert.equal(forcadas,0);
});
