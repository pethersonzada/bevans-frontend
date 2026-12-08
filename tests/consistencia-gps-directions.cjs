const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load,fixture}=require('./helpers/roteiro.cjs');
const {harness,flush}=require('./helpers/mapa.cjs');
const geo=load('src/services/geometriaNavegacao.ts');
const d=load('src/services/direcoesNavegacao.ts',{'./geometriaNavegacao':geo,'./roteiroNavegacao':load('src/services/roteiroNavegacao.ts')});
const m=load('src/services/motorNavegacao.ts',{'./geometriaNavegacao':geo});
const ponto=(x,y)=>({longitude:-35.6+x/110100,latitude:-8.6+y/111120});
const via=c=>({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:c},legs:c.slice(1).map(()=>({duration:90,steps:[]}))}],waypoints:c.map(location=>({location}))});
test('limites GPS positivos e separados para publicação, Directions e motor',()=>{
    const origem={...ponto(0,0),accuracy:5,heading:90,speed:5,observadoEm:new Date(100000).toISOString()};
    for(const a of [0,-1,NaN,Infinity,55.001,65]) assert.equal(d.pedidoGateway(42,0,[1],'RAIO',{...origem,accuracy:a}).origem,undefined);
    for(const a of [0.1,5,35,50,55]) assert.equal(d.pedidoGateway(42,0,[1],'RAIO',{...origem,accuracy:a}).origem.accuracy,a);
    assert.equal(m.PRECISAO_PUBLICACAO_METROS,35);
    assert.equal(m.PRECISAO_DIRECOES_METROS,55);
    assert.equal(m.PRECISAO_MOTOR_METROS,65);
    assert.equal(d.pedidoGateway(42,0,[1],'RAIO',{...origem,speed:100}).origem.speed,null);
});
test('a tela envia bearing somente após confiança direcional; fallback PADRAO não restringe bearing',async()=>{
    const dados=fixture('PORTA_A_PORTA','IDA');
    dados.forEach((p,i)=>Object.assign(p,ponto(i*1000,0)));
    const pedidos=[];
    const h=harness({dados,primeiraAmostra:false,statusCampos:{modalidade:'PRIVADA'},
        mapboxHandler:(c,n,_url,pedido)=>{pedidos.push(pedido);return Response.json(n===2?{code:'NoSegment'}:via(c));}});
    try{
        h.render();await flush();h.render();
        h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:10,heading:90});await flush();
        assert.equal(pedidos[0].origem.heading,null,'primeiro fix não comprova rumo');
        for(let i=1;i<=8;i++){h.tick(ponto(i*10,0),{advance:1000,accuracy:5,speed:10,heading:90});await flush();}
        const {nodes}=require('./helpers/mapa.cjs');
        nodes(h.render()).find(x=>x.type==='Controls').props.onRecalcularTrajeto();await flush();
        assert.equal(pedidos.length,2);
        assert.ok(Math.abs(pedidos[1].origem.heading-90)<2,'bearing sustentado');
        for(let i=9;i<=27;i++){h.tick(ponto(i*10,0),{advance:1000,accuracy:5,speed:10,heading:90});await flush();}
        assert.equal(pedidos.length,3);
        assert.equal(pedidos[2].tentativa,'PADRAO');
        assert.equal(pedidos[2].origem.heading,null);
    }finally{h.unmount();}
});
