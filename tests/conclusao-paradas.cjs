const { test } = require('node:test'), assert = require('node:assert/strict');
const { load, fixture, painel } = require('./helpers/roteiro.cjs');
const { harness, nodes, flush, r } = require('./helpers/mapa.cjs');
const c = load('src/services/conclusaoParada.ts', { './roteiroNavegacao': r });
const botao = h => h.botaoConclusao();
const texto = h => nodes(h.detalhes()).filter(n => n.type === 'Text').map(n => [n.props.children].flat(Infinity).join('')).join('\n').replace(/Próxima parada\n/g, 'Próxima parada: ').replace(/Destino final\n/g, 'Destino final: ');
const key = (viagemId = 42) => r.chaveCacheRoteiro('visitadas', { usuarioId: 'driver', turmaId: 7, viagemId, sentido: 'IDA' });
const saved = h => JSON.parse(h.storage.get(key()) || '{"chaves":[]}').chaves;
const start = async options => { const h = harness(options); h.render(); await flush(); h.render(); return h; };
const chegar = (h, p, options) => { h.tick(p, options); h.tick(p, options); return botao(h); };

test('chegada distingue distância, proximidade e chegada sem criar conclusão', () => {
    let state = c.atualizarChegada(null, 'a', 100, 5, 0, 100000, 100000);
    assert.equal(state.situacao, 'DISTANTE');
    state = c.atualizarChegada(state, 'a', 60, 5, 0, 102000, 102000);
    assert.equal(state.situacao, 'PROXIMO');
    state = c.atualizarChegada(state, 'a', 10, 5, 0, 104000, 104000);
    assert.equal(state.situacao, 'PROXIMO');
    state = c.atualizarChegada(state, 'a', 10, 5, 0, 106000, 106000);
    assert.equal(state.situacao, 'CHEGOU');
    assert.equal(c.chegadaAtual(state, 'a', 110000), true);
    assert.equal(c.chegadaAtual(state, 'b', 110000), false);
    assert.equal(c.chegadaAtual(state, 'a', 122000), false);
    assert.equal(c.atualizarChegada(state, 'b', 10, 5, 0, 108000, 108000).situacao, 'PROXIMO');
});

test('leituras ruins, repetidas, antigas ou em movimento não autorizam chegada', () => {
    for (const [precisao, velocidade, timestamp, agora] of [[100, 0, 100000, 100000], [-1, 0, 100000, 100000], [5, 18, 100000, 100000],
        [5, Infinity, 100000, 100000], [5, 0, 80000, 100000], [5, 0, 101000, 100000]]) {
        const state = c.atualizarChegada(null, 'a', 5, precisao, velocidade, timestamp, agora);
        assert.notEqual(c.atualizarChegada(state, 'a', 5, precisao, velocidade, timestamp, agora).situacao, 'CHEGOU');
    }
    const primeiro = c.atualizarChegada(null, 'a', 0, 5, 0, 100000, 100000);
    assert.notEqual(c.atualizarChegada(primeiro, 'a', 0, 5, 0, 100000, 100000).situacao, 'CHEGOU');
});

for (const sentido of ['IDA', 'VOLTA']) test(`${sentido}: passar devagar perto não remove parada nem escreve progresso`, async () => {
    const dados = fixture('PRIVADA_PARADAS', sentido), h = await start({ dados, sentido });
    for (const p of dados) for (let i = 0; i < 4; i++) h.tick(p, { speed: 2 });
    await flush(); assert.equal(saved(h).length, 0);
    assert.match(texto(h), new RegExp(`Próxima parada: ${dados[1].nome}`));
    assert.equal(h.requests.some(url => url.includes('/estado')), false); h.unmount();
});

test('garagem nunca exige chegada nem conclusão manual', async () => {
    const dados = fixture('FIXA', 'IDA'), h = await start({ dados });
    assert.deepEqual(h.direcoes[0].slice(1), dados.slice(1).map(p => [p.longitude, p.latitude]));
    assert.match(texto(h), new RegExp(`Próxima parada: ${dados[1].nome}`));
    assert.equal(saved(h).length, 0); h.unmount();
});

test('dois pontos coincidentes exigem duas ações distintas; callback antigo não conclui o seguinte', async () => {
    const dados = fixture('PRIVADA_PARADAS', 'IDA'); dados[2].latitude = dados[1].latitude; dados[2].longitude = dados[1].longitude;
    const h = await start({ dados, estados: { 11: 'NAO_EMBARCOU', 33: 'NAO_EMBARCOU' } }), first = chegar(h, dados[1]).props.onPress;
    first(); first(); await flush(); assert.equal(saved(h).length, 1);
    assert.equal(botao(h).props.disabled, true);
    chegar(h, dados[2]); first(); await flush(); assert.equal(saved(h).length, 1);
    await botao(h).props.onPress(); await flush(); assert.equal(saved(h).length, 2); h.unmount();
});

