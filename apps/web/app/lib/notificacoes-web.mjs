import {ep} from './bevans-api.mjs';

export function lerPaginaNotificacoes(valor, solicitada) {
 const {content,number,totalPages,totalElements}=valor||{};
 if(!Array.isArray(content)||!Number.isSafeInteger(number)||number!==solicitada||
    !Number.isSafeInteger(totalPages)||totalPages<0||
    !Number.isSafeInteger(totalElements)||totalElements<0||
    content.some(n=>!n||!Number.isSafeInteger(n.id)||n.id<=0||
      typeof n.titulo!=='string'||typeof n.mensagem!=='string'))
  throw Error('O servidor retornou uma página de notificações inválida.');
 return {itens:content,pagina:number,totalPaginas:totalPages,total:totalElements};
}

export async function carregarCentralNotificacoes(api,pagina,signal) {
 const carregar=async n=>lerPaginaNotificacoes(await api(ep.notificacoesPagina(n),{signal}),n);
 let [resultado,naoLidas]=await Promise.all([carregar(pagina),api(ep.notificacoesNaoLidas,{signal})]);
 if(!Number.isSafeInteger(naoLidas)||naoLidas<0)throw Error('Contagem de notificações inválida.');
 // A página pode desaparecer após limpeza em outro dispositivo.
 const ultima=Math.max(0,resultado.totalPaginas-1);
 if(resultado.pagina>ultima)resultado=await carregar(ultima);
 return {...resultado,naoLidas};
}
