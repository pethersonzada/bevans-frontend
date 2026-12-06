const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { flush, harness, nodes } = require('./mapa.cjs');
const { ponto: pontoRoteiro } = require('./roteiro.cjs');
const { cenariosGps, gerarTrilha, metros, ponto, INTERVALO_FIX_MS } = require('./trilhas-gps.cjs');

const MS_RAF = 1000 / 60;
const JANELA_RUMO_MS = 300;
const LIMIAR_LACUNA_MS = INTERVALO_FIX_MS * 1.5;
const SEMENTES = Object.freeze([...Array.from({ length: 28 }, (_, i) => i + 1), 37, 83]);
const COM_VARIANTE = new Set(['paralela', 'perpendicular', 'retorno']);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const giroAssinado = (a, b) => ((b - a + 540) % 360) - 180;
const graus = (a, b) => Math.abs(giroAssinado(a, b));
const coordenada = p => [p.longitude, p.latitude];

function geometriaSimulada(pontos, trilha, consulta, em, variante) {
    const [origem, destino] = pontos;
    if (consulta === 1) return [origem, ...trilha.rota.slice(0, -1).map(coordenada), destino];

    const futuro = trilha.fisicaEm(em + 12_000);
    const rumo = futuro.rumo * Math.PI / 180;
    // A variante conserva os waypoints. Só o vértice intermediário muda de posição.
    const lateral = variante === 'imperfeita' ? (6 + trilha.semente % 5) * (trilha.semente % 2 ? 1 : -1) : 0;
    const vertice = ponto(futuro.x + lateral * Math.cos(rumo), futuro.y - lateral * Math.sin(rumo));
    return [origem, coordenada(vertice), destino];
}