test('passageiro aguardando bloqueia conclusão e acesso ao controle não inventa confirmação', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA'), h = await start({ dados });
    const button = chegar(h, dados[1]); assert.equal(button.props.disabled, true);
    assert.match(texto(h), /Pessoa 11\nAguardando/); assert.match(texto(h), /Há passageiros aguardando/);
    await button.props.onPress(); await flush(); assert.equal(saved(h).length, 0);
    nodes(h.detalhes()).find(n => n.props.accessibilityLabel === 'Controle de embarque').props.onPress();
    assert.equal(h.paths[0].pathname, '/controle-viagem'); assert.equal(h.paths[0].params.id, '42');
    assert.equal(h.requests.some(url => url.includes('/estado')), false); h.unmount();
});

test('embarque compartilhado só libera depois de todos os registros oficiais resolvidos', async () => {
    const dados = fixture('PRIVADA_PARADAS', 'IDA'), h = await start({ dados });
     await h.concluir(dados[1]); chegar(h, dados[2]);
    await h.confirmar(11, 'EMBARCADO'); await h.refresh();
    assert.equal(botao(h).props.disabled, true); assert.equal(saved(h).length, 1);
    await h.confirmar(33, 'NAO_EMBARCOU'); await h.refresh();
    assert.match(texto(h), /Pessoa 11\nEmbarcado/); assert.match(texto(h), /Pessoa 33\nNão embarcou/);
    await h.concluir(dados[2]); assert.equal(saved(h).length, 2); h.unmount();
});

for (const estado of ['NAO_EMBARCOU', 'DESEMBARCADO']) test(`ponto individual com ${estado} respeita estado oficial e exige conclusão manual`, async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA'), h = await start({ dados, estados: { 11: estado } });
     chegar(h, dados[1]); assert.equal(saved(h).length, 0);
    await botao(h).props.onPress(); await flush(); assert.equal(saved(h).length, 1);
    assert.equal(h.requests.some(url => url.includes('/estado')), false); h.unmount();
});

test('destino exige desembarques; conclusão não encerra viagem nem muda registros', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA'), h = await start({ dados, estados: { 11: 'EMBARCADO' } });
     await h.concluir(dados[1]); chegar(h, dados[2]);
    assert.equal(botao(h).props.disabled, true); assert.match(texto(h), /Confirme os desembarques/);
    await h.confirmar(11, 'DESEMBARCADO'); await h.refresh(); await h.concluir(dados[2]);
    assert.equal(saved(h).length, 2); assert.match(texto(h), /Parada concluída: IDA destino/);
    assert.equal(nodes(h.render()).find(n => n.type === 'Controls').props.distanciaRestante, 0);
    assert.equal(h.requests.some(url => /finalizar|encerrar/.test(url)), false); h.unmount();
});

test('parada sem passageiros requer ação explícita e não cria registro operacional', async () => {
    const dados = fixture('PRIVADA_PARADAS', 'IDA'), h = await start({ dados });
    assert.ok(nodes(h.detalhes()).some(n => n.type === 'Modal'), 'Detalhes acessíveis pelo rodapé antes da chegada');
    chegar(h, dados[1]); assert.equal(saved(h).length, 0); assert.match(texto(h), /Sem passageiros neste ponto/);
    await botao(h).props.onPress(); await flush(); assert.equal(saved(h).length, 1);
    assert.equal(h.requests.some(url => url.includes('/estado')), false); h.unmount();
});

test('toque duplo serializa consulta e só conclui um ponto', async () => {
    const dados = fixture('FIXA', 'IDA'), h = await start({ dados });
    const click = chegar(h, dados[1]).props.onPress, before = h.requests.length;
    click(); click(); assert.equal(botao(h).props.accessibilityState.busy, true); await flush();
    assert.equal(saved(h).length, 1); assert.equal(h.requests.length - before, 2); h.unmount();
});

test('GPS impreciso, velocidade desconhecida e chegada expirada mantêm o ponto pendente', async () => {
    const dados = fixture('FIXA', 'IDA'), h = await start({ dados });
    for (const options of [{ accuracy: 100 }, { speed: null }, { timestamp: 1 }, { speed: 3 }]) {
        assert.equal(chegar(h, dados[1], options).props.disabled, true);
    }
    const click = chegar(h, dados[1]).props.onPress; h.advance(16000); await click(); await flush();
    assert.equal(saved(h).length, 0); h.unmount();
});

test('offline bloqueia a conclusão; reconexão revalida sem avançar automaticamente', async () => {
    const dados = fixture('FIXA', 'IDA'), h = await start({ dados }); const click = chegar(h, dados[1]).props.onPress;
    h.setOnline(false); assert.equal(botao(h).props.disabled, true); await click(); await flush();
    assert.equal(saved(h).length, 0); h.setOnline(true); await h.refresh(); assert.equal(saved(h).length, 0);
    await h.concluir(dados[1]); assert.equal(saved(h).length, 1); h.unmount();
});

