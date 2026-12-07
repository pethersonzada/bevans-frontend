const { CENARIOS_DEGRADADOS, degradarTrilha, gerarTrilha, metros, ponto } = require('./trilhas-gps.cjs');
const { SEMENTES, medirTrilha, medirRumo, distanciaDaRota, graus } = require('./medir-trilhas-gps.cjs');
const { assinarOperacao } = require('./assinatura-operacao-gps.cjs');

const NIVEIS = Object.freeze([60, 65, 66, 80, 100]);
const FRONTEIRAS = Object.freeze([34.99, 35, 35.01, 49.99, 50, 50.01, 54.99, 55, 55.01, 64.99, 65.01]);
const METAS = Object.freeze({ paralela: 6000, perpendicular: 3500, retorno: 3500 });
const VERSAO = 1;
const arredondar = valor => Number.isFinite(valor) ? Math.round(valor * 1000) / 1000 : null;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const coordenada = p => [p.longitude, p.latitude];

function estatistica(valores) {
    const v = valores.filter(Number.isFinite).sort((a, b) => a - b), n = v.length;
    if (!n) return { n, minimo: null, mediana: null, p95: null, maximo: null };
    return {
        n, minimo: arredondar(v[0]), mediana: arredondar((v[(n - 1) >> 1] + v[n >> 1]) / 2),
        p95: arredondar(v[Math.ceil(n * 0.95) - 1]), maximo: arredondar(v.at(-1)),
    };
}

function configuracoes() {
    return [
        ...CENARIOS_DEGRADADOS.flatMap(cenario => NIVEIS.map(precisao =>
            ({ cenario, precisao, modo: 'degradado', variante: 'exata' }))),
        ...FRONTEIRAS.map(precisao => ({
            cenario: precisao >= 54.99 && precisao <= 55.01 ? 'perpendicular' : 'reta',
            precisao, modo: 'fronteira', variante: 'exata',
        })),
        ...Object.keys(METAS).flatMap(cenario => ['exata', 'imperfeita'].map(variante =>
            ({ cenario, precisao: null, modo: 'controle', variante }))),
    ];
}

function medirVisual(trilha, canais) {
    const [inicio, fim] = trilha.janelaMs ?? [0, trilha.duracaoMs + 1];
    const quadros = canais.quadros.filter(q => q.tempo >= inicio && q.tempo < fim);
    const referencia = [ponto(0, 0), ...trilha.rota].map(coordenada);
    const erroPosicaoM = [], erroPerpendicularM = [], distanciaRotaAplicadaM = [], erroRumoGraus = [];
    const saltosM = [], velocidadeVisualMs = [];
    let iGeometria = 0, geometria, oscilacoes = 0, ultimoSinal = 0, paresComSalto = 0;
    let anterior;
    for (const q of quadros) {
        while (canais.geometrias[iGeometria]?.tempo <= q.tempo) geometria = canais.geometrias[iGeometria++];
        const verdade = trilha.fisicaEm(q.tempo);
        if (q.posicao) {
            erroPosicaoM.push(dist(q.posicao, verdade));
            erroPerpendicularM.push(distanciaDaRota(q.posicao, referencia));
            if (geometria) distanciaRotaAplicadaM.push(distanciaDaRota(q.posicao, geometria.coordenadas));
        }
        if (q.rumo !== null && verdade.velocidade >= 1) erroRumoGraus.push(graus(q.rumo, verdade.rumo));
        if (anterior?.posicao && q.posicao) {
            const dt = (q.tempo - anterior.tempo) / 1000;
            const distancia = dist(anterior.posicao, q.posicao);
            saltosM.push(distancia);
            velocidadeVisualMs.push(distancia / dt);
            if (distancia > dist(trilha.fisicaEm(anterior.tempo), verdade) + 1.5) paresComSalto++;
        }
        if (q.rumo !== null && anterior?.rumo != null) {
            const giro = ((q.rumo - anterior.rumo + 540) % 360) - 180;
            if (Math.abs(giro) >= 0.5) {
                if (ultimoSinal && Math.sign(giro) !== ultimoSinal) oscilacoes++;
                ultimoSinal = Math.sign(giro);
            }
        } else ultimoSinal = 0;
        anterior = q;
    }
    const intervaloS = ((quadros.at(-1)?.tempo ?? 0) - (quadros[0]?.tempo ?? 0)) / 1000;
    const rumo = medirRumo(trilha, quadros);
    const fimPerda = trilha.perdaProgramada?.[1];
    const primeiroFix = fimPerda == null ? null : canais.fixes.find(f => f.observadoEm >= fimPerda && f.motivo === 'ok');
    const recuperado = primeiroFix && canais.quadros.find(q => q.tempo >= primeiroFix.recebidoEm && q.posicao &&
        dist(q.posicao, trilha.fisicaEm(q.tempo)) <= 15);
    return {
        erroPosicaoM: estatistica(erroPosicaoM), erroPerpendicularM: estatistica(erroPerpendicularM),
        distanciaRotaAplicadaM: estatistica(distanciaRotaAplicadaM), erroRumoGraus: estatistica(erroRumoGraus),
        saltosM: estatistica(saltosM), velocidadeVisualMs: estatistica(velocidadeVisualMs),
        maxRumo300msGrausS: rumo.janelasRumo ? arredondar(rumo.maxRumo) : null, inversoesLentas: rumo.inversoesLentas,
        oscilacoesHz: intervaloS > 0 && rumo.janelasRumo ? arredondar(oscilacoes / intervaloS) : null,
        paresComSalto, quadrosSemPosicao: quadros.length - erroPosicaoM.length, quadros: quadros.length,
        recuperacaoVisualMs: recuperado ? recuperado.tempo - fimPerda : null,
    };
}

