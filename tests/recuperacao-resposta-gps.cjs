const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fixture}=require('./helpers/roteiro.cjs');
const {harness,nodes,flush}=require('./helpers/mapa.cjs');
const ponto=(x,y)=>({longitude:-35.6+x/110100,latitude:-8.6+y/111120});
const coord=(x,y)=>[ponto(x,y).longitude,ponto(x,y).latitude];
const via=(c,desvio=false)=>({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:desvio?[c[0],coord(800,0),...c.slice(1)]:c},
    legs:c.slice(1).map((b,i)=>({duration:90,steps:[
        {geometry:{coordinates:desvio&&i===0?[c[i],coord(800,0),b]:[c[i],b]},maneuver:{location:c[i],instruction:'Siga',type:'depart'}},
        {geometry:{coordinates:[b,b]},maneuver:{location:b,instruction:'Chegue à parada',type:'arrive'}}
    ]}))}],waypoints:c.map(location=>({location}))});
function tela(h){
    const n=nodes(h.render());
    return {controles:n.find(x=>x.type==='Controls').props,manobra:n.find(x=>x.type==='Maneuver').props.manobraAtual};
}
for(const falha of ['expirado','degradado']){
    test('HTTP 200 com GPS '+falha+' não aplica geometria; fix novo recupera orientação, manobra, distância e ETA',async()=>{
        const dados=fixture('PORTA_A_PORTA','IDA');
        [ponto(0,0),ponto(1000,40),ponto(1500,40)].forEach((p,i)=>Object.assign(dados[i],p));
        const pedidos=[];
        let concluir;
        const h=harness({dados,primeiraAmostra:false,statusCampos:{modalidade:'PRIVADA'},
            mapboxHandler:(c,n,_url,pedido)=>{
                pedidos.push(pedido);
                if(n===2)return new Promise(resolve=>{concluir=()=>resolve(Response.json(via(c)));});
                return Response.json(via(c,n===1));
            }});
        try{
            h.render();await flush();h.render();
            for(let i=0;i<3;i++){h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:0});await flush();}
            assert.ok(tela(h).controles.etaMinutos>0);
            let t=0;
            for(;t<15&&pedidos.length<2;){t++;h.tick(ponto(t*7,40),{advance:1000,accuracy:5,speed:7,heading:90});await flush();}
            assert.equal(pedidos.length,2);
            assert.equal(typeof concluir,'function');
            const candidatas=()=>h.gps().diagnosticosGps.filter(d=>d[0]==='geometria-candidata').length;
            const confirmadas=()=>h.gps().diagnosticosGps.filter(d=>d[0]==='orientacao-restaurada').length;
            assert.equal(candidatas(),1);
            assert.equal(confirmadas(),1);
            if(falha==='expirado'){h.advance(6000);await flush();}
            else {t++;h.tick(ponto(t*7,40),{advance:1000,accuracy:60,speed:7,heading:90});await flush();}
            concluir();await flush();
            assert.equal(candidatas(),1,'resposta não pode substituir a geometria com fix inutilizável');
            assert.equal(confirmadas(),1,'HTTP 200 não confirma orientação');
            assert.equal(pedidos.length,2,'não consulta sem fix roteável');
            assert.ok(h.gps().diagnosticosGps.some(d=>d[0]==='directions-bloqueio'&&d[4]?.bloqueioDirecoes==='gps-inutilizavel-na-resposta'));
            const retomada=h.tempo();
            let recuperada=null;
            for(let i=0;i<20;i++){
                t++;h.tick(ponto(t*7,40),{advance:1000,accuracy:5,speed:7,heading:90});await flush();
                const {controles,manobra}=tela(h);
                if(confirmadas()===2&&controles.etaMinutos>0&&controles.distanciaRestante>0&&manobra)recuperada??=h.tempo()-retomada;
            }
            assert.equal(pedidos.length,3,'um único recálculo novo após GPS válido');
            assert.notEqual(pedidos[1].requestId,pedidos[2].requestId);
            assert.ok(Date.parse(pedidos[2].origem.observadoEm)>Date.parse(pedidos[1].origem.observadoEm));
            assert.equal(candidatas(),2);
            assert.equal(confirmadas(),2);
            assert.ok(recuperada!==null&&recuperada<=5000,'recuperada '+recuperada);
            for(const c of h.direcoes)assert.deepEqual(c.slice(1),h.direcoes[0].slice(1));
            assert.equal(h.gps().mutacoesOperacionais.length,0);
            console.log('RECUPERACAO_GPS_RESPOSTA '+JSON.stringify({falha,tempoAposRetomadaMs:recuperada,consultas:pedidos.length}));
        }finally{h.unmount();}
    });
}
