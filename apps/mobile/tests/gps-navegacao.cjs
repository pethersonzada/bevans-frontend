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

test('paralela a 18 m aparece na coordenada validada sem disparar Directions', () => {
    const amostra = replay();
    assert.equal(amostra(15, 0).estado, 'alinhado');
    const primeira = amostra(22, 18);
    assert.equal(primeira.estado, 'fora');
    assert.equal(primeira.projecao, null);
    assert.equal(primeira.desvio, null);
    assert.equal(primeira.amostra.ponto.latitude, ponto(22, 18).latitude);
    const segunda = amostra(29, 18);
    assert.equal(segunda.desvio, null);
    for (const x of [36,43,50]) assert.equal(amostra(x,18).desvio,null);
});

test('retorno na mesma polilinha usa rumo físico, sem projetar o veículo para frente', () => {
    const amostra = replay();
    amostra(15, 0);
    assert.equal(amostra(24, 0).movimento.rumo, 90);
    const voltou = amostra(16, 0, { heading: 270 });
    assert.equal(voltou.estado, 'contramao');
    assert.equal(voltou.projecao, null);
    assert.equal(voltou.movimento.rumo, 270);
    assert.equal(amostra(8, 0, { heading: 270 }).desvio, null);
    assert.equal(amostra(1, 0, { heading: 270 }).desvio, 'contramao');
});

test('rumo de deslocamento corrige rumo nativo invertido e deriva velocidade quando ausente', () => {
    const amostra = replay();
    amostra(80, 0, { speed: null, heading: null });
    const volta = amostra(70, 0, { speed: 9, heading: 90 });
    assert.equal(volta.movimento.rumo, 270);
    const seguindo = amostra(62, 0, { speed: null, heading: null });
    assert.ok(seguindo.movimento.velocidade > 8);
    assert.equal(seguindo.desvio, null);
    assert.equal(amostra(54, 0, {speed:null,heading:null}).desvio, 'contramao');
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
    assert.equal(amostra(64, 0).desvio, null);
    assert.equal(amostra(72, 0).desvio, null);
    assert.equal(amostra(80, 0).desvio, null);
    assert.equal(amostra(88, 0).desvio, null);
    assert.equal(amostra(96, 0).desvio, 'fora');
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
    let [longitude, latitude] = quadro().geometry.coordinates;
    assert.ok(geo.distanciaMetros({ longitude, latitude }, ponto(14, 0)) <= 3.5);
    for (let restante = 380; restante > 0;) {
        const intervalo = Math.min(33, restante);
        h.frame(intervalo);
        const [seguinte, norte] = quadro().geometry.coordinates;
        assert.ok(seguinte >= longitude, 'O marcador não recua em uma reta rumo a leste.');
        [longitude, latitude] = [seguinte, norte];
        restante -= intervalo;
    }
    assert.ok(geo.distanciaMetros({ longitude, latitude }, ponto(21, 0)) <= 1.5);
    h.appState('background'); assert.equal(h.gps().remocoesGps, 1);
    const antes = quadro().geometry.coordinates[0];
    h.tick(ponto(30, 0), { advance: 700 }); assert.equal(quadro().geometry.coordinates[0], antes);
    h.appState('active'); await flush(); assert.equal(h.gps().inscricoesGps, 2);
    h.tick(ponto(42, 0), { advance: 700, speed: 9, heading: 90 });
    assert.ok(quadro().geometry.coordinates[0] > antes);
    h.unmount();
    assert.equal(h.gps().remocoesGps, 2);
});

