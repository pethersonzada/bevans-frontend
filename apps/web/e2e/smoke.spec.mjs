import {test,expect,chromium} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const cors={
 'Access-Control-Allow-Origin':'*',
 'Access-Control-Allow-Methods':'GET,POST,PUT,DELETE,OPTIONS',
 'Access-Control-Allow-Headers':'Authorization,Content-Type,X-Convite,X-Inscricao,X-Client-Version,X-Firebase-gmpid',
 'Cache-Control':'no-store',
};
const respond=(route,body,status=200)=>route.fulfill({status,headers:{...cors,'Content-Type':'application/json'},body:JSON.stringify(body)});
const person=role=>role==='MOTORISTA'?{id:7,nome:'Condutor Homologação',tipo:'MOTORISTA'}:{id:8,nome:'Passageiro Homologação',tipo:'PASSAGEIRO'};

async function mockConta(page,role='MOTORISTA',uid='uid-homologacao'){
 const fakeProfile={...person(role),firebaseUid:uid};
 await page.route('https://identitytoolkit.googleapis.com/**',async route=>{
  if(route.request().url().includes('accounts:lookup'))return respond(route,{users:[{localId:uid,email:'qa@exemplo.invalid'}]});
  if(!route.request().url().includes('signInWithPassword'))return respond(route,{},404);
  await respond(route,{idToken:'synthetic-test-token',refreshToken:'synthetic-refresh',localId:uid,expiresIn:'3600'});
 });
 await page.route('https://api.bevans.invalid/**',async route=>{
  const request=route.request();
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  const url=new URL(request.url()),path=url.pathname;
  if(request.headers().authorization!=='Bearer synthetic-test-token')return respond(route,{message:'Sem sessão'},401);
  if(path==='/usuarios/por-uid/'+uid)return respond(route,fakeProfile);
  if(path==='/turmas/motorista/7')return respond(route,[{id:41,nome:'Turma QA',origemNome:'Origem teste',origemLatitude:-8.1,origemLongitude:-35.1,destinoNome:'Destino teste',destinoLatitude:-8.12,destinoLongitude:-35.12}]);
  if(path==='/turmas/usuario/8/todas')return respond(route,[]);
  if(path==='/turmas/41/passageiros')return respond(route,[]);
  if(path==='/rota/status-atual')return respond(route,{status:'INATIVA'});
  if(path==='/notificacoes/preferencias')return respond(route,{pushOperacional:true,pushInformativo:true});
  if(path==='/notificacoes/nao-lidas')return respond(route,0);
  if(path==='/rotas-publicas/catalogo')return respond(route,{itens:[],total:0,pagina:0,tamanho:20,totalPaginas:0});
  if(path==='/excursoes'||path==='/notificacoes')return respond(route,{itens:[],content:[]});
  return respond(route,[]);
 });
}
async function mockedLogin(page,role,uid){
 await mockConta(page,role,uid);
 await page.goto('/painel');
 await page.getByLabel('E-mail').fill('qa@exemplo.invalid');
 await page.getByLabel('Senha',{exact:true}).fill('senha-sintetica');
 await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await expect(page.locator('.be-app')).toBeVisible();
}

// A barra principal exibe apenas as tarefas recorrentes. As outras ficam em Mais.
async function abrirArea(page,rotulo){
 const barraMovel=page.getByRole('navigation',{name:'Navegação do painel'});
 const nav=await barraMovel.isVisible()?barraMovel:page.getByRole('navigation',{name:'Áreas do painel'});
 const nomesPrimarios={'Mapa e viagens':'Viagens','Explorar rotas':'Rotas','Rotas públicas':'Rotas','Solicitações':'Pedidos'};
 const principal=nomesPrimarios[rotulo]||rotulo;
 if(await nav.getByRole('button',{name:principal,exact:true}).count()){
  await nav.getByRole('button',{name:principal,exact:true}).click();return;
 }
 await nav.getByRole('button',{name:'Mais',exact:true}).click();
 let secundario=rotulo;
 if(rotulo==='Operações')secundario=await page.getByRole('button',{name:'Embarques e operações',exact:true}).count()
  ?'Embarques e operações':'Meu embarque';
 if(rotulo==='Turmas')secundario='Minhas turmas';
 await page.getByRole('button',{name:secundario,exact:true}).click();
}

test('login exige autenticação e aplica política de geolocalização própria',async ({page})=>{
 const response=await page.goto('/painel');
 expect(response.status()).toBe(200);
 await expect(page.getByRole('heading',{name:'Acessar minha conta'})).toBeVisible();
 const policy=response.headers()['permissions-policy'];
 expect(policy).toContain('camera=()');
 expect(policy).toContain('microphone=()');
 expect(policy).toContain('geolocation=(self)');
 await expect(page.getByRole('navigation',{name:'Áreas do painel'})).toHaveCount(0);
});

test('mapa do motorista não quebra sem token Mapbox e operações permanecem protegidas',async ({page})=>{
 const failures=[];
 page.on('pageerror',error=>failures.push(error.message));
 await mockedLogin(page);
 await abrirArea(page,'Mapa e viagens');
 await page.getByRole('combobox',{name:'Turma'}).selectOption('41');
 await expect(page.getByRole('heading',{name:'Mapa da operação'})).toBeVisible();
 await expect(page.getByRole('alert').filter({hasText:'Configure NEXT_PUBLIC_BEVANS_MAPBOX_TOKEN'})).toBeVisible();
 await expect(page.getByText('Sem viagem ativa')).toBeVisible();
 expect(failures).toEqual([]);
});

test('passageiro não recebe controles exclusivos de motorista e perde sessão ao sair',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 await abrirArea(page,'Mais');
 await expect(page.getByRole('button',{name:'Editor de rotas',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Gestão de excursões',exact:true})).toHaveCount(0);
 await abrirArea(page,'Configurações');
 await expect(page.getByRole('heading',{name:'Preferências de notificações'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Falar com motorista autorizado'})).toBeVisible();
 await page.getByRole('button',{name:'Sair da conta'}).click();
 await expect(page.getByRole('heading',{name:'Acessar minha conta'})).toBeVisible();
 const localData=await page.evaluate(()=>JSON.stringify(Object.entries(localStorage)));
 expect(localData).not.toContain('synthetic-test-token');
 expect(localData).not.toContain('synthetic-refresh');
});

test('convite público nunca deixa segredo na URL e usa cabeçalho X-Convite',async ({page})=>{
 const invite='token-sintetico-123';
 const captured=[];
 await page.route('https://api.bevans.invalid/**',async route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  captured.push({path:new URL(route.request().url()).pathname,token:route.request().headers()['x-convite']});
  return respond(route,{
   titulo:'Viagem de homologação',destinoNome:'Centro teste',destinoLatitude:-8.1,destinoLongitude:-35.1,
   partidaEm:'2027-01-05T08:00:00Z',vagasDisponiveis:10,modoColeta:'PARADA_UNICA',
   paradas:[{id:15,nome:'Ponto principal',latitude:-8.11,longitude:-35.11}],
  });
 });
 await page.goto('/convite#'+invite);
 await expect(page.getByRole('heading',{name:'Viagem de homologação'})).toBeVisible();
 await expect(page).toHaveURL(/\/convite$/);
 expect(captured.some(x=>x.path==='/publico/excursoes/convite'&&x.token===invite)).toBeTruthy();
 await expect(page.locator('body')).not.toContainText(invite);
});

test('login permanece utilizável em largura mobile',async ({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto('/painel');
 await expect(page.getByLabel('E-mail')).toBeVisible();
 await expect(page.getByLabel('Senha',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Entrar',exact:true})).toBeVisible();
 const {scrollWidth,viewportWidth}=await page.evaluate(()=>({scrollWidth:document.documentElement.scrollWidth,viewportWidth:window.innerWidth}));
 expect(scrollWidth).toBeLessThanOrEqual(viewportWidth+4);
});

test('identidade do build é pública, sem cache e não divulga ambiente privado',async ({request})=>{
 const r=await request.get('/api/build-info');
 expect(r.status()).toBe(200);
 expect(r.headers()['cache-control']).toContain('no-store');
 expect(r.headers()['x-robots-tag']).toContain('noindex');
 const body=await r.json();
 expect(Object.keys(body).sort()).toEqual(['commit','environment']);
 expect(['production','preview','development','unknown']).toContain(body.environment);
 if(body.commit!==null)expect(body.commit).toMatch(/^[a-f0-9]{40}$/);
});

test('motorista consulta histórico e corrige ausência somente com motivo e versão',async ({page})=>{
 await mockedLogin(page);
 const initial={id:15,alunoId:8,nome:'Passageiro de teste',estado:'NAO_EMBARCOU',versao:4};
 let stored=initial;
 const calls=[];
 await page.route('https://api.bevans.invalid/rota/status-atual?turmaId=41',route=>respond(route,{status:'ATIVA',viagemId:77,sentido:'IDA'}));
 await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77',route=>respond(route,{
  referenciaId:77,tipo:'VIAGEM',sentido:'IDA',
  contadores:{esperados:1,aguardando:stored.estado==='AGUARDANDO'?1:0,naVan:0,naoEmbarcaram:stored.estado==='NAO_EMBARCOU'?1:0,desembarcados:0},
  registros:[stored]
 }));
 await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/passageiros/15/historico',route=>respond(route,[{
  id:9,anterior:'AGUARDANDO',novo:'NAO_EMBARCOU',versaoRegistro:4,criadoEm:'2026-11-21T10:00:00Z',correcao:false,
 }]));
 await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/passageiros/15/estado',route=>{
  const payload=route.request().postDataJSON();calls.push(payload);
  stored={...stored,estado:payload.estado,versao:5};
  return respond(route,stored);
 });
 page.on('dialog',d=>d.accept());
 await abrirArea(page,'Operações');
 await page.getByRole('combobox',{name:'Turma'}).selectOption('41');
 await page.getByRole('button',{name:'Consultar estado oficial'}).click();
 await expect(page.getByText('Passageiro de teste')).toBeVisible();
 await page.getByRole('button',{name:'Histórico do registro'}).click();
 await expect(page.getByRole('heading',{name:'Histórico do registro'})).toBeVisible();
 await expect(page.getByText('Aguardando → Não embarcou')).toBeVisible();
 await page.getByRole('button',{name:'Corrigir para aguardando'}).click();
 await expect(page.getByRole('button',{name:'Confirmar correção'})).toBeDisabled();
 await page.getByRole('textbox',{name:'Motivo da correção'}).fill('Ausência lançada por engano.');
 await page.getByRole('button',{name:'Confirmar correção'}).click();
 await expect(page.getByText('Alteração confirmada pelo servidor. Estado e contadores atualizados.')).toBeVisible();
 expect(calls).toEqual([{estado:'AGUARDANDO',versao:4,correcao:true,motivo:'Ausência lançada por engano.'}]);
 await expect(page.getByText('Estado: Aguardando · Versão: 5')).toBeVisible();
});

