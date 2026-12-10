const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load, fixture } = require('./helpers/roteiro.cjs');
const { harness, nodes, flush } = require('./helpers/mapa.cjs');
const { layoutNavegacao } = load('src/styles/layoutNavegacao.ts');

test('orientação segue o sistema em todas as telas e perfis', () => {
    assert.match(fs.readFileSync('app.config.js','utf8'), /orientation: "default"/);
    const root = fs.readFileSync('src/app/_layout.tsx','utf8');
    const auth = fs.readFileSync('src/app/(auth)/_layout.tsx','utf8');
    const modal = fs.readFileSync('src/components/AppModal.tsx','utf8');
    assert.match(root, /orientation: 'default'/);
    assert.doesNotMatch(root, /portrait_up|orientation:.*MOTORISTA/);
    assert.match(root, /name="mapa"/);
    assert.match(root, /name="home-passageiro"/);
    assert.match(auth, /orientation: 'default'/);
    assert.doesNotMatch(auth, /portrait_up/);
    assert.match(modal, /supportedOrientations=\{\['portrait', 'landscape-left', 'landscape-right'\]\}/);
    assert.doesNotMatch(modal, /user\.tipo/);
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
    assert.equal(vertical.painel.width,366);
    assert.equal(vertical.painel.height,'auto');
    assert.equal(vertical.pitch,55);
    assert.ok(vertical.paddingCamera.paddingTop>vertical.painel.top);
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
    const manobraHorizontal=nodes(horizontal).find(n=>n.type==='Maneuver');
    assert.equal(manobraHorizontal.props.paisagem,true);
    assert.ok(manobraHorizontal.props.layoutPainel.width>0);
    assert.equal(manobraHorizontal.props.layoutPainel.height,358);
    manobraHorizontal.props.onMedirPainel(358);
    nodes(horizontal).find(n=>n.type==='Controls').props.onMedirPainel(102);
    h.render();
    mapa.props.onLayout();
    assert.ok(nodes(horizontal).find(n=>n.type==='Controls').props.inicioPaisagem > 0);
    for (const label of ['Centralizar na van','Aumentar zoom','Diminuir zoom','Encerrar viagem'])
        assert.ok(nodes(horizontal).some(n=>n.props?.accessibilityLabel===label),label);
    assert.ok(h.cameras.at(-1).padding.paddingTop < 100);
    assert.ok(h.cameras.at(-1).pitch<=48);
    const vertical = h.rotacionar(390,844);
    const manobraVertical=nodes(vertical).find(n=>n.type==='Maneuver');
    assert.equal(manobraVertical.props.paisagem,false);
    assert.equal(manobraVertical.props.layoutPainel.width,366);
    assert.equal(manobraVertical.props.layoutPainel.height,'auto');
    assert.equal(nodes(vertical).find(n=>n.type==='Map').props.style[1].marginLeft,0);
    assert.ok(h.cameras.at(-1).pitch<=55);
    manobraVertical.props.onMedirPainel(142);
    nodes(vertical).find(n=>n.type==='Controls').props.onMedirPainel(128);
    const medido=h.render();
    nodes(medido).find(n=>n.type==='Map').props.onLayout();
    assert.equal(h.cameras.at(-1).padding.paddingTop,213);
    const deitadoOutroLado=h.rotacionar(844,390,{left:0,right:32,bottom:16});
    assert.equal(nodes(deitadoOutroLado).find(n=>n.type==='Map').props.style[1].marginRight,32);
    const novamente=h.rotacionar(390,844);
    assert.equal(nodes(novamente).find(n=>n.type==='Maneuver').props.layoutPainel.width,366);
    assert.equal(h.gps().inscricoesGps,gps);
    assert.equal(h.requests.length,requests);
    assert.equal(h.direcoes.length,direcoes);
    h.unmount();
});

 test('painel usa medidas explícitas e conserva o mesmo conteúdo rolável nos dois sentidos',()=>{
 const jsx=(type,props)=>({type,props});
 const {PainelManobra}=load('src/components/mapa/PainelManobra.tsx',{
 'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'react-native':{View:'View',Text:'Text',TouchableOpacity:'Button',ScrollView:'Scroll',StyleSheet:{create:x=>x,hairlineWidth:1}},'@expo/vector-icons':{Ionicons:'Icon'},'../../styles/theme':load('src/styles/theme.ts')});
 const margens={top:16,bottom:16,left:0,right:0};
 for(const [w,h] of [[844,390],[390,844],[844,390],[390,844]]){
 const l=layoutNavegacao(w,h,margens);const tree=PainelManobra({layoutPainel:l.painel,paisagem:l.paisagem,manobraAtual:{instrucao:'Vire à esquerda para Rua Everaldo Farias Torres',tipo:'left'},children:'Aviso de GPS'});
 assert.equal(tree.props.style[1].width,l.painel.width);assert.equal(tree.props.style[1].height,l.paisagem?l.painel.maxHeight:'auto');
 assert.ok(nodes(tree).some(n=>n.type==='Scroll'));assert.ok(JSON.stringify(tree).includes('Aviso de GPS'));
 }
});
 test('a âncora da câmera fica na área livre, com rodapé e cabeçalho medidos',()=>{
 for(const [w,h] of [[568,320],[844,390],[390,844],[360,640]]){
 const insets={left:8,right:12,top:18,bottom:20}; const l=layoutNavegacao(w,h,insets,104,180);
 const {paddingTop:t,paddingBottom:b}=l.paddingCamera; const centro=(h+t-b)/2;
 const inicio=l.paisagem?insets.top:l.painel.top+Math.min(180,l.painel.maxHeight);
 assert.ok(centro>inicio&&centro<h-b);assert.ok(t+b<h);assert.ok(l.painel.width<=w-insets.left-insets.right);
 }
});

test('botão de câmera alterna acompanhamento, visão geral e retorna do modo livre', async () => {
    const { acaoAlternarCamera } = load('src/services/cameraNavegacao.ts');
    let modo = 'ACOMPANHAMENTO';
    modo = acaoAlternarCamera(modo).proximo;
    assert.equal(modo, 'VISAO_GERAL');
    modo = acaoAlternarCamera(modo).proximo;
    assert.equal(modo, 'ACOMPANHAMENTO');
    assert.equal(acaoAlternarCamera('LIVRE').proximo, 'ACOMPANHAMENTO');

    const h = harness();
    h.render(); await flush(); h.render();
    try {
        const encontrar = label => nodes(h.render()).find(n => n.props?.accessibilityLabel === label);
        const modoAtual = () => nodes(h.render()).find(n => n.type === 'Controls').props.modoCamera;
        const icone = botao => nodes(botao).find(n => n.type === 'Icon').props.name;
        assert.equal(modoAtual(), 'ACOMPANHAMENTO');
        let botao = encontrar('Visão geral do roteiro');
        assert.equal(icone(botao), 'map-outline');
        botao.props.onPress();
        assert.equal(modoAtual(), 'VISAO_GERAL');
        assert.equal(h.cameras.at(-1).zoomLevel,15.5);
        assert.equal(h.cameras.at(-1).pitch,0);
        assert.ok(h.cameras.at(-1).zoomLevel>=13.5);
        botao = encontrar('Retomar acompanhamento da van');
        assert.equal(icone(botao), 'navigate');
        botao.props.onPress();
        assert.equal(modoAtual(), 'ACOMPANHAMENTO');
        const retorno = h.cameras.at(-1);
        assert.deepEqual(Array.from(retorno.centerCoordinate),[-35.6,-8.6]);
        assert.equal(retorno.zoomLevel,17.5);
        assert.equal(retorno.pitch,48);
        assert.equal(retorno.animationDuration, 450);
        assert.ok(encontrar('Visão geral do roteiro'));

        const mapa = nodes(h.render()).find(n => n.type === 'Map');
        mapa.props.onCameraChanged({ gestures: { isGestureActive: true }, properties: { zoom: 12 } });
        assert.equal(modoAtual(), 'LIVRE');
        botao = encontrar('Retomar acompanhamento da van');
        assert.equal(icone(botao), 'navigate');
        botao.props.onPress();
        assert.equal(modoAtual(), 'ACOMPANHAMENTO');
        assert.ok(h.cameras.at(-1).pitch > 0);
        assert.equal(h.cameras.at(-1).zoomLevel, retorno.zoomLevel);
        assert.ok(encontrar('Visão geral do roteiro'));
    } finally { h.unmount(); }
});

test('bounding box ignora coordenadas inválidas e conserva ordem longitude latitude',()=>{
    const {limitesVisaoGeral,enquadramentoVisaoGeral}=load('src/services/cameraNavegacao.ts');
    const gps=[-35.6,-8.6], parada=[-35.59,-8.58];
    const invalidos=[[0,0],[0,-8],[-35,0],[0.001,-8],[-35,-0.001],[NaN,-8],[-35,undefined],[181,-8],[-35,91],null,undefined,['-35',-8]];
    const b=limitesVisaoGeral([gps,...invalidos,parada]);
    assert.ok(Math.abs(b.ne[0]-(-35.58995))<1e-9);
    assert.ok(Math.abs(b.ne[1]-(-8.57995))<1e-9);
    assert.ok(Math.abs(b.sw[0]-(-35.60005))<1e-9);
    assert.ok(Math.abs(b.sw[1]-(-8.60005))<1e-9);
    assert.equal(limitesVisaoGeral(invalidos),null);
    assert.equal(enquadramentoVisaoGeral([0,0],[parada]),null);
    const centro=enquadramentoVisaoGeral(gps,invalidos);
    assert.equal(centro.tipo,'CENTRO');
    assert.equal(centro.centro,gps);
    assert.equal(centro.zoom,15.5);
    assert.equal(enquadramentoVisaoGeral(gps,[]).tipo,'CENTRO');
    assert.equal(enquadramentoVisaoGeral(gps,[gps]).tipo,'CENTRO');
    assert.equal(enquadramentoVisaoGeral(gps,[parada]).tipo,'LIMITES');
    const extremo=limitesVisaoGeral([[180,90],[-180,-90]]);
    assert.equal(extremo.ne[0],180);assert.equal(extremo.ne[1],90);
    assert.equal(extremo.sw[0],-180);assert.equal(extremo.sw[1],-90);
});

test('visão geral exclui origem e destino distantes, inclui GPS bruto e parada próxima',async()=>{
    const dados=fixture('FIXA','IDA');
    dados[2]={...dados[2],longitude:-35.605,latitude:-8.605};
    const h=harness({dados});
    try{
        h.render();await flush();h.render();
        h.tick({longitude:-35.61,latitude:-8.61});
        const controls=nodes(h.render()).find(n=>n.type==='Controls');
        controls.props.onAlternarCamera();
        const geral=h.cameras.at(-1);
        assert.deepEqual(Array.from(geral.centerCoordinate),[-35.61,-8.61]);
        assert.equal(geral.pitch,0);
        assert.ok(geral.zoomLevel>=13.5&&geral.zoomLevel<=15.5);
        assert.equal(geral.fitBounds,undefined);
        h.tick({longitude:-35.61001,latitude:-8.61002},{speed:4,heading:190});
        nodes(h.render()).find(n=>n.type==='Controls').props.onAlternarCamera();
        const camera=h.cameras.at(-1);
        assert.deepEqual(Array.from(camera.centerCoordinate),[-35.61001,-8.61002]);
        assert.equal(camera.zoomLevel,17.5);assert.equal(camera.pitch,48);
    }finally{h.unmount();}
});
test('limite operacional e viewport impedem zoom out excessivo',()=>{
    const {enquadramentoVisaoGeral,ZOOM_MIN_VISAO_GERAL}=load('src/services/cameraNavegacao.ts');
    const gps=[-35.6,-8.6], perto=[-35.601,-8.601], longe=[-35.3,-8.3];
    assert.equal(ZOOM_MIN_VISAO_GERAL,13.5);
    const centro=enquadramentoVisaoGeral(gps,[longe,[0,0]]);
    assert.equal(centro.tipo,'CENTRO');assert.equal(centro.zoom,15.5);
    const limites=enquadramentoVisaoGeral(gps,[longe,perto],{largura:300,altura:300});
    assert.equal(limites.tipo,'LIMITES');
    assert.ok(limites.ne[0]<-35.59&&limites.ne[1]<-8.59);
    assert.equal(enquadramentoVisaoGeral(gps,[perto],{largura:10,altura:10}).tipo,'CENTRO');
    const tres=enquadramentoVisaoGeral(gps,[[-35.601,-8.601],[-35.602,-8.602],[-35.603,-8.603],[-35.61,-8.61]]);
    assert.ok(tres.sw[0]>-35.604&&tres.sw[1]>-8.604);
});
test('retorno do modo livre usa última leitura física mesmo sem novo quadro animado',async()=>{
    const h=harness();
    try{
        h.render();await flush();h.render();
        nodes(h.render()).find(n=>n.type==='Map').props.onCameraChanged({gestures:{isGestureActive:true},properties:{zoom:12}});
        h.tick({longitude:-35.5999,latitude:-8.5999},{speed:6,heading:45});
        nodes(h.render()).find(n=>n.type==='Controls').props.onAlternarCamera();
        assert.deepEqual(Array.from(h.cameras.at(-1).centerCoordinate),[-35.5999,-8.5999]);
        assert.equal(h.cameras.at(-1).zoomLevel,17.5);
        assert.equal(nodes(h.render()).find(n=>n.type==='Camera').props.defaultSettings,undefined);
    }finally{h.unmount();}
});

test('GPS stale e alternância rápida mantêm um único comando completo por toque, sem origem estática',async()=>{
    const h=harness();
    try{
        h.render();await flush();h.render();
        const gps=[-35.5999,-8.5999];
        h.tick({longitude:gps[0],latitude:gps[1]},{speed:5,heading:45});
        h.frame(320);
        h.advance(5500);
        const tela=h.render();
        const controls=nodes(tela).find(n=>n.type==='Controls');
        const mapa=nodes(tela).find(n=>n.type==='Map');
        const start=h.cameras.length;
        controls.props.onAlternarCamera();
        controls.props.onAlternarCamera();
        assert.equal(h.cameras.length,start+2);
        assert.equal(h.cameras[start].pitch,0);
        assert.equal(h.cameras[start+1].pitch,48);
        mapa.props.onLayout();
        mapa.props.onDidFinishLoadingStyle();
        mapa.props.onDidFinishLoadingMap();
        assert.equal(h.cameras.length,start+2,'callbacks não interrompem a transição');
        h.advance(1000);
        // Uma leitura imprecisa pode atualizar o marcador, nunca a âncora da câmera.
        h.tick({longitude:-35,latitude:-8},{accuracy:100,advance:1000});
        h.frame(320);
        nodes(h.render()).find(n=>n.type==='Map').props.onLayout();
        for(const cmd of h.cameras.slice(start)){
            assert.deepEqual(Array.from(cmd.centerCoordinate),gps);
            assert.equal(cmd.fitBounds,undefined);
        }
        assert.equal(nodes(h.render()).find(n=>n.type==='Camera').props.defaultSettings,undefined);
    }finally{h.unmount();}
});
test('zoom de visão geral ancorada considera somente paradas que cabem sem mover GPS',()=>{
    const {zoomVisaoGeralAncorada}=load('src/services/cameraNavegacao.ts');
    const gps=[-35.6,-8.6],janela={largura:300,altura:400};
    assert.equal(zoomVisaoGeralAncorada(gps,[[-35,-8],[0,0]],janela),15.5);
    const zoom=zoomVisaoGeralAncorada(gps,[[-35.605,-8.605]],janela);
    assert.ok(zoom>=13.5&&zoom<15.5);
    assert.equal(zoomVisaoGeralAncorada(gps,[[-35.605,-8.605]],{largura:20,altura:20}),15.5);
});

test('câmera recupera leitura física após relógio do aparelho recuar',async()=>{
    const h=harness();
    try{
        h.render();await flush();h.render();
        nodes(h.render()).find(n=>n.type==='Controls').props.onAlternarCamera();
        nodes(h.render()).find(n=>n.type==='Controls').props.onAlternarCamera();
        const gps=[-35.5999,-8.5999],antes=h.cameras.length;
        h.tick({longitude:gps[0],latitude:gps[1]},{advance:-60000,speed:5,heading:45});
        h.frame(320);
        assert.ok(h.cameras.length>antes,'o follow não fica bloqueado pelo timestamp futuro');
        assert.deepEqual(Array.from(h.cameras.at(-1).centerCoordinate),gps);
        nodes(h.render()).find(n=>n.type==='Controls').props.onAlternarCamera();
        assert.deepEqual(Array.from(h.cameras.at(-1).centerCoordinate),gps);
    }finally{h.unmount();}
});

test('recálculo circular está acima da velocidade nos dois modos, com destaque e bloqueio durante consulta',()=>{
    const jsx=(type,props)=>({type,props});
    const {ControlesViagem}=load('src/components/mapa/ControlesViagem.tsx',{
        'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{View:'View',Text:'Text',TouchableOpacity:'Button',ActivityIndicator:'Spinner',StyleSheet:{create:x=>x,hairlineWidth:1}},
        '@expo/vector-icons':{Ionicons:'Icon'},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:8,bottom:16,left:24,right:8})},
        '../../styles/theme':load('src/styles/theme.ts'),'../../services/cameraNavegacao':load('src/services/cameraNavegacao.ts'),'./DeslizarConfirmacao':{DeslizarConfirmacao:'Swipe'}
    });
    let calls=0;
    const base={distanciaRestante:100,etaMinutos:2,viagemAtiva:true,onIniciarViagem(){},onEncerrarViagem(){},velocidadeAtual:0,onRecalcularTrajeto:()=>calls++};
    for(const inicioPaisagem of [undefined,240]){
        const t=ControlesViagem({...base,inicioPaisagem});
        const control=nodes(t).find(n=>n.props.accessibilityLabel==='Recalcular trajeto');
        const speed=nodes(t).find(n=>n.props.accessibilityLabel==='0 quilômetros por hora');
        const column=nodes(t).find(n=>Array.isArray(n.props.children)&&n.props.children.includes(control)&&n.props.children.includes(speed));
        assert.ok(column);assert.ok(column.props.children.indexOf(control)<column.props.children.indexOf(speed));
        assert.ok(column.props.style.gap>=8);assert.equal(column.props.style.alignSelf,'flex-end');
        const style=Object.assign({},...control.props.style.filter(Boolean));assert.equal(style.width,48);assert.equal(style.height,48);assert.equal(style.borderRadius,24);
        assert.equal(t.props.style[1].left,inicioPaisagem??0);assert.equal(control.props.disabled,false);
        control.props.onPress();
        const active=ControlesViagem({...base,inicioPaisagem,destacarRecalculo:true,recalculandoTrajeto:true});
        const busy=nodes(active).find(n=>n.props.accessibilityLabel==='Recalcular trajeto');
        assert.equal(busy.props.accessibilityState.busy,true);assert.equal(busy.props.disabled,true);
        assert.ok(nodes(busy).some(n=>n.type==='Spinner'));assert.notEqual(Object.assign({},...busy.props.style.filter(Boolean)).backgroundColor,style.backgroundColor);
        busy.props.onPress();
        const offline=ControlesViagem({...base,inicioPaisagem,recalculoDesabilitado:true});
        const unavailable=nodes(offline).find(n=>n.props.accessibilityLabel==='Recalcular trajeto');
        assert.equal(unavailable.props.disabled,true);unavailable.props.onPress();
    }
    assert.equal(calls,2);
    assert.ok(!nodes(ControlesViagem({...base,viagemAtiva:false})).some(n=>n.props.accessibilityLabel==='Recalcular trajeto'));
});
test('mapa mantém uma única ação de recálculo fora do painel de manobras e respeita rede',async()=>{
    const h=harness({mapboxStatus:503});
    try{
        h.render();await flush();h.render();
        for(const [w,height] of [[390,844],[568,320],[844,390]]){
            const t=h.rotacionar(w,height);
            const buttons=nodes(t).filter(n=>n.props.accessibilityLabel==='Recalcular trajeto');
            const panel=nodes(t).find(n=>n.type==='Maneuver');
            const controls=nodes(t).find(n=>n.type==='Controls');
            assert.equal(buttons.length,1);assert.ok(nodes(controls).includes(buttons[0]));
            assert.ok(!nodes(panel).some(n=>n.props.accessibilityLabel==='Recalcular trajeto'));
            assert.equal(controls.props.destacarRecalculo,true);
        }
        h.setOnline(false);const t=h.render();
        assert.equal(nodes(t).find(n=>n.props.accessibilityLabel==='Recalcular trajeto').props.disabled,true);
    }finally{h.unmount();}
});
