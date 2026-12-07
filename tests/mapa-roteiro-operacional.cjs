const { test } = require('node:test'), assert = require('node:assert/strict');
const { fixture } = require('./helpers/roteiro.cjs');
const { harness, nodes, flush, r } = require('./helpers/mapa.cjs');

test('entrada pública revalida publicação, modalidade, turma e execução antes de desenhar o snapshot',async()=>{
    const params={turmaId:'7',rotaId:'999',viagemId:'42',modalidade:'PUBLICA'};
    const h=harness({params,statusCampos:{modalidade:'PUBLICA',rotaPublicaId:999}});h.render();await flush();assert.ok(nodes(h.render()).some(n=>n.type==='Map'));assert.ok(h.requests.some(p=>p.endsWith('/rotas-publicas/minhas')));h.unmount();
    for(const campos of [{modalidade:'PRIVADA',rotaPublicaId:999},{modalidade:'PUBLICA',rotaPublicaId:88}]){
        const denied=harness({params,statusCampos:campos});denied.render();await flush();assert.equal(denied.direcoes.length,0);assert.equal(nodes(denied.render()).some(n=>n.type==='Controls'||n.props.id==='destino'),false);denied.unmount();
    }
    const antiga=harness({params:{...params,viagemId:'41'},statusCampos:{modalidade:'PUBLICA',rotaPublicaId:999}});antiga.render();await flush();assert.equal(antiga.direcoes.length,0);antiga.unmount();
});

for (const modalidade of ['PORTA_A_PORTA', 'PRIVADA_PARADAS', 'FIXA', 'FLEXIVEL']) for (const sentido of ['IDA', 'VOLTA']) {
    test(`mapa integrado ${modalidade} ${sentido} usa snapshot completo e extremos oficiais`, async () => {
        const dados = fixture(modalidade, sentido), h = harness({ dados, sentido });
        h.render(); await flush(); const tree = h.render();
        assert.equal(nodes(tree).some(n => n.type === 'Map'), true);
        assert.deepEqual(h.direcoes[0].slice(1), dados.slice(1).map(p => [p.longitude, p.latitude]));
        const features = nodes(tree).find(n => n.type === 'Shape' && n.props.id === 'pontosOperacionaisSource').props.shape.features;
        assert.equal(features.length, dados.length - 1);
        assert.deepEqual(Array.from(features, p => p.properties.paradaId), dados.slice(1).map(p => p.paradaId));
        assert.equal(nodes(tree).find(n => n.type === 'Maneuver').props.direcaoAtual, sentido.toLowerCase());
        assert.equal(h.requests.some(url => /otimizar|rotas-publicas|coleta/.test(url)), false);
        h.unmount();
    });
}

test('origem é referência e a visita abrange paradas vazias, compartilhadas e destino', async () => {
    const dados = fixture('FIXA', 'IDA'), estados = { 11: 'EMBARCADO', 33: 'EMBARCADO', 44: 'EMBARCADO' }, h = harness({ dados, estados });
    h.render(); await flush(); h.render();
    h.tick(dados[0], { accuracy: 100 }); h.tick(dados[0], { speed: 20 }); await flush();
    assert.equal([...h.storage.keys()].some(k => k.includes('visitadas')), false);
    for (const [i, p] of dados.slice(1, 3).entries()) {
        const tree = await h.concluir(p);
        if (i === 0) { const textos = nodes(h.detalhes()).filter(n => n.type === 'Text').map(n => [n.props.children].flat(Infinity).join('')); for (const esperado of ['2 passageiros','Pessoa 11','Pessoa 33']) assert.ok(textos.includes(esperado), esperado); }
    }
    const key = r.chaveCacheRoteiro('visitadas', { usuarioId: 'driver', turmaId: 7, viagemId: 42, sentido: 'IDA' });
    const cache = JSON.parse(h.storage.get(key));
    assert.deepEqual(cache.chaves, r.validarRoteiroOperacional(dados).slice(1, 3).map(p => p.chave));
    h.unmount();
    const retomada = harness({ dados, estados, storage: h.storage }); retomada.render(); await flush();
    assert.deepEqual(retomada.direcoes[0].slice(1), dados.slice(3).map(p => [p.longitude, p.latitude]));
    for (const p of dados.slice(3)) {
        if (p.tipo === 'DESTINO') { for (const id of [11, 33, 44]) retomada.setEstado(id, 'DESEMBARCADO'); await retomada.refresh(); }
        await retomada.concluir(p);
    }
    assert.deepEqual(JSON.parse(h.storage.get(key)).chaves, r.validarRoteiroOperacional(dados).slice(1).map(p => p.chave));
    retomada.unmount();
    const nova = harness({ dados, viagemId: 43, storage: h.storage }); nova.render(); await flush();
    assert.deepEqual(nova.direcoes[0].slice(1), dados.slice(1).map(p => [p.longitude, p.latitude])); nova.unmount();
});

