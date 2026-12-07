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
const CONTROLE_RETA = { sigma: 0, perda: 0, atraso: [0, 0] };
const SEMENTE_TRACE = 19;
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

function respostaDirecoes(pontos, coordenadas) {
    return Response.json({
        code: 'Ok',
        routes: [{
            geometry: { type: 'LineString', coordinates: coordenadas },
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

function medirFixes(recebidas, diagnosticos, quadros, capturarTrace) {
    const rejeicoes = new Map();
    let aceitos = 0, semDiagnostico = 0;
    const trace = [];
    let i = 0, distanciaPercorrida = 0;
    for (const recebida of recebidas) {
        const { observadoEm, recebidoEm } = recebida;
        const motivo = diagnosticos.get(recebida);
        const estado = motivo === 'ok' ? 'aceito' : motivo ? 'rejeitado' : 'sem diagnóstico';
        if (estado === 'aceito') aceitos++;
        if (estado === 'rejeitado') rejeicoes.set(motivo, (rejeicoes.get(motivo) ?? 0) + 1);
        if (estado === 'sem diagnóstico') semDiagnostico++;
        if (!capturarTrace) continue;

        // Soma a distância desenhada e usa os mesmos quadros de 30 Hz do restante da bancada.
        const antes = distanciaPercorrida;
        while (quadros[i + 1]?.tempo <= recebidoEm) {
            const a = quadros[i++].posicao;
            const b = quadros[i].posicao;
            if (a && b) distanciaPercorrida += dist(a, b);
        }
        if (trace.length) trace.at(-1).movimentoAteProximoFixM = distanciaPercorrida - antes;
        trace.push({ observadoEm, recebidoEm, estado, motivo: motivo ?? null, movimentoAteProximoFixM: null });
    }
    return {
        fixesRecebidos: recebidas.length, fixesAceitos: aceitos, fixesSemDiagnostico: semDiagnostico,
        motivosRejeicao: Object.fromEntries(rejeicoes), ...(capturarTrace ? { trace } : {}),
    };
}

function distanciaDaRota(posicao, coordenadas) {
    let menor = Infinity;
    const vertices = coordenadas.map(([longitude, latitude]) => metros({ longitude, latitude }));
    for (let i = 1; i < vertices.length; i++) {
        const a = vertices[i - 1], b = vertices[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const comprimento2 = dx * dx + dy * dy;
        const projecao = comprimento2 ? ((posicao.x - a.x) * dx + (posicao.y - a.y) * dy) / comprimento2 : 0;
        const f = Math.max(0, Math.min(1, projecao));
        menor = Math.min(menor, dist(posicao, { x: a.x + f * dx, y: a.y + f * dy }));
    }
    return menor;
}

function medirRotasAplicadas(rotas, quadros) {
    return rotas.flatMap(({ aplicadaEm, coordenadas }, i) => {
        const alvo = aplicadaEm + 3000;
        const quadro = quadros.find(q => q.tempo >= alvo && q.tempo < alvo + 34);
        const proxima = rotas[i + 1]?.aplicadaEm ?? Infinity;
        if (!quadro?.posicao || quadro.tempo >= proxima) return [];
        return [{ aplicadaEm, medidaEm: quadro.tempo, erroM: distanciaDaRota(quadro.posicao, coordenadas) }];
    });
}

async function medirTrilha(trilha, variante = 'exata', { capturarTrace = false, observarCanais = false } = {}) {
    const destino = trilha.rota.at(-1);
    const chamadas = [], confirmacoes = [], quadros = [], recebidas = [], fixes = [];
    const diagnosticos = new Map(), respostas = new Map(), rotasAplicadas = [];
    const publicacoes = [], pedidos = [], geometrias = [], confiancas = [], rede = trilha.rede ?? [];
    let online = true;
    let rejeitouSalto = false, ultimoFixAntesDoTunel = null;
    let tempo = 0;
    const h = harness({
        dados: [pontoRoteiro('ORIGEM', 'Origem sintética', ponto(0, 0).latitude, ponto(0, 0).longitude),
            pontoRoteiro('DESTINO', 'Destino sintético', destino.latitude, destino.longitude)],
        primeiraAmostra: false,
        statusCampos: { modalidade: 'PRIVADA' },
        ...(observarCanais ? { gpsApiStatus: 200 } : {}),
        mapboxHandler(pontos, consulta, _url, pedido) {
            chamadas.push(tempo);
            if (observarCanais) {
                pedidos.push({ tempo, online, ...pedido.origem });
                pontos = [coordenada(pedido.origem), ...pontos.slice(1)];
            }
            assert.equal(pontos.length, 2);
            const coordenadas = geometriaSimulada(pontos, trilha, consulta, tempo, variante);
            respostas.set(tempo, { consulta, coordenadas });
            return respostaDirecoes(pontos, coordenadas);
        },
    });
    const inicio = h.tempo();
    const estadoInicial = observarCanais ? JSON.stringify(h.official) : null;
    let amostra = 0, raf = 0, lidos = 0, transicao = 0, enviados = 0;
    try {
        h.render();
        await flush();
        h.render();
        assert.equal(h.gps().inscricoesGps, 1);
        while (tempo < trilha.duracaoMs) {
            const proximaAmostra = trilha.amostras[amostra];
            const proximoRaf = Math.round(raf * MS_RAF);
            const proximaRede = rede[transicao];
            const proximo = Math.min(proximaAmostra?.recebidoEm ?? Infinity, proximaRede?.tempo ?? Infinity, proximoRaf, trilha.duracaoMs);
            const decorrido = proximo - tempo;
            tempo = proximo;
            h.advance(decorrido);
            if (proximaRede?.tempo === tempo) {
                online = proximaRede.online;
                transicao++;
                h.setOnline(online);
                await flush();
            }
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
            const { diagnosticosGps: eventos, enviosGps } = h.gps();
            if (observarCanais) {
                for (const envio of enviosGps.slice(enviados))
                    publicacoes.push({ tempo, online, ...envio });
                enviados = enviosGps.length;
            }
            for (const evento of eventos.slice(lidos)) {
                if (evento[0] === 'desvio') confirmacoes.push({ tempo, motivo: evento[2] });
                if (observarCanais && evento[0] === 'confianca')
                    confiancas.push({ tempo, observadoEm: tempo - evento[1], motivo: evento[2], ...evento[4] });
                if (evento[0] === 'directions' && evento[2] === undefined) {
                    const resposta = respostas.get(tempo - evento[1]);
                    if (resposta && observarCanais) geometrias.push({ tempo, coordenadas: resposta.coordenadas });
                    if (resposta?.consulta > 1) rotasAplicadas.push({ aplicadaEm: tempo, coordenadas: resposta.coordenadas });
                }
                if (tempo === trilha.saltoEm && evento[0] === 'amostra' && evento[2] === 'salto') rejeitouSalto = true;
                if (evento[0] === 'amostra' && evento[3] === 'assinatura' &&
                    proximaAmostra?.recebidoEm === tempo && tempo - evento[1] === proximaAmostra.observadoEm) {
                    diagnosticos.set(proximaAmostra, evento[2]);
                }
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
        const rotasMedidas = medirRotasAplicadas(rotasAplicadas, quadros);
        return {
            ...resumir(trilha, variante, quadros, recebidas, fixes, chamadas, confirmacoes, rejeitouSalto, ultimoFixAntesDoTunel),
            ...medirFixes(recebidas, diagnosticos, quadros, capturarTrace),
            rotasMedidas, erroNovaRotaM: rotasMedidas.length ? Math.max(...rotasMedidas.map(r => r.erroM)) : null,
            ...(observarCanais ? { canais: {
                inicio, quadros, geometrias, publicacoes, pedidos, confirmacoes, confiancas,
                fixes: recebidas.map(fix => ({ ...fix, motivo: diagnosticos.get(fix) ?? null })),
                estadoViagem: { referenciaId: h.official.referenciaId, sentido: h.official.sentido, statusSimulado: 'ATIVA',
                    alterado: JSON.stringify(h.official) !== estadoInicial || h.gps().mutacoesOperacionais.length > 0 },
            } } : {}),
        };
    } finally {
        h.unmount();
    }
}

function medirRumo(trilha, quadros) {
    let base = 0, ultimoSemRumo = -1, maxRumo = 0, maxRumoReta = 0, maxRumoDiagnostico = 0;
    let inversoesLentas = 0, janelasRumo = 0, maxRumoParado = null, janelasRumoParado = 0;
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
        if (trilha.parada && alvo >= trilha.parada[0] && atual.tempo < trilha.parada[1]) {
            maxRumoParado = Math.max(maxRumoParado ?? 0, taxa);
            janelasRumoParado++;
        }
        const inicioReta = trilha.fisicaEm(Math.max(0, alvo - 500));
        const fimReta = trilha.fisicaEm(Math.min(trilha.duracaoMs, atual.tempo + 500));
        if (inicioReta.velocidade >= 2 && fimReta.velocidade >= 2 && graus(inicioReta.rumo, fimReta.rumo) < 1) {
            maxRumoReta = Math.max(maxRumoReta, taxa);
        }
    }
    return { maxRumo, maxRumoReta, maxRumoDiagnostico, maxRumoParado, inversoesLentas, janelasRumo, janelasRumoParado };
}

function medirMovimento(trilha, quadros, recebidas = [], fixes = recebidas) {
    const primeiro = quadros.findIndex(q => q.posicao);
    // A criação inicial do marcador não participa de um par medido.
    const medidos = primeiro < 0 ? [] : quadros.slice(primeiro + 1);
    let maiorSalto = { real: 0, esperado: 0 }, maiorExcesso = 0, derivaParado = null;
    let buracosNormais = 0, buracosPerda = 0, congelamentoMs = 0, congelamentoAtual = 0;
    let congelamentoNormalMs = 0, congelamentoNormalAtual = 0;
    let jaSeMoveu = false, congelamentoAposPartidaMs = 0;
    let tempoNormalParadoMs = 0, tempoPerdaParadoMs = 0, teleportes = 0, alcances = 0;
    let janelaAlcanceAte = -Infinity, ultimaRecebida = -Infinity, iRecebida = 0, iFix = 0;
    const tunel = trilha.perdaProgramada;
    const retorno = tunel && fixes.find(f => f.observadoEm >= tunel[1]);
    let saltoNaRetomadaM = null;
    const errosPosicao = [];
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
            if (retorno && b.tempo >= retorno.recebidoEm && b.tempo <= retorno.recebidoEm + 1000) {
                saltoNaRetomadaM = Math.max(saltoNaRetomadaM ?? 0, real);
            }
            if (real - esperado > 1.5) {
                const verdade = trilha.fisicaEm(b.tempo);
                const erro = dist(b.posicao, verdade);
                if (b.tempo <= janelaAlcanceAte && erro <= 15 && erro < dist(a.posicao, verdade)) alcances++;
                else teleportes++;
            }
        }
        if (b.posicao) errosPosicao.push(dist(b.posicao, trilha.fisicaEm(b.tempo)));
        if (fisica.velocidade >= 1 && (real === null || real <= 0.01)) {
            if ((tunel && meio >= tunel[0] && meio < tunel[1]) || meio - ultimaRecebida > LIMIAR_LACUNA_MS) {
                buracosPerda++;
                tempoPerdaParadoMs += dt;
                congelamentoNormalAtual = 0;
            } else {
                buracosNormais++;
                tempoNormalParadoMs += dt;
                congelamentoNormalAtual += dt;
                congelamentoNormalMs = Math.max(congelamentoNormalMs, congelamentoNormalAtual);
            }
            congelamentoAtual += dt;
            congelamentoMs = Math.max(congelamentoMs, congelamentoAtual);
            if (jaSeMoveu) congelamentoAposPartidaMs = Math.max(congelamentoAposPartidaMs, congelamentoAtual);
        } else {
            congelamentoAtual = 0;
            congelamentoNormalAtual = 0;
            if (real > 0.01) jaSeMoveu = true;
        }
        if (trilha.parada && b.tempo >= trilha.parada[0] && b.tempo < trilha.parada[1] && b.posicao) {
            derivaParado = Math.max(derivaParado ?? 0, dist(trilha.fisicaEm(b.tempo), b.posicao));
        }
    }
    return {
        quadros: medidos.length, maiorSalto, maiorExcesso, excessoSigma: trilha.sigma > 0 ? maiorExcesso / trilha.sigma : null,
        buracosNormais, buracosPerda, buracosNormaisPorFix: recebidas.length ? buracosNormais / recebidas.length : null,
        buracosPerdaPorFix: recebidas.length ? buracosPerda / recebidas.length : null,
        tempoNormalParadoMs, tempoPerdaParadoMs, congelamentoMs, congelamentoNormalMs, congelamentoAposPartidaMs,
        saltoNaRetomadaM, teleportes, alcances, derivaParado, erroPosicaoM: estatistica(errosPosicao).p95,
        ...medirRumo(trilha, medidos),
    };
}

function medirParada(trilha, quadros, fixes) {
    if (!trilha.parada) return null;
    const [inicio, fim] = trilha.parada;
    const amostra = trilha.amostras.find(a => a.observadoEm >= inicio && a.observadoEm < fim &&
        a.velocidade < 1 && fixes.some(f => f.observadoEm === a.observadoEm));
    if (!amostra) return null;
    const durante = quadros.filter(q => q.tempo >= amostra.recebidoEm && q.tempo < fim && q.posicao);
    if (durante.length < 2) return null;
    const ancora = durante[0].posicao;
    return {
        derivaM: Math.max(...durante.map(q => dist(ancora, q.posicao))),
        maiorVelocidade: Math.max(...durante.slice(1).map((b, i) => {
            const a = durante[i];
            return 1000 * dist(a.posicao, b.posicao) / (b.tempo - a.tempo);
        })),
    };
}

function medirExtrapolacao(trilha, quadros, fixes) {
    if (!trilha.perdaProgramada) return null;
    const [inicio, fim] = trilha.perdaProgramada;
    const ultimo = fixes.findLast(f => f.observadoEm < inicio);
    if (!ultimo) return null;
    const amostra = trilha.amostras.find(a => a.observadoEm === ultimo.observadoEm);
    const durante = quadros.filter(q => q.tempo >= ultimo.recebidoEm && q.tempo < fim && q.posicao);
    if (!amostra || durante.length < 2) return null;
    let distanciaM = 0, ultimoMovimento = ultimo.observadoEm;
    for (const [i, b] of durante.slice(1).entries()) {
        const deslocamento = dist(durante[i].posicao, b.posicao);
        distanciaM += deslocamento;
        if (deslocamento > 0.001) ultimoMovimento = b.tempo;
    }
    return { distanciaM, imovelAposMs: ultimoMovimento - ultimo.observadoEm, velocidadeUltimoFix: amostra.velocidade };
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
    const ultimoQuadroTunel = trilha.perdaProgramada && quadros.findLast(q => q.tempo < trilha.perdaProgramada[1]);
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
        avancoComAvisoTunelM: alertaTunel?.posicao && ultimoQuadroTunel?.posicao
            ? dist(alertaTunel.posicao, ultimoQuadroTunel.posicao) : null,
        avisoPrecisao: quadros.some(q => q.baixaPrecisao),
        movimentoParado: medirParada(trilha, quadros, fixes),
        extrapolacao: medirExtrapolacao(trilha, quadros, fixes),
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
    const metricas = ['erroPosicaoM', 'maiorExcesso', 'excessoSigma', 'buracosNormaisPorFix', 'buracosPerdaPorFix', 'congelamentoMs',
        'congelamentoNormalMs', 'saltoNaRetomadaM', 'avancoComAvisoTunelM',
        'maxRumo', 'maxRumoReta', 'maxRumoDiagnostico', 'maxRumoParado', 'confirmacaoMs', 'pedidoMs', 'avisoMs', 'chamadasEvento',
        'maxErroSalto', 'erroNovaRotaM', 'teleportes', 'alcances', 'derivaParado', 'inversoesLentas',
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
                resultados.push(await medirTrilha(trilha, variante, { capturarTrace: id === 'reta' && semente === SEMENTE_TRACE }));
            }
        }
    }
    return resultados;
}

if (require.main === module) {
    const inicio = performance.now();
    bancada().then(async resultados => {
        const controle = await medirTrilha(gerarTrilha('reta', CONTROLE_RETA), 'exata', { capturarTrace: true });
        const trace = resultados.find(r => r.trace)?.trace;
        const saida = process.argv.includes('--resumo') ? resumirBancada(resultados) : resultados;
        process.stdout.write(JSON.stringify({ duracaoMs: Math.round(performance.now() - inicio), controle, trace, resultados: saida }, null, 2) + '\n');
    }).catch(erro => {
        process.stderr.write(String(erro.stack ?? erro) + '\n');
        process.exitCode = 1;
    });
}

module.exports = { distanciaDaRota, medirTrilha, bancada, resumirBancada, medirMovimento, medirRumo, geometriaSimulada, graus, estatistica, SEMENTES };