test('Gateway envia somente índices oficiais e interpreta duração das pernas', async()=>{
    const service=mockDirections();const pedido=service.pedidoGateway(42,3,[1,2],'RAIO');
    const r=await service.buscarDirecoes(pedido,async(url,opts)=>{
        assert.equal(url,'/viagens/42/directions');
        const {requestId,...corpo}=JSON.parse(opts.body);
        assert.match(requestId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        assert.deepEqual(corpo,{revisao:3,inicio:1,fim:2,tentativa:'RAIO'});
        return envelope(3,viaSimples([coords(0,0),coords(100,0),coords(200,0)]));
    },new AbortController().signal);
    assert.equal(r.duracoes.length,2);
});

test('afastamento lateral menor exige persistência e tremor parado não produz rumo falso', () => {
    const desvio = replay();
    desvio(7, 0, { accuracy: 3 });
    for (const x of [14, 21, 28]) assert.equal(desvio(x, 9, { accuracy: 3 }).desvio, null);
    assert.equal(desvio(35, 9, { accuracy: 3 }).desvio, null);
    const parado = replay();
    for (const x of [90, 92, 87, 92, 90]) {
        const fix = parado(x, 0, { speed: 0, heading: 270 });
        assert.equal(fix.movimento.rumo, null);
        assert.equal(fix.desvio, null);
    }
});

test('excursão publica somente fixes atuais no ID confirmado e retoma após perda da rede', async () => {
    let observer, rede, appState, cleanup, now = 100000, removidas = 0, precisaoPermissao = 'fine';
    let proximoTimer = 0;
    const intervalos = new Map(), esperas = new Map();
    const env = {
        Date: class extends Date { static now() { return now; } },
        setInterval(fn, ms) { const id = ++proximoTimer; intervalos.set(id, { fn, ms }); return id; },
        clearInterval(id) { intervalos.delete(id); },
        setTimeout(fn, ms) { const id = ++proximoTimer; esperas.set(id, { fn, ms }); return id; },
        clearTimeout(id) { esperas.delete(id); },
    };
    const telemetria = load('src/services/telemetria.ts', { './viagens': {} }, env);
    const envios = [], avisos = [];
    const authController=new AbortController(),authSession={signal:authController.signal};
    const { useCompartilhamentoGps } = load('src/hooks/useCompartilhamentoGps.ts', {
        '@react-native-community/netinfo': { __esModule: true, default: { addEventListener(fn) { rede = fn; return () => {}; } } },
        'expo-location': { Accuracy: { High: 4 }, getForegroundPermissionsAsync: async () => ({ granted: true, android:{accuracy:precisaoPermissao} }),
            hasServicesEnabledAsync: async () => true, watchPositionAsync: async (_, fn) => {
                observer = fn;
                return { remove() { removidas++; } };
            } },
        'react': { useEffect: fn => { cleanup = fn(); }, useRef: current => ({ current }) },
        'react-native': { AppState: { currentState: 'active', addEventListener(_, fn) { appState = fn; return { remove() {} }; } } },
        '../config/api': { errorMessage: e => e.message,getApiSession:()=>authSession,isApiSessionActive:s=>s===authSession&&!authSession.signal.aborted },
        '../contexts/AuthContext': { useAuth: () => ({ user: { id: 'motorista' } }) },
        '../services/motorNavegacao': motor, '../services/telemetria': telemetria,
        '../services/navigationLocation': { iniciarPublicacaoNativa: async () => false, publicacaoNativaVigente: () => false },
        '../services/rastreamento': { publicarGps: async (tipo, id, amostra) => { envios.push({ tipo, id, amostra }); } },
    }, env);
    useCompartilhamentoGps('EXCURSAO', '12', true, mensagem => avisos.push(mensagem));
    rede({ isConnected: true });
    await flush();
    assert.equal(intervalos.size, 1);
    assert.equal([...intervalos.values()][0].ms, 5000);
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
    assert.equal(intervalos.size, 0);
    assert.equal(esperas.size, 0);
    now += 7000;
    observer(gps(20, 0, now));
    assert.equal(removidas, 1);
    assert.equal(envios.length, 1);
    rede({ isConnected: true });
    await flush();
    observer(gps(25, 0, now));
    await flush();
    assert.equal(envios.length, 2);
    assert.equal(intervalos.size, 1);
    const assinaturaAntiga = observer;
    now += 20000;
    [...intervalos.values()][0].fn();
    assert.equal(removidas, 2);
    assert.equal(intervalos.size, 0);
    assert.equal(esperas.size, 1);
    assert.match(avisos.at(-1), /Sem amostra GPS recente/);
    assinaturaAntiga(gps(28, 0, now));
    assert.equal(envios.length, 2);
    const [idRetry, retry] = [...esperas.entries()][0];
    assert.equal(retry.ms, 2000);
    esperas.delete(idRetry);
    now += retry.ms;
    retry.fn();
    await flush();
    assert.notEqual(observer, assinaturaAntiga);
    assert.equal(intervalos.size, 1);
    observer(gps(31, 0, now));
    await flush();
    assert.equal(envios.length, 3);
    appState('background');
    assert.equal(removidas, 3);
    assert.equal(intervalos.size, 0);
    assert.equal(esperas.size, 0);
    precisaoPermissao = 'coarse';
    const anterior = observer;
    appState('active'); await flush();
    assert.equal(observer, anterior);
    assert.match(avisos.at(-1), /localização precisa/);
    observer(gps(29, 0, now + 9000)); await flush();
    assert.equal(envios.length, 3);
    assert.equal(intervalos.size, 0);
    assert.equal(esperas.size, 1);
    cleanup();
    assert.equal(esperas.size, 0);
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
    const antesDaRetomada = [...marcadorGps(h).geometry.coordinates];
    h.advance(1500); await flush();
    assert.equal(h.gps().inscricoesGps, 2);
    assert.equal(h.gps().remocoesGps, 1);
    assert.equal(h.gps().leiturasAtuais, 1);
    const posicao = () => marcadorGps(h).geometry.coordinates;
    const dist = ([a, b], [x, y]) => geo.distanciaMetros({ longitude: a, latitude: b }, { longitude: x, latitude: y });
    let anterior = antesDaRetomada;
    for (let tempo = 0; tempo <= 1500;) {
        const atual = posicao();
        assert.ok(dist(anterior, atual) <= 3, 'A retomada não pode saltar mais de 3 m por quadro.');
        if (tempo === 1500) break;
        anterior = atual;
        const intervalo = Math.min(33, 1500 - tempo);
        h.frame(intervalo);
        tempo += intervalo;
    }
    assert.ok(dist(posicao(), coords(33, 0)) <= 1, 'A retomada deve chegar a até 1 m do fix em 1,5 s.');
    const antesDoCallbackAntigo = [...posicao()];
    h.gps().watchers[0].fn(gps(50, 0, 106501));
    assert.deepEqual([...posicao()], antesDoCallbackAntigo);
    for (let restante = 1500; restante > 0;) {
        const intervalo = Math.min(33, restante);
        h.frame(intervalo);
        assert.ok(posicao()[0] <= ponto(36, 0).longitude, 'A assinatura antiga não pode conduzir a van aos 50 m.');
        restante -= intervalo;
    }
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

test('espera de 429 atravessa reconexão e contador registra somente reservas confirmadas', async () => {
    const h = harness({ mapboxHandler: (pontos, chamada) => chamada === 1
        ? new Response(null, {status:429,headers:{'Retry-After':'45'}}) : Response.json(viaSimples(pontos)) });
    h.render(); await flush();
    assert.equal(h.direcoes.length, 1);
    h.setOnline(false);
    h.setOnline(true);
    h.tick(ponto(0, 0), {advance:2000}); await flush();
    assert.equal(h.direcoes.length, 1);
    h.tick(ponto(0, 0), {advance:45000}); await flush();
    assert.equal(h.direcoes.length, 2);
    const tentativas = h.gps().diagnosticosGps.filter(evento=>evento[0] === 'directions-tentativa');
    assert.deepEqual(tentativas.map(e=>e[2]), ['Limite','Ok']);
    assert.deepEqual(tentativas.map(e=>e[4].consultasDirecoes), [0,2]);
    assert.equal(tentativas[1][4].motivoDirecoes, 'reconexao');
    h.unmount();
});

test('GPS parado fora do trajeto conserva posição incerta sem ciclos de recálculo', () => {
    const amostra = replay();
    for (let i = 0; i < 8; i++) {
        const resultado = amostra(10, 23 + i % 2, {speed:0, heading:null});
        assert.equal(resultado.estado,'fora');
        assert.equal(resultado.orientacao,null);
        assert.equal(resultado.desvio,null);
    }
    for (const x of [15, 18, 21]) {
        const resultado = amostra(x, 24, {speed:3, heading:90}, 1000);
        assert.equal(resultado.desvio,null);
    }
});

test('jitter em repouso não move o marcador antes da geometria', async () => {
    const h = harness({primeiraAmostra:false, mapboxStatus:503});
    h.render(); await flush();
    h.tick(ponto(0, 0), {advance:700, speed:0, accuracy:15}); await flush();
    h.tick(ponto(2, 1), {advance:700, speed:0, accuracy:15});
    assert.deepEqual(Array.from(marcadorGps(h).geometry.coordinates), coords(0,0));
    assert.equal(h.direcoes.length,1);
    h.unmount();
});

test('trajeto urbano contínuo nas duas velocidades mantém orientação estimada com GPS de 22–49 m', () => {
    const medidas = geo.medirRota(Array.from({ length: 101 }, (_, i) => coords(i * 20, 0)));
    const ruído = [8, 13, -10, 16, -14, 18, 11, -9, 15, 10];
    const precisões = [22, 29, 28, 36, 40, 49, 24, 27, 43, 31];
    const intervalos = [630, 740, 670, 1100, 690, 920, 620];
    for (const velocidade of [14 / 3.6, 30 / 3.6]) {
        const m = motor.criarMotorNavegacao();
        const rota = janela(medidas);
        let instante = 100000, x = 25, ultimo = 0;
        for (let i = 0; i < 210; i++) {
            const ms = intervalos[i % intervalos.length];
            instante += ms;
            x += velocidade * ms / 1000;
            const leitura = m.processar(gps(x + Math.sin(i) * 2, ruído[i % ruído.length], instante,
                { speed: velocidade, accuracy: precisões[i % precisões.length], heading: i % 9 === 0 ? null : 90 }),
            instante + (i % 15) * 12, rota);
            assert.equal(leitura.projecao, null, `GPS moderado não desloca o marcador (fix ${i})`);
            assert.equal(leitura.desvio, null, `Sem recálculo por jitter (fix ${i})`);
            if (i < 3) continue;
            assert.ok(leitura.orientacao?.aproximada, `orientação ausente no fix ${i}`);
            assert.ok(leitura.orientacao.metros >= ultimo);
            assert.ok(Math.abs(leitura.orientacao.metros - x) < 25);
            ultimo = leitura.orientacao.metros;
        }
    }
});

test('orientação estimada expira após ruído prolongado e é retomada com fixes coerentes', () => {
    const amostra = replay();
    amostra(25, 0);
    assert.ok(amostra(33, 0).orientacao);
    const imprecisa = amostra(41, 8, { accuracy: 60 }, 1000);
    assert.equal(imprecisa.orientacao?.aproximada, true);
    assert.equal(imprecisa.projecao, null);
    const semOrientacao = amostra(68, 10, { accuracy: 61 }, 2600);
    assert.equal(semOrientacao.orientacao, null);
    assert.equal(semOrientacao.motivoOrientacao, 'precisao');
    amostra(79, 13, { accuracy: 29 }, 1200);
    const recuperada = amostra(86, 9, { accuracy: 24 });
    assert.equal(recuperada.orientacao?.aproximada, true);
    assert.equal(recuperada.projecao, null);
});

test('o rumo opcional do Directions só é enviado após direção estável e precisão suficiente', () => {
    const amostra = replay();
    assert.equal(amostra(10, 0).rumoDirecoes, null);
    assert.equal(amostra(17, 0).rumoDirecoes, 90);
    assert.equal(amostra(24, 10, { accuracy: 38 }).rumoDirecoes, null);
    const volta = amostra(17, 10, { accuracy: 28, heading: 270, speed: 30 / 3.6 });
    assert.equal(volta.movimento.rumo, 270);
    assert.equal(volta.orientacao, null);
    assert.equal(volta.projecao, null);
});

test('retorno a 14 km/h sem rumo do sensor suspende instruções antes de consolidar recuo', () => {
    const amostra = replay();
    for (let x = 30; x <= 70; x += 4) amostra(x, 2, { speed: 14 / 3.6, accuracy: 24, heading: 90 }, 1000);
    const passos = [];
    for (let x = 66; x >= 42; x -= 4) passos.push(amostra(x, 2, { speed: 14 / 3.6, accuracy: 24, heading: null }, 1000));
    const ultima = passos.at(-1);
    assert.equal(ultima.desvio, 'contramao');
    assert.equal(ultima.orientacao, null);
    assert.equal(ultima.projecao, null);
});

function mockDirections(fetch) {
    return load('src/services/direcoesNavegacao.ts', {
        './geometriaNavegacao': geo, './roteiroNavegacao': roteiro,
    }, { fetch });
}

function viaSimples(coordenadas) {
    return { code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: coordenadas },
        legs: coordenadas.slice(1).map(() => ({ duration: 90 })) }],
    waypoints: coordenadas.map(location => ({ location })) };
}