test('falha de confirmação operacional mantém passageiro aguardando e ponto pendente', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA'), h = await start({ dados });
    h.setConfirmationError(503); await assert.rejects(h.confirmar(11, 'EMBARCADO')); await h.refresh();
    chegar(h, dados[1]); assert.equal(botao(h).props.disabled, true); assert.equal(saved(h).length, 0);
    assert.equal(h.official.registros[0].estado, 'AGUARDANDO'); h.unmount();
});

for (const status of [403, 409, 503]) test(`falha HTTP ${status} na conferência final não salva nem avança`, async () => {
    const dados = fixture('FIXA', 'IDA'), h = await start({ dados }); const click = chegar(h, dados[1]).props.onPress;
    h.setPainelError(status); await click(); await flush(); assert.equal(saved(h).length, 0);
    assert.equal(botao(h).props.disabled, true); assert.doesNotMatch(texto(h), /Parada concluída/); h.unmount();
});

test('falha ao persistir conclusão mantém o ponto pendente e permite nova tentativa segura', async () => {
    const dados = fixture('FIXA', 'IDA'), h = await start({ dados, storageFailure: true });
    await chegar(h, dados[1]).props.onPress(); await flush(); assert.equal(saved(h).length, 0);
    assert.match(texto(h), /Falha ao salvar conclusão/); assert.match(texto(h), new RegExp(`Próxima parada: ${dados[1].nome}`)); h.unmount();
});

test('reinício não restaura chegada GPS e ignora cache v4 e v5 sem confirmação explícita', async () => {
    const dados = fixture('FIXA', 'IDA'), pontos = r.validarRoteiroOperacional(dados), execucao = { usuarioId: 'driver', turmaId: 7, viagemId: 42, sentido: 'IDA' };
    const storage = new Map(), assinatura = r.assinaturaRoteiro(execucao, pontos);
    storage.set(key().replace(':v5:', ':v4:'), JSON.stringify({ assinatura, chaves: pontos.map(p => p.chave) }));
    storage.set(key(), JSON.stringify({ assinatura, chaves: pontos.map(p => p.chave) }));
    const h = await start({ dados, storage }); assert.deepEqual(h.direcoes[0].slice(1), dados.slice(1).map(p => [p.longitude, p.latitude]));
    chegar(h, dados[1]); h.unmount(); const retomada = await start({ dados });
    assert.equal(botao(retomada).props.disabled, true); assert.match(texto(retomada), new RegExp(`Próxima parada: ${dados[1].nome}`)); retomada.unmount();
});

test('correção concorrente para aguardando reabre ponto concluído e mantém todo o sufixo no recálculo', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA'), h = await start({ dados, estados: { 11: 'EMBARCADO' } });
     await h.concluir(dados[1]); h.setEstado(11, 'AGUARDANDO'); await h.refresh();
    assert.deepEqual(h.direcoes.at(-1).slice(1), dados.slice(1).map(p => [p.longitude, p.latitude]));
    assert.match(texto(h), /parada voltou a ficar pendente/);
    h.unmount(); const retomada = await start({ dados, storage: h.storage });
    assert.deepEqual(retomada.direcoes[0].slice(1), dados.slice(1).map(p => [p.longitude, p.latitude])); retomada.unmount();
});

test('estado alterado entre exibição e clique é conferido novamente antes da conclusão', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA'), h = await start({ dados, estados: { 11: 'EMBARCADO' } });
     const click = chegar(h, dados[1]).props.onPress; h.setEstado(11, 'AGUARDANDO');
    await click(); await flush(); assert.equal(saved(h).length, 0); assert.equal(botao(h).props.disabled, true); h.unmount();
});

test('troca de execução antes do clique bloqueia conclusão da execução anterior', async () => {
    const dados = fixture('FIXA', 'IDA'), h = await start({ dados }); const click = chegar(h, dados[1]).props.onPress;
    h.setViagemId(43); await click(); await flush(); assert.equal(saved(h).length, 0); assert.match(texto(h), /execução da viagem mudou/); h.unmount();
});

test('desvio após passar perto recalcula incluindo o mesmo ponto não concluído', async () => {
    const dados = fixture('FIXA', 'IDA'), h = await start({ dados }); chegar(h, dados[1]);
    h.tick({ latitude: -9, longitude: -36 }); h.tick({ latitude: -9, longitude: -36 }, { advance: 2200 }); h.tick({ latitude: -9, longitude: -36 }, { advance: 2200 }); h.tick({ latitude: -9, longitude: -36 }, { advance: 2200 }); h.tick({ latitude: -9, longitude: -36 }, { advance: 2200 }); h.tick({ latitude: -9, longitude: -36 }, { advance: 2200 }); await flush();
    assert.deepEqual(h.direcoes.at(-1).slice(1), dados.slice(1).map(p => [p.longitude, p.latitude])); assert.equal(saved(h).length, 0); h.unmount();
});

