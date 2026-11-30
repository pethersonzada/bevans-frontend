const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, fixture } = require('./helpers/roteiro.cjs');
const { harness, nodes, flush } = require('./helpers/mapa.cjs');

const geo = load('src/services/geometriaNavegacao.ts');
const motor = load('src/services/motorNavegacao.ts', { './geometriaNavegacao': geo });
const roteiro = load('src/services/roteiroNavegacao.ts');
const ponto = (leste, norte) => ({ longitude: -35.6 + leste / 110100, latitude: -8.6 + norte / 111120 });
const coords = (x, y) => [ponto(x, y).longitude, ponto(x, y).latitude];
const reta = geo.medirRota([coords(0, 0), coords(200, 0)]);
const janela = (medidas = reta, inicio = 0, fim = medidas.coordenadas.length - 1) => ({ medidas, inicio, fim });
const gps = (x, y, timestamp, { speed = 10, accuracy = 4, heading = 90 } = {}) =>
    ({ timestamp, coords: { ...ponto(x, y), speed, accuracy, heading } });
function replay(rota = janela()) {
    const m = motor.criarMotorNavegacao();
    let agora = 100000;
    return (x, y, opcoes, intervalo = 700) => {
        agora += intervalo;
        return m.processar(gps(x, y, agora, opcoes), agora, rota);
    };
}

test('paralela a 18 m aparece na coordenada validada desde a primeira evidência e confirma desvio em 700 ms', () => {
    const amostra = replay();
    assert.equal(amostra(15, 0).estado, 'alinhado');
    const primeira = amostra(22, 18);
    assert.equal(primeira.estado, 'fora');
    assert.equal(primeira.projecao, null);
    assert.equal(primeira.desvio, null);
    assert.equal(primeira.amostra.ponto.latitude, ponto(22, 18).latitude);
    const segunda = amostra(29, 18);
    assert.equal(segunda.desvio, 'fora');
    assert.equal(segunda.amostra.instante - segunda.evidenciasDesde, 700);
});

test('retorno na mesma polilinha usa rumo físico, sem projetar o veículo para frente', () => {
    const amostra = replay();
    amostra(15, 0);
    assert.equal(amostra(24, 0).movimento.rumo, 90);
    const voltou = amostra(16, 0, { heading: 270 });
    assert.equal(voltou.estado, 'contramao');
    assert.equal(voltou.projecao, null);
    assert.equal(voltou.movimento.rumo, 270);
    assert.equal(amostra(8, 0, { heading: 270 }).desvio, 'contramao');
});

test('rumo de deslocamento corrige rumo nativo invertido e deriva velocidade quando ausente', () => {
    const amostra = replay();
    amostra(80, 0, { speed: null, heading: null });
    const volta = amostra(70, 0, { speed: 9, heading: 90 });
    assert.equal(volta.movimento.rumo, 270);
    const seguindo = amostra(62, 0, { speed: null, heading: null });
    assert.ok(seguindo.movimento.velocidade > 8);
    assert.equal(seguindo.desvio, 'contramao');
});

test('mesma direção em corredor ambíguo e cruzamento sem rumo não saltam para progresso futuro', () => {
    const loop = geo.medirRota([coords(0, 0), coords(40, 0), coords(40, 50), coords(0, 50), coords(0, 4), coords(40, 4)]);
    const amostra = replay(janela(loop));
    assert.equal(amostra(15, 2).estado, 'incerto');
    assert.equal(amostra(21, 2).projecao, null);
    const cruzamento = geo.medirRota([coords(-40, 0), coords(40, 0), coords(0, -40), coords(0, 40)]);
    const parado = replay(janela(cruzamento))(0, 0, { heading: null, speed: 0 });
    assert.equal(parado.projecao, null);
    assert.equal(parado.desvio, null);
});