test('passageiro acessa somente o próprio registro e histórico da viagem',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 await page.route('https://api.bevans.invalid/turmas/usuario/8/todas',route=>respond(route,[{id:41,nome:'Turma QA'}]));
 await page.route('https://api.bevans.invalid/rota/status-atual?turmaId=41',route=>respond(route,{status:'ATIVA',viagemId:77,sentido:'IDA'}));
 await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/minha',route=>respond(route,{id:15,alunoId:8,estado:'AGUARDANDO',versao:0}));
 await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/minha/historico',route=>respond(route,[]));
 await abrirArea(page,'Operações');
 await page.getByRole('combobox',{name:'Turma'}).selectOption('41');
 await page.getByRole('button',{name:'Consultar estado oficial'}).click();
 await expect(page.getByText('Meu estado:')).toBeVisible();
 await expect(page.getByRole('button',{name:'Corrigir para aguardando'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Histórico do registro'})).toHaveCount(0);
 await page.getByRole('button',{name:'Meu histórico'}).click();
 await expect(page.getByText('Nenhum evento registrado.')).toBeVisible();
});

test('passageiro solicita embarque em parada pública e cancela somente o pendente',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 const rota={id:41,nome:'Rota de teste',cidade:'Cidade exemplo',modo:'FIXA',publicada:true,ativa:true,permitePontoExcepcional:true,
   origemNome:'Terminal',origemLatitude:-8.1,origemLongitude:-35.1,destinoNome:'Campus',destinoLatitude:-8.2,destinoLongitude:-35.2,
   paradas:[{id:7,nome:'Ponto 7',latitude:-8.12,longitude:-35.12,ativa:true}],dias:['MONDAY']};
 const requests=[];
 let status='PENDENTE';
 await page.route('https://api.bevans.invalid/rotas-publicas/catalogo?*',route=>respond(route,{itens:[rota],total:1,pagina:0,tamanho:20,totalPaginas:1}));
 await page.route('https://api.bevans.invalid/rotas-publicas/41',route=>respond(route,rota));
 await page.route('https://api.bevans.invalid/rotas-publicas/41/embarques',route=>{
  requests.push(route.request().postDataJSON());
  return respond(route,{id:92,rotaId:41,status:'PENDENTE'});
 });
 await page.route('https://api.bevans.invalid/embarques/minhas',route=>respond(route,[{id:92,rotaId:41,status,dataOperacao:'2026-11-24',sentido:'IDA',paradaId:7,nomePonto:'Ponto 7'}]));
 await page.route('https://api.bevans.invalid/embarques/92',route=>{status='CANCELADO';return respond(route,{id:92,rotaId:41,status});});
 page.on('dialog',dialog=>dialog.accept());
 await abrirArea(page,'Explorar rotas');
 await page.getByRole('button',{name:'Detalhes oficiais'}).click();
 await expect(page.getByRole('combobox',{name:'Tipo de ponto'}).locator('option')).toHaveCount(2);
 await page.getByRole('combobox',{name:'Parada cadastrada'}).selectOption('7');
 await page.getByRole('button',{name:'Solicitar embarque',exact:true}).click();
 await expect(page.getByText(/Pedido registrado: PENDENTE/)).toBeVisible();
 expect(requests).toHaveLength(1);
 expect(requests[0].paradaId).toBe(7);
 expect(requests[0]).not.toHaveProperty('latitude');
 expect(requests[0]).not.toHaveProperty('alunoId');
 await abrirArea(page,'Solicitações');
 await expect(page.getByRole('button',{name:'Cancelar pedido pendente'})).toBeVisible();
 await page.getByRole('button',{name:'Cancelar pedido pendente'}).click();
 await expect(page.getByRole('button',{name:'Cancelar pedido pendente'})).toHaveCount(0);
});

test('rota FIXA sem exceção não oferece envio de pin particular',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 const rota={id:41,nome:'Rota fixa',cidade:'Teste',modo:'FIXA',publicada:true,ativa:true,permitePontoExcepcional:false,
   paradas:[{id:7,nome:'Ponto',latitude:-8.1,longitude:-35.1,ativa:true}]};
 await page.route('https://api.bevans.invalid/rotas-publicas/catalogo?*',route=>respond(route,{itens:[rota],total:1,pagina:0,tamanho:20,totalPaginas:1}));
 await page.route('https://api.bevans.invalid/rotas-publicas/41',route=>respond(route,rota));
 await abrirArea(page,'Explorar rotas');
 await page.getByRole('button',{name:'Detalhes oficiais'}).click();
 const options=page.getByRole('combobox',{name:'Tipo de ponto'}).locator('option');
 await expect(options).toHaveCount(1);
 await expect(options).toContainText(['Parada cadastrada']);
});

test('navegação recusa snapshot do motorista com passageiros inconsistentes',async ({page})=>{
 await mockedLogin(page);
 await page.route('https://api.bevans.invalid/rota/status-atual?*',route=>respond(route,{status:'ATIVA',estado:'EM_ANDAMENTO',viagemId:77,sentido:'IDA'}));
 await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/snapshot',route=>respond(route,{roteiro:[
  {tipo:'ORIGEM',paradaId:null,nome:'Terminal',latitude:-8.1,longitude:-35.1,passageiros:[]},
  {tipo:'PARADA',paradaId:30,nome:'Parada A',latitude:-8.11,longitude:-35.11,passageiros:[{id:15,nome:'Pessoa teste',latitude:-8.11,longitude:-35.11}]},
  {tipo:'DESTINO',paradaId:null,nome:'Campus',latitude:-8.2,longitude:-35.2,passageiros:[]},
 ],painel:{ordemRevisao:0,modalidade:'PRIVADA',
  tipo:'VIAGEM',referenciaId:77,sentido:'IDA',contadores:{esperados:1},registros:[{alunoId:15,paradaId:30,ordem:2}],
 },paradasConcluidas:[]}));
 await abrirArea(page,'Mapa e viagens');
 await page.getByRole('combobox',{name:'Turma'}).selectOption('41');
 await expect(page.getByRole('alert').filter({hasText:'roteiro não corresponde à operação atual'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Traçar percurso rodoviário'})).toHaveCount(0);
 await expect(page.getByText('Parada A')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Iniciar ida'})).toHaveCount(0);
});

test('navegação usa roteiro e snapshot oficiais sem omitir parada obrigatória',async ({page})=>{
 await mockedLogin(page);
 await page.route('https://api.bevans.invalid/rota/status-atual?*',route=>respond(route,{status:'ATIVA',estado:'EM_ANDAMENTO',viagemId:77,sentido:'IDA'}));
 await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/snapshot',route=>respond(route,{roteiro:[
  {tipo:'ORIGEM',paradaId:null,nome:'Terminal',latitude:-8.1,longitude:-35.1,passageiros:[]},
  {tipo:'PARADA',paradaId:30,nome:'Parada A',latitude:-8.11,longitude:-35.11,passageiros:[{id:15,nome:'Pessoa teste',latitude:-8.11,longitude:-35.11}]},
  {tipo:'DESTINO',paradaId:null,nome:'Campus',latitude:-8.2,longitude:-35.2,passageiros:[]},
 ],painel:{ordemRevisao:0,modalidade:'PRIVADA',
  tipo:'VIAGEM',referenciaId:77,sentido:'IDA',contadores:{esperados:1},registros:[{alunoId:15,paradaId:30,ordem:1}],
 },paradasConcluidas:[]}));
 await abrirArea(page,'Mapa e viagens');
 await page.getByRole('combobox',{name:'Turma'}).selectOption('41');
 await expect(page.getByRole('button',{name:'Traçar percurso rodoviário'})).toBeVisible();
 await expect(page.locator('.be-map-stops li')).toHaveCount(3);
 await page.route('https://api.bevans.invalid/viagens/77/directions',route=>route.request().method()==='OPTIONS'?route.fulfill({status:204,headers:cors}):respond(route,{estado:'LOCAL',codigo:'SemGps',revisao:0,retryAfterSegundos:0}));
 await page.getByRole('button',{name:'Traçar percurso rodoviário'}).click();
 await expect(page.getByRole('alert').filter({hasText:'Aguardando uma posição GPS validada pelo servidor'})).toBeVisible();
});

test('conta própria: reautentica, solicita verificação e sincroniza apenas email verificado',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 const own={id:8,nome:'Passageiro Homologação',tipo:'PASSAGEIRO',email:'qa@exemplo.invalid',firebaseUid:'uid-homologacao',telefone:'999999999'};
 const writes=[],oob=[];
 await page.route('https://identitytoolkit.googleapis.com/**',route=>{
  const url=route.request().url();
  if(url.includes('signInWithPassword'))return respond(route,{idToken:'synthetic-test-token',refreshToken:'synthetic-refresh',localId:'uid-homologacao',expiresIn:'3600'});
  if(url.includes('sendOobCode')){
   oob.push(route.request().postDataJSON());
   return respond(route,{email:'novo@exemplo.invalid'});
  }
  if(url.includes('lookup'))return respond(route,{users:[{localId:'uid-homologacao',email:'novo@exemplo.invalid',emailVerified:true}]});
  return respond(route,{},404);
 });
 await page.route('https://api.bevans.invalid/usuarios/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname.endsWith('/email')){
   writes.push(route.request().postDataJSON());
   own.email='novo@exemplo.invalid';
   return respond(route,own);
  }
  if(url.pathname==='/usuarios/por-uid/uid-homologacao')return respond(route,own);
  return respond(route,{},404);
 });
 await abrirArea(page,'Configurações');
 await expect(page.getByRole('heading',{name:'Meu perfil'})).toBeVisible();
 await expect(page.getByText('qa@exemplo.invalid')).toBeVisible();
 await page.getByRole('textbox',{name:'Novo e-mail'}).fill('novo@exemplo.invalid');
 await page.getByLabel('Senha atual para solicitar a verificação').fill('senha-test-only');
 await page.getByRole('button',{name:'Enviar verificação ao novo e-mail'}).click();
 await expect(page.getByText(/Solicitação enviada/)).toBeVisible();
 expect(oob).toEqual([{requestType:'VERIFY_AND_CHANGE_EMAIL',idToken:'synthetic-test-token',newEmail:'novo@exemplo.invalid'}]);
 expect(writes).toHaveLength(0);
 await page.getByLabel('Senha do e-mail verificado').fill('senha-test-only');
 await page.getByRole('button',{name:'Conferir e sincronizar e-mail'}).click();
 await expect(page.getByText(/Novo e-mail confirmado no Firebase e sincronizado/)).toBeVisible();
 expect(writes).toEqual([{email:'novo@exemplo.invalid'}]);
 await expect(page.getByText('novo@exemplo.invalid')).toBeVisible();
});

