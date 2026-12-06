const assert = require('node:assert/strict');
const { flush, harness, nodes } = require('./mapa.cjs');
const { ponto: pontoRoteiro } = require('./roteiro.cjs');
const { cenariosGps, gerarTrilha, metros, ponto } = require('./trilhas-gps.cjs');

const MS_QUADRO = 1000 / 30;
const MS_RAF = 1000 / 60;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const graus = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const coordenada = p => [p.longitude, p.latitude];

function respostaDirecoes(pontos, trilha, consulta, em) {
    const [origem, destino] = pontos;
    const curva = consulta === 1
        ? trilha.rota.slice(0, -1).map(coordenada)
        : [trilha.fisicaEm(em + 12_000)].map(p => coordenada(ponto(p.x, p.y)));
    return Response.json({
        code: 'Ok',
        routes: [{
            geometry: { type: 'LineString', coordinates: [origem, ...curva, destino] },
            legs: [{ duration: 60, steps: [] }],
        }],
        waypoints: pontos.map(location => ({ location })),
    });
}

function inspecionar(tela) {
    const elementos = nodes(tela);
    const features = elementos.find(n => n.props.id === 'navegacaoVisualSource')?.props.shape.features ?? [];
    const van = features.find(f => f.geometry.type === 'Point');
    const [longitude, latitude] = van?.geometry.coordinates ?? [];
    const avisos = elementos.filter(n => n.type === 'Text')
        .flatMap(n => [n.props.children].flat(Infinity).filter(s => typeof s === 'string')).join(' ');
    return {
        posicao: van ? metros({ latitude, longitude }) : null,
        rumo: van?.properties.tipo === 'van' ? van.properties.heading : null,
        temRota: features.some(f => f.geometry.type === 'LineString'),
        atualizando: /Atualizando trajeto|Recalculando/i.test(avisos),
        semSinal: /GPS sem leituras recentes|Mostrando a última posição|Sem sinal de GPS/i.test(avisos),
        baixaPrecisao: /Posição com baixa precisão|Localização aproximada/i.test(avisos),
    };
}

async function medirTrilha(trilha) {
    const destino = trilha.rota.at(-1);
    const chamadas = [], confirmacoes = [], quadros = [];
    let rejeitouSalto = false, ultimoFixAntesDoTunel = null;
    let tempo = 0;
    const h = harness({
        dados: [pontoRoteiro('ORIGEM', 'Origem sintética', ponto(0, 0).latitude, ponto(0, 0).longitude),
            pontoRoteiro('DESTINO', 'Destino sintético', destino.latitude, destino.longitude)],
        primeiraAmostra: false,
        statusCampos: { modalidade: 'PRIVADA' },
        mapboxHandler(pontos, consulta) {
            chamadas.push(tempo);
            assert.equal(pontos.length, 2);
            return respostaDirecoes(pontos, trilha, consulta, tempo);
        },
    });
    const inicio = h.tempo();
    let amostra = 0, raf = 0, lidos = 0;
    try {
        h.render();
        await flush();
        h.render();
        assert.equal(h.gps().inscricoesGps, 1);
        while (tempo < trilha.duracaoMs) {
            const proximaAmostra = trilha.amostras[amostra];
            const proximoRaf = Math.round(raf * MS_RAF);
            const proximo = Math.min(proximaAmostra?.recebidoEm ?? Infinity, proximoRaf, trilha.duracaoMs);
            h.advance(proximo - tempo);
            tempo = proximo;
            if (proximaAmostra?.recebidoEm === tempo) {
                h.tick(proximaAmostra.coordenada, {
                    accuracy: proximaAmostra.precisao, speed: proximaAmostra.velocidade,
                    heading: proximaAmostra.rumo, timestamp: inicio + proximaAmostra.observadoEm, advance: 0,
                });
                amostra++;
                // Conclui a resposta do gateway simulado antes de avançar o relógio.
                await flush();
            }
            if (proximoRaf === tempo) {
                h.frame(0);
                if (raf % 2 === 0) quadros.push({ tempo, ...inspecionar(h.render()) });
                raf++;
            }
            const eventos = h.gps().diagnosticosGps;
            for (const evento of eventos.slice(lidos)) {
                if (evento[0] === 'desvio') confirmacoes.push({ tempo, motivo: evento[2] });
                if (tempo === trilha.saltoEm && evento[0] === 'amostra' && evento[2] === 'salto') rejeitouSalto = true;
                if (trilha.perdaProgramada && tempo < trilha.perdaProgramada[0] && evento[0] === 'amostra' && evento[2] === 'ok') {
                    ultimoFixAntesDoTunel = tempo - evento[1];
                }
            }
            lidos = eventos.length;
        }
        assert.ok(quadros.some(q => q.temRota && q.posicao), 'A trilha precisa medir uma geometria aplicada.');
        assert.ok(chamadas.length > 0, 'A trilha precisa registrar a consulta inicial.');
        return resumir(trilha, quadros, chamadas, confirmacoes, rejeitouSalto, ultimoFixAntesDoTunel);
    } finally {
        h.unmount();
    }
}