test('cotovelo, rotatória e saída coerente mantêm a perna sem anunciar contramão', () => {
    const curva = geo.medirRota([coords(0, 0), coords(30, 0), coords(40, 10), coords(40, 24),
        coords(30, 34), coords(16, 34), coords(6, 24), coords(6, 12), coords(-12, 12)]);
    const amostra = replay(janela(curva));
    for (const [x, y, heading] of [[18, 0, 90], [27, 0, 90], [36, 6, 45], [40, 16, 0],
        [37, 27, 315], [27, 34, 270], [16, 34, 270], [8, 26, 225], [6, 15, 180], [2, 12, 270]]) {
        const leitura = amostra(x, y, { heading });
        assert.equal(leitura.desvio, null);
        assert.notEqual(leitura.estado, 'contramao');
    }
});

test('perda, duplicação, ordem, imprecisão e multipercurso não geram recálculos', () => {
    const m = motor.criarMotorNavegacao(), rota = janela();
    assert.equal(m.processar(gps(12, 0, 100000), 100000, rota).estado, 'alinhado');
    assert.equal(m.processar(gps(13, 0, 100000), 100200, rota), 'duplicada');
    assert.equal(m.processar(gps(13, 0, 99000), 100200, rota), 'fora-de-ordem');
    assert.equal(m.processar(gps(1000, 20, 100700), 100700, rota), 'salto');
    assert.equal(m.processar(gps(18, 0, 101400), 101400, rota).desvio, null);
    assert.equal(m.processar(gps(18, 40, 102100, { accuracy: 45 }), 102100, rota).estado, 'degradado');
    assert.equal(m.processar(gps(19, 60, 102800, { accuracy: 80 }), 102800, rota), 'precisao-baixa');
    assert.equal(m.processar(gps(30, 0, 103000), 110000, rota), 'antiga');
    assert.equal(m.processar(gps(31, 0, 110700), 110000, rota).estado, 'alinhado');
    m.perderSinal();
    const retorno = m.processar(gps(42, 0, 111000, { speed: 0 }), 111000, rota);
    assert.equal(retorno.movimento.rumo, null);
    assert.equal(retorno.intervaloMs, 0);
});

test('o navegador não usa a linha posterior à parada operacional para justificar progresso', () => {
    const medidas = geo.medirRota([coords(0, 0), coords(40, 0), coords(150, 0)]);
    const amostra = replay(janela(medidas, 0, 1));
    assert.equal(amostra(34, 0).projecao.indice, 0);
    assert.equal(amostra(56, 0).estado, 'fora');
    assert.equal(amostra(64, 0).desvio, 'fora');
});

test('assinatura inicia antes do primeiro fix, volta do background e mostra a leitura até 320 ms', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA');
    Object.assign(dados[1], ponto(100, 0));
    Object.assign(dados[2], ponto(170, 0));
    const h = harness({ dados, primeiraAmostra: false });
    h.render(); await flush(); h.render();
    assert.equal(h.gps().inscricoesGps, 1);
    assert.equal(h.direcoes.length, 0);
    h.tick(ponto(0, 0), { advance: 700 }); await flush(); h.render();
    h.tick(ponto(7, 0), { advance: 700, speed: 10, heading: 90 }); h.frame(320);
    const quadro = () => nodes(h.render()).find(n => n.props.id === 'navegacaoVisualSource')
        .props.shape.features.find(f => f.geometry.type === 'Point');
    assert.equal(quadro().properties.heading, 90);
    h.tick(ponto(14, 0), { advance: 700, speed: 10, heading: 90 }); h.frame(320);
    assert.ok(Math.abs(quadro().geometry.coordinates[0] - ponto(14, 0).longitude) < 1e-7);
    h.appState('background'); assert.equal(h.gps().remocoesGps, 1);
    const antes = quadro().geometry.coordinates[0];
    h.tick(ponto(30, 0), { advance: 700 }); assert.equal(quadro().geometry.coordinates[0], antes);
    h.appState('active'); await flush(); assert.equal(h.gps().inscricoesGps, 2);
    h.tick(ponto(42, 0), { advance: 700, speed: 9, heading: 90 });
    assert.ok(quadro().geometry.coordinates[0] > antes);
    h.unmount();
    assert.equal(h.gps().remocoesGps, 2);
});

