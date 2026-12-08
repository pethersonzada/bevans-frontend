const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/roteiro.cjs');
const geo = load('src/services/geometriaNavegacao.ts');
const motor = load('src/services/motorNavegacao.ts', { './geometriaNavegacao': geo });
const ponto = (x, y) => ({ longitude: -35.6 + x / 110100, latitude: -8.6 + y / 111120 });
const coords = (x,y) => [ponto(x,y).longitude,ponto(x,y).latitude];
const janela = (y=0) => ({ medidas: geo.medirRota([coords(0,y),coords(3000,y)]), inicio:0, fim:1 });
function replay(precisao, kmh, lateral, segundos=120) {
    const m=motor.criarMotorNavegacao(), d=motor.criarDetectorRecalculo(), w=motor.criarWatchdogOrientacao();
    let primeira=null, orientados=0, aceitos=0, eventos=0;
    const rota=janela();
    for(let t=0;t<=segundos;t++){
        const agora=100000+t*1000, speed=kmh/3.6;
        const res=m.processar({timestamp:agora,coords:{...ponto(t*speed,lateral),accuracy:precisao,speed,heading:90}},agora,rota);
        if(typeof res==='string')continue;
        aceitos++;
        if(res.orientacao)orientados++;
        if(d.avaliar(res.amostra,rota,res.movimento).novo)eventos++;
        if(w.avaliar(res.amostra,res.movimento,!res.orientacao,agora)&&primeira===null)primeira=t;
    }
    return {primeira,orientados,aceitos,eventos};
}
test('contraexemplos da auditoria: 121 fixes, zona cega e trânsito lento sinalizam recuperação',()=>{
    for(const [a,v,l,limite] of [[45,18,40,25],[55,18,45,30],[45,5,40,35]]){
        const r=replay(a,v,l);
        assert.equal(r.aceitos,121);
        assert.equal(r.orientados,0);
        assert.equal(r.eventos,0);
        assert.ok(r.primeira!==null&&r.primeira<=limite,JSON.stringify(r));
    }
});
test('watchdog não promove GPS de 55 m a orientação e não consulta acima de 55 m',()=>{
    for(const a of [56,60,65]) {
        const r=replay(a,18,45);
        assert.equal(r.aceitos,121);
        assert.equal(r.orientados,0);
        assert.equal(r.primeira,null);
    }
});
test('geometria candidata exige dois fixes distintos e orientação, não sucesso HTTP',()=>{
    const c=motor.criarConfirmacaoGeometria();
    c.receber(100000);
    assert.equal(c.aguardando(102999),true);
    assert.equal(c.aguardando(103000),false);
    assert.equal(c.avaliar(99000,true,100000),null);
    assert.equal(c.avaliar(101000,true,101000),null);
    assert.equal(c.avaliar(101000,true,101000),null);
    assert.equal(c.avaliar(102000,false,102000),null);
    assert.equal(c.avaliar(103000,true,103000),null);
    assert.equal(c.avaliar(104000,true,104000),4000);
    assert.equal(c.avaliar(105000,true,105000),null);
    c.receber(106000);
    assert.equal(c.avaliar(107000,true,107000),null);
    assert.equal(c.avaliar(112000,true,112000),null);
    c.reiniciar();
    assert.equal(c.avaliar(113000,true,113000),null);
});
test('geometria aplicada sem orientação permite nova tentativa respeitando intervalo; rota compatível confirma',()=>{
    const w=motor.criarWatchdogOrientacao(), m=motor.criarMotorNavegacao(), c=motor.criarConfirmacaoGeometria();
    const incompat=janela(), compativel=janela(40);
    let envios=[], confirmacao=null;
    for(let t=0;t<=85;t++){
        const agora=100000+t*1000;
        // Simula recebimento da geometria compatível antes do fix t=60.
        if(t===60)c.receber(agora);
        const r=m.processar({timestamp:agora,coords:{...ponto(t*5,40),accuracy:45,speed:5,heading:90}},agora,t>=60?compativel:incompat);
        assert.notEqual(typeof r,'string');
        const v=c.avaliar(r.amostra.instante,!!r.orientacao,agora);
        if(v!==null)confirmacao=t;
        if(w.avaliar(r.amostra,r.movimento,!r.orientacao,agora)&&!c.aguardando(agora)){
            envios.push(t); w.registrarEnvio(r.amostra,agora); c.receber(agora);
        }
    }
    assert.ok(envios.length>=2,JSON.stringify(envios));
    assert.ok(envios.every((t,i)=>i===0||t-envios[i-1]>=20),JSON.stringify(envios));
    assert.ok(confirmacao!==null&&confirmacao>=60&&confirmacao<=65);
    assert.ok(envios.every(t=>t<60));
});
test('4000 trilhas com seeds: movimento coerente, repouso, ruído oscilante e GPS não roteável',()=>{
    let total=0;
    for(const seed of [19,37,83,20261207]){
        let estado=seed;
        const random=()=>((estado=(Math.imul(estado,1664525)+1013904223)>>>0)/2**32);
        for(let i=0;i<1000;i++){
            const tipo=i%4, a=36+Math.floor(random()*20), v=1.4+random()*10;
            const w=motor.criarWatchdogOrientacao(), m=motor.criarMotorNavegacao(), rota=janela();
            let tentativas=0, ultima=-Infinity;
            for(let t=0;t<=100;t++){
                const agora=100000+t*1000, speed=tipo===1?0:v, acc=tipo===3?56+Math.floor(random()*10):a;
                const x=tipo===1||tipo===2?(t%2?10:-10):t*v;
                const r=m.processar({timestamp:agora,coords:{...ponto(x,70+(random()-.5)*2),accuracy:acc,speed,heading:90}},agora,rota);
                if(typeof r==='string')continue;
                if(w.avaliar(r.amostra,r.movimento,!r.orientacao,agora)){
                    assert.ok(t-ultima>=20); ultima=t; tentativas++; w.registrarEnvio(r.amostra,agora);
                }
            }
            if(tipo===0)assert.ok(tentativas>0,'seed '+seed+' i '+i);
            else assert.equal(tentativas,0,'seed '+seed+' i '+i);
            total++;
        }
    }
    assert.equal(total,4000);
});

