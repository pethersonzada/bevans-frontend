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
function dadosSinteticos(){
    const dados=fixture('PORTA_A_PORTA','IDA');
    [ponto(0,0),ponto(1000,40),ponto(1500,40)].forEach((p,i)=>Object.assign(dados[i],p));
    return dados;
}
function tela(h){
    const n=nodes(h.render());
    return {controles:n.find(x=>x.type==='Controls').props,manobra:n.find(x=>x.type==='Maneuver').props.manobraAtual};
}
test('Directions não restringe bearing com GPS moderado; recálculo automático restaura a navegação',async()=>{
    const pedidos=[];
    const h=harness({dados:dadosSinteticos(),primeiraAmostra:false,statusCampos:{modalidade:'PRIVADA'},
        mapboxHandler:(c,n,_url,pedido)=>{
            pedidos.push(pedido);
            // Simula o provedor incapaz de aceitar bearing obrigatório impreciso.
            if(n>=2&&pedido.origem.heading!==null)return Response.json({code:'NoSegment'});
            return Response.json(via(c,n===1));
        }});
    try{
        h.render();await flush();h.render();
        for(let i=0;i<3;i++){h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:0});await flush();}
        assert.ok(tela(h).controles.etaMinutos>0);
        let perda=null,envio=null,restaurada=null;
        for(let t=1;t<=70;t++){
            h.tick(ponto(t*5,40),{advance:1000,accuracy:45,speed:5,heading:90});await flush();
            const {controles,manobra}=tela(h);
            if(controles.etaMinutos===null)perda??=t;
            if(pedidos.length>=2)envio??=t;
            if(perda!==null&&envio!==null&&controles.etaMinutos>0&&controles.distanciaRestante>0&&manobra&&
                h.gps().diagnosticosGps.filter(d=>d[0]==='orientacao-restaurada').length>=2)restaurada??=t;
        }
        assert.equal(pedidos.length,2);
        assert.equal(pedidos[1].origem.heading,null);
        assert.ok(restaurada!==null&&restaurada-envio<=5,JSON.stringify({perda,envio,restaurada}));
        assert.deepEqual(h.direcoes[0].slice(1),h.direcoes[1].slice(1));
        assert.equal(h.gps().mutacoesOperacionais.length,0);
        console.log('RECUPERACAO_BEARING '+JSON.stringify({perda,envio,restaurada,tempoTotal:restaurada-perda,consultas:pedidos.length}));
    }finally{h.unmount();}
});
test('primeiro fix não restringe bearing; rumo estável e preciso pode restringir recálculo posterior',async()=>{
    const pedidos=[];
    const h=harness({dados:dadosSinteticos(),primeiraAmostra:false,statusCampos:{modalidade:'PRIVADA'},
        mapboxHandler:(c,n,_url,pedido)=>{pedidos.push(pedido);return Response.json(via(c,n===1));}});
    try{
        h.render();await flush();h.render();
        h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:7,heading:90});await flush();
        assert.equal(pedidos.length,1);
        assert.equal(pedidos[0].origem.heading,null);
        for(let t=1;t<=15;t++){
            h.tick(ponto(t*7,40),{advance:1000,accuracy:5,speed:7,heading:90});await flush();
        }
        assert.equal(pedidos.length,2);
        assert.ok(pedidos[1].origem.heading>=85&&pedidos[1].origem.heading<=95&&pedidos[1].origem.heading!==null);
        assert.equal(h.gps().mutacoesOperacionais.length,0);
        assert.ok(tela(h).controles.etaMinutos>0);
    }finally{h.unmount();}
});