const envelope=(revisao,dados)=>Response.json({estado:'VIARIA',codigo:'Ok',revisao,dados,consultasDirections:1,retryAfterSegundos:15});
test('fallback é explícito, sem segundo envio automático',async()=>{
    const s=mockDirections();let chamadas=0;
    const req=async()=>{chamadas++;return Response.json({estado:'LOCAL',codigo:'NoSegment',revisao:0,retryAfterSegundos:15});};
    await assert.rejects(s.buscarDirecoes(s.pedidoGateway(42,0,[1],'RAIO'),req,new AbortController().signal),e=>e.codigo==='NoSegment'&&e.tentarAposMs===15000);
    assert.equal(chamadas,1);
});
test('429 e 503 respeitam Retry-After sem ler corpo ou repetir',async()=>{
    const s=mockDirections();
    for(const status of [429,503]){
        let chamadas=0;
        await assert.rejects(s.buscarDirecoes(s.pedidoGateway(42,0,[1],'RAIO'),async()=>{chamadas++;return {status,headers:new Headers({'Retry-After':'600'}),json:()=>assert.fail()};},new AbortController().signal),e=>e.tentarAposMs===600000);
        assert.equal(chamadas,1);
    }
});
test('modo local, revisão divergente e falha de rede não retornam geometria',async()=>{
    const s=mockDirections(),p=s.pedidoGateway(42,0,[1],'RAIO'),signal=new AbortController().signal;
    for(const codigo of ['Orcamento','SemGps','Desativado','EmCurso','ContadorIndisponivel','InvalidInput']){
        await assert.rejects(s.buscarDirecoes(p,async()=>Response.json({estado:'LOCAL',codigo,revisao:0}),signal),e=>e.codigo===codigo);
    }
    await assert.rejects(s.buscarDirecoes(p,async()=>envelope(1,viaSimples([coords(0,0),coords(10,0)])),signal),e=>e.codigo==='Revisao');
    await assert.rejects(s.buscarDirecoes(p,async()=>{throw Error('privado');},signal),e=>e.codigo==='Rede');
});
test('ETA ignora duração ausente de trecho já percorrido, mas sinaliza a de trecho restante', () => {
    const service = mockDirections(() => assert.fail('ETA é local'));
    assert.equal(service.estimarSegundosRestantes([null,80], [1,2], [0,100,200], 125), 60);
    assert.equal(service.estimarSegundosRestantes([null,80], [1,2], [0,100,200], 99), null);
    assert.equal(service.estimarSegundosRestantes([0,80], [0,1], [0,100], 50), 40);
    assert.equal(service.estimarSegundosRestantes([80], [2], [0,100], 50), null);
});

