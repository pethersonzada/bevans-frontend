const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load,fixture}=require('./helpers/roteiro.cjs');
const {harness,flush,nodes}=require('./helpers/mapa.cjs');
const geo=load('src/services/geometriaNavegacao.ts');
const motor=load('src/services/motorNavegacao.ts',{'./geometriaNavegacao':geo});
const ponto=(x,y)=>({longitude:-35.6+x/110100,latitude:-8.6+y/111120});
const c=(x,y)=>[ponto(x,y).longitude,ponto(x,y).latitude];
function via(coords){
    return {code:'Ok',routes:[{geometry:{type:'LineString',coordinates:coords},legs:coords.slice(1).map((b,i)=>({duration:90,steps:[
        {geometry:{coordinates:[coords[i],b]},maneuver:{location:coords[i],instruction:'Siga',type:'depart'}},
        {geometry:{coordinates:[b,b]},maneuver:{location:b,instruction:'Chegue à parada',type:'arrive'}}
    ]}))}],waypoints:coords.map(location=>({location}))};
}
function dados(privada){
    const d=fixture(privada?'PORTA_A_PORTA':'FIXA','IDA');
    d.forEach((p,i)=>Object.assign(p,ponto(i===0?0:1000+i*1000,0)));
    return d;
}
test('episódio sobrevive a respostas e GPS indisponível, só encerra com dois fixes orientados',()=>{
    const e=motor.criarEpisodioOrientacao();
    assert.equal(e.avaliar(100000,false,100000),null);
    e.enviada(120000);e.candidata(121000);e.falhou();e.degradar(130000);
    assert.equal(e.atual(140000).perdaMs,40000);
    e.enviada(141000);e.candidata(142000);
    assert.equal(e.avaliar(143000,true,143000),null);
    assert.equal(e.avaliar(143000,true,143000),null);
    const r=e.avaliar(144000,true,144000);
    assert.equal(r.perdaMs,44000);assert.equal(r.tentativas,2);assert.equal(r.primeiraTentativaMs,20000);
    assert.equal(e.atual(145000).estado,'orientado');
});
for(const [a,kmh,lateral,privada] of [[45,18,40,true],[55,18,45,true],[45,5,40,true],[45,18,40,false]]){
    test('fluxo GPS → gateway → geometria → manobra/ETA/distância: '+[a,kmh,lateral,privada].join('/'),async()=>{
        const pedidos=[];
        const h=harness({dados:dados(privada),primeiraAmostra:false,statusCampos:privada?{modalidade:'PRIVADA'}:{modalidade:'PUBLICA',rotaPublicaId:999},
            mapboxHandler:(coordenadas,n,_url,pedido)=>{
                pedidos.push({n,pedido,tempo:h.tempo()});
                // Primeira rota é válida, primeira recuperação ainda incompatível.
                const rota=n===2?[[coordenadas[0][0],ponto(0,0).latitude],...coordenadas.slice(1)]:coordenadas;
                return Response.json(via(rota));
            }});
        try{
            h.render();await flush();h.render();
            h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:0});await flush();
            h.tick(ponto(5,0),{advance:1000,accuracy:5,speed:5,heading:90});await flush();
            h.tick(ponto(10,0),{advance:1000,accuracy:5,speed:5,heading:90});await flush();
            assert.equal(h.direcoes.length,1);
            const antes=h.gps().diagnosticosGps.filter(x=>x[0]==='episodio-restaurado').length;
            const perda=h.tempo()+1000;
            let primeiro=null,restaurado=null,telemetria;
            for(let t=1;t<=120;t++){
                const speed=kmh/3.6;
                h.tick(ponto(10+t*speed,lateral),{advance:1000,accuracy:a===55&&h.direcoes.length>=3?45:a,speed,heading:90});await flush();
                if(h.direcoes.length>=2&&primeiro===null)primeiro=h.tempo()-perda;
                const eventos=h.gps().diagnosticosGps.filter(x=>x[0]==='episodio-restaurado');
                const tela=nodes(h.render()),controle=tela.find(x=>x.type==='Controls')?.props,manobra=tela.find(x=>x.type==='Maneuver')?.props.manobraAtual;
                if(h.direcoes.length>=3&&eventos.length>antes&&controle?.distanciaRestante>0&&controle.etaMinutos>0&&manobra){
                    restaurado=h.tempo()-perda;telemetria=eventos.at(-1);break;
                }
            }
            assert.ok(primeiro!==null,'sem primeira tentativa');
            assert.ok(restaurado!==null,'sem restauração efetiva: '+JSON.stringify({primeiro,consultas:h.direcoes.length,confianca:h.gps().diagnosticosGps.filter(x=>x[0]==='confianca').slice(-5),bloqueios:h.gps().diagnosticosGps.filter(x=>x[0]==='directions-bloqueio').slice(-5)}));
            assert.ok(restaurado<=120000);
            assert.ok(telemetria[4].temDistancia&&telemetria[4].temEta&&telemetria[4].temManobra);
            assert.equal(telemetria[4].tentativasEpisodio,2);
            assert.equal(h.direcoes.length,3);
            for(const req of h.direcoes)assert.deepEqual(req.slice(1),h.direcoes[0].slice(1));
            assert.equal(h.gps().mutacoesOperacionais.length,0);
            console.log('NAV_E2E '+JSON.stringify({a,kmh,lateral,privada,primeiroMs:primeiro,restauradoMs:restaurado,
                episodioMs:telemetria[1],consultas:h.direcoes.length,manuais:0}));
        }finally{h.unmount();}
    });
}

test('orientação lenta exige movimento líquido e não promove jitter de semáforo',()=>{
    for(const parado of [false,true]){
        const m=motor.criarMotorNavegacao();
        const rota={medidas:geo.medirRota([c(0,0),c(1000,0)]),inicio:0,fim:1};
        let orientados=0;
        for(let i=0;i<=40;i++){
            const agora=100000+i*1000;
            const r=m.processar({timestamp:agora,coords:{...ponto(parado?i%2:1.39*i,0),accuracy:45,speed:1.39,heading:90}},agora,rota);
            if(typeof r!=='string'&&r.orientacao)orientados++;
        }
        if(parado)assert.equal(orientados,0);else assert.ok(orientados>=5);
    }
});