function medirOperacao(trilha, canais) {
    const [inicio, fim] = trilha.janelaMs ?? [0, trilha.duracaoMs + 1];
    const emJanela = tempo => tempo >= inicio && tempo < fim;
    const aceitos = canais.fixes.filter(f => f.motivo === 'ok');
    const porInstante = new Map(aceitos.map(f => [f.observadoEm, f]));
    const reconectouEm = trilha.rede?.find(e => e.online)?.tempo;
    const violacoes = [], observacoesD04 = [];
    const saidas = (eventos, tipo, limite) => eventos.map(evento => {
        const observadoEm = Date.parse(evento.observadoEm) - canais.inicio;
        const precisao = evento.precisao ?? evento.accuracy;
        const { tempo, online } = evento;
        const fix = porInstante.get(observadoEm);
        const corresponde = fix && fix.recebidoEm <= tempo && precisao === fix.precisao &&
            evento.latitude === fix.coordenada.latitude && evento.longitude === fix.coordenada.longitude;
        const valida = corresponde && precisao <= limite && online && tempo - observadoEm < 5000;
        if (!valida) violacoes.push({ tipo, tempo, observadoEm, precisao, motivo: 'origem-nao-operacional' });
        if (tipo === 'publicacao' && reconectouEm != null && tempo >= reconectouEm && observadoEm < reconectouEm && fix) {
            const ocorrido = { tipo, tempo, observadoEm, recebidoEm: fix.recebidoEm, precisao };
            if (fix.recebidoEm < reconectouEm) violacoes.push({ ...ocorrido, motivo: 'replay-de-fix-recebido-offline' });
            else if (valida) observacoesD04.push({ ...ocorrido, motivo: 'fix-observado-antes-da-reconexao' });
        }
        return { tempo, observadoEm, recebidoEm: fix?.recebidoEm ?? null, precisao, online, corresponde: Boolean(corresponde),
            velocidadeMs: evento.velocidade ?? evento.speed ?? null };
    });
    const publicacoes = saidas(canais.publicacoes, 'publicacao', 35);
    const pedidos = saidas(canais.pedidos, 'directions', 55);
    if (canais.estadoViagem.alterado) violacoes.push({ motivo: 'estado-da-viagem-alterado' });
    for (let i = 1; i < publicacoes.length; i++) {
        const a = publicacoes[i - 1], b = publicacoes[i];
        if (b.tempo - a.tempo < 5000 || b.observadoEm <= a.observadoEm)
            violacoes.push({ tipo: 'publicacao', tempo: b.tempo, motivo: 'cadencia-ou-ordem' });
    }
    let ultimoAceito = -Infinity;
    for (const fix of aceitos) {
        if (fix.observadoEm <= ultimoAceito)
            violacoes.push({ tipo: 'fix', tempo: fix.recebidoEm, motivo: 'aceite-fora-de-ordem' });
        ultimoAceito = Math.max(ultimoAceito, fix.observadoEm);
    }
    const inicioEvento = trilha.eventoMs;
    const fimEvento = trilha.fimEventoMs ?? trilha.duracaoMs + 1;
    const duranteDesvio = tempo => inicioEvento !== null && tempo >= inicioEvento && tempo < fimEvento;
    const confirmacao = canais.confirmacoes.find(e => duranteDesvio(e.tempo));
    const consulta = confirmacao && pedidos.find(e => e.tempo >= confirmacao.tempo && duranteDesvio(e.tempo));
    const janela = canais.fixes.filter(f => emJanela(f.observadoEm));
    const motivosRejeicao = {};
    const porPrecisao = {};
    for (const f of janela) {
        const dados = trilha.janelaMs && (porPrecisao[f.precisao] ??= { aceitos: 0, rejeitados: 0, semDiagnostico: 0 });
        if (f.motivo === 'ok') { if (dados) dados.aceitos++; }
        else if (f.motivo === null) { if (dados) dados.semDiagnostico++; }
        else {
            if (dados) dados.rejeitados++;
            motivosRejeicao[f.motivo] = (motivosRejeicao[f.motivo] ?? 0) + 1;
        }
    }
    const fimPerda = trilha.perdaProgramada?.[1];
    const primeiroFix = fimPerda == null ? null : aceitos.find(f => f.observadoEm >= fimPerda);
    const orientacaoDegradada = (canais.confiancas ?? []).filter(c => emJanela(c.observadoEm) && c.motivo === 'precisao');
    return {
        fixesRecebidos: janela.length, fixesAceitos: janela.filter(f => f.motivo === 'ok').length,
        fixesRejeitados: janela.filter(f => f.motivo && f.motivo !== 'ok').length,
        fixesSemDiagnostico: janela.filter(f => f.motivo === null).length,
        porPrecisao, motivosRejeicao, sinaisOrientacaoDegradada: orientacaoDegradada.length,
        velocidadeAceitaMs: estatistica(janela.filter(f => f.motivo === 'ok').map(f => f.velocidade)),
        publicacoes: publicacoes.length, directions: pedidos.length,
        publicacoesJanela: publicacoes.filter(p => emJanela(p.observadoEm)).length,
        directionsJanela: pedidos.filter(p => emJanela(p.observadoEm)).length,
        confirmacoes: canais.confirmacoes.length,
        falsosPositivos: canais.confirmacoes.filter(e => !duranteDesvio(e.tempo)).length,
        falsosNegativos: inicioEvento === null ? null : Number(!confirmacao),
        confirmacaoMs: confirmacao ? confirmacao.tempo - inicioEvento : null,
        pedidoMs: consulta ? consulta.tempo - confirmacao.tempo : null,
        chamadasPorEvento: inicioEvento === null ? null : pedidos.slice(1).filter(p => duranteDesvio(p.tempo)).length,
        recuperacaoOperacionalMs: primeiroFix ? primeiroFix.recebidoEm - fimPerda : null,
        primeiraPublicacaoAposReconexaoMs: reconectouEm == null ? null :
            (publicacoes.find(p => p.tempo >= reconectouEm)?.tempo ?? Infinity) - reconectouEm,
        replaysAposReconexao: violacoes.filter(v => v.motivo === 'replay-de-fix-recebido-offline').length,
        entreguesAposReconexao: observacoesD04.length,
        observacoesD04, violacoes,
        evidencias: { publicacoes, pedidos, confirmacoes: canais.confirmacoes, confiancas: canais.confiancas,
            estadoViagem: canais.estadoViagem },
    };
}