test('geometria por passos aponta para a visita certa quando uma coordenada aparece duas vezes', async () => {
    const [a, b, c, d] = [coords(0, 0), coords(40, 0), coords(95, 0), coords(10, 20)];
    const passo = (type, geometry) => ({ geometry: { coordinates: geometry }, maneuver: {
        type, instruction: 'Passo ' + type, location: geometry[0],
    } });
    const service = mockDirections();
    const req=async()=>envelope(0,{ code: 'Ok', routes: [{
        geometry: { type: 'LineString', coordinates: [a, b, c, b, d] },
        legs: [{ duration: 120, steps: [passo('depart', [a, b, c]), passo('turn', [c, b]), passo('arrive', [b, b])] },
            { duration: 60, steps: [passo('depart', [b, d]), passo('arrive', [d, d])] }],
    }], waypoints: [a, b, d].map(location => ({ location })) });
    const r = await service.buscarDirecoes(service.pedidoGateway(42,0,[1,2],'RAIO'),req,new AbortController().signal);
    assert.ok(r.indicesWaypoints[1] > 2);
    assert.equal(r.manobras[1].tipo, 'arrive');
    assert.ok(r.manobras[1].indiceRota > 2);
    assert.equal(r.manobras.at(-1).tipo, 'arrive');
    assert.deepEqual(Array.from(r.duracoes), [120, 60]);
});