test('conta própria: conflito de exclusão preserva sessão e 202 encerra sem afirmar remoção Firebase',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 const own={id:8,nome:'Passageiro Homologação',tipo:'PASSAGEIRO',email:'qa@exemplo.invalid',firebaseUid:'uid-homologacao'};
 let outcome=409,deletions=0;
 await page.route('https://api.bevans.invalid/usuarios/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/usuarios/por-uid/uid-homologacao')return respond(route,own);
  if(url.pathname==='/usuarios/8'&&route.request().method()==='DELETE'){
   deletions++;
   return respond(route,outcome===409?{message:'Conflito de vínculos'}:{mensagem:'Fila de exclusão pendente'},outcome);
  }
  return respond(route,{},404);
 });
 page.on('dialog',dialog=>dialog.accept());
 await abrirArea(page,'Configurações');
 await expect(page.getByRole('heading',{name:'Exclusão da conta'})).toBeVisible();
 await page.getByLabel('Digite EXCLUIR').fill('EXCLUIR');
 await page.getByLabel('Senha atual para solicitar a exclusão').fill('senha-test-only');
 await page.getByRole('button',{name:'Solicitar exclusão da minha conta'}).click();
 await expect(page.getByRole('alert').filter({hasText:'Nenhum dado foi apagado'})).toBeVisible();
 await expect(page.getByRole('navigation',{name:'Áreas do painel'})).toBeVisible();
 expect(deletions).toBe(1);
 outcome=202;
 await page.getByLabel('Senha atual para solicitar a exclusão').fill('senha-test-only');
 await page.getByRole('button',{name:'Solicitar exclusão da minha conta'}).click();
 await expect(page.getByRole('heading',{name:'Acessar minha conta'})).toBeVisible();
 await expect(page.getByText(/exclusão no Firebase continua pendente/)).toBeVisible();
 expect(deletions).toBe(2);
 const persisted=await page.evaluate(()=>JSON.stringify(Object.entries(localStorage)));
 expect(persisted).not.toContain('synthetic-test-token');
});

async function loginComTokenPertoDoVencimento(page){
 const inicio=Date.now();
 await page.clock.setFixedTime(inicio);
 await page.route('https://identitytoolkit.googleapis.com/**',route=>{
  const url=route.request().url();
  if(url.includes('lookup'))return respond(route,{users:[{localId:'uid-sessao-teste',email:'qa@exemplo.invalid'}]});
  if(url.includes('signInWithPassword'))return respond(route,{
   idToken:'short-lived-token',refreshToken:'refresh-only-test',localId:'uid-sessao-teste',expiresIn:'3600',
  });
  return respond(route,{},404);
 });
 await page.route('https://api.bevans.invalid/**',route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  if(!['Bearer short-lived-token','Bearer renewed-token'].includes(req.headers().authorization))
   return respond(route,{message:'Sem sessão'},401);
  if(path==='/usuarios/por-uid/uid-sessao-teste')
   return respond(route,{id:8,nome:'Passageiro de ensaio',tipo:'PASSAGEIRO',firebaseUid:'uid-sessao-teste',email:'qa@exemplo.invalid'});
  if(path==='/turmas/usuario/8/todas')return respond(route,[]);
  if(path==='/notificacoes/nao-lidas')return respond(route,0);
  if(path==='/notificacoes')return respond(route,{itens:[],content:[]});
  return respond(route,{});
 });
 await page.goto('/painel');
 await page.getByLabel('E-mail').fill('qa@exemplo.invalid');
 await page.getByLabel('Senha',{exact:true}).fill('senha-sintetica');
 await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await expect(page.locator('.be-app')).toBeVisible();
 await page.clock.setFixedTime(inicio+3600000);
 await abrirArea(page,'Turmas');
}

test('Firebase 503 preserva o passageiro e permite renovar na próxima consulta',async ({page})=>{
 let refreshCalls=0;
 await page.route('https://securetoken.googleapis.com/**',route=>{
  refreshCalls++;
  if(refreshCalls===1)return respond(route,{error:{message:'SERVICE_UNAVAILABLE'}},503);
  return respond(route,{access_token:'renewed-token',id_token:'renewed-token',refresh_token:'refresh-renovado',expires_in:'3600',user_id:'uid-sessao-teste'});
 });
 await loginComTokenPertoDoVencimento(page);
 const nav=page.getByRole('navigation',{name:'Áreas do painel'});
 await expect(nav).toBeVisible();
 await expect(page.getByText(/Não foi possível renovar o acesso/).first()).toBeVisible();
 await expect.poll(()=>refreshCalls).toBe(1);
 await abrirArea(page,'Pedidos');
 await abrirArea(page,'Turmas');
 await expect(page.getByRole('heading',{name:'Turmas vinculadas'})).toBeVisible();
 await expect.poll(()=>refreshCalls).toBe(2);
 await expect(nav).toBeVisible();
 const stored=await page.evaluate(()=>JSON.stringify(Object.entries(localStorage)));
 expect(stored).not.toContain('refresh-renovado');
 expect(stored).not.toContain('renewed-token');
});

test('refresh token revogado encerra sessão e retira dados de navegação privada',async ({page})=>{
 await page.route('https://securetoken.googleapis.com/**',route=>respond(route,{error:{message:'INVALID_REFRESH_TOKEN'}},400));
 await loginComTokenPertoDoVencimento(page);
 await expect(page.getByRole('heading',{name:'Acessar minha conta'})).toBeVisible();
 await expect(page.getByRole('navigation',{name:'Áreas do painel'})).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Turmas vinculadas'})).toHaveCount(0);
});

test('configurações exibem perfil e formulários sem rolagem horizontal em mobile e desktop',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 await page.route('https://api.bevans.invalid/usuarios/por-uid/uid-homologacao',route=>respond(route,{
  id:8,nome:'Passageiro Homologação',tipo:'PASSAGEIRO',firebaseUid:'uid-homologacao',
  email:'qa@exemplo.invalid',telefone:'5581999999999',
 }));
 for(const width of [390,768,1280]){
  await page.setViewportSize({width,height:860});
  await abrirArea(page,'Configurações');
  await expect(page.getByRole('heading',{name:'Meu perfil'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Alterar e-mail de acesso'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Exclusão da conta'})).toBeVisible();
  const screen=await page.evaluate(()=>({
   viewport:window.innerWidth,scrollWidth:document.documentElement.scrollWidth,
   layout:document.querySelector('.be-settings-layout').getBoundingClientRect().width,
   account:document.querySelector('.be-settings-layout>.be-live-stack').getBoundingClientRect().width,
   columns:getComputedStyle(document.querySelector('.be-settings-layout>.be-live-stack')).gridTemplateColumns,
  }));
  expect(screen.scrollWidth).toBeLessThanOrEqual(screen.viewport+4);
  expect(screen.layout).toBeLessThanOrEqual(screen.viewport);
  expect(screen.account).toBeLessThanOrEqual(screen.layout+1);
  expect(screen.columns.trim().split(/\s+/)).toHaveLength(1);
 }
});


test('participante de excursão consulta somente a própria operação e confirma embarque com versão',async ({page})=>{
 const token='A'.repeat(43),calls=[];
 let registro={id:19,inscricaoId:5,estado:'AGUARDANDO',versao:0};
 await page.route('https://api.bevans.invalid/**',async route=>{
  const req=route.request();
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  const url=new URL(req.url());
  calls.push({path:url.pathname,method:req.method(),header:req.headers()['x-inscricao']});
  if(url.pathname==='/publico/excursoes/inscricao')return respond(route,{id:5,nome:'Participante de teste',estado:'CONFIRMADA'});
  if(url.pathname==='/publico/excursoes/inscricao/execucoes')return respond(route,[{id:71,sentido:'IDA',estado:'EM_ANDAMENTO',iniciadaEm:'2026-11-22T10:00:00Z'}]);
  if(url.pathname==='/publico/excursoes/operacao/71/minha'&&req.method()==='GET')return respond(route,registro);
  if(url.pathname==='/publico/excursoes/operacao/71/minha/historico')return respond(route,[{id:9,anterior:'AGUARDANDO',novo:'EMBARCADO',criadoEm:'2026-11-22T10:05:00Z'}]);
  if(url.pathname==='/publico/excursoes/operacao/71/minha/estado'&&req.method()==='PUT'){
   expect(req.postDataJSON()).toEqual({estado:'EMBARCADO',versao:0,correcao:false});
   registro={...registro,estado:'EMBARCADO',versao:1};
   return respond(route,registro);
  }
  return respond(route,{},404);
 });
 await page.goto('/convite');
 await page.getByLabel('Credencial individual').fill(token);
 await page.getByRole('button',{name:'Consultar minha inscrição'}).click();
 await expect(page.getByRole('heading',{name:'Meu embarque e histórico'})).toBeVisible();
 await page.getByRole('button',{name:'Consultar meu embarque'}).click();
 await expect(page.getByText('Ida · Em andamento')).toBeVisible();
 await page.getByRole('button',{name:'Consultar meu estado'}).click();
 await expect(page.getByRole('heading',{name:'Meu estado: Aguardando'})).toBeVisible();
 page.on('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Confirmar embarque'}).click();
 await expect(page.getByRole('heading',{name:'Meu estado: Embarcado'})).toBeVisible();
 await page.getByRole('button',{name:'Consultar meu histórico'}).click();
 await expect(page.getByText('Aguardando → Embarcado')).toBeVisible();
 expect(calls.every(x=>x.header===token)).toBeTruthy();
 expect(calls.every(x=>!x.path.includes(token))).toBeTruthy();
 expect(await page.evaluate(()=>JSON.stringify(Object.entries(localStorage)))).not.toContain(token);
 await expect(page.locator('body')).not.toContainText(token);
 await expect(page.locator('body')).not.toContainText('Outro passageiro');
});

test('excursão sem execução não inventa ID operacional nem tenta enumerar viagens',async ({page})=>{
 const token='B'.repeat(43),calls=[];
 await page.route('https://api.bevans.invalid/**',async route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  const path=new URL(route.request().url()).pathname;calls.push(path);
  if(path==='/publico/excursoes/inscricao')return respond(route,{id:5,nome:'Participante',estado:'CONFIRMADA'});
  if(path==='/publico/excursoes/inscricao/execucoes')return respond(route,[]);
  return respond(route,{},404);
 });
 await page.goto('/convite');
 await page.getByLabel('Credencial individual').fill(token);
 await page.getByRole('button',{name:'Consultar minha inscrição'}).click();
 await page.getByRole('button',{name:'Consultar meu embarque'}).click();
 await expect(page.getByText('Ainda não existe execução operacional disponível para esta inscrição.')).toBeVisible();
 expect(calls).toEqual(['/publico/excursoes/inscricao','/publico/excursoes/inscricao/execucoes']);
});


