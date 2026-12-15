const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/roteiro.cjs');

test('editor move só paradas elegíveis e mantém posição explícita após cada movimento', () => {
    const { moverOrdem } = load('src/services/ordemRoteiro.ts', {'../config/api': {}});
    const rota = ['origem','concluida','A','B','C','destino'].map((chave,i)=>({chave,editavel:i>=2&&i<=4}));
    const resultado = moverOrdem(rota, 'C', 2);
    assert.equal(Array.from(resultado.map(p=>p.chave)).join(','), 'origem,concluida,C,A,B,destino');
    assert.equal(moverOrdem(resultado, 'A', 1), resultado);
    assert.equal(moverOrdem(resultado, 'concluida', 4), resultado);
});

test('editor salva somente chaves e versão oficial após confirmação', async () => {
    const chamadas = [];
    const { salvarOrdem } = load('src/services/ordemRoteiro.ts', {'../config/api':{apiRequest:async(path, options)=>chamadas.push([path,options])}});
    const sinal = new AbortController().signal;
    await salvarOrdem('/operacoes/VIAGEM/42/ordem',{versao:'revisao'},[{chave:'destino',nome:'privado'}],'PREFERIDA',sinal);
    assert.equal(chamadas.length,1);
    assert.equal(chamadas[0][1].signal,sinal);
    assert.deepEqual(JSON.parse(chamadas[0][1].body),{versao:'revisao',chaves:['destino'],acao:'PREFERIDA'});
});

test('radar interpola só observações crescentes plausíveis e não extrapola além do destino', () => {
    const geo = load('src/services/geometriaNavegacao.ts');
    const radar = load('src/services/radarVisual.ts', {'./geometriaNavegacao':geo});
    const anterior = {latitude:-8.3,longitude:-35.7,expiresAt:34000};
    const nova = {latitude:-8.3003,longitude:-35.7,expiresAt:38000};
    const quadro = radar.interpolarRadar(anterior,anterior,nova,450);
    assert.ok(quadro.latitude < anterior.latitude && quadro.latitude > nova.latitude);
    assert.equal(radar.interpolarRadar(anterior,anterior,nova,950),nova);
    assert.equal(radar.fixRadarMaisRecente(nova,anterior),nova);
    assert.equal(radar.fixRadarMaisRecente(nova,null),nova);
    const salto={...nova,longitude:-36};
    assert.equal(radar.interpolarRadar(anterior,anterior,salto,50),salto);
});

test('assinatura persistida é compacta e valida visita legada sem gravar endereço', () => {
    const { assinaturaRoteiro, restaurarVisitadas } = load('src/services/roteiroNavegacao.ts');
    const execucao = {usuarioId:'1', turmaId:2, viagemId:3, sentido:'VOLTA'};
    const pontos = [{chave:'1',nome:'Endereço privado',latitude:-8.12345,longitude:-35.12345}];
    const antiga = JSON.stringify(['1',2,3,'VOLTA',pontos]);
    const atual = assinaturaRoteiro(execucao,pontos);
    assert.match(atual, /^v6:/);
    assert.ok(!atual.includes('-35.12345'));
    assert.deepEqual(Array.from(restaurarVisitadas({assinatura:antiga,chaves:['1']},atual,pontos)),['1']);
    assert.equal(restaurarVisitadas({assinatura:antiga,chaves:['1']},assinaturaRoteiro(execucao,[]),pontos).size,0);
});