function resumir(trilha, quadros, chamadas, confirmacoes, rejeitouSalto, ultimoFixAntesDoTunel) {
    let maiorSalto = { real: 0, esperado: 0 }, maiorExcesso = 0, buracos = 0;
    let maxRumo = 0, maxRumoReta = 0, inversoesLentas = 0, derivaParado = null;
    const medidos = quadros.filter(q => q.tempo >= 1000);
    for (let i = 1; i < medidos.length; i++) {
        const [anterior, atual] = [medidos[i - 1], medidos[i]];
        const segundos = (atual.tempo - anterior.tempo) / 1000;
        const fisica = trilha.fisicaEm((anterior.tempo + atual.tempo) / 2);
        const esperado = fisica.velocidade * segundos;
        if (anterior.posicao && atual.posicao) {
            const real = dist(anterior.posicao, atual.posicao);
            if (real > maiorSalto.real) maiorSalto = { real, esperado };
            maiorExcesso = Math.max(maiorExcesso, real - esperado);
            if (fisica.velocidade >= 1 && real <= 0.01) buracos++;
        }
        if (anterior.rumo !== null && atual.rumo !== null) {
            const giro = graus(anterior.rumo, atual.rumo);
            maxRumo = Math.max(maxRumo, giro / segundos);
            if (fisica.velocidade < 2 && giro > 15) inversoesLentas++;
            const antes = trilha.fisicaEm(Math.max(0, atual.tempo - 500));
            const depois = trilha.fisicaEm(Math.min(trilha.duracaoMs, atual.tempo + 500));
            if (fisica.velocidade >= 2 && graus(antes.rumo, depois.rumo) < 1) {
                maxRumoReta = Math.max(maxRumoReta, giro / segundos);
            }
        }
        if (trilha.parada && trilha.parada[0] <= atual.tempo && atual.tempo < trilha.parada[1] && atual.posicao) {
            derivaParado = Math.max(derivaParado ?? 0, dist(fisica, atual.posicao));
        }
    }
    const primeiraConfirmacao = confirmacoes.find(q => trilha.eventoMs === null || q.tempo >= trilha.eventoMs);
    const conf = primeiraConfirmacao?.tempo;
    const pedido = conf === undefined ? undefined : chamadas.find(t => t >= conf);
    const aviso = conf === undefined ? undefined : quadros.find(q => q.tempo >= conf && q.atualizando);
    const inicioEvento = trilha.eventoMs ?? trilha.saltoEm ?? trilha.perdaProgramada?.[0] ?? trilha.parada?.[0] ?? 8000;
    const chamadasEvento = chamadas.filter((t, i) => i > 0 && t >= inicioEvento);
    const alertaTunel = trilha.perdaProgramada
        ? quadros.find(q => q.tempo >= trilha.perdaProgramada[0] && q.tempo < trilha.perdaProgramada[1] && q.semSinal)
        : null;
    const maxErroSalto = trilha.saltoEm === null ? null : Math.max(0, ...quadros
        .filter(q => q.posicao && q.tempo >= trilha.saltoEm && q.tempo <= trilha.saltoEm + 800)
        .map(q => dist(q.posicao, trilha.fisicaEm(q.tempo))));
    return {
        id: trilha.id, maiorSalto, maiorExcesso, buracos, quadros: medidos.length, maxRumo, maxRumoReta,
        inversoesLentas, derivaParado, confirmacaoMs: conf === undefined || trilha.eventoMs === null ? null : conf - trilha.eventoMs,
        motivoConfirmacao: primeiraConfirmacao?.motivo ?? null,
        pedidoMs: pedido === undefined ? null : pedido - conf,
        avisoMs: aviso === undefined ? null : aviso.tempo - conf,
        chamadasEvento: chamadasEvento.length, chamadasTotal: chamadas.length, maxErroSalto,
        rejeitouSalto: trilha.saltoEm === null ? null : rejeitouSalto,
        avisoTunelMs: alertaTunel && ultimoFixAntesDoTunel !== null ? alertaTunel.tempo - ultimoFixAntesDoTunel : null,
        avisoPrecisao: quadros.some(q => q.baixaPrecisao),
    };
}

async function bancada(sementes = [19, 37, 83]) {
    const resultados = [];
    for (const id of cenariosGps) {
        for (const semente of sementes) resultados.push({ semente, ...await medirTrilha(gerarTrilha(id, { semente })) });
    }
    return resultados;
}

if (require.main === module) {
    bancada().then(resultado => process.stdout.write(JSON.stringify(resultado, null, 2) + '\n')).catch(erro => {
        process.stderr.write(String(erro.stack ?? erro) + '\n');
        process.exitCode = 1;
    });
}

module.exports = { medirTrilha, bancada };