test('catálogo do passageiro aplica filtros do backend e navega por páginas sem dados de outras buscas',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 const consultas=[];
 await page.route('https://api.bevans.invalid/rotas-publicas/catalogo?*',route=>{
  const url=new URL(route.request().url());
  consultas.push(Object.fromEntries(url.searchParams));
  const filtrada=url.searchParams.get('q')==='Universidade';
  const pagina=Number(url.searchParams.get('pagina')||'0');
  if(!filtrada)return respond(route,{itens:[{id:8,nome:'Rota inicial',cidade:'Recife',destino:'Centro',vagas:{disponiveis:2}}],total:1,pagina:0,tamanho:20,totalPaginas:1});
  if(pagina===0)return respond(route,{itens:[{id:17,nome:'Rota universitária A',cidade:'Recife',destino:'Campus',vagas:{disponiveis:3}}],total:21,pagina:0,tamanho:20,totalPaginas:2});
  return respond(route,{itens:[{id:18,nome:'Rota universitária B',cidade:'Recife',destino:'Campus',vagas:{disponiveis:1}}],total:21,pagina:1,tamanho:20,totalPaginas:2});
 });
 await abrirArea(page,'Explorar rotas');
 await expect(page.getByRole('heading',{name:'Rota inicial'})).toBeVisible();
 const form=page.getByRole('form',{name:'Filtros de rotas'});
 await form.getByRole('textbox',{name:'Buscar rotas'}).fill(' Universidade ');
 await form.getByRole('combobox',{name:'Categoria'}).selectOption('UNIVERSITARIA');
 await form.getByRole('combobox',{name:'Dia de operação'}).selectOption('MONDAY');
 await form.getByRole('checkbox',{name:'Somente com vagas'}).check();
 await form.getByRole('checkbox',{name:'Somente favoritas'}).check();
 await expect(page.getByRole('heading',{name:'Rota inicial'})).toBeVisible();
 await form.getByRole('button',{name:'Buscar rotas'}).click();
 await expect(page.getByRole('heading',{name:'Rota universitária A'})).toBeVisible();
 await expect(page.getByText('21 rotas encontradas · Página 1 de 2')).toBeVisible();
 const filtros=consultas.find(x=>x.q==='Universidade'&&x.pagina==='0');
 expect(filtros).toMatchObject({categoria:'UNIVERSITARIA',dia:'MONDAY',somenteComVagas:'true',somenteFavoritas:'true'});
 await page.getByRole('navigation',{name:'Paginação do catálogo'}).getByRole('button',{name:'Próxima'}).click();
 await expect(page.getByRole('heading',{name:'Rota universitária B'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Rota universitária A'})).toHaveCount(0);
 await expect(page.getByText('21 rotas encontradas · Página 2 de 2')).toBeVisible();
 await form.getByRole('button',{name:'Limpar filtros'}).click();
 await expect(page.getByRole('heading',{name:'Rota inicial'})).toBeVisible();
 expect(consultas.some(x=>x.q===undefined&&x.pagina==='0')).toBeTruthy();
});


test('contato comercial sem canal configurado permite cópia manual sem simular envio',async ({page})=>{
 await page.goto('/contato');
 await expect(page.getByText('O canal de contato ainda não foi configurado.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Abrir mensagem no meu e-mail'})).toBeDisabled();
 await page.getByRole('textbox',{name:'Seu nome'}).fill('Pessoa de teste');
 await page.getByRole('textbox',{name:'Seu e-mail'}).fill('pessoa@example.invalid');
 await page.getByRole('textbox',{name:'O que você precisa?'}).fill('Quero conhecer as funcionalidades disponíveis.');
 await page.getByRole('button',{name:'Preparar e copiar mensagem'}).click();
 const campo=page.getByRole('textbox',{name:'Mensagem pronta para cópia manual'});
 await expect(campo).toBeVisible();
 await expect(campo).toHaveValue(/Nome: Pessoa de teste/);
 await expect(campo).toHaveValue(/Quero conhecer as funcionalidades disponíveis/);
 await expect(page.getByRole('button',{name:'Abrir mensagem no meu e-mail'})).toBeDisabled();
 await expect(page.locator('body')).not.toContainText('Mensagem enviada com sucesso');
});


test('navegação móvel do motorista tem cinco opções fixas e ferramentas acessíveis em Mais',async ({page})=>{
 await page.setViewportSize({width:390,height:844});
 await mockedLogin(page);
 const mobile=page.getByRole('navigation',{name:'Navegação do painel'});
 await expect(mobile).toBeVisible();
 await expect(mobile.getByRole('button')).toHaveCount(5);
 await expect(mobile.getByRole('button')).toHaveText(['Início','Turmas','Viagens','Rotas','Mais']);
 await expect(page.getByRole('navigation',{name:'Áreas do painel'})).toBeHidden();
 const initial=await page.evaluate(()=>({viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,bottom:document.querySelector('.be-bottom-navigation').getBoundingClientRect().bottom,height:innerHeight}));
 expect(initial.scrollWidth).toBeLessThanOrEqual(initial.viewport+2);
 expect(Math.abs(initial.bottom-initial.height)).toBeLessThanOrEqual(2);
 await mobile.getByRole('button',{name:'Mais'}).click();
 await expect(page.getByRole('heading',{name:'Encontre o que precisa'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Embarques e operações',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Notificações',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Notificações',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Notificações',exact:true})).toBeVisible();
 await expect(mobile.getByRole('button',{name:'Mais'})).toHaveAttribute('aria-current','page');
});

test('passageiro no celular vê pedidos e rotas, sem ferramentas exclusivas de motorista',async ({page})=>{
 await page.setViewportSize({width:390,height:844});
 await mockedLogin(page,'PASSAGEIRO');
 const mobile=page.getByRole('navigation',{name:'Navegação do painel'});
 await expect(mobile.getByRole('button')).toHaveText(['Início','Rotas','Pedidos','Viagens','Mais']);
 await mobile.getByRole('button',{name:'Mais'}).click();
 await expect(page.getByRole('button',{name:'Meu embarque',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Editor de rotas',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Gestão de excursões',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Minhas turmas',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Turmas vinculadas'})).toBeVisible();
 await expect(mobile.getByRole('button',{name:'Mais'})).toHaveAttribute('aria-current','page');
});

test('login atualizado é legível no celular sem rolagem lateral',async ({page})=>{
 await page.setViewportSize({width:360,height:780});
 await page.goto('/login');
 await expect(page.getByRole('heading',{name:'Acessar minha conta'})).toBeVisible();
 await expect(page.getByText('ACESSO AO PAINEL')).toBeVisible();
 await expect(page.getByLabel('E-mail')).toBeVisible();
 await expect(page.getByLabel('Senha',{exact:true})).toBeVisible();
 const bounds=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,card:document.querySelector('.be-auth-content').getBoundingClientRect().width}));
 expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.width+2);
 expect(bounds.card).toBeLessThan(bounds.width);
});

test('login mantém formulário centralizado e sem cartão deslocado em desktop, tablet e celular',async ({page})=>{
 for(const [width,height] of [[1440,900],[1024,768],[390,844],[360,720]]){
  await page.setViewportSize({width,height});
  await page.goto('/login');
  for(const theme of ['light','dark']){
   await page.evaluate(t=>{document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;localStorage.setItem('bevans-theme',t)},theme);
   await expect(page.getByRole('heading',{name:'Acessar minha conta'})).toBeVisible();
   await expect(page.getByRole('link',{name:/Voltar para o site/})).toBeVisible();
   await expect(page.getByRole('textbox',{name:'E-mail'})).toBeVisible();
   const boxes=await page.evaluate(()=>{
    const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width}};
    return {viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,
     area:rect('.be-auth-area'),content:rect('.be-auth-content'),story:rect('.be-auth-story'),
     background:getComputedStyle(document.querySelector('.be-auth-content')).backgroundColor};
   });
   expect(boxes.scrollWidth).toBeLessThanOrEqual(boxes.viewport+2);
   expect(boxes.content.left).toBeGreaterThanOrEqual(boxes.area.left-1);
   expect(boxes.content.right).toBeLessThanOrEqual(boxes.area.right+1);
   expect(boxes.content.width).toBeGreaterThan(270);
   if(width>800){
    expect(boxes.content.left-boxes.area.left).toBeGreaterThan(20);
    expect(boxes.area.right-boxes.content.right).toBeGreaterThan(20);
    expect(Math.abs(boxes.area.left-boxes.story.right)).toBeLessThanOrEqual(2);
    expect(boxes.background).toBe('rgba(0, 0, 0, 0)');
   }else{
    await expect(page.locator('.be-auth-story')).toBeHidden();
    expect(boxes.content.width).toBeLessThan(boxes.viewport);
   }
  }
 }
});