test('revisão oficial troca a próxima parada e descarta a geometria antiga durante falha de Directions', async () => {
    const { harness, flush, nodes } = require('./helpers/mapa.cjs');
    const {fixture} = require('./helpers/roteiro.cjs');
    const dados = fixture('PORTA_A_PORTA','VOLTA');
    const outro = {...dados[1],nome:'Novo destino de desembarque',latitude:-8.24,longitude:-35.25,
        passageiros:dados[1].passageiros.map(p=>({...p,id:777,nome:'Passageiro sintético',latitude:-8.24,longitude:-35.25}))};
    dados.splice(2,0,outro);
    const h = harness({dados,sentido:'VOLTA',statusCampos:{modalidade:'PRIVADA'},
        mapboxHandler:(coords,n)=> n>1 ? new Response(null,{status:503,headers:{'Retry-After':'45'}}) :
            Response.json({code:'Ok',waypoints:coords.map(location=>({location})), routes:[
                {geometry:{type:'LineString',coordinates:coords},legs:coords.slice(1).map(()=>({duration:60,steps:[]}))}]})});
    h.render(); await flush(); h.render();
    [dados[1],dados[2]]=[dados[2],dados[1]];
    const original=h.official.registros.find(p=>p.alunoId===11), novo=h.official.registros.find(p=>p.alunoId===777);
    [original.ordem,novo.ordem]=[novo.ordem,original.ordem];
    h.official.ordemRevisao=1;
    await h.refresh();
    const tela=nodes(h.render());
    assert.match(JSON.stringify(tela),/Novo destino de desembarque/);
    assert.equal(tela.find(n=>n.props.id==='rotaAtualLine').props.style.lineOpacity,.32);
    assert.equal(tela.find(n=>n.props.id==='navegacaoVisualSource').props.shape.features.some(f=>f.properties.tipo==='rota-atual'),false);
    assert.equal(tela.find(n=>n.type==='Maneuver').props.manobraAtual,null);
    assert.equal(h.direcoes.length,2);
    h.setOnline(false); h.setOnline(true);
    await flush();
    assert.equal(h.direcoes.length,2);
    h.unmount();
});

test('editor apresenta a fonte viária e aceita a proposta exibida sem recalcular', async () => {
    const { harness, nodes } = require('./helpers/excursoes.cjs');
    const chamadas = [];
    const chaves = ['ORIGEM','PASSAGEIRO:42','PASSAGEIRO:11','DESTINO'];
    const ordem = {versao:'proposta-confirmada',origem:'SUGERIDA_OFICIAL',fonteSugestao:'VIARIA',
        preferenciaSalva:false,emMovimento:false,sugerida:chaves, itens:chaves.map((chave,i)=>({
            chave,nome:'Ponto '+i,identificacao:'Parada',estado:'PREVISTA',editavel:i>0&&i<3
        }))};
    const h = harness('src/components/EditorOrdemRoteiro.tsx',{extras:{'../config/api':{
        apiRequest:async(path,opts)=>{chamadas.push([path,opts]);return opts.method==='PUT'?null:ordem;}, errorMessage:e=>e.message
    }}});
    let fechou = false;
    const props = {path:'/operacoes/planejamento/3/IDA/ordem',previa:true,onClose:()=>{fechou=true;}};
    h.render('EditorOrdemRoteiro',props); await new Promise(setImmediate);
    const tela = h.render('EditorOrdemRoteiro',props);
    assert.ok(JSON.stringify(tela).includes('Sugestão oficial por custo viário'));
    const aceitar = nodes(tela).find(n=>n.props.accessibilityRole==='button' &&
        n.props.children?.props?.children==='Manter ordem proposta');
    aceitar.props.onPress(); await new Promise(setImmediate);
    assert.equal(chamadas.length,2);
    assert.deepEqual(JSON.parse(chamadas[1][1].body),{versao:'proposta-confirmada',chaves,acao:'SALVAR'});
    assert.equal(fechou,true); h.unmount();
});

test('edição operacional usa os próprios cartões e não oferece edição prévia da viagem privada', () => {
    const fs = require('node:fs');
    const controle = fs.readFileSync('src/app/controle-viagem.tsx','utf8');
    const home = fs.readFileSync('src/app/home-motorista.tsx','utf8');
    const mapa = fs.readFileSync('src/contexts/SessaoNavegacaoMotor.tsx','utf8');
    assert.match(controle,/EditorOrdemInline/);
    assert.match(controle,/renderCartao=\{linha\}/);
    assert.doesNotMatch(controle,/<EditorOrdemRoteiro/);
    assert.doesNotMatch(home,/text: 'Editar ordem'/);
    assert.doesNotMatch(mapa,/Editar ordem das paradas|finalidade: 'editar-ordem'/);
    assert.match(mapa,/accessibilityLabel=\{\x60Configurações: \$\{p\.nome\}\x60\}/);
    assert.match(mapa,/onPress=\{abrirConfiguracoesPassageiros\}/);
    assert.match(controle,/Reordenar/);
});