test('tela mantém manobra, distância e ETA enquanto o marcador segue GPS fora da tolerância de encaixe', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA');
    Object.assign(dados[1], ponto(160, 0));
    Object.assign(dados[2], ponto(270, 0));
    const h = harness({ dados, primeiraAmostra: false, mapboxHandler: (coordenadas, tentativa) => {
        if (tentativa === 1) return Response.json({ code: 'NoSegment' });
        const payload = viaSimples(coordenadas);
        payload.routes[0].legs = coordenadas.slice(1).map((location, i) => ({ duration: 90, steps: [{
            geometry: { coordinates: [coordenadas[i], location] }, maneuver: { type: 'depart', location: coordenadas[i], instruction: 'Saia' },
        }, { geometry: { coordinates: [location, location] }, maneuver: { type: 'arrive', location, instruction: 'Chegue à parada' } }] }));
        return Response.json(payload);
    } });
    h.render(); await flush(); h.render();
    h.tick(ponto(0, 0), { advance: 700, accuracy: 28, speed: 4, heading: 90 }); await flush();
    h.advance(16000);h.tick(ponto(0,0),{advance:700,accuracy:28,speed:4,heading:90});await flush();
    h.tick(ponto(12, 10), { advance: 900, accuracy: 32, speed: 4, heading: 90 });
    h.frame(320);
    h.tick(ponto(18, 12), { advance: 800, accuracy: 36, speed: 4, heading: 90 });
    h.frame(160);
    const interpolada = marcadorGps(h).geometry.coordinates;
    assert.ok(interpolada[0] > ponto(12, 10).longitude && interpolada[0] < ponto(18, 12).longitude);
    h.frame(160);
    const [longitudeFinal, latitudeFinal] = marcadorGps(h).geometry.coordinates;
    const ultimoFix = ponto(18, 12);
    assert.ok(geo.distanciaMetros({ longitude: longitudeFinal, latitude: latitudeFinal }, ultimoFix) <= 3);
    assert.ok(geo.distanciaMetros({ longitude: interpolada[0], latitude: interpolada[1] }, ultimoFix) <= 36);
    const tela = telaGps(h);
    assert.equal(tela.find(n => n.type === 'Maneuver').props.manobraAtual.instrucao, 'Chegue à parada');
    const controles = tela.find(n => n.type === 'Controls').props;
    assert.ok(controles.distanciaRestante > 200);
    assert.ok(controles.etaMinutos > 0);
    assert.match(mensagemGps(h), /Orientação estimada/);
    assert.ok(h.gps().diagnosticosGps.some(d => d[0] === 'confianca' && d[2] === 'estimado' && d[4].lateralM > 7));
    assert.equal(h.direcoes.length, 2);
    assert.ok(h.gps().diagnosticosGps.some(d => d[0] === 'directions-tentativa' && d[2] === 'NoSegment'));
    assert.ok(h.gps().diagnosticosGps.some(d => d[0] === 'directions-tentativa' && d[2] === 'Ok' && d[4].etapaDirecoes === 'padrao'));
    h.unmount();
});

