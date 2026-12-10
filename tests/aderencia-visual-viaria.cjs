const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/roteiro.cjs');
const g = load('src/services/geometriaNavegacao.ts');
const v = load('src/services/movimentoVisual.ts', {'./geometriaNavegacao':g});
const coords = [[-35,-8],[-34.9999,-8],[-34.9999,-7.9999],[-34.9998,-7.9999]];
const m = g.medirRota(coords);
const quadro = (metros) => g.quadroNaRota(m,metros,90);
const fix = (metros,instante,precisao=4) => ({ponto:quadro(metros).posicao,instante,precisao,velocidade:4});
test('quadro lateral pequeno e corte azul usam exatamente a mesma coordenada',()=>{
    const q = quadro(7);
    const r = g.quadroVisualCoerente({...q,posicao:{...q.posicao,latitude:q.posicao.latitude+0.00001}},m);
    const azul = g.coordenadasRestantesDoTrecho(coords,r.progresso,3);
    assert.ok(r.progresso);
    assert.equal(azul[0][0],r.posicao.longitude);
    assert.equal(azul[0][1],r.posicao.latitude);
});
test('desvio lateral real e geometria anterior não autorizam encaixe visual',()=>{
    const q = quadro(7), fora={...q,posicao:{...q.posicao,latitude:q.posicao.latitude+0.0003}};
    const r=g.quadroVisualCoerente(fora,m);
    assert.equal(r.progresso,null);
    assert.equal(r.posicao,fora.posicao);
    assert.equal(g.quadroVisualCoerente(q,g.medirRota(coords.slice())).progresso,null);
});
test('histórico segue o vértice real da curva e não a corda',()=>{
    const a=m.acumuladas[1]-3,b=m.acumuladas[1]+3;
    let h=v.adicionarHistoricoViario({trechos:[],ultimo:null},fix(a,1000),quadro(a).progresso);
    h=v.adicionarHistoricoViario(h,fix(b,2500),quadro(b).progresso);
    assert.equal(h.trechos.length,1);
    assert.equal(h.trechos[0].length,3);
    assert.equal(h.trechos[0][1][0],coords[1][0]);
    assert.equal(h.trechos[0][1][1],coords[1][1]);
});
test('incerteza interrompe histórico e recalcular preserva trechos sem fabricar ligação',()=>{
    let h=v.adicionarHistoricoViario({trechos:[],ultimo:null},fix(1,1000),quadro(1).progresso);
    h=v.adicionarHistoricoViario(h,fix(5,2000),quadro(5).progresso);
    const antes=h.trechos[0];
    h=v.adicionarHistoricoViario(h,fix(9,3000,40),null);
    h=v.adicionarHistoricoViario(h,fix(13,4000),quadro(13).progresso);
    assert.equal(h.trechos[0],antes);
    assert.equal(h.trechos[1].length,1);
    const nova=g.medirRota(coords.slice());
    h=v.adicionarHistoricoViario(h,fix(17,5000),g.quadroNaRota(nova,17,null).progresso);
    assert.equal(h.trechos[2].length,1);
});
test('histórico rejeita progresso fisicamente implausível e limita memória',()=>{
    let h={trechos:[],ultimo:null};
    const grande=g.medirRota([[-35,-8],[-34.6,-8]]);
    const f=(i)=>{const p=g.quadroNaRota(grande,i*4,null);return {p,fix:{ponto:p.posicao,instante:1000+i*1000,precisao:4,velocidade:4}}};
    for(let i=0;i<9000;i++){const a=f(i);h=v.adicionarHistoricoViario(h,a.fix,a.p.progresso);}
    assert.ok(h.trechos.reduce((s,t)=>s+t.length,0)<=v.MAX_PONTOS_HISTORICO);
    const antes=h.trechos[0];
    const salto=g.quadroNaRota(grande,41000,null);
    h=v.adicionarHistoricoViario(h,{...f(9000).fix},salto.progresso);
    assert.equal(h.trechos.at(-1).length,1);
    assert.equal(h.trechos[0],antes);
});