test('recalcular após desvio preserva sequência de todos os pontos pendentes', async () => {
    const dados = fixture('FLEXIVEL', 'VOLTA'), h = harness({ dados, sentido: 'VOLTA' });
    h.render(); await flush(); h.render();
    h.tick({ latitude: -9, longitude: -36 }, { speed: 6 });
    h.tick({ latitude: -9, longitude: -35.99995 }, { speed: 6, advance: 2200 });
    await flush(); h.render();
    assert.equal(h.direcoes.length, 2);
    assert.deepEqual(h.direcoes[1].slice(1), dados.slice(1).map(p => [p.longitude, p.latitude]));
    h.unmount();
});

for (const roteiroStatus of [409, 503]) test(`mapa bloqueia HTTP ${roteiroStatus} e não usa geometria antiga`, async () => {
    const antigo = harness(); antigo.render(); await flush(); antigo.unmount();
    const h = harness({ roteiroStatus, storage: antigo.storage }); h.render(); await flush(); const tree = h.render();
    const tela = nodes(tree);
    assert.ok(tela.some(n => n.type === 'Map'));
    assert.ok(!tela.some(n => n.props.id === 'garagem' || n.props.id === 'destino'));
    assert.match(tela.filter(n => n.type === 'Text').map(n => [n.props.children].flat().join('')).join(' '),
        roteiroStatus === 409 ? /viagem antiga sem snapshot/ : /snapshot operacional está indisponível/);
    assert.equal(h.direcoes.length, 0); h.unmount();
});

test('Mapbox indisponível preserva o mapa sem carregar geometrias persistidas ou respostas parciais', async () => {
    const primeiro = harness(); primeiro.render(); await flush(); primeiro.unmount();
    const legada = '@bevans:roteiro:v5:geometria:driver:7:42:IDA';
    assert.equal(primeiro.storage.has(legada), false);
    primeiro.storage.set(legada, '{}');
    const offline = harness({ storage: primeiro.storage, mapboxStatus: 503 }); offline.render(); await flush();
    assert.equal(primeiro.storage.has(legada), false);
    assert.equal(nodes(offline.render()).some(n => n.type === 'Map'), true);
    assert.equal(nodes(offline.render()).find(n => n.props.id === 'navegacaoVisualSource').props.shape.features.some(f => f.properties.tipo === 'rota-atual'), false);
    offline.unmount();
    const dados = fixture('FIXA', 'IDA'); dados[1].latitude -= 0.01;
    const alterado = harness({ dados, storage: primeiro.storage, mapboxStatus: 503 }); alterado.render(); await flush();
    assert.ok(nodes(alterado.render()).some(n => n.type === 'Map'));
    assert.equal(nodes(alterado.render()).find(n => n.props.id === 'navegacaoVisualSource').props.shape.features.some(f => f.properties.tipo === 'rota-atual'), false); alterado.unmount();
    const parcial = harness({ incomplete: true }); parcial.render(); await flush();
    assert.ok(nodes(parcial.render()).some(n => n.type === 'Map'));
    assert.equal(nodes(parcial.render()).find(n => n.props.id === 'navegacaoVisualSource').props.shape.features.some(f => f.properties.tipo === 'rota-atual'), false); parcial.unmount();
});