async function executar(config, semente, trace = false) {
    const { cenario, precisao, modo, variante } = config;
    const trilha = modo === 'controle' ? gerarTrilha(cenario, { semente }) : degradarTrilha(cenario, precisao, semente);
    const { canais } = await medirTrilha(trilha, variante, { observarCanais: true });
    const operacional = medirOperacao(trilha, canais);
    operacional.primeiraPublicacaoAposReconexaoMs = arredondar(operacional.primeiraPublicacaoAposReconexaoMs);
    const { evidencias, ...medidas } = operacional;
    const resultado = { ...config, semente, janelaMs: trilha.janelaMs ?? null,
        visual: medirVisual(trilha, canais), operacional: medidas, assinaturaOperacional: assinarOperacao(canais) };
    if (trace) {
        resultado.trace = {
            rede: trilha.rede ?? [],
            fixes: canais.fixes.map(({ coordenada: p, ...fix }) => ({ ...fix, posicaoM: metros(p) })),
            quadros: canais.quadros,
            ...evidencias,
        };
    }
    return resultado;
}

const METRICAS_VISUAIS = {
    erroPosicaoM: 'p95', erroPerpendicularM: 'p95', distanciaRotaAplicadaM: 'p95', erroRumoGraus: 'p95',
    saltosM: 'maximo', velocidadeVisualMs: 'p95',
    maxRumo300msGrausS: null, inversoesLentas: null, oscilacoesHz: null, paresComSalto: null,
    recuperacaoVisualMs: null, quadrosSemPosicao: null,
};
const METRICAS_OPERACIONAIS = [
    'fixesRecebidos', 'fixesAceitos', 'fixesRejeitados', 'fixesSemDiagnostico', 'sinaisOrientacaoDegradada',
    'publicacoes', 'publicacoesJanela', 'directions', 'directionsJanela',
    'confirmacoes', 'falsosPositivos', 'falsosNegativos', 'confirmacaoMs', 'pedidoMs', 'chamadasPorEvento',
    'recuperacaoOperacionalMs', 'primeiraPublicacaoAposReconexaoMs', 'replaysAposReconexao', 'entreguesAposReconexao',
];

