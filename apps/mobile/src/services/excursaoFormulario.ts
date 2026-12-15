export {modosColeta,selecionarDataHora,validarDatasExcursao,validarValidadeConvite} from '../../../../packages/operations/excursoes/formulario.ts';
export async function compartilharConviteSeguro(link: string, share: (link: string) => Promise<{action:string}>, sharedAction: string) {
    try { const resultado = await share(link); return resultado.action === sharedAction
        ? 'Link disponibilizado ao compartilhamento do sistema. A entrega ao destinatário não foi confirmada.'
        : 'Compartilhamento cancelado. O convite foi criado e pode ser compartilhado novamente ou revogado.';
    } catch { return 'Não foi possível abrir o compartilhamento. O convite foi criado; tente compartilhar novamente ou revogue-o.'; }
}
