import type { LocationObject } from 'expo-location';
export type AmostraSegundoPlano = { uid: string; tipo: 'VIAGEM' | 'EXCURSAO'; id: string; loc: LocationObject };
type Ouvinte = (amostra: AmostraSegundoPlano) => void;
// Sem fila ou armazenamento; somente o motor já montado pode consumir.
let ouvinte: Ouvinte | null = null;
export function assinarAmostrasSegundoPlano(fn: Ouvinte) {
    if (ouvinte) return ()=>{};
    ouvinte=fn;
    return ()=>{if(ouvinte===fn)ouvinte=null;};
}
export function entregarAmostraSegundoPlano(amostra: AmostraSegundoPlano) { ouvinte?.(amostra); }
export function existeMotorSegundoPlano() {return ouvinte!==null;}