test('conclusão aguardando consulta não avança depois de sair do mapa', async () => {
    let aguardar = false, concluir;
    const dados = fixture('FIXA', 'IDA'), h = await start({ dados, panelHandler: p => !aguardar ? Response.json(p) : new Promise(resolve => { concluir = () => resolve(Response.json(p)); }) });
    const click = chegar(h, dados[1]).props.onPress; aguardar = true; click(); await flush(); h.blur(); concluir(); await flush();
    assert.equal(saved(h).length, 0);
    h.tick(dados[1]); h.tick(dados[1]); h.focus(); assert.equal(botao(h).props.disabled, true); h.unmount();
});

for (const mudanca of ['GPS distante', 'rede perdida', 'posição expirada']) test(`${mudanca} durante a consulta final impede a conclusão`, async () => {
    let aguardar = false, concluir;
    const dados = fixture('FIXA', 'IDA'), h = await start({ dados, panelHandler: p => !aguardar ? Response.json(p) : new Promise(resolve => { concluir = () => resolve(Response.json(p)); }) });
    const click = chegar(h, dados[1]).props.onPress; aguardar = true; click(); await flush();
    if (mudanca === 'GPS distante') h.tick({ latitude: -9, longitude: -36 });
    if (mudanca === 'rede perdida') h.setOnline(false);
    if (mudanca === 'posição expirada') h.advance(16000);
    concluir(); await flush(); assert.equal(saved(h).length, 0); assert.doesNotMatch(texto(h), /Parada concluída/); h.unmount();
});

test('recálculo anterior à correção operacional não oculta ponto reaberto', async () => {
    let concluir;
    const response = coords => Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: coords }, legs: coords.slice(1).map(() => ({ steps: [] })) }], waypoints: coords.map(location => ({ location })) });
    const dados = fixture('PORTA_A_PORTA', 'IDA'), h = await start({ dados, estados: { 11: 'EMBARCADO' },
        mapboxHandler: (coords, n) => n === 2 ? new Promise(resolve => { concluir = () => resolve(response(coords)); }) : response(coords) });
     await h.concluir(dados[1]);
    h.tick({ latitude: -9, longitude: -36 }); h.tick({ latitude: -9, longitude: -36 }, { advance: 2200 }); h.tick({ latitude: -9, longitude: -36 }, { advance: 2200 }); h.tick({ latitude: -9, longitude: -36 }, { advance: 2200 }); h.tick({ latitude: -9, longitude: -36 }, { advance: 2200 }); h.tick({ latitude: -9, longitude: -36 }, { advance: 2200 }); await flush();
    h.setEstado(11, 'AGUARDANDO'); await h.refresh(); assert.equal(saved(h).length, 0);
    concluir(); await flush();
    assert.deepEqual(h.direcoes.at(-1).slice(1), dados.slice(1).map(p => [p.longitude, p.latitude]));
    assert.ok([...h.storage.keys()].every(k => !k.includes(':geometria:')));
    assert.match(texto(h), /Próxima parada: Endereço do sentido/); h.unmount();
});

test('validação do painel rejeita estados e versões desconhecidos em vez de liberar embarques', () => {
    const pontos = r.validarRoteiroOperacional(fixture('FIXA', 'IDA'));
    for (const alterar of [p => p.registros[0].estado = 'CONFIRMADO', p => p.registros[0].versao = -1, p => p.registros[0].id = 0]) {
        const p = painel(pontos); alterar(p); assert.throws(() => c.conferirPainelParadas(pontos, p, 42, 'IDA'));
    }
});

test('VOLTA conclui cada ponto explicitamente na sequência oficial, incluindo compartilhada, vazia e destino', async () => {
    const dados = fixture('FIXA', 'VOLTA'), h = await start({ dados, sentido: 'VOLTA', estados: { 11: 'NAO_EMBARCOU', 33: 'NAO_EMBARCOU', 44: 'NAO_EMBARCOU' } });
    const cacheKey = r.chaveCacheRoteiro('visitadas', { usuarioId: 'driver', turmaId: 7, viagemId: 42, sentido: 'VOLTA' });
    for (const [i, ponto] of dados.slice(1).entries()) {
        chegar(h, ponto); assert.equal(JSON.parse(h.storage.get(cacheKey) || '{"chaves":[]}').chaves.length, i);
        await botao(h).props.onPress(); await flush();
        assert.equal(JSON.parse(h.storage.get(cacheKey)).chaves.length, i + 1);
    }
    assert.deepEqual(JSON.parse(h.storage.get(cacheKey)).chaves, r.validarRoteiroOperacional(dados).slice(1).map(p => p.chave)); h.unmount();
});

const linhaAtiva = h => nodes(h.render()).find(n => n.props.id === 'navegacaoVisualSource')?.props.shape.features
    .find(f => f.properties.tipo === 'rota-atual');

