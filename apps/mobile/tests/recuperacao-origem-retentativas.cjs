const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load,fixture}=require('./helpers/roteiro.cjs');
const {harness,flush,nodes}=require('./helpers/mapa.cjs');
const geo=load('src/services/geometriaNavegacao.ts');
const d=load('src/services/direcoesNavegacao.ts',{'./geometriaNavegacao':geo,'./roteiroNavegacao':load('src/services/roteiroNavegacao.ts')});
const ponto=(x,y)=>({longitude:-35.6+x/110100,latitude:-8.6+y/111120});
const coords=(x,y)=>[ponto(x,y).longitude,ponto(x,y).latitude];
const via=coordenadas=>({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:coordenadas},
    legs:coordenadas.slice(1).map(()=>({duration:90,steps:[]}))}],waypoints:coordenadas.map(location=>({location}))});
const envelope=(coordenadas,origemEfetiva)=>({estado:'VIARIA',codigo:'Ok',revisao:0,consultasDirections:1,
    dados:via(coordenadas),...(origemEfetiva===undefined?{}:{origemEfetiva})});
test('prefixo de geometria limita também a primeira aresta longa',()=>{
    assert.equal(d.posicaoPertoDoInicio([coords(0,0),coords(1000,0)],ponto(800,0),0,15),false);
    assert.equal(d.posicaoPertoDoInicio([coords(0,0),coords(1000,0)],ponto(40,0),10,15),true);
});
test('origem efetiva incompatível rejeita fallback mesmo sem deslocamento; cache próximo é admitido',()=>{
    const origem={ponto:ponto(0,0),precisao:5}, rota=[coords(0,400),coords(1000,400)];
    assert.equal(d.origemEfetivaCompativel(rota,{...ponto(0,400),precisao:5},origem,origem),false);
    assert.equal(d.origemEfetivaCompativel([coords(0,5),coords(1000,0)],{...ponto(0,5),precisao:5},origem,origem),true);
    assert.equal(d.origemEfetivaCompativel(rota,undefined,origem,origem),true);
});
test('parser conserva origem efetiva e rejeita envelope inválido, tolera backend anterior',async()=>{
    const pedido=d.pedidoGateway(42,0,[1],'RAIO'), sinal=new AbortController().signal, rota=[coords(0,0),coords(1000,0)];
    const efetiva={...ponto(0,0),precisao:5,heading:90};
    const r=await d.buscarDirecoes(pedido,async()=>Response.json(envelope(rota,efetiva)),sinal);
    assert.equal(r.origemEfetiva.latitude,efetiva.latitude);
    assert.equal(r.origemEfetiva.heading,90);
    await assert.rejects(d.buscarDirecoes(pedido,async()=>Response.json(envelope(rota,{...efetiva,precisao:80})),sinal),e=>e.codigo==='RespostaInvalida');
    const legado=await d.buscarDirecoes(pedido,async()=>Response.json(envelope(rota)),sinal);
    assert.equal(legado.origemEfetiva,undefined);
});
function dadosSinteticos(){
    const dados=fixture('PORTA_A_PORTA','IDA');
    [ponto(0,0),ponto(1000,0),ponto(1500,0)].forEach((p,i)=>Object.assign(dados[i],p));
    return dados;
}
test('tela descarta origem efetiva incompatível e consulta automaticamente novamente',async()=>{
    const pedidos=[];
    const h=harness({dados:dadosSinteticos(),primeiraAmostra:false,statusCampos:{modalidade:'PRIVADA'},
        mapboxHandler:(c,n,_url,pedido)=>{
            pedidos.push(pedido);
            if(n===1)return Response.json(envelope([coords(0,400),...c.slice(1)],{...ponto(0,400),precisao:5,heading:90}));
            return Response.json(envelope(c,{...ponto(25,0),precisao:5,heading:90}));
        }});
    try{
        h.render();await flush();h.render();
        h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:5,heading:90});await flush();
        assert.ok(h.gps().diagnosticosGps.some(x=>x[0]==='directions-bloqueio'&&x[4]?.bloqueioDirecoes==='origem-efetiva-incompativel'));
        assert.equal(h.gps().diagnosticosGps.filter(x=>x[0]==='geometria-candidata').length,0);
        for(let t=1;t<=10;t++){h.tick(ponto(t*5,0),{advance:1000,accuracy:5,speed:5,heading:90});await flush();}
        assert.equal(pedidos.length,2);
        assert.notEqual(pedidos[0].requestId,pedidos[1].requestId);
        assert.ok(h.gps().diagnosticosGps.some(x=>x[0]==='orientacao-restaurada'));
        assert.equal(h.gps().mutacoesOperacionais.length,0);
    }finally{h.unmount();}
});
for(const codigo of ['ContadorIndisponivel','Servidor','RespostaInvalida','ReplayIndisponivel','RequestIdConflitante']){
    test('falha transitória '+codigo+' com geometria existente rearma com nova origem e UUID',async()=>{
        const pedidos=[];
        const h=harness({dados:dadosSinteticos(),primeiraAmostra:false,statusCampos:{modalidade:'PRIVADA'},
            mapboxHandler:(c,n,_url,pedido)=>{
                pedidos.push(pedido);
                if(n===2)return Response.json({estado:'LOCAL',codigo,revisao:0,retryAfterSegundos:15});
                return Response.json(via(c));
            }});
        try{
            h.render();await flush();h.render();
            h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:0});await flush();
            for(let t=1;t<=70;t++){
                h.tick(ponto(t*5,40),{advance:1000,accuracy:5,speed:5,heading:90});await flush();
                if(pedidos.length>=3)break;
            }
            assert.equal(pedidos.length,3);
            assert.notEqual(pedidos[2].requestId,pedidos[1].requestId);
            assert.ok(Date.parse(pedidos[2].origem.observadoEm)>Date.parse(pedidos[1].origem.observadoEm));
            assert.ok(h.gps().diagnosticosGps.some(x=>x[0]==='directions-tentativa'&&x[2]===codigo));
            assert.deepEqual(h.direcoes[2].slice(1),h.direcoes[0].slice(1));
            assert.equal(h.gps().mutacoesOperacionais.length,0);
        }finally{h.unmount();}
    });
}