test('roteiro acima do limite do gateway mantém todos os pontos e consulta janela inicial',async()=>{
    const dados=fixture('PRIVADA_PARADAS','IDA');
    dados.splice(1,0,...Array.from({length:22},(_,i)=>({tipo:'PARADA',paradaId:100+i,nome:`Parada ${i}`,latitude:-8.1,longitude:-35.1,passageiros:[]})));
    const antes=JSON.stringify(dados),h=harness({dados});h.render();await flush();
    const tree=nodes(h.render());assert.equal(h.direcoes.length,1);assert.equal(h.direcoes[0].length,25);assert.equal(JSON.stringify(dados),antes);
    assert.equal(tree.find(n=>n.props.id==='pontosOperacionaisSource').props.shape.features.length,dados.length-1);
    assert.ok(tree.some(n=>n.type==='Map'));h.unmount();
});

test('falha da geometria permite encerramento coletivo da ida sem abrir controle', async () => {
    const h=harness({dados:fixture('PORTA_A_PORTA','IDA'),estados:{11:'DESEMBARCADO'},statusCampos:{modalidade:'PRIVADA'},mapboxStatus:503});
    h.render();await flush();const tree=h.render();
    assert.ok(nodes(tree).some(n=>n.type==='Map'));
    await h.confirmarEncerramento(nodes(tree).find(n=>n.type==='Controls').props.onEncerrarViagem);
    await flush();
    assert.equal(h.conclusoes.length,1);
    assert.equal(h.conclusoes[0].coletivo,true);
    assert.equal(nodes(h.render()).some(n=>n.type==='Modal'),false);
    assert.ok(h.paths.every(p=>!JSON.stringify(p).includes('controle-viagem')));
    h.unmount();
});

test('resposta de recálculo atrasada não ressuscita ponto visitado durante a consulta', async () => {
    const dados = fixture('FIXA', 'IDA'); let concluir;
    const response = coords => Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: coords }, legs: coords.slice(1).map(() => ({ steps: [] })) }], waypoints: coords.map(location => ({ location })) });
    const h = harness({ dados, mapboxHandler: (coords, chamada) => chamada === 1 ? response(coords) : new Promise(resolve => { concluir = () => resolve(response(coords)); }) });
    h.render(); await flush(); h.render();
    h.tick({ latitude: -9, longitude: -36 }, { speed: 6 });
    h.tick({ latitude: -9, longitude: -35.99995 }, { speed: 6, advance: 2200 }); await flush();
    assert.equal(typeof concluir, 'function');
    await h.concluir(dados[1]); concluir(); await flush();
    const tree = h.render();
    const textos = nodes(h.detalhes()).filter(n => n.type === 'Text').map(n => [n.props.children].flat(Infinity).join('')); for (const esperado of ['2 passageiros','Pessoa 11','Pessoa 33']) assert.ok(textos.includes(esperado), esperado);
    h.unmount();
});

test('GPS indisponível não impede consultar a viagem e abrir encerramento manual',async()=>{
    const h=harness({dados:fixture('PORTA_A_PORTA','IDA'),estados:{11:'DESEMBARCADO'},statusCampos:{modalidade:'PRIVADA'},gpsBloqueado:true});
    h.render();await flush();
    const tree=h.render();
    assert.equal(h.direcoes.length,0);
    assert.equal(nodes(tree).some(n=>n.type==='Map'),false);
    await h.confirmarEncerramento(nodes(tree).find(n=>n.props.accessibilityLabel==='Encerrar viagem sem navegação').props.onPress);
    await flush();assert.equal(h.conclusoes.length,1);assert.equal(h.conclusoes[0].coletivo,true);
    assert.equal(nodes(h.render()).some(n=>n.type==='Modal'),false);
    assert.ok(h.paths.every(p=>!JSON.stringify(p).includes('controle-viagem')));
    h.unmount();
});