test('IDA privada: confirmar todos os embarques navega ao destino sem segundo clique nem encerramento', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA'), options = { dados, statusCampos: { modalidade: 'PRIVADA' } };
    const h = await start(options);
    chegar(h, dados[1]); await flush();
    await h.confirmar(11, 'EMBARCADO'); await h.refresh();
    assert.equal(h.direcoes.length, 1);
    assert.ok(linhaAtiva(h));
    assert.match(texto(h), /Destino final: IDA destino/);
    assert.equal(h.requests.some(url => /finalizar|encerrar/.test(url)), false);
    h.unmount();
    const retomada = await start({ ...options, estados: { 11: 'EMBARCADO' } });
    assert.deepEqual(retomada.direcoes[0].slice(1), [[dados[2].longitude, dados[2].latitude]]);
    assert.match(texto(retomada), /Destino final: IDA destino/);
    retomada.setEstado(11, 'AGUARDANDO'); await retomada.refresh();
    assert.deepEqual(retomada.direcoes.at(-1).slice(1), dados.slice(1).map(p => [p.longitude, p.latitude]));
    assert.match(texto(retomada), /Próxima parada: Endereço do sentido/); retomada.unmount();
});

test('VOLTA privada: embarque não conclui entrega; desembarque libera destino oficial', async () => {
    const dados = fixture('PORTA_A_PORTA', 'VOLTA');
    const h = await start({ dados, sentido: 'VOLTA', statusCampos: { modalidade: 'PRIVADA' } });
    await h.confirmar(11, 'EMBARCADO'); await h.refresh();
    assert.match(texto(h), /Próxima parada: Endereço do sentido/);
    assert.equal(nodes(h.render()).some(n => n.props.accessibilityLabel === 'Concluir parada'), false);
    chegar(h, dados[1]); await flush();
    await h.confirmar(11, 'DESEMBARCADO'); await h.refresh();
    assert.equal(h.direcoes.length, 1);
    assert.deepEqual(Array.from(linhaAtiva(h).geometry.coordinates.at(-1)), [dados[2].longitude, dados[2].latitude]);
    assert.ok(h.gps().diagnosticosGps.some(d => d[0] === 'transicao-parada'));
    assert.match(texto(h), /Destino final: VOLTA destino/);
    assert.equal(h.requests.some(url => /finalizar|encerrar/.test(url)), false);
    h.unmount();
});

test('IDA privada mantém paradas vazias e exige todos os passageiros de uma coleta compartilhada', async () => {
    const dados = fixture('PRIVADA_PARADAS', 'IDA');
    const h = await start({ dados, statusCampos: { modalidade: 'PRIVADA' }, estados: { 11: 'EMBARCADO' } });
    assert.match(texto(h), /Próxima parada: Sem reservas/);
    await h.concluir(dados[1]); await h.refresh();
    assert.match(texto(h), /Próxima parada: Embarque compartilhado/);
    chegar(h, dados[2]); await flush();
    await h.confirmar(33, 'NAO_EMBARCOU'); await h.refresh();
    assert.match(texto(h), /Destino final: IDA destino/);
    assert.equal(h.direcoes.length, 1);
    assert.ok(linhaAtiva(h));
    h.unmount();
});

test('mapa privado confirma embarque diretamente e finaliza IDA em uma única ação na chegada', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA');
    const h = await start({ dados, statusCampos: { modalidade: 'PRIVADA' } });
    const button = nodes(h.render()).find(n => n.props.accessibilityLabel === 'Confirmar embarque');
    assert.ok(button); assert.equal(h.paths.length, 0);
    await button.props.onPress(); await flush();
    assert.equal(h.official.registros[0].estado, 'EMBARCADO');
    assert.match(texto(h), /Destino final: IDA destino/);
    assert.equal(nodes(h.render()).some(n => n.props.accessibilityLabel === 'Concluir parada'), false);
    assert.equal(nodes(h.render()).some(n => n.props.accessibilityLabel === 'Configurações da parada'), true);
    const encerrar = () => nodes(h.render()).find(n => n.type === 'Controls').props.onEncerrarViagem();
    // Sem GPS confirmado, o toque ainda encerra a ida e registra todos os embarcados.
    const alertasAntes = h.alerts.length;
    assert.equal(nodes(h.render()).find(n => n.type === 'Controls').props.desembarqueColetivo, true);
    await h.confirmarEncerramento(encerrar);
    assert.equal(h.alerts.length, alertasAntes + 1);
    assert.equal(h.conclusoes.length, 1);
    assert.equal(h.conclusoes[0].coletivo, true);
    assert.equal(h.official.registros[0].estado, 'DESEMBARCADO');
    h.unmount();
});

test('mapa privado VOLTA confirma desembarque individual sem encerrar a viagem', async () => {
    const dados = fixture('PORTA_A_PORTA', 'VOLTA');
    const h = await start({ dados, sentido: 'VOLTA', estados: { 11: 'EMBARCADO' }, statusCampos: { modalidade: 'PRIVADA' } });
    const button = nodes(h.render()).find(n => n.props.accessibilityLabel === 'Confirmar desembarque');
    assert.ok(button); await button.props.onPress(); await flush();
    assert.equal(h.official.registros[0].estado, 'DESEMBARCADO');
    assert.match(texto(h), /Destino final: VOLTA destino/);
    assert.equal(h.requests.some(url => url.endsWith('/concluir-ida')), false);h.unmount();
});

