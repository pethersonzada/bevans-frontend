export type SentidoLembrete='IDA'|'VOLTA';
export type PerfilLembrete='passageiro'|'motorista';
export type ConfigLembretes={ida:string;volta:string;antecedencia:string;dias:number[]};
export const configVazia=():ConfigLembretes=>({ida:'',volta:'',antecedencia:'',dias:[]});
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
// Normaliza espaços externos, caracteres de formatação e dígitos de largura
// completa que teclados/colagem podem inserir. Não aceita texto ou valores ambíguos.
function texto(s:unknown){return typeof s==='string'?s.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g,'').trim():null;}
function minutos(s:unknown){
    const t=texto(s);
    if(t===null||!/^\d{1,3}$/.test(t))return null;
    const n=Number(t);return n<=720?n:null;
}
export function normalizarHorario(s:unknown):string|null{
    const t=texto(s);
    if(t===null)return null;
    if(!t)return '';
    const m=/^(\d{1,2}):([0-5]\d)$/.exec(t);
    if(!m||Number(m[1])>23)return null;
    return m[1].padStart(2,'0')+':'+m[2];
}
function hora(s:unknown){
    const t=normalizarHorario(s);
    if(!t)return null;
    const [h,m]=t.split(':').map(Number);return h*60+m;
}
export function formatarHorario(d:Date){return Number.isFinite(d.getTime())?String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'):'';}
export function dataSeletorHorario(s:string,agora=new Date()){
    const h=hora(s),d=new Date(agora);
    if(h!==null)d.setHours(Math.floor(h/60),h%60,0,0);
    else d.setSeconds(0,0);
    return d;
}
export function normalizarConfig(c:unknown,perfil:PerfilLembrete):ConfigLembretes|null{
    if(!c||typeof c!=='object')return null;
    const v=c as Partial<ConfigLembretes>;
    const ida=normalizarHorario(v.ida),volta=normalizarHorario(v.volta);
    if(ida===null||volta===null||(!ida&&!volta)||!Array.isArray(v.dias)||!v.dias.length||
        !v.dias.every(d=>Number.isInteger(d)&&d>=0&&d<=6))return null;
    const antecedencia=minutos(v.antecedencia);
    if(perfil==='passageiro'&&(antecedencia===null||antecedencia<=0))return null;
    return {ida,volta,antecedencia:perfil==='passageiro'?String(antecedencia):'',dias:[...new Set(v.dias)].sort((a,b)=>a-b)};
}
// Compatibilidade somente na leitura de preferências anteriores à versão direta.
// Nunca subtrair novamente de um horário já salvo como alerta.
export function lerConfigLembretes(c:unknown,perfil:PerfilLembrete){
    if(perfil!=='motorista'||!c||typeof c!=='object')return {config:normalizarConfig(c,perfil),legado:false,diaAnterior:false};
    const v=c as Partial<ConfigLembretes>&{viagem?:unknown;margem?:unknown};
    if(!('viagem' in v)&&!('margem' in v))return {config:normalizarConfig(c,perfil),legado:false,diaAnterior:false};
    const viagem=minutos(v.viagem),margem=minutos(v.margem);
    const base=normalizarConfig(v,perfil);
    if(!base||viagem===null||viagem<=0||margem===null)return {config:null,legado:true,diaAnterior:false};
    let diaAnterior=false;
    const converter=(s:string)=>{
        const h=hora(s);
        if(h===null)return '';
        const total=h-viagem-margem;
        if(total<0)diaAnterior=true;
        const m=((total%1440)+1440)%1440;
        return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
    };
    const config={...base,ida:converter(base.ida),volta:converter(base.volta)};
    return {config,legado:true,diaAnterior};
}
export function validarConfig(c:ConfigLembretes,perfil:PerfilLembrete){return normalizarConfig(c,perfil)!==null;}
function minutosAlerta(c:ConfigLembretes,perfil:PerfilLembrete,sentido:SentidoLembrete){
    const h=hora(sentido==='IDA'?c.ida:c.volta);
    if(h===null||perfil==='motorista')return h;
    const antecedencia=minutos(c.antecedencia);
    return antecedencia===null||antecedencia<=0?null:h-antecedencia;
}
export function previaLembrete(c:ConfigLembretes,perfil:PerfilLembrete,sentido:SentidoLembrete){
    const total=minutosAlerta(c,perfil,sentido);
    if(total===null)return null;
    const m=((total%1440)+1440)%1440;
    return {horario:String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0'),diasAntes:Math.max(0,-Math.floor(total/1440))};
}
export function planejarLembretes(owner:string,turma:number,perfil:PerfilLembrete,c:ConfigLembretes,
    concluidos:readonly SentidoLembrete[],agora=new Date(),horizonte=7):Lembrete[]{
    const normal=normalizarConfig(c,perfil);
    if(!owner||!Number.isSafeInteger(turma)||turma<=0||!normal)return [];
    c=normal;
    const result:Lembrete[]=[];
    for(let offset=0;offset<horizonte;offset++){
        const dia=new Date(agora.getFullYear(),agora.getMonth(),agora.getDate()+offset);
        if(!c.dias.includes(dia.getDay()))continue;
        const data=dataLocal(dia);
        for(const sentido of ['IDA','VOLTA'] as const){
            if(offset===0&&concluidos.includes(sentido))continue;
            const total=minutosAlerta(c,perfil,sentido);
            if(total===null)continue;
            const at=new Date(dia);at.setMinutes(total,0,0);
            if(at.getTime()<=agora.getTime())continue;
            result.push({id:idLembrete(owner,turma,data,sentido,perfil),at:at.getTime(),sentido,data,
                title:perfil==='motorista'?'Lembrete de partida':'Confirme sua presença',
                body:perfil==='motorista'?'Horário de alerta de '+sentido.toLowerCase()+' configurado por você. Confira as condições da viagem.':
                    'Confirme a '+sentido.toLowerCase()+' antes do horário-limite que você configurou.'});
        }
    }
    return result;
}
