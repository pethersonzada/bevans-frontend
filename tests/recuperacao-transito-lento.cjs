const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load,fixture}=require('./helpers/roteiro.cjs');
const {harness,nodes,flush}=require('./helpers/mapa.cjs');
const geo=load('src/services/geometriaNavegacao.ts');
const motor=load('src/services/motorNavegacao.ts',{'./geometriaNavegacao':geo});
const ponto=(x,y)=>({longitude:-35.6+x/110100,latitude:-8.6+y/111120});
const coord=(x,y)=>[ponto(x,y).longitude,ponto(x,y).latitude];
const janela=y=>({medidas:geo.medirRota([coord(0,y),coord(1500,y)]),inicio:0,fim:1});
const speed=5/3.6;
function fix(t,x,y,accuracy=45,heading=90,v=speed){
    return {timestamp:100000+t*1000,coords:{...ponto(x,y),accuracy,speed:v,heading}};
}
test('motor recupera orientação aproximada em trânsito lento após receber rota compatível',()=>{
    const m=motor.criarMotorNavegacao(), velha=janela(0), nova=janela(40);
    let recuperou=null;
    for(let t=0;t<=65;t++){
        const f=fix(t,t*speed,40);
        const r=m.processar(f,f.timestamp,t<32?velha:nova);
        assert.notEqual(typeof r,'string');
        if(t<32)assert.equal(r.orientacao,null);
        if(r.orientacao){
            recuperou??=t;
            assert.equal(r.orientacao.aproximada,true);
            assert.equal(r.projecao,null);
            assert.equal(r.rumoDirecoes,null);
            assert.equal(r.movimento.emMovimento,false);
            assert.equal(r.movimento.rumo,null);
        }
    }
    assert.ok(recuperou!==null&&recuperou<=34,'restaurada em '+recuperou);
});
test('movimento lento não confunde repouso, jitter, rumo contrário, GPS acima de 50 m ou lacuna de sinal com orientação',()=>{
    for(const tipo of ['repouso','jitter','rumo','precisao','lacuna']){
        const m=motor.criarMotorNavegacao(), rota=janela(40);
        for(let t=0;t<=65;t++){
            if(tipo==='lacuna'&&t%20>=15)continue;
            const x=tipo==='repouso'?0:tipo==='jitter'?10*(t%2):t*speed;
            const f=fix(t,x,40,tipo==='precisao'?55:45,tipo==='rumo'?270:90);
            const r=m.processar(f,f.timestamp,rota);
            assert.notEqual(typeof r,'string');
            assert.equal(r.orientacao,null,tipo+' t='+t);
        }
    }
});
test('tela real: perda de orientação a 5 km/h, Directions automático e restauração de manobra, distância e ETA',async()=>{
    const dados=fixture('PORTA_A_PORTA','IDA');
    [ponto(0,0),ponto(1000,40),ponto(1500,40)].forEach((p,i)=>Object.assign(dados[i],p));
    const via=(c,desvio=false)=>({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:desvio?[c[0],coord(800,0),...c.slice(1)]:c},
        legs:c.slice(1).map((b,i)=>({duration:90,steps:[
            {geometry:{coordinates:desvio&&i===0?[c[i],coord(800,0),b]:[c[i],b]},maneuver:{location:c[i],instruction:'Siga',type:'depart'}},
            {geometry:{coordinates:[b,b]},maneuver:{location:b,instruction:'Chegue à parada',type:'arrive'}}
        ]}))}],waypoints:c.map(location=>({location}))});
    // A primeira geometria segue paralela ao GPS até perto da parada.
    const h=harness({dados,primeiraAmostra:false,statusCampos:{modalidade:'PRIVADA'},
        mapboxHandler:(c,n)=>Response.json(via(c,n===1))});
    const tela=()=>{const n=nodes(h.render());return {controles:n.find(x=>x.type==='Controls').props,manobra:n.find(x=>x.type==='Maneuver').props.manobraAtual}};
    try{
        h.render();await flush();h.render();
        h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:0});await flush();
        h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:0});await flush();
        h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:0});await flush();
        assert.equal(h.direcoes.length,1);
        assert.ok(tela().controles.etaMinutos>0);
        assert.equal(h.gps().diagnosticosGps.filter(d=>d[0]==='orientacao-restaurada').length,1);
        let perda=null, envio=null, restaurada=null;
        for(let t=1;t<=95;t++){
            h.tick(ponto(t*speed,40),{advance:1000,accuracy:45,speed,heading:90});await flush();
            const {controles,manobra}=tela();
            if(controles.etaMinutos===null)perda??=t;
            if(h.direcoes.length>=2)envio??=t;
            if(perda!==null&&envio!==null&&controles.distanciaRestante>0&&controles.etaMinutos>0&&manobra&&
                h.gps().diagnosticosGps.filter(d=>d[0]==='orientacao-restaurada').length>=2)restaurada??=t;
        }
        assert.ok(perda!==null&&envio!==null&&restaurada!==null,JSON.stringify({perda,envio,restaurada}));
        assert.ok(restaurada-envio<=5,JSON.stringify({perda,envio,restaurada}));
        assert.equal(h.direcoes.length,2,'sem ciclo de recálculo após recuperação');
        assert.deepEqual(h.direcoes[1].slice(1),h.direcoes[0].slice(1));
        assert.equal(h.gps().mutacoesOperacionais.length,0);
        console.log('RECUPERACAO_LENTA '+JSON.stringify({perda,envio,restaurada,tempoTotal:restaurada-perda,consultas:h.direcoes.length}));
    }finally{h.unmount();}
});