test('VOLTA privada inicia com entregas pendentes e registra desembarque com um toque sem embarque anterior', async () => {
    const dados = fixture('PORTA_A_PORTA', 'VOLTA');
    const h = await start({ dados, sentido: 'VOLTA', statusCampos: { modalidade: 'PRIVADA' } });
    const tela = nodes(h.render());
    assert.equal(tela.some(n => String(n.props.accessibilityLabel).startsWith('Confirmar embarque')), false);
    const button = tela.find(n => n.props.accessibilityLabel === 'Confirmar desembarque');
    assert.ok(button); assert.equal(button.props.disabled, false);
    await button.props.onPress(); await flush();
    assert.equal(h.official.registros[0].estado, 'DESEMBARCADO');
    assert.equal(h.requests.filter(url => url.endsWith('/estado')).length, 1);
    assert.match(texto(h), /Destino final: VOLTA destino/);
    assert.equal(h.paths.length, 0);
    assert.equal(h.requests.some(url => url.endsWith('/concluir-ida')), false); h.unmount();
});

test('câmera segue orientação e posição física nas curvas, com recentralização manual', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA');
    const h = await start({ dados, mapboxHandler: coords => {
        const esquina = [coords[1][0], coords[0][1]];
        return Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: [coords[0], esquina, ...coords.slice(1)] }, legs: coords.slice(1).map(() => ({ steps: [] })) }], waypoints: coords.map(location => ({ location })) });
    }});
    const conferir = (gps) => {
        const tela = nodes(h.render());
        assert.equal(typeof tela.find(n => n.type === 'Controls').props.onCentralizar, 'function');
        const quadro = tela.find(n => n.props.id === 'navegacaoVisualSource').props.shape.features.find(f => f.properties.tipo === 'van');
        const camera = h.cameras.at(-1);
        assert.ok(camera);
        assert.equal(camera.heading, quadro.properties.heading);
        assert.deepEqual(Array.from(camera.centerCoordinate), gps);
        return camera.heading;
    };
    h.tick({latitude: -8.6, longitude: -35.5999}, { speed: 6, heading: 90 }); h.frame(320);
    const antes = conferir([-35.5999,-8.6]);
    h.tick({latitude: -8.5999, longitude: -35.5999}, { speed: 6, heading: 0 }); h.frame(320);
    const depois = conferir([-35.5999,-8.5999]);
    const comandos = h.cameras.length;
    nodes(h.render()).find(n => n.type === 'Controls').props.onCentralizar();
    assert.equal(h.cameras.length, comandos + 1);
    assert.equal(h.cameras.at(-1).heading, depois);
    assert.ok(Math.abs(antes - depois) > 60, `A câmera deve girar na curva: ${antes} -> ${depois}`);
    h.unmount();
});

for (const sentido of ['IDA', 'VOLTA']) test(`${sentido} privada: título com nome do passageiro não duplica o nome nem mostra estado de deslocamento redundante`, async () => {
    const dados = fixture('PORTA_A_PORTA', sentido);
    dados[1].nome = dados[1].passageiros[0].nome = 'Rafaela';
    const h = await start({ dados, sentido, statusCampos: { modalidade: 'PRIVADA' } });
    const tela = nodes(h.render());
    const textos = tela.filter(n => n.type === 'Text').map(n => [n.props.children].flat(Infinity).join(''));
    assert.equal(textos.filter(v => v === 'Rafaela').length, 1);
    assert.ok(textos.includes('1 restante'));
    assert.equal(textos.some(v => v === 'Aguardando' || v === 'Desembarque pendente'), false, 'O cabeçalho deve mostrar apenas o nome e a contagem de paradas');
    assert.equal(textos.some(v => v === 'A' || v === 'A caminho'), false);
    assert.ok(tela.some(n => n.props.accessibilityLabel === 'Configurações da parada'));
    const acao = sentido === 'IDA' ? 'Confirmar embarque' : 'Confirmar desembarque';
    assert.ok(tela.some(n => n.props.accessibilityLabel === acao && !n.props.disabled));
    assert.equal(tela.filter(n => n.props.accessibilityLabel === acao).length, 1, 'A ação não deve duplicar no cabeçalho');
    h.unmount();
});

