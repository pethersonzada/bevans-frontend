const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./helpers/excursoes.cjs');
const memory=new Map();
const m=harness('src/services/favoritosPresenca.ts',{extras:{
 '@react-native-async-storage/async-storage':{__esModule:true,default:{getItem:async k=>memory.get(k)??null,setItem:async(k,v)=>{memory.set(k,v);}}},
 './catalogo':{recursoId:v=>{const id=Number(v);if(!Number.isSafeInteger(id)||id<=0)throw Error('inválido');return id;}}
}}).mod;
test('favoritos separados por conta, turma e sentido, sem endereço completo em disco',async()=>{
 await m.salvarFavoritosPresenca('1',14,{ida:3,volta:5});
 assert.equal((await m.lerFavoritosPresenca('1',14)).volta,5);
 assert.equal((await m.lerFavoritosPresenca('2',14)).ida,null);
 assert.equal((await m.lerFavoritosPresenca('1',15)).ida,null);
 assert.ok([...memory.values()].every(v=>!v.includes('rua')));
 await m.salvarFavoritosPresenca('1',14,{ida:null,volta:null});
 assert.equal((await m.lerFavoritosPresenca('1',14)).volta,null);
});
test('não sugere endereço removido ou quando a parada é definida pela turma',()=>{
 const f={ida:3,volta:5},enderecos=[{id:3},{id:5}];
 assert.equal(m.favoritosDisponiveis(f,enderecos,true,false).ida,null);
 assert.equal(m.favoritosDisponiveis(f,[{id:3}]).volta,null);
 assert.equal(m.favoritosDisponiveis(f,enderecos).volta,5);
 assert.equal(m.normalizarFavoritos({ida:-1,volta:'3'}).volta,null);
});