test('Directions limita o snap da origem, transmite rumo e usa duração das pernas para ETA', async () => {
    const urls = [], ac = new AbortController();
    const service = load('src/services/direcoesNavegacao.ts', {
        './geometriaNavegacao': geo, './roteiroNavegacao': roteiro,
    }, { fetch: async (url, options) => {
        urls.push(url);
        assert.equal(options.signal, ac.signal);
        if (urls.length === 1) return Response.json({ code: 'NoSegment' }, { status: 422 });
        return Response.json({ code: 'Ok', routes: [
            { geometry: { type: 'LineString', coordinates: [coords(0, 0), coords(100, 0), coords(200, 0)] },
                legs: [{ duration: 120 }, { duration: 90 }] },
        ], waypoints: [0, 100, 200].map(x => ({ location: coords(x, 0) })) });
    } });
    const resposta = await service.buscarDirecoes([ponto(0, 0), ponto(100, 0), ponto(200, 0)],
        'sintetico', ac.signal, { rumo: 270, precisao: 5 });
    assert.match(urls[0], /bearings=270,45;;/);
    assert.match(urls[0], /radiuses=9;;/);
    assert.doesNotMatch(urls[1], /bearings=/);
    const medidas = geo.medirRota(resposta.coordenadas);
    assert.equal(service.estimarSegundosRestantes(resposta.duracoes, resposta.indicesWaypoints.slice(1),
        medidas.acumuladas, medidas.acumuladas[1] / 2), 150);
});

test('afastamento lateral menor exige persistência e tremor parado não produz rumo falso', () => {
    const desvio = replay();
    desvio(7, 0, { accuracy: 3 });
    for (const x of [14, 21, 28]) assert.equal(desvio(x, 9, { accuracy: 3 }).desvio, null);
    assert.equal(desvio(35, 9, { accuracy: 3 }).desvio, 'fora');
    const parado = replay();
    for (const x of [90, 92, 87, 92, 90]) {
        const fix = parado(x, 0, { speed: 0, heading: 270 });
        assert.equal(fix.movimento.rumo, null);
        assert.equal(fix.desvio, null);
    }
});

test('excursão publica somente fixes atuais no ID confirmado e retoma após perda da rede', async () => {
    let observer, rede, appState, cleanup, now = 100000, removidas = 0;
    const env = { Date: class extends Date { static now() { return now; } } };
    const telemetria = load('src/services/telemetria.ts', { './viagens': {} }, env);
    const envios = [];
    const { useCompartilhamentoGps } = load('src/hooks/useCompartilhamentoGps.ts', {
        '@react-native-community/netinfo': { __esModule: true, default: { addEventListener(fn) { rede = fn; return () => {}; } } },
        'expo-location': { Accuracy: { High: 4 }, getForegroundPermissionsAsync: async () => ({ granted: true }),
            hasServicesEnabledAsync: async () => true, watchPositionAsync: async (_, fn) => {
                observer = fn;
                return { remove() { removidas++; } };
            } },
        'react': { useEffect: fn => { cleanup = fn(); }, useRef: current => ({ current }) },
        'react-native': { AppState: { currentState: 'active', addEventListener(_, fn) { appState = fn; return { remove() {} }; } } },
        '../config/api': { errorMessage: e => e.message },
        '../contexts/AuthContext': { useAuth: () => ({ user: { id: 'motorista' } }) },
        '../services/motorNavegacao': motor, '../services/telemetria': telemetria,
        '../services/rastreamento': { publicarGps: async (tipo, id, amostra) => { envios.push({ tipo, id, amostra }); } },
    }, env);
    useCompartilhamentoGps('EXCURSAO', '12', true, mensagem => assert.equal(mensagem, ''));
    rede({ isConnected: true });
    await flush();
    observer(gps(0, 0, now - 10000));
    observer(gps(0, 0, now, { accuracy: 45 }));
    await flush();
    assert.equal(envios.length, 0);
    now += 700;
    observer(gps(7, 0, now));
    await flush();
    assert.equal(envios.length, 1);
    assert.equal(envios[0].tipo, 'EXCURSAO');
    assert.equal(envios[0].id, '12');
    assert.equal(envios[0].amostra.velocidade, 10);
    rede({ isConnected: false });
    now += 7000;
    observer(gps(20, 0, now));
    assert.equal(removidas, 1);
    assert.equal(envios.length, 1);
    rede({ isConnected: true });
    await flush();
    observer(gps(25, 0, now));
    await flush();
    assert.equal(envios.length, 2);
    appState('background');
    assert.equal(removidas, 2);
    cleanup();
});