test('tela real reconsulta geometria incompatível e confirma orientação sem mutação operacional',async()=>{
    const { fixture }=require('./helpers/roteiro.cjs');
    const { harness, nodes, flush }=require('./helpers/mapa.cjs');
    const dados=fixture('PORTA_A_PORTA','IDA');
    Object.assign(dados[0],ponto(0,0));
    Object.assign(dados[1],ponto(1000,0));
    Object.assign(dados[2],ponto(1500,0));
    const via=coordenadas=>({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:coordenadas},
        legs:coordenadas.slice(1).map((b,i)=>({duration:90,steps:[
            {geometry:{coordinates:[coordenadas[i],b]},maneuver:{location:coordenadas[i],instruction:'Siga',type:'depart'}},
            {geometry:{coordinates:[b,b]},maneuver:{location:b,instruction:'Chegue à parada',type:'arrive'}}
        ]}))}],waypoints:coordenadas.map(location=>({location}))});
    const h=harness({dados,primeiraAmostra:false,statusCampos:{modalidade:'PRIVADA'},
        mapboxHandler:(coordenadas,n)=>Response.json(via(n===2?[[coordenadas[0][0],ponto(0,0).latitude],...coordenadas.slice(1)]:coordenadas))});
    try{
        h.render();await flush();h.render();
        h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:0});await flush();
        assert.equal(h.direcoes.length,1);
        for(let t=1;t<=80;t++){
            h.tick(ponto(t*5,40),{advance:1000,accuracy:45,speed:5,heading:90});await flush();
            if(h.direcoes.length>=3&&h.gps().diagnosticosGps.some(d=>d[0]==='orientacao-restaurada'))break;
        }
        assert.ok(h.direcoes.length>=3,'candidato incompatível exige nova consulta');
        assert.ok(h.gps().diagnosticosGps.some(d=>d[0]==='orientacao-restaurada'));
        for(const pedido of h.direcoes)assert.deepEqual(pedido.slice(1),h.direcoes[0].slice(1));
        const tela=nodes(h.render()), controles=tela.find(n=>n.type==='Controls').props;
        assert.ok(controles.distanciaRestante>0);
        assert.ok(controles.etaMinutos>0);
        assert.ok(tela.find(n=>n.type==='Maneuver').props.manobraAtual);
        assert.equal(h.gps().mutacoesOperacionais.length,0);
    }finally{h.unmount();}
});
