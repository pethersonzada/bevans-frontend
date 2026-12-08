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
for(const privada of [true,false]){
 test('recuperação integral após três recusas sucessivas, '+(privada?'privada':'não privada'),async()=>{
    const dados=fixture('PORTA_A_PORTA','IDA');
    [ponto(0,0),ponto(1000,40),ponto(1500,40)].forEach((p,i)=>Object.assign(dados[i],p));
    const pedidos=[],instantes=[];
    const h=harness({dados,primeiraAmostra:false,statusCampos:privada?{modalidade:'PRIVADA'}:{},
      mapboxHandler:(c,n,_url,pedido)=>{
        pedidos.push(pedido);instantes.push(Date.parse(pedido.origem.observadoEm));
        if(n===2)return Response.json({estado:'LOCAL',codigo:'EmCurso',revisao:0,retryAfterSegundos:15});
        if(n===3)return Response.json({estado:'LOCAL',codigo:'NoSegment',revisao:0,retryAfterSegundos:15});
        if(n===4)return new Response(null,{status:503,headers:{'Retry-After':'30'}});
        return Response.json(via(c,n===1));
      }});
    const confirmadas=()=>h.gps().diagnosticosGps.filter(d=>d[0]==='orientacao-restaurada').length;
    const tela=()=>{const n=nodes(h.render());return {controles:n.find(x=>x.type==='Controls').props,manobra:n.find(x=>x.type==='Maneuver').props.manobraAtual};};
    try{
      h.render();await flush();h.render();
      for(let i=0;i<3;i++){h.tick(ponto(0,0),{advance:1000,accuracy:5,speed:0});await flush();}
      assert.equal(pedidos.length,1);
      assert.equal(confirmadas(),1);
      assert.ok(tela().controles.etaMinutos>0);
      let recuperada=null;
      for(let t=1;t<=140;t++){
        h.tick(ponto(t*5,40),{advance:1000,accuracy:5,speed:5,heading:90});await flush();
        const {controles,manobra}=tela();
        if(confirmadas()===2&&controles.etaMinutos>0&&controles.distanciaRestante>0&&manobra)recuperada??=t;
        if(recuperada!==null&&t-recuperada>=20)break;
      }
      assert.equal(pedidos.length,5,'uma inicial, três recusas e uma recuperação');
      assert.ok(recuperada!==null,'orientação, manobra, ETA e distância devem voltar');
      assert.equal(confirmadas(),2,'HTTP de recusa não confirma geometria');
      assert.equal(new Set(pedidos.map(p=>p.requestId)).size,5,'origens e tentativas novas exigem novos UUIDs');
      assert.equal(pedidos[2].tentativa,'RAIO');
      assert.equal(pedidos[3].tentativa,'PADRAO');
      assert.ok(instantes[2]-instantes[1]>=15000);
      assert.ok(instantes[3]-instantes[2]>=15000);
      assert.ok(instantes[4]-instantes[3]>=30000);
      for(const c of h.direcoes)assert.deepEqual(c.slice(1),h.direcoes[0].slice(1));
      assert.equal(h.gps().mutacoesOperacionais.length,0);
      console.log('RECUPERACAO_MULTIPLA '+JSON.stringify({privada,tempoMs:recuperada*1000,consultas:pedidos.length,intervalosMs:instantes.slice(2).map((t,i)=>t-instantes[i+1])}));
    }finally{h.unmount();}
 });
}