test('página inicial apresenta caminhos por perfil e seção de privacidade com links válidos',async ({page})=>{
 await page.goto('/');
 await expect(page.getByRole('heading',{name:'Encontre seu caminho no BeVans.'})).toBeVisible();
 await expect(page.locator('#acessos article')).toHaveCount(3);
 await expect(page.getByRole('heading',{name:'Informação certa, para a pessoa certa.'})).toBeVisible();
 const area=page.locator('#acessos');
 await expect(area.getByRole('link',{name:/Entrar como motorista/})).toHaveAttribute('href','/login');
 await expect(area.getByRole('link',{name:/Entrar como passageiro/})).toHaveAttribute('href','/login');
 await expect(area.getByRole('link',{name:/Consultar uma excursão/})).toHaveAttribute('href','/convite');
 await expect(page.locator('#privacidade-e-acesso').getByRole('link',{name:/Política de privacidade/})).toHaveAttribute('href','/privacidade');
 await expect(page.locator('#privacidade-e-acesso').getByRole('link',{name:/Termos de uso/})).toHaveAttribute('href','/termos');
 await page.setViewportSize({width:390,height:844});
 const widths=await page.evaluate(()=>({viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
 expect(widths.scrollWidth).toBeLessThanOrEqual(widths.viewport+2);
});

test('páginas públicas publicam endereço canônico próprio e imagem de compartilhamento',async ({page})=>{
 for(const path of ['/', '/contato','/excursoes','/termos','/privacidade']){
  await page.goto(path);
  const href=await page.locator('link[rel="canonical"]').getAttribute('href');
  expect(new URL(href).pathname).toBe(path);
  const og=await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(new URL(og).pathname).toBe('/opengraph-image');
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content','summary_large_image');
 }
 for(const path of ['/login','/painel','/convite']){
  await page.goto(path);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content',/noindex/);
 }
});


test('cartão social é PNG horizontal válido, com proteção HTTP para telas privadas',async ({page,request})=>{
 const response=await request.get('/opengraph-image');
 expect(response.status()).toBe(200);
 expect(response.headers()['content-type']).toMatch(/^image\/png/);
 const buffer=await response.body();
 expect(buffer.length).toBeGreaterThan(500);
 expect(buffer.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
 expect(buffer.readUInt32BE(16)).toBe(1200);
 expect(buffer.readUInt32BE(20)).toBe(630);
 for(const path of ['/login','/painel','/convite']){
  const res=await request.get(path);
  expect(res.status()).toBe(200);
  expect(res.headers()['x-robots-tag']).toMatch(/noindex/);
  expect(res.headers()['referrer-policy']).toBe('no-referrer');
 }
 const robots=await request.get('/robots.txt');
 expect(robots.status()).toBe(200);
 const content=await robots.text();
 for(const path of ['/login','/painel','/convite','/api/'])expect(content).toContain(path);
});



test('assistente nativo responde ao FAQ sem Streamlit na página inicial',async ({page})=>{
 await page.goto('/');
 await expect(page.getByRole('button',{name:'Abrir assistente BeVans'})).toBeVisible();
 await expect(page.locator('iframe[src*="streamlit"]')).toHaveCount(0);
 await page.getByRole('button',{name:'Abrir assistente BeVans'}).click();
 const conversa=page.getByRole('dialog',{name:'Assistente BeVans'});
 await expect(conversa).toBeVisible();
 await expect(conversa.getByRole('button',{name:'Nova conversa'})).toBeVisible();
 await conversa.getByRole('button',{name:'Como funcionam as excursões?'}).click();
 await expect(conversa.getByText(/O organizador cria a excursão/)).toBeVisible();
 await expect(conversa.getByText('Orientação do FAQ')).toBeVisible();
 await expect(conversa.getByRole('link',{name:'Ver como participar de excursões'})).toHaveAttribute('href','/excursoes');
 await expect(conversa.locator('iframe')).toHaveCount(0);
 await conversa.getByRole('button',{name:'Fechar assistente'}).click();
 await expect(conversa).toBeHidden();
 await page.getByRole('navigation',{name:'Navegação principal'}).getByRole('link',{name:'Excursões',exact:true}).click();
 await expect(page).toHaveURL(/\/excursoes$/);
 await page.locator('a[href="/login"]').first().click();
 await expect(page).toHaveURL(/\/login$/);
 await page.getByRole('button',{name:'Abrir assistente BeVans'}).click();
 await expect(conversa.getByText(/O organizador cria a excursão/)).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(conversa).toBeHidden();
 await expect(page.getByRole('button',{name:'Abrir assistente BeVans'})).toBeFocused();
});

test('página /assistente abre chat interno e possui formulário de envio',async ({page})=>{
 await page.goto('/assistente');
 await expect(page.getByRole('heading',{name:'Seu espaço para tirar dúvidas sobre o BeVans.'})).toBeVisible();
 await expect(page.locator('iframe')).toHaveCount(0);
 await expect(page.getByRole('link',{name:/Streamlit/})).toHaveCount(0);
 await page.getByRole('button',{name:/Iniciar conversa no BeVans/}).first().click();
 const janela=page.getByRole('dialog',{name:'Assistente BeVans'});
 await expect(janela.getByLabel('Sua mensagem')).toBeVisible();
 await janela.getByLabel('Sua mensagem').fill('Posso criar uma conta neste site?');
 await janela.getByRole('button',{name:'Enviar mensagem'}).click();
 await expect(janela.getByText(/O cadastro público permanece fechado/)).toBeVisible();
 await janela.getByRole('button',{name:'Nova conversa'}).click();
 await expect(janela.getByText(/O cadastro público permanece fechado/)).toHaveCount(0);
});

test('chat no painel de passageiro respeita barra inferior móvel e tema escuro',async ({page})=>{
 await page.setViewportSize({width:390,height:844});
 await mockedLogin(page,'PASSAGEIRO');
 const botao=page.getByRole('button',{name:'Abrir assistente BeVans'});
 await expect(botao).toBeVisible();
 await expect(page.getByRole('navigation',{name:'Navegação do painel'})).toBeVisible();
 const posicoes=await page.evaluate(()=>{
  const b=document.querySelector('.bev-chat-launcher').getBoundingClientRect();
  const nav=document.querySelector('.be-bottom-navigation').getBoundingClientRect();
  return {botao:b.bottom,nav:nav.top,scroll:document.documentElement.scrollWidth,width:innerWidth};
 });
 expect(posicoes.botao).toBeLessThanOrEqual(posicoes.nav+2);
 expect(posicoes.scroll).toBeLessThanOrEqual(posicoes.width+2);
 await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});
 await botao.click();
 const janela=page.getByRole('dialog',{name:'Assistente BeVans'});
 await expect(janela).toBeVisible();
 const retangulo=await janela.boundingBox();
 expect(retangulo.width).toBe(390);
 expect(retangulo.height).toBe(844);
 await janela.getByLabel('Sua mensagem').fill('Quais funcionalidades já estão disponíveis?');
 await janela.getByRole('button',{name:'Enviar mensagem'}).click();
 await expect(janela.getByText(/O aplicativo BeVans dispõe de turmas/)).toBeVisible();
 await janela.getByRole('button',{name:'Fechar assistente'}).click();
 await expect(page.getByRole('navigation',{name:'Navegação do painel'}).getByRole('button',{name:'Rotas'})).toBeVisible();
});

test('endpoint do assistente valida dados pessoais, origem e tamanho',async ({request})=>{
 const url='/api/assistente';
 const valido=await request.post(url,{data:{pergunta:'Como funcionam as excursões?',historico:[]}});
 expect(valido.status()).toBe(200);
 expect(valido.headers()['cache-control']).toContain('no-store');
 const dados=await valido.json();
 expect(dados.modo).toBe('faq');
 expect(dados.resposta).toContain('excursão');
 const indevido=await request.post(url,{data:{pergunta:'Meu e-mail é teste@example.com'}});
 expect(indevido.status()).toBe(400);
 const origem=await request.post(url,{headers:{Origin:'https://site-externo.invalid'},data:{pergunta:'Como funciona?'}});
 expect(origem.status()).toBe(403);
});

test('botão flutuante está presente nas demais rotas sem criar iframe ou abrir terceiros',async ({page})=>{
 for(const rota of ['/contato','/excursoes','/privacidade','/termos']){
  await page.goto(rota);
  await expect(page.getByRole('button',{name:'Abrir assistente BeVans'})).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
 }
});

test('sessão acompanha navegação, F5, reinício do navegador e logout em outra aba',async ({baseURL})=>{
 const diretorio=await mkdtemp(join(tmpdir(),'bevans-chromium-'));
 let contexto;
 try{
  contexto=await chromium.launchPersistentContext(diretorio,{baseURL});
  const page=await contexto.newPage();
  await mockedLogin(page);
  await page.getByRole('link',{name:'Voltar ao site',exact:true}).click();
  await page.getByRole('link',{name:'Abrir meu painel BeVans'}).click();
  await expect(page).toHaveURL(/\/painel$/);
  await page.reload();
  await expect(page.getByText('Painel do motorista',{exact:true})).toBeVisible();
  await contexto.close();
  contexto=await chromium.launchPersistentContext(diretorio,{baseURL});
  const nova=await contexto.newPage();
  await mockConta(nova);
  await nova.goto('/login');
  await expect(nova).toHaveURL(/\/painel$/);
  await expect(nova.getByText('Painel do motorista',{exact:true})).toBeVisible();
  const outra=await contexto.newPage();
  await mockConta(outra);
  await outra.goto('/painel');
  await outra.getByRole('button',{name:'Sair da conta',exact:true}).click();
  await expect(nova.getByLabel('E-mail')).toBeVisible();
  await nova.reload();
  await expect(nova.getByLabel('E-mail')).toBeVisible();
  await mockedLogin(nova,'PASSAGEIRO','uid-passageiro');
  await expect(nova.getByText('Painel do passageiro',{exact:true})).toBeVisible();
  await expect(nova.getByText('Condutor Homologação')).toHaveCount(0);
 }finally{await contexto?.close();await rm(diretorio,{recursive:true,force:true});}
});

test('senha inválida mantém os dados privados fora da tela',async ({page})=>{
 await page.route('https://identitytoolkit.googleapis.com/**',route=>respond(route,{error:{message:'INVALID_LOGIN_CREDENTIALS'}},400));
 await page.goto('/login');
 await page.getByLabel('E-mail').fill('qa@exemplo.invalid');
 await page.getByLabel('Senha',{exact:true}).fill('senha-incorreta');
 await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await expect(page.getByRole('main').getByRole('alert')).toContainText('Confira o e-mail e a senha');
 await expect(page.locator('.be-app')).toHaveCount(0);
});

test('passageiro vê a turma somente depois de solicitar entrada e receber aprovação',async ({page})=>{
 await mockedLogin(page);
 let turma;
 let status;
 await page.route('https://api.bevans.invalid/turmas',route=>{
  const pedido=route.request().postDataJSON();
  expect(pedido).toEqual({nome:'Turma de ensaio',turno:'Noite',motorista:{id:7},capacidade:12});
  turma={...pedido,id:99};
  return respond(route,turma);
 });
 await page.route('https://api.bevans.invalid/turmas/motorista/7',route=>respond(route,turma?[turma]:[]));
 await abrirArea(page,'Turmas');
 await page.getByRole('button',{name:'Nova turma'}).click();
 await page.getByLabel('Nome',{exact:true}).fill('Turma de ensaio');
 await page.getByLabel('Turno',{exact:true}).fill('Noite');
 await page.getByLabel('Assentos').fill('12');
 await page.getByRole('button',{name:'Criar turma'}).click();
 await expect(page.getByRole('heading',{name:'Turma de ensaio'})).toBeVisible();
 await page.getByRole('button',{name:'Sair da conta'}).click();
 await expect(page.getByLabel('E-mail')).toBeVisible();
 await mockedLogin(page,'PASSAGEIRO','uid-passageiro');
 await page.route('https://api.bevans.invalid/turmas/entrar/8?codigo=DEMO',route=>{
  expect(route.request().method()).toBe('POST');
  status='PENDENTE';
  return route.fulfill({status:200,headers:cors,contentType:'text/plain',body:'Solicitação enviada. Aguarde aprovação.'});
 });
 await abrirArea(page,'Turmas');
 await page.getByRole('button',{name:'Entrar com convite'}).click();
 await page.getByLabel('Código da turma').fill('DEMO');
 await page.getByRole('button',{name:'Enviar solicitação'}).click();
 await expect(page.getByRole('status')).toContainText('Aguarde a aprovação');
 const listaPassageiro='https://api.bevans.invalid/turmas/usuario/8/todas';
 const consultarVinculo=route=>respond(route,status==='APROVADO'?[turma]:[]);
 await page.route(listaPassageiro,consultarVinculo);
 await page.getByRole('button',{name:'Atualizar',exact:true}).click();
 await expect(page.getByText('Nenhuma turma disponível para esta conta.')).toBeVisible();

 await page.getByRole('button',{name:'Sair da conta'}).click();
 await expect(page.getByLabel('E-mail')).toBeVisible();
 await mockedLogin(page);
 await page.route('https://api.bevans.invalid/turmas/motorista/7',route=>respond(route,[turma]));
 await page.route('https://api.bevans.invalid/turmas/99/pendentes',route=>
  respond(route,status==='PENDENTE'?[{id:12,aluno:person('PASSAGEIRO')}]:[]));
 await page.route('https://api.bevans.invalid/turmas/analisar/12?status=APROVADO',route=>{
  expect(route.request().method()).toBe('PUT');
  expect(status).toBe('PENDENTE');
  status='APROVADO';
  return route.fulfill({status:200,headers:cors,contentType:'text/plain',body:'Status atualizado com sucesso.'});
 });
 await abrirArea(page,'Solicitações');
 await expect(page.getByText('Passageiro Homologação',{exact:true})).toBeVisible();
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Aprovar',exact:true}).click();
 await expect(page.getByText('Nenhum vínculo pendente.')).toBeVisible();

 await page.getByRole('button',{name:'Sair da conta'}).click();
 await expect(page.getByLabel('E-mail')).toBeVisible();
 await mockedLogin(page,'PASSAGEIRO','uid-passageiro');
 await page.route(listaPassageiro,consultarVinculo);
 await abrirArea(page,'Turmas');
 await expect(page.getByRole('heading',{name:'Turma de ensaio'})).toBeVisible();
});

test('assistente informa indisponibilidade e aceita nova pergunta',async ({page})=>{
 await page.goto('/assistente');
 await page.getByRole('button',{name:'Abrir assistente BeVans'}).click();
 const chat=page.getByRole('dialog');
 await page.route('**/api/assistente',route=>route.abort());
 await chat.getByRole('button',{name:'Como entrar em uma turma?'}).click();
 await expect(chat.getByRole('alert')).toHaveText('Falha de conexão. Tente novamente.');
 await expect(chat.getByLabel('Sua mensagem')).toHaveValue('Como entrar em uma turma?');
 await expect(chat.locator('.bev-chat-message-user')).toHaveCount(0);
 await page.unroute('**/api/assistente');
 await chat.getByLabel('Sua mensagem').fill('Como entrar em uma turma?');
 await chat.getByRole('button',{name:'Enviar mensagem'}).click();
 await expect(chat.getByText('Orientação do FAQ')).toBeVisible();
});

test('links de excursões e contato funcionam com JavaScript desativado',async ({browser,baseURL})=>{
 const ctx=await browser.newContext({javaScriptEnabled:false,baseURL});
 try{
  const page=await ctx.newPage();
  for(const [nome,path] of [['Excursões','/excursoes'],['Entrar em contato','/contato']]){
   await page.goto('/');
   await page.getByRole('navigation',{name:'Navegação principal'}).getByRole('link',{name:nome,exact:true}).click();
   expect(new URL(page.url()).pathname).toBe(path);
  }
 }finally{await ctx.close();}
});

test('configurações deixam de mostrar carregamento após erro e permitem nova tentativa',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 await page.route('https://api.bevans.invalid/notificacoes/preferencias',route=>
  respond(route,{mensagem:'Serviço de preferências temporariamente indisponível.'},503));
 await abrirArea(page,'Configurações');
 await expect(page.getByText('Preferências indisponíveis. Tente atualizar novamente.')).toBeVisible();
 await expect(page.getByRole('alert').filter({hasText:'Serviço de preferências temporariamente indisponível.'})).toBeVisible();
 await page.unroute('https://api.bevans.invalid/notificacoes/preferencias');
 await page.getByRole('heading',{name:'Configurações da conta'}).locator('..').getByRole('button',{name:'Atualizar',exact:true}).click();
 await expect(page.getByRole('button',{name:'Salvar preferências'})).toBeVisible();
 await expect(page.getByText('Preferências indisponíveis. Tente atualizar novamente.')).toHaveCount(0);
});


test('falha na consulta de vínculos não apresenta uma lista vazia como confirmada',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO','uid-passageiro');
 const url='https://api.bevans.invalid/turmas/usuario/8/todas';
 await page.route(url,route=>respond(route,{mensagem:'Consulta indisponível.'},503));
 await abrirArea(page,'Solicitações');
 await expect(page.getByRole('alert').filter({hasText:'Consulta indisponível.'})).toBeVisible();
 await expect(page.getByText('Nenhuma turma vinculada.')).toHaveCount(0);
 await page.unroute(url);
 await page.getByRole('button',{name:'Atualizar',exact:true}).click();
 await expect(page.getByText('Nenhuma turma vinculada.')).toBeVisible();
});