test('troca oficial de execução suspende a navegação antiga mesmo com GPS válido', async () => {
    const h = harness();
    h.render(); await flush();
    assert.ok(nodes(h.render()).some(n => n.type === 'Map'));
    h.setViagemId(99);
    await h.refresh();
    h.tick(ponto(10, 20), { advance: 700, speed: 8, heading: 90 });
    const tela = nodes(h.render());
    assert.ok(tela.some(n => n.type === 'Map'));
    assert.ok(!tela.some(n => n.type === 'Controls' || n.props.id === 'destino'));
    assert.ok(tela.filter(n => n.type === 'Text').some(n => [n.props.children].flat().join('').includes('execução da viagem mudou')));
    assert.equal(h.direcoes.length, 1);
    h.unmount();
});

const permissaoPrecisa = { granted: true, canAskAgain: true, android: { accuracy: 'fine' } };
const permissaoInicial = { granted: false, canAskAgain: true, android: { accuracy: 'none' } };
const telaGps = h => nodes(h.render());
const marcadorGps = h => telaGps(h).find(n => n.props.id === 'navegacaoVisualSource')?.props.shape.features
    .find(f => f.geometry.type === 'Point');
const mensagemGps = h => telaGps(h).filter(n => n.type === 'Text').map(n => [n.props.children].flat(Infinity).join('')).join(' ');

for (const voltaAntes of [true, false]) test(`primeira permissão Android inicia um watcher com retorno active ${voltaAntes ? 'antes' : 'depois'} da resposta`, async () => {
    let liberar, permissao = permissaoInicial;
    const h = harness({ primeiraAmostra: false, gpsNativo: {
        permission: () => permissao,
        request: () => new Promise(resolve => { liberar = resolve; }),
        current: agora => gps(8, 0, agora),
    } });
    h.render(); await flush();
    assert.equal(h.gps().pedidosGps, 1);
    h.appState('background');
    if (voltaAntes) h.appState('active');
    permissao = permissaoPrecisa;
    liberar(permissao); await flush();
    if (!voltaAntes) {
        assert.equal(h.gps().inscricoesGps, 0);
        h.appState('active'); await flush();
    }
    assert.equal(h.gps().pedidosGps, 1);
    assert.equal(h.gps().inscricoesGps, 1);
    assert.equal(h.gps().watchers[0].options.mayShowUserSettingsDialog, false);
    assert.equal(marcadorGps(h), undefined);
    h.advance(1000); await flush();
    assert.equal(h.gps().leiturasAtuais, 1);
    assert.equal(marcadorGps(h).geometry.coordinates[0], ponto(8, 0).longitude);
    h.unmount();
});

test('cache recente e GPS fraco mostram um ponto sem rota, envio ou confirmação operacional', async () => {
    const dados = fixture('FIXA', 'IDA');
    Object.assign(dados[1], ponto(0, 0));
    const h = harness({ dados, primeiraAmostra: false, gpsApiStatus: 200, gpsNativo: {
        cache: agora => gps(0, 0, agora - 6000),
    } });
    h.render(); await flush();
    assert.equal(marcadorGps(h).properties.incerta, true);
    assert.match(mensagemGps(h), /última posição/);
    h.tick(ponto(0, 0), { advance: 700, accuracy: null });
    h.tick(ponto(0, 0), { advance: 700, accuracy: 200 });
    assert.match(mensagemGps(h), /baixa precisão/);
    assert.equal(h.direcoes.length, 0);
    assert.equal(h.gps().enviosGps.length, 0);
    assert.ok(h.botaoConclusao().props.disabled);
    assert.ok(h.gps().diagnosticosGps.some(d => d[2] === 'somente-cache' && d[3] === 'cache'));
    assert.ok(h.gps().diagnosticosGps.some(d => d[2] === 'precisao-invalida'));
    assert.ok(h.gps().diagnosticosGps.some(d => d[2] === 'precisao-baixa'));
    h.tick(ponto(0, 0), { advance: 700, accuracy: 5 }); await flush();
    assert.equal(marcadorGps(h).properties.incerta, false);
    assert.equal(h.direcoes.length, 1);
    assert.equal(h.gps().enviosGps.length, 1);
    h.unmount();
});

