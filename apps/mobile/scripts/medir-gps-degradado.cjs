const { execFileSync, spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { parseArgs } = require('node:util');
const { VERSAO, NIVEIS, FRONTEIRAS, SEMENTES, METAS, configuracoes, executar, resumir } =
    require('../tests/helpers/bancada-gps-degradado.cjs');
const { sha256, identificarAssinatura } = require('../tests/helpers/assinatura-operacao-gps.cjs');

function git(...args) {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function comparar(anterior, atual) {
    if (anterior.versao !== atual.versao || sha256(anterior.manifesto) !== sha256(atual.manifesto))
        throw new Error('A comparação exige a mesma versão, configurações e sementes.');
    const medidas = {
        visual: ['erroPosicaoM', 'erroPerpendicularM', 'saltosM', 'oscilacoesHz', 'recuperacaoVisualMs'],
        operacional: ['fixesAceitos', 'publicacoesJanela', 'directionsJanela', 'confirmacaoMs', 'pedidoMs',
            'chamadasPorEvento', 'falsosNegativos', 'falsosPositivos'],
    };
    return Object.fromEntries(Object.entries(atual.resumo.porConfiguracao).map(([chave, grupo]) => {
        const base = anterior.resumo.porConfiguracao[chave];
        return [chave, Object.fromEntries(Object.entries(medidas).map(([canal, nomes]) =>
            [canal, Object.fromEntries(nomes.map(nome => {
                const antes = base[canal][nome].p95, depois = grupo[canal][nome].p95;
                return [nome, { antes, depois, delta: antes === null || depois === null ? null : depois - antes }];
            }))]))];
    }));
}

async function principal() {
    const { values: opcoes } = parseArgs({ options: {
        commit: { type: 'string' }, cenario: { type: 'string' }, precisao: { type: 'string' },
        semente: { type: 'string' }, modo: { type: 'string' }, variante: { type: 'string' },
        resumo: { type: 'boolean' }, trace: { type: 'boolean' }, comparar: { type: 'string' },
        manifesto: { type: 'boolean' },
    } });
    const configs = configuracoes().filter(c =>
        (!opcoes.cenario || c.cenario === opcoes.cenario) && (!opcoes.modo || c.modo === opcoes.modo) &&
        (!opcoes.variante || c.variante === opcoes.variante) &&
        (opcoes.precisao === undefined || c.precisao === Number(opcoes.precisao)));
    const sementes = opcoes.semente === undefined ? SEMENTES : [Number(opcoes.semente)];
    if (!configs.length || sementes.some(s => !Number.isSafeInteger(s) || s < 0 || s > 0xFFFFFFFF))
        throw new Error('Configuração ou semente inválida. Consulte --manifesto.');
    if (opcoes.trace && (configs.length !== 1 || sementes.length !== 1 || opcoes.resumo))
        throw new Error('--trace requer exatamente uma configuração e uma semente, sem --resumo.');

    const manifesto = {
        sementes, configuracoes: configs, niveisM: NIVEIS, fronteirasM: FRONTEIRAS,
        gps: { fixMs: 650, perdaProbabilidade: 0.06, atrasoMs: [45, 254], janelaDegradadaMs: [8000, 24000] },
        visual: { quadrosMedidosPorSegundo: 30, janelaRumoMs: 300, recuperacaoErroM: 15, excedenteSaltoM: 1.5 },
        operacional: { publicacaoAteM: 35, orientacaoAteM: 50, directionsAteM: 55, motorAteM: 65,
            intervaloPublicacaoMs: 5000, controleConfirmacaoMs: METAS },
    };
    if (opcoes.manifesto) {
        process.stdout.write(JSON.stringify(manifesto, null, 2) + '\n');
        return;
    }
    const commitAvaliado = git('rev-parse', '--verify', opcoes.commit ? opcoes.commit + '^{commit}' : 'HEAD');
    if (spawnSync('git', ['diff', '--quiet', commitAvaliado, '--', 'src']).status !== 0 ||
        git('ls-files', '--others', '--exclude-standard', '--', 'src'))
        throw new Error('A pasta src deve corresponder ao commit avaliado.');
    const resultados = [];
    for (const config of configs)
        for (const semente of sementes) resultados.push(await executar(config, semente, opcoes.trace));
    const resumo = resumir(resultados);
    const relatorio = {
        versao: VERSAO, commitAvaliado, node: process.versions.node, manifesto,
        sha256Resultados: sha256(resultados),
        sha256Operacional: sha256(resultados.map(r => identificarAssinatura(r, r.semente, r.assinaturaOperacional))),
        execucoes: resultados.length, resumo,
        ...(opcoes.resumo ? {} : { resultados }),
    };
    if (opcoes.comparar) relatorio.comparacao = comparar(JSON.parse(readFileSync(opcoes.comparar, 'utf8')), relatorio);
    process.stdout.write(JSON.stringify(relatorio, null, 2) + '\n');
}

principal().catch(erro => { process.stderr.write(erro.message + '\n'); process.exitCode = 1; });