test('desvio grande em repouso exige persistência antes da recuperação', () => {
    const amostra = replay();
    for (let i = 0; i < 3; i++) assert.equal(amostra(15,65,{speed:0,heading:null}).desvio,null);
    assert.equal(amostra(15,65,{speed:0,heading:null}).desvio,'fora');
    const imprecisa = replay();
    for (let i = 0; i < 6; i++) assert.equal(imprecisa(15,65,{speed:0,accuracy:40,heading:null}).desvio,null);
});
test('GPS deve estar na próxima perna obrigatória', () => {
    const medidas = geo.medirRota([coords(0,0),coords(100,0),coords(200,0)]);
    assert.equal(geo.posicaoCompativelComTrecho(medidas,1,2,ponto(105,0),5),true);
    assert.equal(geo.posicaoCompativelComTrecho(medidas,1,2,ponto(10,0),5),false);
});

test('recuperação de orientação persistente em baixa velocidade não depende de novo evento de desvio', () => {
    const r = motor.criarRecuperacaoOrientacao();
    const movimento = { rumo: 90, velocidade: 1.4, emMovimento: true };
    const fix = (x, instante, precisao = 5) => ({ ponto: ponto(x, 10), instante, precisao, velocidade: 1.4, rumoSensor: 90 });
    for (let i = 0; i < 8; i++) assert.equal(r.avaliar(fix(i * 1.4, 100000 + i * 1000), movimento, true, 100000 + i * 1000), false);
    const primeiro = fix(11.2, 108000);
    assert.equal(r.avaliar(primeiro, movimento, true, 108000), true);
    r.registrarEnvio(primeiro, 108000);
    for (let i = 9; i < 28; i++) assert.equal(r.avaliar(fix(i * 1.4, 100000 + i * 1000), movimento, true, 100000 + i * 1000), false);
    assert.equal(r.avaliar(fix(39.2, 128000), movimento, true, 128000), true);
    assert.equal(r.avaliar(fix(40.6, 129000), movimento, false, 129000), false);
    assert.equal(r.ativa(), false);
});

