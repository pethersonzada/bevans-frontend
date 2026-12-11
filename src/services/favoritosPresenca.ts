import AsyncStorage from '@react-native-async-storage/async-storage';
import { recursoId } from './catalogo';
import type { EnderecoPresenca } from '../types/presenca';

export type FavoritosPresenca={ida:number|null;volta:number|null};
export const favoritosVazios=():FavoritosPresenca=>({ida:null,volta:null});
const idValido=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const chave=(conta:string,turma:number)=>`@bevans:presenca:favoritos:v1:${recursoId(conta)}:${recursoId(turma)}`;
const pendentes=new Map<string,Promise<void>>();
export function normalizarFavoritos(v:unknown):FavoritosPresenca {
    const f=v&&typeof v==='object'?v as Partial<FavoritosPresenca>:{};
    return {ida:idValido(f.ida)?f.ida:null,volta:idValido(f.volta)?f.volta:null};
}
export function favoritosDisponiveis(f:FavoritosPresenca,enderecos:readonly EnderecoPresenca[],paradaIda=false,paradaVolta=false){
    const ids=new Set(enderecos.map(e=>e.id));
    return {ida:!paradaIda&&f.ida!==null&&ids.has(f.ida)?f.ida:null,volta:!paradaVolta&&f.volta!==null&&ids.has(f.volta)?f.volta:null};
}
export async function lerFavoritosPresenca(conta:string,turma:number):Promise<FavoritosPresenca>{
    const key=chave(conta,turma);
    await pendentes.get(key)?.catch(()=>{});
    const raw=await AsyncStorage.getItem(key);
    if(!raw)return favoritosVazios();
    try{const v=JSON.parse(raw);return v?.versao===1?normalizarFavoritos(v.favoritos):favoritosVazios();}
    catch{return favoritosVazios();}
}
export function salvarFavoritosPresenca(conta:string,turma:number,f:FavoritosPresenca):Promise<void>{
    const key=chave(conta,turma),payload=JSON.stringify({versao:1,favoritos:normalizarFavoritos(f)});
    const tarefa=(pendentes.get(key)??Promise.resolve()).catch(()=>{}).then(()=>AsyncStorage.setItem(key,payload));
    pendentes.set(key,tarefa);
    return tarefa.finally(()=>{if(pendentes.get(key)===tarefa)pendentes.delete(key);});
}
