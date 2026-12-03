const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load } = require('./helpers/roteiro.cjs');
const { harness, nodes, flush } = require('./helpers/mapa.cjs');
const { layoutNavegacao } = load('src/styles/layoutNavegacao.ts');

test('orientação nativa permite rotação nas telas autenticadas do motorista', () => {
    assert.match(fs.readFileSync('app.config.js','utf8'), /orientation: "default"/);
    const root = fs.readFileSync('src/app/_layout.tsx','utf8');
    assert.match(root, /const motorista = signedIn && user.tipo === 'MOTORISTA'/);
    assert.match(root, /orientation: motorista \? 'default' : 'portrait_up'/);
    assert.match(root, /name="mapa"/);
    assert.match(root, /name="home-passageiro" options=\{\{ orientation: 'portrait_up' \}\}/);
});

test('paisagem reserva maior parte para mapa e respeita recortes dos dois lados', () => {
    for (const [width,height] of [[568,320],[740,360],[844,390],[1280,800]]) {
        for (const left of [0,32]) {
            const insets = {left,right:32-left,top:12,bottom:20};
            const l = layoutNavegacao(width,height,insets,120);
            assert.equal(l.paisagem,true);
            assert.ok(l.larguraPainel <= (width-32)*0.4);
            assert.ok(width-l.inicioMapa-insets.right > l.larguraPainel);
            assert.ok(l.paddingCamera.paddingTop + l.paddingCamera.paddingBottom < height);
            assert.equal(l.paddingCamera.paddingLeft,0);
        }
    }
    const vertical = layoutNavegacao(390,844,{top:0,bottom:0,left:0,right:0});
    assert.equal(vertical.paisagem,false);
    assert.equal(vertical.paddingCamera.paddingTop,400);
    assert.equal(vertical.inicioMapa,0);
});

test('rotacionar durante viagem preserva GPS, consultas, mapa e comandos', async () => {
    const h = harness();
    h.render(); await flush();
    const inicial = h.render();
    assert.ok(nodes(inicial).some(n => n.type === 'Map'));
    const gps = h.gps().inscricoesGps;
    const requests = h.requests.length;
    const direcoes = h.direcoes.length;
    const horizontal = h.rotacionar(844,390,{left:24,right:8,bottom:16});
    const mapa = nodes(horizontal).find(n=>n.type==='Map');
    assert.ok(mapa.props.style[1].marginLeft > 0);
    assert.ok(nodes(horizontal).find(n=>n.type==='Maneuver').props.larguraPaisagem > 0);
    assert.ok(nodes(horizontal).find(n=>n.type==='Controls').props.inicioPaisagem > 0);
    for (const label of ['Centralizar na van','Aumentar zoom','Diminuir zoom','Encerrar viagem'])
        assert.ok(nodes(horizontal).some(n=>n.props?.accessibilityLabel===label),label);
    assert.ok(h.cameras.at(-1).padding.paddingTop < 100);
    const vertical = h.rotacionar(390,844);
    assert.equal(nodes(vertical).find(n=>n.type==='Maneuver').props.larguraPaisagem,undefined);
    assert.equal(h.cameras.at(-1).padding.paddingTop,400);
    assert.equal(h.gps().inscricoesGps,gps);
    assert.equal(h.requests.length,requests);
    assert.equal(h.direcoes.length,direcoes);
    h.unmount();
});