test('permissão aproximada impede uso operacional mesmo se o provedor reportar poucos metros', async () => {
    let permissao = { ...permissaoPrecisa, android: { accuracy: 'coarse' } };
    const h = harness({ primeiraAmostra: false, gpsApiStatus: 200, gpsNativo: { permission: () => permissao } });
    h.render(); await flush();
    assert.match(mensagemGps(h), /Localização aproximada/);
    assert.equal(h.gps().watchers[0].options.accuracy, 4);
    h.tick(ponto(10, 0), { advance: 700, accuracy: 5, speed: 10, heading: 90 }); await flush();
    assert.equal(marcadorGps(h).properties.tipo, 'van-sem-rumo');
    assert.equal(h.direcoes.length, 0);
    assert.equal(h.gps().enviosGps.length, 0);
    h.appState('background');
    permissao = permissaoPrecisa;
    h.appState('active'); await flush();
    h.tick(ponto(16, 0), { advance: 700, accuracy: 5, speed: 10, heading: 90 }); await flush();
    assert.equal(marcadorGps(h).properties.heading, 90);
    assert.equal(h.direcoes.length, 1);
    assert.equal(h.gps().enviosGps.length, 1);
    assert.equal(h.gps().pedidosGps, 0);
    h.unmount();
});

test('silêncio após sinal válido expira orientações e o sistema troca a assinatura sem reabrir permissão', async () => {
    const h = harness({ primeiraAmostra: true, gpsNativo: { current: agora => gps(33, 0, agora) } });
    h.render(); await flush();
    h.advance(1000); await flush();
    assert.equal(h.gps().leiturasAtuais, 0);
    h.advance(4000); await flush();
    assert.match(mensagemGps(h), /última posição/);
    h.advance(1500); await flush();
    assert.equal(h.gps().inscricoesGps, 2);
    assert.equal(h.gps().remocoesGps, 1);
    assert.equal(h.gps().leiturasAtuais, 1);
    assert.equal(marcadorGps(h).geometry.coordinates[0], ponto(33, 0).longitude);
    h.gps().watchers[0].fn(gps(50, 0, 106501));
    assert.equal(marcadorGps(h).geometry.coordinates[0], ponto(33, 0).longitude);
    assert.equal(h.gps().pedidosGps, 0);
    h.unmount();
});

test('abertura nativa pendente não bloqueia leitura atual e é removida se resolver após sair', async () => {
    let resolver;
    const h = harness({ primeiraAmostra: false, gpsNativo: {
        watch: () => new Promise(resolve => { resolver = resolve; }),
        current: agora => gps(4, 0, agora),
    } });
    h.render(); await flush();
    h.advance(1000); await flush();
    assert.equal(h.gps().inscricoesGps, 1);
    assert.ok(marcadorGps(h));
    h.unmount();
    resolver(); await flush();
    assert.equal(h.gps().remocoesGps, 1);
});

test('erro de abertura dispara leitura alternativa e recupera o watcher sem concorrência', async () => {
    const h = harness({ primeiraAmostra: false, gpsNativo: {
        watch: async tentativas => { if (tentativas === 1) throw new Error('provedor ocupado'); },
        current: agora => gps(12, 0, agora),
    } });
    h.render(); await flush();
    h.advance(1000); await flush();
    assert.ok(marcadorGps(h));
    h.advance(2000); await flush();
    assert.equal(h.gps().inscricoesGps, 2);
    assert.equal(h.gps().pedidosGps, 0);
    h.unmount();
});

