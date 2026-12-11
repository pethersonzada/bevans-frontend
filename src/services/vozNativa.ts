import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
type Estado='preparando'|'pronta'|'indisponivel';
type Modulo={
    ativar():Promise<boolean>;
    falar(texto:string,validoAte:number):Promise<boolean>;
    parar():Promise<boolean>;
    desativar():Promise<boolean>;
    addListener(evento:'estadoVoz',fn:(e:{estado:Estado})=>void):{remove():void};
};
const modulo=Platform.OS==='android'?requireOptionalNativeModule<Modulo>('BevansNavigationVoice'):null;
export const vozNativa={
    disponivel:()=>!!modulo,
    assinar(fn:(estado:Estado)=>void){const sub=modulo?.addListener('estadoVoz',e=>fn(e.estado));return ()=>sub?.remove();},
    ativar:()=>modulo?.ativar().catch(()=>false)??Promise.resolve(false),
    falar:(texto:string,validoAte:number)=>modulo?.falar(texto,validoAte).catch(()=>false)??Promise.resolve(false),
    parar:()=>modulo?.parar().catch(()=>false)??Promise.resolve(false),
    desativar:()=>modulo?.desativar().catch(()=>false)??Promise.resolve(false),
};
