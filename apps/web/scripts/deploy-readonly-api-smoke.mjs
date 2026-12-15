// Smoke externo somente leitura. Sem token, sem download de APK, sem mutações.
const web='https://bevans-webapp.vercel.app';
const api='https://bevans-api.duckdns.org';
const request=(path,options={})=>fetch(api+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),...options});
const ensure=(ok,msg)=>{if(!ok)throw Error(msg);};
const health=await request('/health');
ensure(health.status===200,'Health HTTP '+health.status);
const body=await health.text();
ensure(body.trim()==='OK','Health não retornou o contrato OK');
const cors=await request('/turmas',{method:'OPTIONS',headers:{Origin:web,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization, content-type'}});
ensure(cors.ok,'Preflight HTTP '+cors.status);
ensure(cors.headers.get('access-control-allow-origin')===web,'Origem oficial não autorizada');
const headers=(cors.headers.get('access-control-allow-headers')||'').toLowerCase().split(',').map(x=>x.trim());
ensure(headers.includes('authorization')&&headers.includes('content-type'),'Headers CORS incompatíveis');
const anonymous=await request('/atualizacoes/distribuicao/canais');
ensure([401,403,404].includes(anonymous.status),'Endpoint de canais retornou HTTP inesperado '+anonymous.status);
await anonymous.body?.cancel();
console.log('PASS: /health HTTP '+health.status+', preflight /turmas HTTP '+cors.status+', canais anônimo HTTP '+anonymous.status);
console.log('A negação anônima não prova implantação da distribuição nem autenticação real. Nenhuma operação privada executada.');