test('convite malformado sai da URL e a consulta individual continua disponível',async ({page})=>{
 await page.goto('/convite#%ZZ');
 await expect(page.getByRole('main').getByRole('alert')).toHaveText('Token de convite inválido.');
 await expect(page).toHaveURL(/\/convite$/);
 await expect(page.getByLabel('Credencial individual')).toBeVisible();
});

test('menu móvel devolve o foco ao botão após Escape',async ({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');
 const botao=page.getByRole('button',{name:'Abrir menu'});
 await botao.click();
 await page.locator('#mobile-navigation a').first().focus();
 await page.keyboard.press('Escape');
 await expect(botao).toBeFocused();
 await expect(page.locator('#mobile-navigation')).toBeHidden();
});

test('favorito pendente preserva a rota que o passageiro abriu em seguida',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 const rotas=[{id:41,nome:'Rota A'},{id:42,nome:'Rota B'}];
 await page.route('**/rotas-publicas/catalogo?*',route=>respond(route,{itens:rotas,total:2,pagina:0,totalPaginas:1}));
 for(const rota of rotas)await page.route('**/rotas-publicas/'+rota.id,req=>respond(req,rota));
 let liberar;
 const espera=new Promise(resolve=>{liberar=resolve;});
 await page.route('**/rotas-publicas/41/favorito',async req=>{await espera;await respond(req,{});});
 await abrirArea(page,'Explorar rotas');
 const detalhes=page.getByRole('button',{name:'Detalhes oficiais'});
 await detalhes.first().click();
 await expect(page.getByRole('heading',{name:'Rota: Rota A'})).toBeVisible();
 await page.getByRole('button',{name:'Favoritar'}).first().click();
 await detalhes.last().click();
 const titulo=page.getByRole('heading',{name:'Rota: Rota B'});
 await expect(titulo).toBeVisible();
 liberar();
 await expect(page.getByRole('button',{name:'Favoritar'}).first()).toBeEnabled();
 await expect(titulo).toBeVisible();
});

// Capturas de homologação com dados fictícios, nunca contas ou dados reais.
for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
 test('evidência visual '+viewport.width,async ({page},testInfo)=>{
  await page.setViewportSize(viewport);
  await page.goto('/');
  await expect(page.locator('body')).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('landing-'+viewport.width+'.png'),fullPage:true,animations:'disabled'});
  await mockedLogin(page,'MOTORISTA','uid-homologacao');
  await page.screenshot({path:testInfo.outputPath('painel-'+viewport.width+'.png'),fullPage:true,animations:'disabled'});
 });
}

test('GPS do motorista usa orientação compartilhada e descarta amostras inválidas',async ({page})=>{
 await page.addInitScript(()=>{
  let success=null;
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
   watchPosition(fn){success=fn;return 1;},
   clearWatch(){success=null;},
  }});
  window.__fixtureGps=accuracy=>{if(!success)return false;success({timestamp:Date.now(),coords:{latitude:-8.1,longitude:-35.1,accuracy,speed:5,heading:90}});return true;};
 });
 await mockedLogin(page);
 await page.route('https://api.bevans.invalid/rota/status-atual?*',route=>respond(route,{status:'ATIVA',estado:'EM_ANDAMENTO',viagemId:77,sentido:'IDA'}));
 await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/snapshot',route=>respond(route,{roteiro:[
  {tipo:'ORIGEM',paradaId:null,nome:'Terminal',latitude:-8.1,longitude:-35.1,passageiros:[]},
  {tipo:'DESTINO',paradaId:null,nome:'Campus',latitude:-8.2,longitude:-35.2,passageiros:[]},
 ],painel:{ordemRevisao:0,modalidade:'PRIVADA',tipo:'VIAGEM',referenciaId:77,sentido:'IDA',contadores:{esperados:0},registros:[]},paradasConcluidas:[]}));
 await page.route('https://api.bevans.invalid/viagens/77/localizacao',route=>route.request().method()==='OPTIONS'?route.fulfill({status:204,headers:cors}):respond(route,{estado:'SEM_LOCALIZACAO'}));
 await abrirArea(page,'Mapa e viagens');
 await page.getByRole('combobox',{name:'Turma'}).selectOption('41');
 await page.getByRole('button',{name:'Compartilhar GPS nesta aba'}).click();
 await expect.poll(()=>page.evaluate(()=>window.__fixtureGps(5))).toBe(true);
 await expect(page.getByText(/Orientação GPS:/)).toBeVisible();
 await page.evaluate(()=>window.__fixtureGps(0));
 await expect(page.getByText(/Orientação GPS:/)).toHaveCount(0);
 await page.getByRole('button',{name:'Parar compartilhamento GPS'}).click();
 await expect.poll(()=>page.evaluate(()=>window.__fixtureGps(5))).toBe(false);
 await expect(page.getByText(/Orientação GPS:/)).toHaveCount(0);
});

test('viagem web consulta somente gateway e preserva sequência oficial',async ({page})=>{
 const requests=[],direct=[];
 page.on('request',r=>{if(r.url().includes('api.mapbox.com/directions/'))direct.push(r.url());});
 await mockedLogin(page);
 await page.route('https://api.bevans.invalid/rota/status-atual?*',route=>respond(route,{status:'ATIVA',estado:'EM_ANDAMENTO',viagemId:77,sentido:'IDA'}));
 const roteiro=[
  {tipo:'ORIGEM',paradaId:null,nome:'Terminal',latitude:-8.1,longitude:-35.1,passageiros:[]},
  {tipo:'PARADA',paradaId:30,nome:'Parada A',latitude:-8.11,longitude:-35.11,passageiros:[]},
  {tipo:'DESTINO',paradaId:null,nome:'Campus',latitude:-8.2,longitude:-35.2,passageiros:[]}
 ];
 await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/snapshot',route=>respond(route,{roteiro,painel:{tipo:'VIAGEM',referenciaId:77,sentido:'IDA',ordemRevisao:4,modalidade:'PRIVADA',contadores:{esperados:0},registros:[]},paradasConcluidas:[]}));
 const coordinates=roteiro.map(p=>[p.longitude,p.latitude]);
 await page.route('https://api.bevans.invalid/viagens/77/directions',route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  requests.push(route.request().postDataJSON());
  return respond(route,{estado:'VIARIA',codigo:'Ok',revisao:4,consultasDirections:1,dados:{code:'Ok',waypoints:coordinates.map(location=>({location})),routes:[{geometry:{type:'LineString',coordinates},legs:[{steps:[{maneuver:{type:'arrive',location:coordinates[1],instruction:'Primeira parada'}}],duration:120},{steps:[],duration:120}]}]}});
 });
 await abrirArea(page,'Mapa e viagens');
 await page.getByRole('combobox',{name:'Turma'}).selectOption('41');
 await expect(page.locator('.be-map-stops li')).toHaveCount(3);
 await page.getByRole('button',{name:'Traçar percurso rodoviário'}).click();
 await expect(page.getByText(/Percurso viário autorizado: 2 paradas pendentes/)).toBeVisible();
 expect(requests).toHaveLength(1);expect(requests[0]).toMatchObject({inicio:1,fim:2,revisao:4,tentativa:'PADRAO'});
 expect(requests[0].requestId).toMatch(/^[0-9a-f-]{36}$/);
 expect(requests[0].origem).toBeUndefined();expect(direct).toHaveLength(0);
 await expect(page.getByText(/Primeira parada/)).toBeVisible();
});