test('recuperação não consulta com veículo parado, ruído, GPS impreciso, antigo ou descontinuidade', () => {
    const r = motor.criarRecuperacaoOrientacao();
    const movimento = { rumo: 90, velocidade: 1.4, emMovimento: true };
    const fix = (x, instante, precisao = 5, velocidade = 1.4) => ({ ponto: ponto(x, 0), instante, precisao, velocidade, rumoSensor: 90 });
    for (let i = 0; i < 15; i++) assert.equal(r.avaliar(fix(i % 2, 100000+i*1000), movimento, true, 100000+i*1000), false);
    for (let i = 0; i < 15; i++) assert.equal(r.avaliar(fix(i*2, 120000+i*1000, 40), movimento, true, 120000+i*1000), false);
    for (let i = 0; i < 15; i++) assert.equal(r.avaliar(fix(i*2, 140000+i*1000, 5, 0), movimento, true, 140000+i*1000), false);
    assert.equal(r.avaliar(fix(0, 160000), movimento, true, 160000), false);
    assert.equal(r.avaliar(fix(20, 168000), movimento, true, 168000), false);
    assert.equal(r.avaliar(fix(24, 169000), movimento, true, 175000), false);
    assert.equal(r.ativa(), false);
});

test('recuperação mantém intervalo entre consultas mesmo quando uma geometria nova é aplicada', () => {
    const r = motor.criarRecuperacaoOrientacao();
    const movimento = { rumo: 90, velocidade: 3, emMovimento: true };
    const fix = (x, instante) => ({ ponto: ponto(x, 0), instante, precisao: 5, velocidade: 3, rumoSensor: 90 });
    r.registrarEnvio(fix(0, 100000), 100000);
    r.interromper();
    for (let i=1;i<20;i++) assert.equal(r.avaliar(fix(i*3,100000+i*1000),movimento,true,100000+i*1000),false);
    assert.equal(r.avaliar(fix(60,120000),movimento,true,120000),true);
    r.reiniciar();
    assert.equal(r.ativa(),false);
});

