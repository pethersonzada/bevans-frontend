const assert = require('node:assert/strict');
const { load, fixture, painel } = require('./roteiro.cjs');
const r = load('src/services/roteiroNavegacao.ts');
const geo = load('src/services/geometriaNavegacao.ts');
const motor = load('src/services/motorNavegacao.ts', { './geometriaNavegacao': geo });
const nodes = tree => !tree || typeof tree !== 'object' || (tree.type === 'Modal' && tree.props.visible === false) ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(setImmediate); };

function harness({ dados = fixture('FIXA', 'IDA'), sentido = 'IDA', viagemId = 42, storage = new Map(), roteiroStatus = 200, mapboxStatus = 200, incomplete = false, mapboxHandler, estados = {}, panelHandler, storageFailure = false, params = {}, statusCampos = {}, gpsBloqueado = false, primeiraAmostra = true, gpsNativo = {}, gpsApiStatus, sessaoDirecoes, paradasOficiais, confirmacaoTransacional=false, perderRespostaConfirmacao=false, agoraInicial = 100000, restaurada=false } = {}) {
    let viagemFinalizada=false;
    const slots = [], dependencies = [], cleanups = [], requests = [], direcoes = [], alerts = [], cameras = [];
    const quadrosPendentes = new Map();
    let proximoQuadro = 0;
    let dimensoes = { width: 390, height: 844 };
    let margens = { top: 0, bottom: 0, left: 0, right: 0 };
    const camera = { setCamera: options => cameras.push(options), fitBounds: (...args) => cameras.push({fitBounds:args}) };
    let cursor = 0, effects = [], location, now = agoraInicial, network, poll, focusTask, focusCleanup, appStateListener;
    let estadoApp = 'active', pedidosGps = 0, leiturasAtuais = 0;
    const diagnosticosGps = [], enviosGps = [], watchers = [], mutacoesOperacionais = [];
    let ultimoPonto = { latitude: -8.6, longitude: -35.6 }, inscricoesGps = 0, remocoesGps = 0;
    let painelStatus = 200, confirmacaoStatus = 200, statusViagemId = viagemId, statusTurma = 200;
    const timers = new Map(); let nextTimer = 0;
    const avancarRelogio = ms => { now += ms; for (const [id, timer] of [...timers]) { if (timers.has(id) && timer.at <= now) { timers.delete(id); timer.fn(); } } };
    const official = painel(dados, viagemId, sentido), paths = [], conclusoes = [];
    let distanciaConclusao = null;
    const oficiais = paradasOficiais === undefined ? undefined : [...paradasOficiais];
    for (const registro of official.registros) registro.estado = estados[registro.alunoId] || 'AGUARDANDO';
    const react = {
        useState: initial => { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
        useRef: initial => { const i = cursor++; return slots[i] ??= { current: initial }; },
        useEffect: (fn, deps) => { const i = cursor++; if (!dependencies[i] || deps.some((v, j) => !Object.is(v, dependencies[i][j]))) effects.push(() => { cleanups[i]?.(); cleanups[i] = fn(); }); dependencies[i] = deps; },
        useMemo: fn => fn(), useCallback: fn => fn,
    };
    const request = async (url, options) => {
        requests.push(url);
        if (url.endsWith('/directions')) {
            assert.equal(options.headers.get('Authorization'),'Bearer token-teste');
            const pedido=JSON.parse(options.body);
            assert.equal(url,`https://api.test/viagens/${viagemId}/directions`);
            assert.deepEqual(Object.keys(pedido).sort(),['fim','inicio','origem','requestId','revisao','tentativa']);
            assert.match(pedido.requestId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
            assert.deepEqual(Object.keys(pedido.origem).sort(),['accuracy','heading','latitude','longitude','observadoEm','speed']);
            assert.ok(Number.isFinite(Date.parse(pedido.origem.observadoEm)));
            const coords=[ [ultimoPonto.longitude,ultimoPonto.latitude], ...dados.slice(pedido.inicio,pedido.fim+1).map(p=>[p.longitude,p.latitude]) ];
            direcoes.push(coords);
            let resposta;
            if(mapboxHandler)resposta=await mapboxHandler(coords,direcoes.length,url,pedido);
            else if(mapboxStatus!==200)resposta=Response.json({message:'indisponível'},{status:mapboxStatus});
            else resposta=Response.json({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:coords},legs:coords.slice(1).map(()=>({steps:[]}))}],
                waypoints:(incomplete?coords.slice(1):coords).map(location=>({location}))});
            if(!resposta.ok)return resposta;
            const body=await resposta.json();
            if(body.estado)return Response.json(body,{headers:resposta.headers});
            return Response.json({estado:body.code==='Ok'?'VIARIA':'LOCAL',codigo:body.code,revisao:pedido.revisao,
                retryAfterSegundos:15,consultasDirections:direcoes.length,dados:body.code==='Ok'?body:null});
        }
        assert.ok(!url.includes('api.mapbox.com'),'Directions direto proibido');
        assert.equal(options.headers.get('Authorization'), 'Bearer token-teste');
        if (url.endsWith(`/viagens/${viagemId}/localizacao`) && options.method === 'PUT') {
            enviosGps.push(JSON.parse(options.body));
            return Response.json({ estado: gpsApiStatus === 200 ? 'ATUALIZADA' : 'INDISPONIVEL' }, { status: gpsApiStatus ?? 200 });
        }
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(options.method)) mutacoesOperacionais.push(options.method);
        if (url.endsWith('/rotas-publicas/minhas')) return Response.json([{id:999,turmaId:7}]);
        if (url.endsWith('/turmas/motorista/driver')) return Response.json([{ id: 7, origemLatitude: 0, origemLongitude: 0, destinoLatitude: 0, destinoLongitude: 0 }]);
        if (url.endsWith('/rota/status-atual?turmaId=7')) return statusTurma === 200 ? Response.json(viagemFinalizada?{status:'INATIVA',estado:'FINALIZADA',ultimaViagemId:viagemId}:{ status: 'ATIVA', sentido, viagemId: statusViagemId, ...statusCampos }) : Response.json({erro:'Recurso indisponível.'},{status:statusTurma});
        if (url.endsWith(`/operacoes/VIAGEM/${viagemId}/snapshot`)) {
            if(roteiroStatus!==200)return Response.json({erro:'Snapshot indisponível'},{status:roteiroStatus});
            const res=panelHandler?await panelHandler(official):Response.json(painelStatus===200?official:{erro:'Confirmação indisponível'},{status:painelStatus});
            if(!res.ok)return res;
            return Response.json({painel:{ordemRevisao:0,...await res.json()},roteiro:dados,...(oficiais === undefined ? {} : {paradasConcluidas:oficiais})});
        }
        if (url.endsWith(`/operacoes/VIAGEM/${viagemId}/paradas/conclusao`) && options.method === 'PUT') {
            assert.ok(oficiais);
            const pedido=JSON.parse(options.body);
            assert.equal(pedido.revisao,official.ordemRevisao ?? 0);
            const chaves=r.validarRoteiroOperacional(dados).slice(1).map(p=>p.chave);
            const indice=chaves.indexOf(pedido.chave);
            if(indice<0||indice>oficiais.length)return Response.json({erro:'Parada inválida'},{status:409});
            if(pedido.concluida && indice===oficiais.length)oficiais.push(pedido.chave);
            if(!pedido.concluida)oficiais.splice(indice);
            return Response.json({painel:{ordemRevisao:0,...official},roteiro:dados,paradasConcluidas:oficiais});
        }
        if (url.endsWith(`/operacoes/VIAGEM/${viagemId}/roteiro`)) return Response.json(roteiroStatus === 200 ? dados : { erro: 'Snapshot indisponível' }, { status: roteiroStatus });
        if (url.endsWith(`/operacoes/VIAGEM/${viagemId}`)) return panelHandler ? panelHandler(official) : Response.json(painelStatus === 200 ? official : { erro: 'Confirmação indisponível' }, { status: painelStatus });
        if (url.endsWith(`/operacoes/VIAGEM/${viagemId}/concluir-ida-coletiva`) && options.method === 'POST') {
            conclusoes.push({ coletivo: true });
            for (const r of official.registros) {
                if (r.estado === 'EMBARCADO') { r.estado = 'DESEMBARCADO'; r.versao++; }
                else if (r.estado === 'AGUARDANDO') { r.estado = 'NAO_EMBARCOU'; r.versao++; }
            }
            viagemFinalizada=true;
            return new Response(null, { status: 204 });
        }
        if (url.endsWith(`/operacoes/VIAGEM/${viagemId}/concluir-ida`)) {
            const perto = distanciaConclusao !== null && distanciaConclusao <= 200;
            if (options.method !== 'POST') return Response.json({ perto, distanciaMetros: distanciaConclusao, aguardando: official.registros.filter(r => r.estado === 'AGUARDANDO').length, naVan: official.registros.filter(r => r.estado === 'EMBARCADO').length });
            const motivo = options.body ? JSON.parse(options.body).motivo : undefined;
            conclusoes.push({ motivo });
            if ((!perto && !motivo) || (motivo && official.registros.some(r=>r.estado==='EMBARCADO'))) return Response.json({erro:'Confirme os desembarques reais'}, {status:409});
            if (official.registros.some(r => r.estado === 'AGUARDANDO')) return Response.json({ erro: 'Aguardando' }, { status: 409 });
            for (const r of official.registros) if (r.estado === 'EMBARCADO') { r.estado = 'DESEMBARCADO'; r.versao++; }
            viagemFinalizada=true;
            return new Response(null, { status: 204 });
        }
        const registroId = url.match(/\/passageiros\/(\d+)\/estado$/)?.[1];
        if (registroId) {
            if (confirmacaoStatus !== 200) return Response.json({ erro: 'Falha na confirmação' }, { status: confirmacaoStatus });
            const body = JSON.parse(options.body), registro = official.registros.find(r => r.id === Number(registroId));
            if (body.versao !== registro.versao) return Response.json({ erro: 'Versão alterada' }, { status: 409 });
            if (body.estado === 'DESEMBARCADO' && registro.estado === 'AGUARDANDO' && !(sentido === 'VOLTA' && statusCampos.modalidade === 'PRIVADA')) return Response.json({ erro: 'Desembarque exige embarque anterior' }, { status: 409 });
            const ponto=confirmacaoTransacional && body.chaveParada
                ? r.validarRoteiroOperacional(dados).slice(1)[oficiais?.length??0] : null;
            if(confirmacaoTransacional && body.chaveParada){
                assert.ok(oficiais);
                assert.equal(body.revisaoRoteiro,official.ordemRevisao??0);
                assert.equal(body.chaveParada,ponto?.chave);
                assert.ok(ponto.passageiros.some(p=>p.id===registro.alunoId));
            }
            registro.estado = body.estado; registro.versao++;
            if(ponto&&ponto.passageiros.every(p=>{
                const estado=official.registros.find(reg=>reg.alunoId===p.id)?.estado;
                return estado==='NAO_EMBARCOU'||estado==='DESEMBARCADO'||(sentido==='IDA'&&estado==='EMBARCADO');
            }))oficiais.push(ponto.chave);
            if(perderRespostaConfirmacao&&ponto){perderRespostaConfirmacao=false;return Response.json({erro:'Resposta perdida após confirmação'},{status:503});}
            return Response.json(registro);
        }
        throw Error('Consulta indevida: ' + url);
    };
    const api = load('src/config/api.ts', {
        './config': { API_URL: 'https://api.test' }, './firebase': { auth: { authStateReady: async () => {}, currentUser: { uid:'driver',getIdToken: async () => 'token-teste' } } },
    }, { fetch: request });
    const service = load('src/services/roteiroOperacional.ts', { '../config/api': api, './roteiroNavegacao': r });
    const conclusao = load('src/services/conclusaoParada.ts', { './roteiroNavegacao': r });
    const operacoes = load('src/services/operacoes.ts', { '../config/api': api, './catalogo': { recursoId: Number } });
    const jsx = (type, props) => ({ type, props });
    const controls = load('src/components/mapa/ControlesViagem.tsx', {
        'react/jsx-runtime': { jsx, jsxs: jsx },
        'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: { create: x => x, hairlineWidth: 1 } },
        '@expo/vector-icons': { Ionicons: 'Icon' },
        'react-native-safe-area-context': { useSafeAreaInsets: () => margens },
        '../../styles/theme': load('src/styles/theme.ts'),
        '../../services/cameraNavegacao': load('src/services/cameraNavegacao.ts'),
        './DeslizarConfirmacao': {DeslizarConfirmacao:'Swipe'},
    });
    const expandControls = (tree) => {
        if (!tree || typeof tree !== 'object') return tree;
        // Os testes operacionais exercitam a ação após um gesto completo; os gestos são testados separadamente.
        if (tree.type === 'Swipe') return {...tree,props:{...tree.props,onPress:tree.props.onConfirm,accessibilityState:{busy:!!tree.props.processando,disabled:!!tree.props.disabled}}};
        if (tree.type === 'Controls') return { ...tree, props: { ...tree.props, children: expandControls(controls.ControlesViagem(tree.props)) } };
        const children = tree.props?.children;
        if (children === undefined) return tree;
        const expand = value => Array.isArray(value) ? value.map(expand) : expandControls(value);
        return { ...tree, props: { ...tree.props, children: expand(children) } };
    };
    const relogio = {
        Date: class extends Date { static now() { return now; } },
        performance: { now: () => now },
        setTimeout: (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, at: now + ms }); return id; },
        clearTimeout: id => timers.delete(id),
    };
    const AppState = { get currentState() { return estadoApp; }, addEventListener: (_, fn) => {
        appStateListener = fn; return { remove() {} };
    } };
    const permissao = { granted: !gpsBloqueado, canAskAgain: false, android: { accuracy: gpsBloqueado ? 'none' : 'fine' } };
    const expoLocation = {
        Accuracy: { BestForNavigation: 2, High: 3, Balanced: 4 },
        getForegroundPermissionsAsync: async () => gpsNativo.permission?.() ?? permissao,
        requestForegroundPermissionsAsync: async () => { pedidosGps++; return gpsNativo.request?.() ?? permissao; },
        hasServicesEnabledAsync: async () => gpsNativo.services?.() ?? true,
        getCurrentPositionAsync: async options => {
            leiturasAtuais++;
            if (gpsNativo.current) return gpsNativo.current(now, options);
            throw new Error('Sem leitura nativa');
        },
        getLastKnownPositionAsync: async () => gpsNativo.cache?.(now) ?? null,
        watchPositionAsync: async (options, fn, error) => {
            location = fn;
            inscricoesGps++;
            watchers.push({ fn, error, options });
            if (primeiraAmostra && inscricoesGps === 1) fn({ coords: { ...ultimoPonto, accuracy: 5, speed: 0 }, timestamp: now });
            await gpsNativo.watch?.(inscricoesGps);
            return { remove() { remocoesGps++; } };
        },
    };
    const gpsModule = load('src/services/navigationLocation.ts', {
        'react-native': { AppState, Platform: { OS: 'android' } }, 'expo-location': expoLocation, './motorNavegacao': motor,
        './gpsSegundoPlano': { iniciarGpsSegundoPlano: async () => !!gpsNativo.background, gpsSegundoPlanoVigente: () => !!gpsNativo.background, pararGpsSegundoPlano: async () => {} },
    }, relogio);
    const viagens = load('src/services/viagens.ts', { '../config/api': api }, relogio);
    const amostrasSegundoPlano=load('src/services/amostrasSegundoPlano.ts');
    const compacto=load('src/services/navegacaoCompacta.ts');
    let modoPip;const configuracoesPip=[];
    const module = load('src/contexts/SessaoNavegacaoMotor.tsx', {
        react, 'react/jsx-runtime': { jsx, jsxs: jsx },
        '../components/EditorOrdemRoteiro': { EditorOrdemRoteiro: 'EditorOrdem' },
        'react-native': { View: 'View', ScrollView: 'Scroll', Text: 'Text', TextInput: 'Input', ActivityIndicator: 'Spinner', TouchableOpacity: 'Button', StatusBar: 'StatusBar', Modal: 'Modal', Linking: {}, useWindowDimensions: () => dimensoes, StyleSheet: { create: x => x } },
        '@expo/vector-icons': { Ionicons: 'Icon' },
        '@react-native-async-storage/async-storage': { __esModule: true, default: {
            getAllKeys: async () => [...storage.keys()], getItem: async k => storage.get(k) ?? null, setItem: async (k, v) => { if (storageFailure && k.includes('visitadas')) throw Error('Falha ao salvar conclusão'); storage.set(k, v); }, removeItem: async k => { storage.delete(k); }, multiRemove: async keys => { keys.forEach(k => storage.delete(k)); },
        } },
        '@react-native-community/netinfo': { __esModule: true, default: { addEventListener: fn => { network = fn; return () => {}; } } },
        '@rnmapbox/maps': { __esModule: true, default: { setAccessToken() {}, StyleURL: { Dark: 'dark' }, MapView: 'Map', Camera: 'Camera', ShapeSource: 'Shape', CircleLayer: 'Circle', SymbolLayer: 'Symbol', PointAnnotation: 'Annotation', LineLayer: 'Line', Images: 'Images' } },
        '../../assets/images/seta-navegacao.png': 1,
        '../styles/mapaEscuroSemNomes.json': require('../../src/styles/mapaEscuroSemNomes.json'),
        'expo-router': { useLocalSearchParams: () => ({ turmaId: '7', sentido: 'ida', ...params }), useRouter: () => ({ replace: p => paths.push(p), push: p => paths.push(p) }), useFocusEffect: fn => { if (!focusTask) { focusTask = fn; focusCleanup = fn(); } } },
        'react-native-safe-area-context': { useSafeAreaInsets: () => margens },
        '../contexts/AppAlertContext': { AppAlertModalLayer:'AlertLayer',useAppAlert: () => ({ alert: (...args) => alerts.push(args) }) },
        '../contexts/AuthContext': { useAuth: () => ({ user: { id: 'driver' } }) },
        '../config/config': { API_URL: 'https://api.test' }, '../config/api': api,
        '../components/AsyncState': { AsyncState: 'AsyncState' },
        '../components/AppModal': { AppModal: 'Modal' },
        '../services/navigationLocation': gpsModule,
        '../services/navegacaoCompacta': compacto,
        '../services/amostrasSegundoPlano': amostrasSegundoPlano,
        '../services/guiaVoz': load('src/services/guiaVoz.ts'),
        '../services/vozNativa': {vozNativa:{disponivel:()=>false,assinar:()=>()=>{},ativar:async()=>false,falar:async()=>false,parar:async()=>true,desativar:async()=>true}},
        '../services/pipNativo': {pipNativo:{disponivel:async()=>false,ativo:()=>false,assinar:fn=>{modoPip=fn;return ()=>{modoPip=undefined;}},configurar:async(...args)=>{configuracoesPip.push(args);return true;},entrar:async()=>false}},
        '../services/viagens': { ...viagens, encerrarViagemConferida: async () => {} },
        '../services/direcoesNavegacao': load('src/services/direcoesNavegacao.ts', {
            './geometriaNavegacao': geo, './roteiroNavegacao': r,
        }, { fetch: request }),
        '../services/geometriaNavegacao': geo, '../services/motorNavegacao': motor,
        '../services/projecaoGpsDegradado': load('src/services/projecaoGpsDegradado.ts', {
            './geometriaNavegacao': geo, './motorNavegacao': motor,
        }),
        '../services/movimentoVisual': load('src/services/movimentoVisual.ts',{'./geometriaNavegacao':geo}),
        '../services/cameraNavegacao': load('src/services/cameraNavegacao.ts'),
        '../services/economiaDirecoes': sessaoDirecoes ?? load('src/services/economiaDirecoes.ts'),
        '../services/diagnosticoNavegacao': { medirNavegacao: (...evento) => diagnosticosGps.push(evento) },
        '../services/roteiroNavegacao': r, '../services/roteiroOperacional': service,
        '../services/conclusaoParada': conclusao, '../services/operacoes': operacoes,
        '../hooks/useFocusedPolling': { useSessionPolling: task => { poll = task; } },
        '../services/telemetria': gpsApiStatus !== undefined
            ? load('src/services/telemetria.ts', { './viagens': viagens }, relogio)
            : { createPositionSender: () => ({ send: async () => false, cancel() {} }) },
        '../styles/theme': load('src/styles/theme.ts'),
        '../styles/layoutNavegacao': load('src/styles/layoutNavegacao.ts'),
        '../components/mapa/CabecalhoMapa': { CabecalhoMapa: 'Header' },
        '../components/mapa/ControlesViagem': { ControlesViagem: 'Controls' },
        '../components/mapa/DeslizarConfirmacao': { DeslizarConfirmacao: 'Swipe' },
        '../components/mapa/PainelManobra': { PainelManobra: 'Maneuver' },
        '../components/motorista/AlteracoesViagemMotorista': { AlteracoesViagemMotorista: 'PedidosAlteracao' },
    }, { process: { env: { EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN: 'mapbox-teste' } }, fetch: request,
        ...relogio, setInterval: () => 1, clearInterval() {}, requestAnimationFrame: fn => { const id = ++proximoQuadro; quadrosPendentes.set(id, fn); return id; }, cancelAnimationFrame: id => { quadrosPendentes.delete(id); } });
    const ciclo={restaurada,assinarFoco(fn){focusTask=()=>{fn(true);return()=>fn(false);};focusCleanup=focusTask();return()=>{focusTask=undefined;focusCleanup=undefined;};},confirmar(){},encerrar(){}};
    const render = () => { cursor = 0; effects = []; const tree = module.useMotorNavegacao({turmaId:'7',sentido:'ida',...params},ciclo); const node = nodes(tree).find(n => n.type === 'Camera'); if (node?.props.ref) node.props.ref.current = camera; effects.forEach(fn => fn()); return expandControls(tree); };
    const detalhes = () => { const tela = render(); const abrir = nodes(tela).find(n => n.props.accessibilityLabel === 'Ver detalhes da parada'); if (!nodes(tela).some(n => n.type === 'Modal') && abrir) { abrir.props.onPress(); return render(); } return tela; };
    const botaoConclusao = () => { const tela = render(); return nodes(tela).find(n => n.props.accessibilityLabel === 'Concluir parada') || nodes(detalhes()).find(n => n.props.accessibilityLabel === 'Concluir parada'); };
    const confirmarEncerramento = async (onPress) => { const antes = alerts.length; await onPress(); const alerta = alerts.slice(antes).find(a => /^Encerrar viagem\??$/i.test(a[0])); assert.ok(alerta, 'Encerramento exige confirmação explícita'); const confirmar = alerta[2].find(b => b.style === 'destructive'); assert.ok(confirmar); await confirmar.onPress(); await flush(); };
    const tick = (p, { accuracy = 5, speed = 0, heading, advance, timestamp } = {}) => {
        // Os cenários operacionais usam pontos separados por quilômetros. Simule
        // uma lacuna de GPS nessas viagens, sem fabricar velocidade impossível.
        now += advance ?? (geo.distanciaMetros(ultimoPonto, p) > 150 ? 6000 : 2000);
        ultimoPonto = p;
        location({ coords: { ...p, accuracy, speed, heading }, timestamp: timestamp ?? now });
    };
    return { storage, requests, direcoes, alerts, paths, official, oficiais, render, detalhes, botaoConclusao, confirmarEncerramento, tick, cameras, conclusoes, setDistanciaConclusao: value => { distanciaConclusao = value; },
        rotacionar: (width, height, insets = {}) => { dimensoes = { width, height }; margens = { top: 0, bottom: 0, left: 0, right: 0, ...insets }; return render(); },
        appState: value => { estadoApp = value; appStateListener(value); },
        pip: value=>modoPip?.(value), compacto:()=>compacto.navegacaoCompacta.consultar(), configuracoesPip,
        backgroundFix: (p,{advance=2000,accuracy=5,speed=0,heading,uid='driver',id=String(viagemId)}={})=>{
            now+=advance;ultimoPonto=p;amostrasSegundoPlano.entregarAmostraSegundoPlano({uid,tipo:'VIAGEM',id,loc:{timestamp:now,coords:{...p,accuracy,speed,heading}}});
        },
        gps: () => ({ inscricoesGps, remocoesGps, pedidosGps, leiturasAtuais, watchers, diagnosticosGps, enviosGps, mutacoesOperacionais }),
        frame: ms => {
            now += ms;
            for (const [id, fn] of [...quadrosPendentes]) {
                if (quadrosPendentes.delete(id)) fn();
            }
        },
        refresh: async () => { await poll(new AbortController().signal); await flush(); },
        setEstado: (alunoId, estado) => { const r = official.registros.find(r => r.alunoId === alunoId); r.estado = estado; r.versao++; },
        setGpsError: status => { gpsApiStatus = status; }, setStatusTurma: status => { statusTurma = status; }, setPainelError: status => { painelStatus = status; }, setConfirmationError: status => { confirmacaoStatus = status; },
        confirmar: (alunoId, estado) => operacoes.alterarEstadoOperacional('VIAGEM', String(viagemId), official.registros.find(r => r.alunoId === alunoId), true, estado),
        setViagemId: id => { statusViagemId = id; }, setOnline: value => network({ isConnected: value, isInternetReachable: value }),
        advance: avancarRelogio, tempo: () => now, blur: () => focusCleanup?.(), focus: () => { focusCleanup = focusTask(); },
        concluir: async p => { tick(p); tick(p); const botao = botaoConclusao(); assert.ok(botao); assert.equal(botao.props.disabled, false); await botao.props.onPress(); await flush(); const fechar = nodes(render()).find(n => n.props.accessibilityLabel === 'Fechar detalhes'); fechar?.props.onPress(); return render(); },
        unmount: () => { focusCleanup?.(); cleanups.forEach(fn => fn?.()); },
    };
}

module.exports = { harness, nodes, flush, r };