// Relógio virtual, Firebase/API sintéticos e nenhuma chamada direta ao Mapbox.
for(const total of [25,50,125]){
 test('progressão oficial contínua web com '+total+' destinos e sem novo clique',async ({page})=>{
  test.setTimeout(90000);
  await page.addInitScript(()=>{
   let success=null;
   Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition(fn){success=fn;return 1;},clearWatch(){success=null;}}});
   window.__gpsProgressao=(indice,accuracy=5)=>{
    if(!success)return false;
    success({timestamp:Date.now(),coords:{latitude:-8,longitude:-35+indice*0.00001,accuracy,speed:3,heading:90}});
    return true;
   };
  });
  await mockedLogin(page);
  await page.clock.install({time:new Date()});
  const roteiro=Array.from({length:total+1},(_,i)=>({tipo:i===0?'ORIGEM':i===total?'DESTINO':'PARADA',paradaId:i>0&&i<total?i:null,nome:'Ponto '+i,latitude:-8,longitude:-35+i*0.00001,passageiros:[]}));
  const chaves=roteiro.slice(1).map((p,i)=>(i+1)+':'+p.tipo+':'+(p.paradaId??''));
  let concluidas=[],ativo=true,publicacoes=0;
  const pedidos=[],diretas=[];
  page.on('request',r=>{if(r.url().includes('api.mapbox.com/directions/'))diretas.push(r.url());});
  await page.route('https://api.bevans.invalid/rota/status-atual?*',route=>respond(route,ativo?{status:'ATIVA',viagemId:77,sentido:'IDA'}:{status:'INATIVA'}));
  await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/snapshot',route=>respond(route,{roteiro,painel:{tipo:'VIAGEM',referenciaId:77,sentido:'IDA',ordemRevisao:2,modalidade:'PRIVADA',contadores:{esperados:0},registros:[]},paradasConcluidas:concluidas}));
  await page.route('https://api.bevans.invalid/viagens/77/localizacao',route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   if(route.request().method()==='PUT')publicacoes++;
   return respond(route,{estado:'SEM_LOCALIZACAO'});
  });
  await page.route('https://api.bevans.invalid/viagens/77/directions',route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   const pedido=route.request().postDataJSON();pedidos.push(pedido);
   const coordinates=roteiro.slice(pedido.inicio-1,pedido.fim+1).map(p=>[p.longitude,p.latitude]);
   return respond(route,{estado:'VIARIA',codigo:'Ok',revisao:2,consultasDirections:pedidos.length,dados:{code:'Ok',waypoints:coordinates.map(location=>({location})),routes:[{geometry:{type:'LineString',coordinates},legs:coordinates.slice(1).map(()=>({steps:[],duration:20}))}]}});
  });
  await abrirArea(page,'Mapa e viagens');
  await page.getByRole('combobox',{name:'Turma'}).selectOption('41');
  await expect(page.getByText('Próxima parada oficial: Ponto 1',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Compartilhar GPS nesta aba'}).click();
  await expect.poll(()=>page.evaluate(()=>window.__gpsProgressao(0))).toBe(true);
  await expect.poll(()=>publicacoes).toBeGreaterThan(0);
  const avancar=async (indice,segundos=8,accuracy=5)=>{
   for(let i=0;i<segundos;i++){
    await page.clock.runFor(1000);
    await page.evaluate(({indice,accuracy})=>window.__gpsProgressao(indice,accuracy),{indice,accuracy});
   }
  };
  await avancar(0);
  await expect.poll(()=>pedidos.length).toBe(1);
  await expect(page.getByText(new RegExp('Percurso viário autorizado: '+total+' paradas pendentes'))).toBeVisible();
  expect(pedidos[0]).toMatchObject({inicio:1,fim:24,revisao:2});
  // A aproximação física não altera a conclusão oficial.
  await avancar(1);
  await expect(page.getByText('Próxima parada oficial: Ponto 1',{exact:true})).toBeVisible();
  concluidas=chaves.slice(0,1);await avancar(1);
  await expect(page.getByText('Próxima parada oficial: Ponto 2',{exact:true})).toBeVisible();
  expect(pedidos).toHaveLength(1);
  for(let fim=24;fim<total;fim+=24){
   concluidas=chaves.slice(0,fim);
   await avancar(fim,18);
   await expect.poll(()=>pedidos.length).toBe(Math.floor(fim/24)+1);
   await expect(page.getByText('Próxima parada oficial: Ponto '+(fim+1),{exact:true})).toBeVisible();
   expect(pedidos.at(-1)).toMatchObject({inicio:fim+1,fim:Math.min(total,fim+24),revisao:2});
  }
  // Não iniciar outra janela após a conclusão do destino.
  concluidas=chaves.slice();await avancar(total,8);
  await expect(page.getByText('Todas as paradas foram concluídas oficialmente.')).toBeVisible();
  expect(pedidos).toHaveLength(Math.ceil(total/24));
  ativo=false;await page.clock.runFor(6000);
  await expect(page.getByText('A execução oficial mudou. Atualize o estado antes de navegar.')).toBeVisible();
  expect(diretas).toHaveLength(0);
 });
}


test('desvio web solicita recálculo pelo gateway, GPS perdido bloqueia envio e orçamento encerra tentativas',async ({page})=>{
 test.setTimeout(90000);
 await page.addInitScript(()=>{
  let success=null;
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition(fn){success=fn;return 1;},clearWatch(){success=null;}}});
  window.__gpsDesvio=(lat,lng,accuracy,heading)=>{
   if(!success)return false;
   success({timestamp:Date.now(),coords:{latitude:lat,longitude:lng,accuracy,speed:5,heading}});return true;
  };
 });
 await mockedLogin(page);await page.clock.install({time:new Date()});
 const roteiro=[
  {tipo:'ORIGEM',paradaId:null,nome:'Origem',latitude:-8,longitude:-35,passageiros:[]},
  {tipo:'PARADA',paradaId:1,nome:'Parada',latitude:-8,longitude:-34.999,passageiros:[]},
  {tipo:'DESTINO',paradaId:null,nome:'Destino',latitude:-8,longitude:-34.998,passageiros:[]}
 ];
 let revisao=2,publicacoes=0,lat=-8,lng=-35;
 const pedidos=[],diretas=[];
 page.on('request',r=>{if(r.url().includes('api.mapbox.com/directions/'))diretas.push(r.url());});
 await page.route('https://api.bevans.invalid/rota/status-atual?*',route=>respond(route,{status:'ATIVA',viagemId:77,sentido:'IDA'}));
 await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/snapshot',route=>respond(route,{roteiro,painel:{tipo:'VIAGEM',referenciaId:77,sentido:'IDA',ordemRevisao:revisao,modalidade:'PRIVADA',contadores:{esperados:0},registros:[]},paradasConcluidas:[]}));
 await page.route('https://api.bevans.invalid/viagens/77/localizacao',route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  if(route.request().method()==='PUT'){publicacoes++;const p=route.request().postDataJSON();lat=p.latitude;lng=p.longitude;}
  return respond(route,{estado:'SEM_LOCALIZACAO'});
 });
 await page.route('https://api.bevans.invalid/viagens/77/directions',route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  const pedido=route.request().postDataJSON();pedidos.push(pedido);
  if(revisao===3)return respond(route,{estado:'LOCAL',codigo:'Orcamento',revisao:3,retryAfterSegundos:20});
  const coordinates=[[lng,lat],...roteiro.slice(1).map(p=>[p.longitude,p.latitude])];
  return respond(route,{estado:'VIARIA',codigo:'Ok',revisao,consultasDirections:pedidos.length,dados:{code:'Ok',waypoints:coordinates.map(location=>({location})),routes:[{geometry:{type:'LineString',coordinates},legs:coordinates.slice(1).map(()=>({steps:[],duration:120}))}]}});
 });
 await abrirArea(page,'Mapa e viagens');await page.getByRole('combobox',{name:'Turma'}).selectOption('41');
 await expect(page.getByText('Próxima parada oficial: Parada',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Compartilhar GPS nesta aba'}).click();
 const gps=async(lat,lng,accuracy=5,heading=90)=>page.evaluate(args=>window.__gpsDesvio(...args),[lat,lng,accuracy,heading]);
 await expect.poll(()=>gps(-8,-35)).toBe(true);
 await expect.poll(()=>publicacoes).toBeGreaterThan(0);
 for(let i=0;i<8;i++){await page.clock.runFor(1000);await gps(-8,-35);}
 await expect.poll(()=>pedidos.length).toBe(1);
 await expect(page.getByText(/Percurso viário autorizado: 2 paradas pendentes/)).toBeVisible();
 // Fixes físicos progressivos, a aproximadamente 5,5 m/s, fora do trecho oficial.
 for(let i=1;i<=18&&pedidos.length<2;i++){await page.clock.runFor(1000);await gps(-8+i*0.000045,-35,5,0);}
 await expect.poll(()=>pedidos.length).toBe(2);
 expect(pedidos[1]).toMatchObject({inicio:1,fim:2,revisao:2});
 expect(pedidos[1].requestId).not.toBe(pedidos[0].requestId);
 revisao=3;
 // Sem amostra roteável, a revisão é reconciliada, mas não há novo POST.
 await gps(lat,lng,0,0);await page.clock.runFor(8000);
 expect(pedidos).toHaveLength(2);
 for(let i=0;i<25&&pedidos.length<3;i++){await page.clock.runFor(1000);await gps(lat,lng);}
 await expect.poll(()=>pedidos.length).toBe(3);
 expect(pedidos[2].revisao).toBe(3);
 await expect(page.getByText(/Limite de consultas desta viagem atingido/)).toBeVisible();
 for(let i=0;i<30;i++){await page.clock.runFor(1000);await gps(lat,lng);}
 expect(pedidos).toHaveLength(3);expect(diretas).toHaveLength(0);
});