function respostaDirecoes(pontos, trilha, consulta, em, variante) {
    return Response.json({
        code: 'Ok',
        routes: [{
            geometry: { type: 'LineString', coordinates: geometriaSimulada(pontos, trilha, consulta, em, variante) },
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

async function medirTrilha(trilha, variante = 'exata') {
    const destino = trilha.rota.at(-1);
    const chamadas = [], confirmacoes = [], quadros = [], recebidas = [], fixes = [];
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
            return respostaDirecoes(pontos, trilha, consulta, tempo, variante);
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
                recebidas.push(proximaAmostra);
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
                if (evento[0] === 'amostra' && evento[2] === 'ok') {
                    const observadoEm = tempo - evento[1];
                    fixes.push({ observadoEm, recebidoEm: tempo });
                    if (trilha.perdaProgramada && tempo < trilha.perdaProgramada[0]) ultimoFixAntesDoTunel = observadoEm;
                }
            }
            lidos = eventos.length;
        }
        assert.ok(quadros.some(q => q.temRota && q.posicao), 'A trilha precisa medir uma geometria aplicada.');
        assert.ok(chamadas.length > 0, 'A trilha precisa registrar a consulta inicial.');
        return resumir(trilha, variante, quadros, recebidas, fixes, chamadas, confirmacoes, rejeitouSalto, ultimoFixAntesDoTunel);
    } finally {
        h.unmount();
    }
}

function medirRumo(trilha, quadros) {
    let base = 0, ultimoSemRumo = -1, maxRumo = 0, maxRumoReta = 0, maxRumoDiagnostico = 0;
    let inversoesLentas = 0, janelasRumo = 0;
    for (let i = 0; i < quadros.length; i++) {
        const atual = quadros[i], anterior = quadros[i - 1];
        if (atual.rumo == null) {
            ultimoSemRumo = i;
            continue;
        }
        if (anterior?.rumo != null && atual.tempo > anterior.tempo) {
            const delta = graus(anterior.rumo, atual.rumo);
            maxRumoDiagnostico = Math.max(maxRumoDiagnostico, delta * 1000 / (atual.tempo - anterior.tempo));
            if (delta > 15 && trilha.fisicaEm((anterior.tempo + atual.tempo) / 2).velocidade < 2) inversoesLentas++;
        }

        const alvo = atual.tempo - JANELA_RUMO_MS;
        while (base + 1 < i && quadros[base + 1].tempo <= alvo) base++;
        const a = quadros[base], b = quadros[base + 1];
        // Não interpola por uma lacuna de rumo. A janela usada no divisor é sempre de 300 ms.
        if (base >= i || base <= ultimoSemRumo || a.tempo > alvo || b.tempo < alvo || b.tempo === a.tempo) continue;
        const f = (alvo - a.tempo) / (b.tempo - a.tempo);
        const rumoAnterior = (a.rumo + giroAssinado(a.rumo, b.rumo) * f + 360) % 360;
        const taxa = graus(rumoAnterior, atual.rumo) * 1000 / JANELA_RUMO_MS;
        maxRumo = Math.max(maxRumo, taxa);
        janelasRumo++;
        const inicioReta = trilha.fisicaEm(Math.max(0, alvo - 500));
        const fimReta = trilha.fisicaEm(Math.min(trilha.duracaoMs, atual.tempo + 500));
        if (inicioReta.velocidade >= 2 && fimReta.velocidade >= 2 && graus(inicioReta.rumo, fimReta.rumo) < 1) {
            maxRumoReta = Math.max(maxRumoReta, taxa);
        }
    }
    return { maxRumo, maxRumoReta, maxRumoDiagnostico, inversoesLentas, janelasRumo };
}

function medirMovimento(trilha, quadros, recebidas = [], fixes = recebidas) {
    const primeiro = quadros.findIndex(q => q.posicao);
    // A criação inicial do marcador não participa de um par medido.
    const medidos = primeiro < 0 ? [] : quadros.slice(primeiro + 1);
    let maiorSalto = { real: 0, esperado: 0 }, maiorExcesso = 0, derivaParado = null;
    let buracosNormais = 0, buracosPerda = 0, congelamentoMs = 0, congelamentoAtual = 0;
    let tempoNormalParadoMs = 0, tempoPerdaParadoMs = 0, teleportes = 0, alcances = 0;
    let janelaAlcanceAte = -Infinity, ultimaRecebida = -Infinity, iRecebida = 0, iFix = 0;
    for (let i = 1; i < medidos.length; i++) {
        const a = medidos[i - 1], b = medidos[i];
        const dt = b.tempo - a.tempo;
        if (dt <= 0) continue;
        const meio = (a.tempo + b.tempo) / 2;
        const fisica = trilha.fisicaEm(meio);
        const esperado = fisica.velocidade * dt / 1000;
        while (recebidas[iRecebida]?.recebidoEm <= meio) ultimaRecebida = recebidas[iRecebida++].recebidoEm;
        while (fixes[iFix]?.recebidoEm <= b.tempo) {
            if (iFix > 0 && fixes[iFix].observadoEm - fixes[iFix - 1].observadoEm > LIMIAR_LACUNA_MS) {
                janelaAlcanceAte = fixes[iFix].recebidoEm + 1000;
            }
            iFix++;
        }
        const real = a.posicao && b.posicao ? dist(a.posicao, b.posicao) : null;
        if (real !== null) {
            if (real > maiorSalto.real) maiorSalto = { real, esperado };
            maiorExcesso = Math.max(maiorExcesso, real - esperado);
            if (real - esperado > 1.5) {
                const verdade = trilha.fisicaEm(b.tempo);
                const erro = dist(b.posicao, verdade);
                if (b.tempo <= janelaAlcanceAte && erro <= 15 && erro < dist(a.posicao, verdade)) alcances++;
                else teleportes++;
            }
        }
        if (fisica.velocidade >= 1 && (real === null || real <= 0.01)) {
            const tunel = trilha.perdaProgramada;
            if ((tunel && meio >= tunel[0] && meio < tunel[1]) || meio - ultimaRecebida > LIMIAR_LACUNA_MS) {
                buracosPerda++;
                tempoPerdaParadoMs += dt;
            } else {
                buracosNormais++;
                tempoNormalParadoMs += dt;
            }
            congelamentoAtual += dt;
            congelamentoMs = Math.max(congelamentoMs, congelamentoAtual);
        } else {
            congelamentoAtual = 0;
        }
        if (trilha.parada && b.tempo >= trilha.parada[0] && b.tempo < trilha.parada[1] && b.posicao) {
            derivaParado = Math.max(derivaParado ?? 0, dist(trilha.fisicaEm(b.tempo), b.posicao));
        }
    }
    return {
        quadros: medidos.length, maiorSalto, maiorExcesso, excessoSigma: trilha.sigma > 0 ? maiorExcesso / trilha.sigma : null,
        buracosNormais, buracosPerda, buracosNormaisPorFix: recebidas.length ? buracosNormais / recebidas.length : null,
        buracosPerdaPorFix: recebidas.length ? buracosPerda / recebidas.length : null,
        tempoNormalParadoMs, tempoPerdaParadoMs, congelamentoMs, teleportes, alcances, derivaParado,
        ...medirRumo(trilha, medidos),
    };
}

function resumir(trilha, variante, quadros, recebidas, fixes, chamadas, confirmacoes, rejeitouSalto, ultimoFixAntesDoTunel) {
    const primeiraConfirmacao = confirmacoes.find(q => trilha.eventoMs === null || q.tempo >= trilha.eventoMs);
    const conf = primeiraConfirmacao?.tempo;
    const pedido = conf === undefined ? undefined : chamadas.find(t => t >= conf);
    const aviso = conf === undefined ? undefined : quadros.find(q => q.tempo >= conf && q.atualizando);
    const inicioEvento = trilha.eventoMs ?? trilha.saltoEm ?? trilha.perdaProgramada?.[0] ?? trilha.parada?.[0] ?? 8000;
    const chamadasEvento = chamadas.filter((t, i) => i > 0 && t >= inicioEvento);
    const alertaTunel = trilha.perdaProgramada
        ? quadros.find(q => q.tempo >= trilha.perdaProgramada[0] && q.tempo < trilha.perdaProgramada[1] && q.semSinal)
        : null;
    const quadrosDoSalto = trilha.saltoEm === null ? [] : quadros
        .filter(q => q.posicao && q.tempo >= trilha.saltoEm && q.tempo <= trilha.saltoEm + 800);
    return {
        id: trilha.id, semente: trilha.semente, variante, ...medirMovimento(trilha, quadros, recebidas, fixes),
        confirmacaoMs: conf === undefined || trilha.eventoMs === null ? null : conf - trilha.eventoMs,
        motivoConfirmacao: primeiraConfirmacao?.motivo ?? null,
        pedidoMs: pedido === undefined ? null : pedido - conf,
        avisoMs: aviso === undefined ? null : aviso.tempo - conf,
        chamadasEvento: chamadasEvento.length, chamadasTotal: chamadas.length,
        maxErroSalto: quadrosDoSalto.length ? Math.max(...quadrosDoSalto.map(q => dist(q.posicao, trilha.fisicaEm(q.tempo)))) : null,
        rejeitouSalto: trilha.saltoEm === null ? null : rejeitouSalto,
        avisoTunelMs: alertaTunel && ultimoFixAntesDoTunel !== null ? alertaTunel.tempo - ultimoFixAntesDoTunel : null,
        avisoPrecisao: quadros.some(q => q.baixaPrecisao),
    };
}

function estatistica(valores) {
    const ordenados = valores.filter(Number.isFinite).sort((a, b) => a - b);
    const n = ordenados.length;
    if (!n) return { n, mediana: null, p95: null, pior: null };
    return {
        n, mediana: (ordenados[Math.floor((n - 1) / 2)] + ordenados[Math.floor(n / 2)]) / 2,
        p95: ordenados[Math.ceil(n * 0.95) - 1], pior: ordenados.at(-1),
    };
}

function resumirBancada(resultados) {
    const metricas = ['excessoSigma', 'buracosNormaisPorFix', 'buracosPerdaPorFix', 'congelamentoMs',
        'maxRumo', 'maxRumoReta', 'maxRumoDiagnostico', 'confirmacaoMs', 'pedidoMs', 'avisoMs', 'chamadasEvento',
        'maxErroSalto', 'teleportes', 'alcances', 'derivaParado', 'inversoesLentas',
        'tempoNormalParadoMs', 'tempoPerdaParadoMs', 'avisoTunelMs'];
    const grupos = new Map();
    for (const r of resultados) {
        const chave = r.id + '/' + r.variante;
        if (!grupos.has(chave)) grupos.set(chave, []);
        grupos.get(chave).push(r);
    }
    return [...grupos].map(([cenario, linhas]) => ({
        cenario, n: linhas.length, maisDeUmaChamada: linhas.filter(r => r.chamadasEvento > 1).length,
        maiorSalto: estatistica(linhas.map(r => r.maiorSalto.real)),
        ...Object.fromEntries(metricas.map(m => [m, estatistica(linhas.map(r => r[m]))])),
    }));
}

async function bancada(sementes = SEMENTES) {
    const resultados = [];
    for (const id of cenariosGps) {
        for (const semente of sementes) {
            const trilha = gerarTrilha(id, { semente });
            for (const variante of COM_VARIANTE.has(id) ? ['exata', 'imperfeita'] : ['exata']) {
                resultados.push(await medirTrilha(trilha, variante));
            }
        }
    }
    return resultados;
}

if (require.main === module) {
    const inicio = performance.now();
    bancada().then(resultados => {
        const saida = process.argv.includes('--resumo') ? resumirBancada(resultados) : resultados;
        process.stdout.write(JSON.stringify({ duracaoMs: Math.round(performance.now() - inicio), resultados: saida }, null, 2) + '\n');
    }).catch(erro => {
        process.stderr.write(String(erro.stack ?? erro) + '\n');
        process.exitCode = 1;
    });
}

module.exports = { medirTrilha, bancada, resumirBancada, medirMovimento, medirRumo, geometriaSimulada, graus, estatistica, SEMENTES };
