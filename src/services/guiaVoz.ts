import type { ResumoCompacto } from './navegacaoCompacta';

// Somente frases estáticas do motor. Nunca sintetizar nomes, endereços ou texto remoto arbitrário.
const instrucoes = new Set(['Vire à esquerda','Vire à direita','Faça o retorno','Siga pela rotatória','Mantenha à esquerda','Mantenha à direita','Siga em frente','Chegue à próxima parada']);
export function criarGuiaVoz(){
    let chaveAnterior='', etapa=0, ultimo=-Infinity;
    return {
        reset(){chaveAnterior='';etapa=0;ultimo=-Infinity;},
        avaliar(chave:string,resumo:ResumoCompacto|null,agora:number):string|null {
            if(!chave||!resumo||!Number.isFinite(agora)||!Number.isFinite(resumo.validoAte)||
                resumo.validoAte<=agora||resumo.validoAte-agora>15000||!instrucoes.has(resumo.instrucao))return null;
            const d=resumo.distanciaManobra;
            if(d===null||!Number.isFinite(d)||d<0||d>200)return null;
            if(chave!==chaveAnterior){chaveAnterior=chave;etapa=0;}
            const proxima=d<=50?2:1;
            if(proxima<=etapa||agora-ultimo<4000)return null;
            etapa=proxima;ultimo=agora;
            return proxima===2?resumo.instrucao:`Em ${Math.max(50,Math.round(d/25)*25)} metros, ${resumo.instrucao.toLocaleLowerCase('pt-BR')}`;
        }
    };
}