function consolidar(resultados) {
    const contagens = Object.fromEntries(['fixesRecebidos', 'fixesAceitos', 'fixesRejeitados', 'fixesSemDiagnostico',
        'publicacoesJanela', 'directionsJanela', 'falsosPositivos', 'falsosNegativos']
        .map(chave => [chave, resultados.reduce((s, r) => s + (r.operacional[chave] ?? 0), 0)]));
    const porPrecisaoDeclarada = {};
    for (const { operacional } of resultados) {
        for (const [precisao, contadores] of Object.entries(operacional.porPrecisao)) {
            const total = porPrecisaoDeclarada[precisao] ??= { aceitos: 0, rejeitados: 0, semDiagnostico: 0 };
            for (const campo of Object.keys(total)) total[campo] += contadores[campo];
        }
    }
    return {
        execucoes: resultados.length, contagens, porPrecisaoDeclarada,
        visual: Object.fromEntries(Object.entries(METRICAS_VISUAIS).map(([chave, campo]) =>
            [chave, estatistica(resultados.map(r => campo ? r.visual[chave][campo] : r.visual[chave]))])),
        operacional: {
            ...Object.fromEntries(METRICAS_OPERACIONAIS.map(chave => [chave, estatistica(resultados.map(r => r.operacional[chave]))])),
            velocidadeAceitaMs: estatistica(resultados.map(r => r.operacional.velocidadeAceitaMs.p95)),
        },
        violacoes: resultados.flatMap(({ cenario, precisao, variante, semente, operacional }) =>
            operacional.violacoes.map(v => ({ cenario, precisao, variante, semente, ...v }))),
    };
}

function resumir(resultados) {
    const grupos = new Map();
    for (const r of resultados) {
        const chave = [r.modo, r.cenario, r.precisao, r.variante].join('/');
        if (!grupos.has(chave)) grupos.set(chave, []);
        grupos.get(chave).push(r);
    }
    const porConfiguracao = Object.fromEntries([...grupos].map(([chave, grupo]) => [chave, consolidar(grupo)]));
    const controles = Object.entries(porConfiguracao).filter(([chave]) => chave.startsWith('controle/'))
        .map(([chave, { execucoes, operacional: o }]) => ({
            chave, limiteMs: METAS[chave.split('/')[1]], execucoes,
            aprovou: o.confirmacaoMs.n === execucoes && o.confirmacaoMs.p95 <= METAS[chave.split('/')[1]] &&
                o.pedidoMs.n === execucoes && o.pedidoMs.maximo === 0 && o.chamadasPorEvento.minimo === 1 &&
                o.chamadasPorEvento.maximo === 1 && o.falsosPositivos.maximo === 0,
        }));
    return {
        porPrecisao: Object.fromEntries(NIVEIS.map(p => [p, consolidar(resultados.filter(r => r.modo === 'degradado' && r.precisao === p))])),
        porConfiguracao, controles,
        totalViolacoes: Object.values(porConfiguracao).reduce((total, grupo) => total + grupo.violacoes.length, 0),
    };
}

module.exports = { VERSAO, NIVEIS, FRONTEIRAS, SEMENTES, METAS, configuracoes, executar, resumir, estatistica, medirOperacao };