test('localização desligada na abertura recupera após habilitar o serviço', async () => {
    let onlineGps = false;
    const h = harness({ primeiraAmostra: false, gpsNativo: { services: () => onlineGps, current: agora => gps(20, 0, agora) } });
    h.render(); await flush();
    assert.match(mensagemGps(h), /localização do aparelho está desligada/);
    assert.equal(h.gps().inscricoesGps, 0);
    onlineGps = true;
    h.advance(6500); await flush();
    h.advance(1000); await flush();
    assert.equal(h.gps().inscricoesGps, 1);
    assert.ok(marcadorGps(h));
    h.unmount();
});

test('marcador aparece durante carregamento do roteiro e continua se o endpoint GPS responder 404', async () => {
    let resolverPainel;
    const h = harness({ gpsApiStatus: 404, panelHandler: painel =>
        new Promise(resolve => { resolverPainel = () => resolve(Response.json(painel)); }) });
    h.render(); await flush();
    assert.ok(marcadorGps(h));
    assert.equal(h.direcoes.length, 0);
    assert.equal(h.gps().enviosGps.length, 0);
    resolverPainel(); await flush();
    h.tick(ponto(8, 0), { advance: 700, accuracy: 5, speed: 9, heading: 90 }); await flush();
    assert.equal(h.direcoes.length, 1);
    assert.equal(h.gps().enviosGps.length, 1);
    const envio = h.gps().enviosGps[0];
    assert.deepEqual(Object.keys(envio).sort(), ['amostraId', 'latitude', 'longitude', 'observadoEm', 'precisao', 'velocidade']);
    assert.match(mensagemGps(h), /Falha ao compartilhar/);
    assert.ok(marcadorGps(h));
    h.unmount();
});

test('relógio reajustado para trás não mantém o filtro de timestamp bloqueado', () => {
    const m = motor.criarMotorNavegacao();
    assert.equal(m.processar(gps(5, 0, 100000), 100000, janela()).estado, 'alinhado');
    assert.equal(m.processar(gps(6, 0, 110000), 100500, janela()), 'futura');
    assert.equal(m.processar(gps(6, 0, 97000), 97000, janela()).estado, 'alinhado');
});

test('abertura nativa silenciosa é substituída após o prazo e o watcher tardio é removido', async () => {
    let resolver;
    const h = harness({ primeiraAmostra: false, gpsNativo: {
        watch: tentativa => tentativa === 1 ? new Promise(resolve => { resolver = resolve; }) : undefined,
    } });
    h.render(); await flush();
    h.advance(1000); await flush();
    h.advance(5500); await flush();
    assert.equal(h.gps().inscricoesGps, 1);
    h.advance(6500); await flush();
    assert.equal(h.gps().inscricoesGps, 2);
    h.tick(ponto(8, 0), { advance: 700 });
    resolver(); await flush();
    assert.equal(h.gps().remocoesGps, 1);
    assert.ok(marcadorGps(h));
    h.unmount();
    assert.equal(h.gps().remocoesGps, 2);
});

test('reconexão refaz o snapshot sem cancelar o watcher ou apagar o marcador', async () => {
    let painelOnline = false;
    const h = harness({ panelHandler: painel => painelOnline ? Response.json(painel)
        : Response.json({ erro: 'Rede indisponível' }, { status: 503 }) });
    h.render();
    h.setOnline(false);
    await flush();
    assert.equal(h.direcoes.length, 0);
    const marcador = marcadorGps(h).geometry.coordinates[0];
    painelOnline = true;
    h.setOnline(true);
    await flush();
    assert.equal(h.gps().inscricoesGps, 1);
    assert.equal(h.gps().remocoesGps, 0);
    assert.equal(marcadorGps(h).geometry.coordinates[0], marcador);
    assert.equal(h.direcoes.length, 1);
    h.unmount();
});