test('revisão do servidor substitui rota mesmo quando AsyncStorage falha',async()=>{
    const {ponto,passageiro}=require('./helpers/roteiro.cjs');
    const dados=[ponto('ORIGEM','Origem',-8.6,-35.6),
        ponto('INDIVIDUAL','Primeira',-8.5999,-35.6,null,[passageiro(11,-8.5999,-35.6)]),
        ponto('INDIVIDUAL','Segunda',-8.5998,-35.6,null,[passageiro(22,-8.5998,-35.6)]),
        ponto('DESTINO','Destino',-8.5997,-35.6)];
    const h=harness({dados,storageFailure:true,statusCampos:{modalidade:'PRIVADA'}});
    h.render();await flush();h.render();
    assert.equal(h.direcoes.length,1);
    [dados[1],dados[2]]=[dados[2],dados[1]];
    h.official.ordemRevisao=1;
    h.official.registros.forEach(reg=>reg.ordem=reg.alunoId===22?1:2);
    h.tick({latitude:-8.6,longitude:-35.6},{advance:16000});
    await h.refresh();await flush();
    const tree=nodes(h.render());
    assert.ok(tree.some(n=>n.type==='Text'&&n.props.children==='Segunda'));
    assert.ok(tree.some(n=>n.type==='Text'&&String(n.props.children).includes('Não foi possível salvar o progresso local')));
    assert.equal(h.direcoes.length,2);
    assert.deepEqual(Array.from(h.direcoes[1][1]),[dados[1].longitude,dados[1].latitude]);
    assert.equal(h.storage.size,0);
    h.unmount();
});

test('abertura e polling usam snapshot único sem combinar roteiro e painel independentes',async()=>{
    const h=harness();h.render();await flush();h.render();
    await h.refresh();await flush();
    assert.ok(h.requests.filter(p=>p.endsWith('/snapshot')).length>=2);
    assert.equal(h.requests.filter(p=>p.endsWith('/roteiro')||p.endsWith('/operacoes/VIAGEM/42')).length,0);
    h.unmount();
});

test('404 durante recálculo Directions revalida turma e encerra execução sem retentativa',async()=>{
    let h;const response=coords=>Response.json({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:coords},legs:coords.slice(1).map(()=>({steps:[]}))}],waypoints:coords.map(location=>({location}))});
    h=harness({dados:fixture('FIXA','IDA'),mapboxHandler:(coords,n)=>{if(n===1)return response(coords);h.setStatusTurma(404);return Response.json({erro:'Recurso indisponível.'},{status:404});}});
    h.render();await flush();h.render();
    h.tick({latitude:-9,longitude:-36},{speed:6});h.tick({latitude:-9,longitude:-35.99995},{speed:6,advance:2200});await flush();
    assert.equal(h.direcoes.length,2);assert.equal(h.paths.filter(p=>p==='/(tabs)/home').length,1);
    h.advance(60000);await h.refresh();await flush();assert.equal(h.direcoes.length,2);assert.equal(h.paths.length,1);h.unmount();
});
test('404 em polling aborta Directions pendente, descarta resposta tardia e preserva outro cache',async()=>{
    let finish;const response=coords=>Response.json({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:coords},legs:coords.slice(1).map(()=>({steps:[]}))}],waypoints:coords.map(location=>({location}))});
    const h=harness({dados:fixture('FIXA','IDA'),mapboxHandler:(coords,n)=>n===1?response(coords):new Promise(resolve=>{finish=()=>resolve(response(coords));})});
    h.render();await flush();h.render();h.storage.set('cache-outra-turma','preservado');
    h.tick({latitude:-9,longitude:-36},{speed:6});h.tick({latitude:-9,longitude:-35.99995},{speed:6,advance:2200});await flush();
    assert.equal(typeof finish,'function');h.setStatusTurma(404);await h.refresh();finish();await flush();
    assert.equal(h.paths.filter(p=>p==='/(tabs)/home').length,1);assert.equal(h.storage.get('cache-outra-turma'),'preservado');
    assert.equal(nodes(h.render()).some(n=>n.type==='Controls'),false);const count=h.requests.length;await h.refresh();h.advance(60000);await flush();assert.equal(h.requests.length,count);h.unmount();
});

test('404 do GPS com turma indisponível encerra navegação e novas publicações',async()=>{
    const h=harness({gpsApiStatus:200,dados:fixture('FIXA','IDA')});h.render();await flush();h.render();
    h.setGpsError(404);h.setStatusTurma(404);
    h.advance(6000);h.tick({latitude:-8.1,longitude:-35.1},{speed:6});await flush();
    assert.equal(h.paths.filter(p=>p==='/(tabs)/home').length,1);
    const count=h.gps().enviosGps.length;h.advance(6000);await h.refresh();await flush();assert.equal(h.gps().enviosGps.length,count);h.unmount();
});
