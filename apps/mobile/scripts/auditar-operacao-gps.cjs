const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');
const { sha256, assinarOperacao, identificarAssinatura } = require('../tests/helpers/assinatura-operacao-gps.cjs');

async function principal() {
    if (process.argv.length !== 3) throw new Error('Informe o diretório da revisão que será auditada.');
    process.chdir(process.argv[2]);
    const commitAvaliado = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    execFileSync('git', ['diff', '--exit-code', 'HEAD', '--', 'src'], { stdio: 'ignore' });
    const { configuracoes, SEMENTES } = require(resolve('tests/helpers/bancada-gps-degradado.cjs'));
    const { gerarTrilha, degradarTrilha } = require(resolve('tests/helpers/trilhas-gps.cjs'));
    const { medirTrilha } = require(resolve('tests/helpers/medir-trilhas-gps.cjs'));
    const resultados = [];
    for (const config of configuracoes()) {
        for (const semente of SEMENTES) {
            const { cenario, precisao, modo, variante } = config;
            const trilha = modo === 'controle' ? gerarTrilha(cenario, { semente }) : degradarTrilha(cenario, precisao, semente);
            const { canais } = await medirTrilha(trilha, variante, { observarCanais: true });
            resultados.push(identificarAssinatura(config, semente, assinarOperacao(canais)));
        }
    }
    process.stdout.write(JSON.stringify({ commitAvaliado, sha256Operacional: sha256(resultados), resultados }) + '\n');
}

principal().catch(erro => { process.stderr.write(erro.message + '\n'); process.exitCode = 1; });