test('modo livre persiste até recenter e visão geral não é interrompida pelo GPS',async()=>{
    const h=await start({dados:fixture('PORTA_A_PORTA','IDA')});
    const mapa=()=>nodes(h.render()).find(n=>n.type==='Map');
    const controles=()=>nodes(h.render()).find(n=>n.type==='Controls').props;
    mapa().props.onCameraChanged({gestures:{isGestureActive:true},properties:{zoom:13}});
    const antes=h.cameras.length;
    mapa().props.onCameraChanged({gestures:{isGestureActive:false},properties:{zoom:13}});
    mapa().props.onMapIdle({gestures:{isGestureActive:false},properties:{zoom:13}});
    h.advance(5000);h.tick({latitude:-8.5999,longitude:-35.5999},{speed:6,heading:45});h.frame(320);
    assert.equal(h.cameras.length,antes);assert.equal(controles().modoCamera,'LIVRE');
    controles().onAlternarCamera();assert.equal(controles().modoCamera,'ACOMPANHAMENTO');
    controles().onAlternarCamera();assert.equal(controles().modoCamera,'VISAO_GERAL');
    assert.equal(h.cameras.at(-1).zoomLevel,15.5);
    assert.equal(h.cameras.at(-1).pitch,0);
    const depois=h.cameras.length;
    h.tick({latitude:-8.5998,longitude:-35.5998},{speed:6,heading:45});h.frame(320);
    assert.equal(h.cameras.length,depois);
    controles().onCentralizar();assert.equal(controles().modoCamera,'ACOMPANHAMENTO');
    assert.equal(h.cameras.at(-1).animationDuration,2400);
    h.unmount();
});

test('novo gesto ou saída da tela cancela retorno automático pendente', async () => {
    const h = await start({dados:fixture('PORTA_A_PORTA','IDA')});
    const gesto = active => nodes(h.render()).find(n=>n.type==='Map').props.onCameraChanged({gestures:{isGestureActive:active},properties:{zoom:18}});
    gesto(true); gesto(false); gesto(true); const antes=h.cameras.length;
    h.advance(2000); assert.equal(h.cameras.length,antes);
    gesto(false); h.blur(); h.advance(2000); assert.equal(h.cameras.length,antes);
    h.unmount();
});

test('encerramento fora do raio não abre modal nem controle de viagem', async () => {
    const h=await start({dados:fixture('PORTA_A_PORTA','IDA'),estados:{11:'EMBARCADO'},statusCampos:{modalidade:'PRIVADA'}});
    h.setDistanciaConclusao(350);
    const antes=h.alerts.length;
    await h.confirmarEncerramento(nodes(h.render()).find(n=>n.type==='Controls').props.onEncerrarViagem);
    await flush();
    assert.equal(h.conclusoes.length,1);
    assert.equal(h.conclusoes[0].coletivo,true);
    assert.equal(h.official.registros[0].estado,'DESEMBARCADO');
    assert.equal(h.alerts.length,antes + 1);
    assert.equal(nodes(h.render()).some(n=>n.type==='Modal'),false);
    assert.ok(h.paths.every(p=>!JSON.stringify(p).includes('controle-viagem')));
    h.unmount();
});

test('encerramento com um toque confirma todos os embarcados e preserva ausentes', async () => {
    const dados = fixture('PRIVADA_PARADAS', 'IDA');
    const compartilhada = dados.find(p => p.passageiros.length === 2);
    compartilhada.passageiros.push({ ...compartilhada.passageiros[0], id: 44, nome: 'Pessoa 44' });
    const h = await start({ dados, statusCampos: { modalidade: 'PRIVADA' } });
    const regs = h.official.registros;
    assert.equal(regs.length, 3);
    for (const r of regs) h.setEstado(r.alunoId, 'EMBARCADO');
    // Os registros de ausência não podem virar desembarque.
    h.setEstado(regs.at(-1).alunoId, 'NAO_EMBARCOU');
    const antes = regs.map(r => r.estado);
    await h.refresh();
    h.setDistanciaConclusao(100);
    const encerrar = nodes(h.render()).find(n => n.type === 'Controls').props.onEncerrarViagem;
    await encerrar(); await encerrar();
    const confirmacoes = h.alerts.filter(a => a[0] === 'Encerrar viagem?');
    assert.equal(confirmacoes.length, 2);
    await Promise.all(confirmacoes.map(a => a[2].find(b => b.style === 'destructive').onPress()));
    await flush();
    assert.equal(h.conclusoes.length, 1);
    assert.deepEqual(regs.map(r => r.estado), antes.map(s => s === 'EMBARCADO' ? 'DESEMBARCADO' : s));
    h.unmount();
});
test('encerramento coletivo resolve aguardando como não embarcou sem abrir controle', async () => {
    const h = await start({ dados: fixture('PRIVADA_PARADAS', 'IDA'), statusCampos: { modalidade: 'PRIVADA' }, estados: {11:'EMBARCADO'} });
    const antes = h.alerts.length;
    await h.confirmarEncerramento(nodes(h.render()).find(n => n.type === 'Controls').props.onEncerrarViagem);
    await flush();
    assert.equal(h.conclusoes.length, 1);
    assert.equal(h.official.registros.find(r=>r.alunoId===11).estado,'DESEMBARCADO');
    assert.equal(h.official.registros.find(r=>r.alunoId===33).estado,'NAO_EMBARCOU');
    assert.equal(h.alerts.length, antes + 1);
    assert.ok(h.paths.every(p=>!JSON.stringify(p).includes('controle-viagem')));
    h.unmount();
});