test('recuperação com GPS moderado exige deslocamento maior que a incerteza por vinte segundos', () => {
    const r = motor.criarRecuperacaoOrientacao();
    const movimento = { rumo: 90, velocidade: 5, emMovimento: true };
    const fix = (x, instante, precisao = 45) => ({ ponto: ponto(x, 0), instante, precisao, velocidade: 5, rumoSensor: 90 });
    for (let i=0;i<20;i++) assert.equal(r.avaliar(fix(i*5,100000+i*1000),movimento,true,100000+i*1000),false);
    assert.equal(r.avaliar(fix(100,120000),movimento,true,120000),true);
    r.reiniciar();
    for (let i=0;i<40;i++) assert.equal(r.avaliar(fix(i%2*35,200000+i*1000),movimento,true,200000+i*1000),false);
    for (let i=0;i<40;i++) assert.equal(r.avaliar(fix(i*5,300000+i*1000,55),movimento,true,300000+i*1000),false);
});

test('tela privada reconsulta automaticamente após resposta de desvio ficar para trás', async () => {
    const dados = fixture('PORTA_A_PORTA','IDA');
    Object.assign(dados[0], ponto(0,0));
    Object.assign(dados[1], ponto(500,0));
    Object.assign(dados[2], ponto(750,0));
    let concluir;
    const h = harness({dados, primeiraAmostra:false, statusCampos:{modalidade:'PRIVADA'},
        mapboxHandler:(coordenadas,n)=>n===2 ? new Promise(resolve=>{concluir=()=>resolve(Response.json(viaSimples(coordenadas)));})
            : Response.json(viaSimples(coordenadas))});
    h.render(); await flush(); h.render();
    h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:0}); await flush();
    assert.equal(h.direcoes.length,1);
    for(let y=20;y<=80 && h.direcoes.length<2;y+=20){
        h.tick(ponto(0,y),{advance:2000,accuracy:5,speed:10,heading:0}); await flush();
    }
    assert.equal(h.direcoes.length,2);
    assert.equal(typeof concluir,'function');
    const origem=h.direcoes[1][0];
    const norte=(origem[1]-ponto(0,0).latitude)*111120;
    for(let i=1;i<=4;i++){
        h.tick(ponto(0,norte+i*20),{advance:2000,accuracy:5,speed:10,heading:0}); await flush();
    }
    concluir(); await flush();
    assert.ok(h.gps().diagnosticosGps.some(d=>d[0]==='directions'&&d[2]==='cancelada'));
    h.tick(ponto(0,norte+100),{advance:2000,accuracy:5,speed:10,heading:0}); await flush();
    assert.equal(h.direcoes.length,3);
    assert.deepEqual(h.direcoes[2].slice(1),h.direcoes[0].slice(1));
    assert.ok(h.gps().diagnosticosGps.some(d=>d[0]==='directions-tentativa'&&d[4]?.motivoDirecoes==='resposta-obsoleta'));
    assert.equal(h.gps().mutacoesOperacionais.length,0);
    h.unmount();
});
