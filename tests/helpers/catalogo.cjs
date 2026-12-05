const {harness,nodes}=require('./excursoes.cjs');
const criarBuscaCatalogo=harness('src/services/buscaCatalogo.ts').mod.criarBuscaCatalogo;
const item=id=>({id,nome:'Rota teste',cidade:'Recife',origem:'Terminal',destino:'Campus',modo:'FIXA',dias:['MONDAY'],horarioIda:'07:00',horarioVolta:null,vagas:{disponiveis:2},favorita:false});
const tick=()=>new Promise(setImmediate);
function catalogoHarness({user={id:'2',tipo:'PASSAGEIRO'},storage={getItem:async()=>null,setItem:async()=>{}},api={}}={}){
 const timers=[];
 const h=harness('src/components/CatalogoRotas.tsx',{user,extras:{
    'react-native':{Text:'Text',View:'View',Pressable:'Pressable',FlatList:'FlatList'},
    './SeletorDataOperacao':{SeletorDataOperacao:'Date'},'./ui/Primitives':require('./ui.cjs'),
    '@react-native-async-storage/async-storage':{__esModule:true,default:storage},
    '../services/buscaCatalogo':{estadoInicialCatalogo:harness('src/services/buscaCatalogo.ts').mod.estadoInicialCatalogo,criarBuscaCatalogo:(query,emit)=>criarBuscaCatalogo(query,emit,(fn,ms)=>{const t={fn,ms,cancelled:false};timers.push(t);return()=>{t.cancelled=true;};})},
    '../services/catalogo':{consultarCatalogoCursor:async()=>({itens:[],proximoCursor:null}),alterarFavorito:async()=>{},...api}
 }});
 function view(){const t=h.render('CatalogoRotas'),list=nodes(t).find(n=>n.type==='FlatList');return {list,tree:{props:{children:[t,list.props.ListHeaderComponent,list.props.ListEmptyComponent,list.props.ListFooterComponent,...list.props.data.map(item=>list.props.renderItem({item}))]}}};}
 return {...h,view,runTimers:()=>{for(const t of timers.splice(0))if(!t.cancelled)t.fn();}};
}
module.exports={catalogoHarness,item,tick};