test('confirmação distante recupera Directions desde o GPS físico', async () => {
    const dados = fixture('PORTA_A_PORTA', 'IDA');
    const h = await start({dados,statusCampos:{modalidade:'PRIVADA'}});
    const origem = h.direcoes[0][0];
    await h.confirmar(11,'EMBARCADO'); await h.refresh();
    assert.equal(h.direcoes.length,2);
    assert.deepEqual(h.direcoes[1],[origem,[dados[2].longitude,dados[2].latitude]]);
    h.unmount();
});

test('servidor autoritativo restaura progresso sem cache e registra conclusão mesmo com armazenamento indisponível', async () => {
    const dados=fixture('FIXA','IDA');
    const chaves=r.validarRoteiroOperacional(dados).slice(1).map(p=>p.chave);
    const h=await start({dados,paradasOficiais:[chaves[0]],estados:{11:'NAO_EMBARCOU',33:'NAO_EMBARCOU'},storageFailure:true});
    assert.match(texto(h),/Embarque compartilhado/);
    await h.concluir(dados[2]);
    assert.deepEqual(h.oficiais,[chaves[0],chaves[1]]);
    assert.equal(h.requests.filter(u=>u.endsWith('/paradas/conclusao')).length,1);
    h.unmount();
    const outro=await start({dados,paradasOficiais:h.oficiais,estados:{11:'NAO_EMBARCOU',33:'NAO_EMBARCOU'}});
    assert.match(texto(outro),/Exceção aprovada/);outro.unmount();
});

test('snapshot oficial vazio prevalece sobre cache antigo e rejeita prefixos adulterados',()=>{
    const dados=fixture('FIXA','IDA'),pontos=r.validarRoteiroOperacional(dados);
    const p=painel(dados);p.paradasConcluidas=[];
    assert.equal(c.restaurarConclusoes({confirmacao:'MOTORISTA',assinatura:'a',chaves:[pontos[1].chave]},'a',pontos,p).size,0);
    p.paradasConcluidas=[pontos[2].chave];
    assert.throws(()=>c.restaurarConclusoes(null,'a',pontos,p),/incompatíveis/);
});

for(const sentido of ['IDA','VOLTA']) test(`gesto individual ${sentido} usa conclusão transacional e reconcilia resposta perdida`,async()=>{
    const dados=fixture('PORTA_A_PORTA',sentido);
    const h=await start({dados,sentido,statusCampos:{modalidade:'PRIVADA'},paradasOficiais:[],confirmacaoTransacional:true,perderRespostaConfirmacao:true});
    const label=sentido==='IDA'?'Confirmar embarque':'Confirmar desembarque';
    const botao=nodes(h.render()).find(n=>n.props.accessibilityLabel===label);
    assert.ok(botao);await botao.props.onPress();await flush();await h.refresh();
    assert.equal(h.official.registros[0].estado,sentido==='IDA'?'EMBARCADO':'DESEMBARCADO');
    assert.match(texto(h),/Destino final:/);
    assert.equal(h.requests.filter(url=>url.endsWith('/estado')).length,1);
    assert.equal(h.requests.filter(url=>url.endsWith('/paradas/conclusao')).length,0);
    await botao.props.onPress();await flush();
    assert.equal(h.requests.filter(url=>url.endsWith('/estado')).length,1);
    h.unmount();
});
test('gestos compartilhados resolvem embarque e ausência explicitamente antes do avanço oficial',async()=>{
    const dados=fixture('PRIVADA_PARADAS','IDA');
    const h=await start({dados,statusCampos:{modalidade:'PRIVADA'},paradasOficiais:[r.validarRoteiroOperacional(dados)[1].chave],confirmacaoTransacional:true});
    const encontrar=label=>nodes(h.detalhes()).find(n=>n.props.accessibilityLabel===label);
    const embarque=encontrar('Confirmar embarque: Pessoa 11');
    assert.ok(embarque);await embarque.props.onPress();await flush();await h.refresh();
    assert.equal(h.official.registros.find(x=>x.alunoId===33).estado,'AGUARDANDO');
    assert.match(texto(h),/Próxima parada: Embarque compartilhado/);
    h.setOnline(false);const ausente=encontrar('Não embarcou: Pessoa 33');assert.ok(ausente?.props.disabled);
    await ausente.props.onPress();await flush();
    assert.equal(h.official.registros.find(x=>x.alunoId===33).estado,'AGUARDANDO');
    h.setOnline(true);await h.refresh();
    const permitido=encontrar('Não embarcou: Pessoa 33');assert.ok(permitido&&!permitido.props.disabled);
    await permitido.props.onPress();await flush();await h.refresh();
    assert.equal(h.official.registros.find(x=>x.alunoId===33).estado,'NAO_EMBARCOU');
    assert.match(texto(h),/Destino final:/);
    assert.equal(h.requests.filter(url=>url.endsWith('/estado')).length,2);
    assert.equal(h.requests.filter(url=>url.endsWith('/paradas/conclusao')).length,0);
    h.unmount();
});
