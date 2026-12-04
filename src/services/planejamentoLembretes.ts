export type SentidoLembrete='IDA'|'VOLTA';
export type PerfilLembrete='passageiro'|'motorista';
export type ConfigLembretes={ida:string;volta:string;viagem:string;margem:string;antecedencia:string;dias:number[]};
export const configVazia=():ConfigLembretes=>({ida:'',volta:'',viagem:'',margem:'',antecedencia:'',dias:[]});
export type Lembrete={id:string;at:number;sentido:SentidoLembrete;data:string;title:string;body:string};
export const prefixoLembretes='bevans:lembrete:';
export function dataLocal(d:Date){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
export function prefixoConta(owner:string){return prefixoLembretes+encodeURIComponent(owner)+':';}
export function prefixoTurma(owner:string,turma:number){return prefixoConta(owner)+turma+':';}
export function idLembrete(owner:string,turma:number,data:string,sentido:SentidoLembrete,perfil:PerfilLembrete){
    return prefixoTurma(owner,turma)+data+':'+sentido+':'+perfil;
}
export function sentidosConfirmados(status:string|null|undefined):SentidoLembrete[]{
    if(status==='AMBOS'||status==='NAO_VOU')return ['IDA','VOLTA'];
    return status==='IDA'||status==='VOLTA'?[status]:[];
}
function minutos(s:string){
    if(!/^\d{1,3}$/.test(s))return null;
    const n=Number(s);return n<=720?n:null;
}
function hora(s:string){
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))return null;
    const [h,m]=s.split(':').map(Number);return h*60+m;
}
export function validarConfig(c:ConfigLembretes,perfil:PerfilLembrete){
    return (hora(c.ida)!==null||hora(c.volta)!==null) &&
        (!c.ida||hora(c.ida)!==null)&&(!c.volta||hora(c.volta)!==null)&&
        Array.isArray(c.dias)&&c.dias.length>0&&c.dias.every(d=>Number.isInteger(d)&&d>=0&&d<=6)&&
        (perfil==='motorista'?minutos(c.viagem)!==null&&Number(c.viagem)>0&&minutos(c.margem)!==null:minutos(c.antecedencia)!==null&&Number(c.antecedencia)>0);
}
export function planejarLembretes(owner:string,turma:number,perfil:PerfilLembrete,c:ConfigLembretes,
    concluidos:readonly SentidoLembrete[],agora=new Date(),horizonte=7):Lembrete[]{
    if(!owner||!Number.isSafeInteger(turma)||turma<=0||!validarConfig(c,perfil))return [];
    const result:Lembrete[]=[];
    for(let offset=0;offset<horizonte;offset++){
        const dia=new Date(agora.getFullYear(),agora.getMonth(),agora.getDate()+offset);
        if(!c.dias.includes(dia.getDay()))continue;
        const data=dataLocal(dia);
        for(const sentido of ['IDA','VOLTA'] as const){
            if(offset===0&&concluidos.includes(sentido))continue;
            const h=hora(sentido==='IDA'?c.ida:c.volta);
            if(h===null)continue;
            const lead=perfil==='motorista'?Number(c.viagem)+Number(c.margem):Number(c.antecedencia);
            const at=new Date(dia);at.setMinutes(h-lead,0,0);
            if(at.getTime()<=agora.getTime())continue;
            result.push({id:idLembrete(owner,turma,data,sentido,perfil),at:at.getTime(),sentido,data,
                title:perfil==='motorista'?'Horário estimado de partida':'Confirme sua presença',
                body:perfil==='motorista'?'Hora estimada de sair para o turno de '+sentido.toLowerCase()+'. Confira as condições da viagem.':
                    'Confirme a '+sentido.toLowerCase()+' antes do horário-limite que você configurou.'});
        }
    }
    return result;
}
