const {isSharedImport,loadShared}=require('./shared.cjs');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const scripts = new Map();
function load(file, mocks = {}, globals = {}) {
    const fonte = fs.readFileSync(file, 'utf8');
    let compilado = scripts.get(file);
    if (compilado?.fonte !== fonte) {
        const { outputText } = ts.transpileModule(fonte, {
            compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
        });
        compilado = { fonte, script: new vm.Script(outputText) };
        scripts.set(file, compilado);
    }
    const exports = {};
    compilado.script.runInNewContext({ exports, require: name => {if(name==='expo/fetch')return mocks[name]??{fetch:globals.fetch??globalThis.fetch};if(isSharedImport(name))return loadShared(name,globals);if(name.endsWith('/useThemeRevision'))return {useThemeRevision:()=> 'light'};if(name.endsWith('/themedStyles'))return {themedStyles:factory=>factory()};if(name.endsWith('/PreferenciaAparencia'))return {PreferenciaAparencia:'Appearance'};if(name.endsWith('/ThemeContext'))return {ThemeProvider:'ThemeProvider'};
        // Execute as reexportações reais; apenas estes imports puros são autorizados.
        if (file === 'src/services/geometriaNavegacao.ts' && name === '../../../../packages/maps/index')
            return load('../../packages/maps/index.ts', {}, globals);
        if (file === 'src/services/motorNavegacao.ts' && name === '../../../../packages/navigation/index')
            return load('../../packages/navigation/index.ts', {'../maps/index.ts': mocks['./geometriaNavegacao'] ?? load('../../packages/maps/index.ts', {}, globals)}, globals);
        if (file === 'src/services/roteiroNavegacao.ts' && name === '../../../../packages/navigation/roteiro')
            return load('../../packages/navigation/roteiro.ts', {'../maps/index.ts':load('../../packages/maps/index.ts',{},globals)},globals);
        if (file === 'src/services/direcoesNavegacao.ts' && name === '../../../../packages/navigation/direcoes')
            return load('../../packages/navigation/direcoes.ts', {'../maps/index.ts':mocks['./geometriaNavegacao'] ?? load('src/services/geometriaNavegacao.ts',{},globals),'./roteiro.ts':mocks['./roteiroNavegacao'] ?? load('src/services/roteiroNavegacao.ts',{},globals)},globals);
        if (file === 'src/services/economiaDirecoes.ts' && name === '../../../../packages/navigation/economia')
            return load('../../packages/navigation/economia.ts',{},globals);
        if (!(name in mocks)) throw Error(`Import inesperado: ${name}`);
        return mocks[name];
    }, Error, Response, Headers, AbortController, setTimeout, clearTimeout, ...globals });
    return exports;
}
const passageiro = (id, latitude = -8.1, longitude = -35.1) => ({ id, nome: `Pessoa ${id}`, latitude, longitude });
const ponto = (tipo, nome, latitude, longitude, paradaId = null, passageiros = []) => ({ tipo, nome, latitude, longitude, paradaId, passageiros });
function fixture(modalidade, sentido) {
    const origem = ponto('ORIGEM', `${sentido} origem`, sentido === 'IDA' ? -8 : -8.5, -35);
    const destino = ponto('DESTINO', `${sentido} destino`, sentido === 'IDA' ? -8.5 : -8, -35.5);
    if (modalidade === 'PORTA_A_PORTA') return [origem,
        ponto('INDIVIDUAL', 'Endereço do sentido', sentido === 'IDA' ? -8.2 : -8.3, -35.2, null, [passageiro(11)]), destino];
    const vazia = ponto('PARADA', 'Sem reservas', -8.1, -35.1, 11);
    const compartilhada = ponto('PARADA', 'Embarque compartilhado', -8.2, -35.2, 22, [passageiro(11), passageiro(33)]);
    const excepcional = ponto('EXCEPCIONAL', 'Exceção aprovada', -8.4, -35.4, null, [passageiro(44)]);
    // Listas representam respostas já ordenadas pelo backend, nunca ordenadas pelo cliente.
    if (modalidade === 'PRIVADA_PARADAS') return sentido === 'IDA' ? [origem, vazia, compartilhada, destino] : [origem, compartilhada, vazia, destino];
    if (modalidade === 'FIXA') return sentido === 'IDA' ? [origem, vazia, compartilhada, excepcional, destino] : [origem, compartilhada, vazia, excepcional, destino];
    return sentido === 'IDA' ? [origem, excepcional, vazia, compartilhada, destino] : [origem, vazia, excepcional, compartilhada, destino];
}
function painel(pontos, viagemId = 42, sentido = 'IDA') {
    const registros = pontos.flatMap((p, ordem) => p.passageiros.map(a => ({ id: 900 + a.id, alunoId: a.id, nome: a.nome, paradaId: p.paradaId, ordem, estado: 'AGUARDANDO', versao: 0 })));
    return { referenciaId: viagemId, tipo: 'VIAGEM', sentido, registros, contadores: { esperados: registros.length } };
}
module.exports = { load, passageiro, ponto, fixture, painel };