// A resposta do gateway não é autoridade sobre conclusão ou encerramento.
for(const evento of ['conclusao','encerramento','troca-conta']){
 test('descarta Directions em trânsito após '+evento,async ({page})=>{
  await mockedLogin(page);
  const roteiro=[
   {tipo:'ORIGEM',paradaId:null,nome:'Origem',latitude:-8,longitude:-35,passageiros:[]},
   {tipo:'PARADA',paradaId:1,nome:'Parada',latitude:-8,longitude:-34.999,passageiros:[]},
   {tipo:'DESTINO',paradaId:null,nome:'Destino',latitude:-8,longitude:-34.998,passageiros:[]}
  ];
  let concluidas=[],ativo=true,liberar,recebeu=false;
  const espera=new Promise(resolve=>{liberar=resolve;});
  await page.route('https://api.bevans.invalid/rota/status-atual?*',route=>respond(route,ativo?{status:'ATIVA',viagemId:77,sentido:'IDA'}:{status:'INATIVA'}));
  await page.route('https://api.bevans.invalid/operacoes/VIAGEM/77/snapshot',route=>respond(route,{roteiro,painel:{tipo:'VIAGEM',referenciaId:77,sentido:'IDA',ordemRevisao:2,modalidade:'PRIVADA',contadores:{esperados:0},registros:[]},paradasConcluidas:concluidas}));
  await page.route('https://api.bevans.invalid/viagens/77/directions',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   recebeu=true;await espera;
   const coordinates=roteiro.map(p=>[p.longitude,p.latitude]);
   await respond(route,{estado:'VIARIA',codigo:'Ok',revisao:2,consultasDirections:1,dados:{code:'Ok',waypoints:coordinates.map(location=>({location})),routes:[{geometry:{type:'LineString',coordinates},legs:coordinates.slice(1).map(()=>({steps:[],duration:20}))}]}}).catch(()=>{});
  });
  await abrirArea(page,'Mapa e viagens');
  await page.getByRole('combobox',{name:'Turma'}).selectOption('41');
  await expect(page.getByText('Próxima parada oficial: Parada',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Traçar percurso rodoviário'}).click();
  await expect.poll(()=>recebeu).toBe(true);
  if(evento==='conclusao')concluidas=['1:PARADA:1'];
  if(evento==='encerramento')ativo=false;
  if(evento==='troca-conta'){
   await abrirArea(page,'Configurações');
   await page.getByRole('button',{name:'Sair da conta'}).click();
   await expect(page.getByRole('heading',{name:'Acessar minha conta'})).toBeVisible();
  }
  liberar();
  if(evento==='conclusao')await expect(page.getByText(/Snapshot da viagem mudou/)).toBeVisible();
  if(evento==='encerramento')await expect(page.getByText(/A execução oficial mudou/)).toBeVisible();
  if(evento==='troca-conta'){
   await mockConta(page,'MOTORISTA','uid-outra-conta');
   await page.getByLabel('E-mail').fill('outro@exemplo.invalid');
   await page.getByLabel('Senha',{exact:true}).fill('senha-sintetica');
   await page.getByRole('button',{name:'Entrar',exact:true}).click();
   await expect(page.locator('.be-app')).toBeVisible();
   await abrirArea(page,'Mapa e viagens');
  }
  await expect(page.getByText(/Percurso viário autorizado/)).toHaveCount(0);
 });
}

test('motorista edita turma somente com capacidade válida e usa vínculos autorizados',async ({page})=>{
 await mockedLogin(page);
 let turma={id:41,nome:'Turma QA',turno:'Noite',capacidade:3,codigoConvite:'ANTIGO'},alunos=[{id:8,nome:'Passageiro QA',status:'APROVADO'},{id:9,nome:'Outro passageiro',status:'APROVADO'}],edicoes=0,remocoes=0;
 const handle=(fn)=>route=>route.request().method()==='OPTIONS'?route.fulfill({status:204,headers:cors}):fn(route);
 await page.route('https://api.bevans.invalid/turmas/motorista/7',handle(route=>respond(route,[turma])));
 await page.route('https://api.bevans.invalid/turmas/41/vagas',handle(route=>respond(route,{capacidade:turma.capacidade,ocupados:alunos.length,disponiveis:turma.capacidade-alunos.length,configurada:true})));
 await page.route('https://api.bevans.invalid/turmas/41/passageiros',handle(route=>respond(route,alunos)));
 await page.route('https://api.bevans.invalid/turmas/41',handle(route=>{expect(route.request().method()).toBe('PUT');edicoes++;turma={...turma,...route.request().postDataJSON()};return respond(route,turma);}));
 await page.route('https://api.bevans.invalid/turmas/41/regenerar-codigo',handle(route=>{expect(route.request().method()).toBe('PUT');turma={...turma,codigoConvite:'NOVO'};return respond(route,turma);}));
 await page.route('https://api.bevans.invalid/turmas/41/alunos/8',handle(route=>{expect(route.request().method()).toBe('DELETE');remocoes++;alunos=alunos.filter(a=>a.id!==8);return respond(route,{});}));
 page.on('dialog',dialog=>dialog.accept());
 await abrirArea(page,'Turmas');
 await page.getByRole('button',{name:'Gerenciar turma'}).click();
 await expect(page.getByText('Ocupados: 2 · Disponíveis: 1')).toBeVisible();
 await page.getByLabel('Capacidade da turma').fill('1');
 await page.getByRole('button',{name:'Salvar dados da turma'}).click();
 await expect(page.getByRole('alert').filter({hasText:'capacidade não pode ser menor'})).toBeVisible();expect(edicoes).toBe(0);
 await page.getByLabel('Nome da turma').fill('Turma atualizada');
 await page.getByLabel('Capacidade da turma').fill('4');
 await page.getByRole('button',{name:'Salvar dados da turma'}).click();
 await expect(page.getByRole('heading',{name:'Turma atualizada'})).toBeVisible();expect(edicoes).toBe(1);
 await page.getByRole('button',{name:'Gerenciar turma'}).click();
 await page.getByRole('button',{name:'Regenerar código'}).click();
 await expect(page.getByText('NOVO',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Gerenciar turma'}).click();
 await page.locator('.be-item').filter({hasText:'Passageiro QA'}).getByRole('button',{name:'Remover passageiro'}).click();
 await expect(page.getByText('Passageiro removido.',{exact:true})).toBeVisible();expect(remocoes).toBe(1);
});

test('histórico descarta resposta atrasada ao trocar a turma',async ({page})=>{
 await mockedLogin(page);
 const handle=fn=>route=>route.request().method()==='OPTIONS'?route.fulfill({status:204,headers:cors}):fn(route);
 await page.route('https://api.bevans.invalid/turmas/motorista/7',handle(route=>respond(route,[{id:41,nome:'Turma anterior'},{id:42,nome:'Turma atual'}])));
 let release,started=false,settled=false;
 const pending=new Promise(resolve=>{release=resolve;});
 const record=(id,date)=>({viagemId:id,sentido:'IDA',dataCriacao:date,modalidade:'PRIVADA',status:'FINALIZADA'});
 await page.route('https://api.bevans.invalid/turmas/41/historico',handle(async route=>{
  started=true;
  await pending;
  try{await respond(route,[record(100,'2026-12-12T07:30:00')]);}catch{/* requisição abortada ao desmontar */}
  finally{settled=true;}
 }));
 await page.route('https://api.bevans.invalid/turmas/42/historico',handle(route=>respond(route,[record(101,'2026-12-13T08:30:00')])));
 try{
  await abrirArea(page,'Mapa e viagens');
  const select=page.getByRole('combobox',{name:'Turma'});
  await select.selectOption('41');
  await page.getByRole('button',{name:'Consultar histórico'}).click();
  await expect.poll(()=>started).toBe(true);
  await select.selectOption('42');
  await page.getByRole('button',{name:'Consultar histórico'}).click();
  await expect(page.getByText('13/12/2026 às 08:30',{exact:true})).toBeVisible();
  release();
  await expect.poll(()=>settled).toBe(true);
  await expect(page.getByText('13/12/2026 às 08:30',{exact:true})).toBeVisible();
  await expect(page.getByText('12/12/2026 às 07:30',{exact:true})).toHaveCount(0);
 }finally{release();}
});

test('excursão vinculada permite embarque e desembarque versionados, histórico e revogação',async ({page})=>{
 await mockedLogin(page,'PASSAGEIRO');
 const handle=fn=>route=>route.request().method()==='OPTIONS'?route.fulfill({status:204,headers:cors}):fn(route);
 const credencial='credencial-sintetica-fase8';
 const inscricao={inscricaoId:21,excursaoId:7,titulo:'Excursão vinculada QA',destinoNome:'Destino QA',partidaEm:'2026-12-14T12:00:00Z',retornoEm:null,estadoExcursao:'PUBLICADA',estadoInscricao:'CONFIRMADA'};
 let linked=false,revoked=false,reg={id:31,inscricaoId:21,estado:'AGUARDANDO',versao:0},events=[],changes=[];
 await page.route('https://api.bevans.invalid/passageiro/excursoes?*',handle(route=>respond(route,{itens:linked?[inscricao]:[],total:linked?1:0,pagina:0,tamanho:20,totalPaginas:linked?1:0})));
 await page.route('https://api.bevans.invalid/passageiro/excursoes/vincular',handle(route=>{
  expect(route.request().headers()['x-inscricao']).toBe(credencial);expect(route.request().url()).not.toContain(credencial);linked=true;return respond(route,inscricao);
 }));
 await page.route('https://api.bevans.invalid/operacoes/EXCURSAO/inscricao/21/minhas',handle(route=>respond(route,[{execucaoId:9,sentido:'IDA',estado:'EM_ANDAMENTO',iniciadaEm:'2026-12-14T12:00:00Z',finalizadaEm:null}])));
 await page.route('https://api.bevans.invalid/operacoes/EXCURSAO/9/minha',handle(route=>revoked?respond(route,{message:'Sem acesso'},403):respond(route,reg)));
 await page.route('https://api.bevans.invalid/operacoes/EXCURSAO/9/minha/historico',handle(route=>respond(route,events)));
 await page.route('https://api.bevans.invalid/operacoes/EXCURSAO/9/minha/estado',handle(route=>{
  const payload=route.request().postDataJSON();changes.push(payload);
  expect(payload.versao).toBe(reg.versao);expect(payload.correcao).toBe(false);
  const old=reg.estado;reg={...reg,estado:payload.estado,versao:reg.versao+1};
  events.push({id:reg.versao,anterior:old,novo:reg.estado,criadoEm:'2026-12-14T12:01:00Z',versaoRegistro:reg.versao,correcao:false});return respond(route,reg);
 }));
 page.on('dialog',d=>d.accept());
 await abrirArea(page,'Operações');
 await page.getByLabel('Credencial individual').fill(credencial);
 await page.getByRole('button',{name:'Vincular inscrição'}).click();
 await expect(page.getByText('Excursão vinculada QA · CONFIRMADA')).toBeVisible();
 await page.getByRole('button',{name:'Consultar operação'}).click();
 await page.getByRole('button',{name:'Consultar minhas execuções'}).click();
 await page.getByRole('button',{name:'Ida · EM_ANDAMENTO'}).click();
 await expect(page.getByText('Meu estado: Aguardando')).toBeVisible();
 await page.getByRole('button',{name:'Confirmar: Embarcado',exact:true}).click();
 await expect(page.getByText('Meu estado: Embarcado')).toBeVisible();
 await page.getByRole('button',{name:'Confirmar: Desembarcado',exact:true}).click();
 await expect(page.getByText('Meu estado: Desembarcado')).toBeVisible();
 await page.locator('section.be-card').filter({has:page.getByRole('heading',{name:'Meu embarque e histórico'})}).getByRole('button',{name:'Meu histórico',exact:true}).click();
 await expect(page.getByText(/Desembarcado · /)).toBeVisible();
 expect(changes).toEqual([{estado:'EMBARCADO',versao:0,correcao:false},{estado:'DESEMBARCADO',versao:1,correcao:false}]);
 revoked=true;
 await page.getByRole('button',{name:'Atualizar meu estado',exact:true}).click();
 await expect(page.getByText('Consulta ou alteração não confirmada. Atualize antes de repetir.')).toBeVisible();
 await expect(page.getByText('Meu estado: Desembarcado')).toHaveCount(0);
});
