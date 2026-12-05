const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./helpers/excursoes.cjs');
const filtros={cidade:' Recife ',destino:'Campus',categoria:'UNIVERSITARIA',somenteFavoritas:true,origem:'Terminal',campus:'UFPE',data:'2026-12-07',turno:'NOITE',modo:'FLEXIVEL',somenteComVagas:true};
const item=id=>({id,nome:'Rota '+id,cidade:'Recife',origem:'Terminal',destino:'Campus',motoristaNome:'Fixture',categoria:'UNIVERSITARIA',modo:'FLEXIVEL',favorita:true,dias:['MONDAY'],horarioIda:'07:00',horarioVolta:null,vagas:{capacidade:12,ocupados:2,disponiveis:10}});
function cliente(resposta){const chamadas=[];const m=harness('src/services/catalogo.ts',{extras:{'../config/api':{apiRequest:async(url,op)=>{chamadas.push({url,op});return resposta;}}}}).mod;return {m,chamadas};}
test('catálogo cursor envia todos os filtros, sinal de cancelamento e não envia página offset',async()=>{
 const {m,chamadas}=cliente({itens:[item(8),item(9)],proximoCursor:9});const signal=new AbortController().signal;
 const r=await m.consultarCatalogoCursor(filtros,7,signal);assert.equal(r.proximoCursor,9);assert.equal(chamadas.length,1);
 const url=new URL(chamadas[0].url,'https://example.test');assert.equal(url.pathname,'/rotas-publicas/catalogo/cursor');
 for(const [k,v] of Object.entries(filtros))assert.equal(url.searchParams.get(k),String(v).trim());
 assert.equal(url.searchParams.get('cursor'),'7');assert.equal(url.searchParams.has('pagina'),false);assert.equal(chamadas[0].op.signal,signal);
});
test('catálogo cursor rejeita IDs repetidos, fora de ordem e cursor inconsistente',async()=>{
 for(const resposta of [{itens:[item(8),item(8)],proximoCursor:null},{itens:[item(9),item(8)],proximoCursor:null},{itens:[item(8)],proximoCursor:99},{itens:[item(7)],proximoCursor:null},{itens:[],proximoCursor:9}]){
  const {m}=cliente(resposta);await assert.rejects(()=>m.consultarCatalogoCursor(filtros,7),/inválid/i);
 }
 const {m,chamadas}=cliente({itens:[],proximoCursor:null});await assert.rejects(()=>m.consultarCatalogoCursor(filtros,-1));assert.equal(chamadas.length,0);
 assert.equal((await m.consultarCatalogoCursor(filtros,null)).proximoCursor,null);
 assert.equal(new URL(chamadas[0].url,'https://example.test').searchParams.has('cursor'),false);
});
