import { useEffect,useRef,useState } from 'react';
import { Text,View } from 'react-native';
import { useRemoteResource } from '../../hooks/useRemoteResource';
import { decidirAlteracao,listarAlteracoes,type PedidoAlteracao } from '../../services/alteracaoViagem';
import { ActionButton,Notice,Section,ui } from '../ui/Primitives';
import { errorMessage } from '../../config/api';

export function AlteracoesViagemMotorista({viagemId,sentido,onChanged}:{viagemId:number;sentido:'IDA'|'VOLTA';onChanged:()=>void}){
    const resource=useRemoteResource(`alteracoes-motorista:${viagemId}`,signal=>listarAlteracoes(viagemId,signal),10000);
    const [decisao,setDecisao]=useState<{pedido:PedidoAlteracao;aprovar:boolean}|null>(null);
    const [busy,setBusy]=useState(false),[feedback,setFeedback]=useState('');
    const pending=useRef(false),mounted=useRef(true);
    useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
    const confirmar=async()=>{
        if(!decisao||pending.current||resource.error)return;
        if(!resource.data?.some(p=>p.id===decisao.pedido.id)){setDecisao(null);setFeedback('O pedido mudou. Atualize antes de decidir.');return;}
        pending.current=true;setBusy(true);setFeedback('');
        try{
            await decidirAlteracao(viagemId,decisao.pedido.id,decisao.aprovar);
            if(mounted.current){setFeedback(decisao.aprovar?'Pedido aprovado. Atualizando o roteiro oficial…':'Pedido recusado.');setDecisao(null);onChanged();}
        }catch(e){if(mounted.current){setFeedback(errorMessage(e));setDecisao(null);}}
        finally{pending.current=false;if(mounted.current){setBusy(false);resource.reload();}}
    };
    return <Section title="Pedidos de alteração" description="Pare a van antes de analisar. A aprovação exige GPS recente e veículo parado.">
        {!!resource.error&&<Notice>{resource.error}</Notice>}
        {!!feedback&&<Text style={ui.body} accessibilityLiveRegion="polite">{feedback}</Text>}
        {!resource.data&&!resource.error&&<Text style={ui.body}>Consultando pedidos…</Text>}
        {resource.data?.length===0&&<Notice>Nenhum pedido pendente.</Notice>}
        {resource.data?.map(p=><View key={p.id} style={{gap:8,borderBottomWidth:1,borderColor:'#777',paddingBottom:12}}>
            <Text style={ui.label}>{p.nome}</Text>
            <Text style={ui.body}>{p.novoPassageiro?'Presença tardia':'Alteração de endereço'} · {p.enderecoNome}</Text>
            <ActionButton title="Analisar aprovação" disabled={busy||!!decisao||!!resource.error} onPress={()=>setDecisao({pedido:p,aprovar:true})}/>
            <ActionButton title="Recusar pedido" variant="danger" disabled={busy||!!decisao||!!resource.error} onPress={()=>setDecisao({pedido:p,aprovar:false})}/>
        </View>)}
        {decisao&&<>
            <Notice>{decisao.aprovar
                ? sentido==='VOLTA'&&decisao.pedido.novoPassageiro
                    ? 'Confirme que este passageiro está realmente na van e que você pode realizar o desembarque solicitado.'
                    : 'Confirme que pode atender o novo endereço. A aprovação muda o roteiro e a presença.'
                : 'O roteiro e a presença atuais serão mantidos.'}</Notice>
            <Text style={ui.label}>{decisao.pedido.nome} · {decisao.pedido.enderecoNome}</Text>
            <ActionButton title={decisao.aprovar?'Confirmar aprovação':'Confirmar recusa'} variant={decisao.aprovar?'primary':'danger'} busy={busy} disabled={!!resource.error} onPress={()=>void confirmar()}/>
            <ActionButton title="Voltar" disabled={busy} onPress={()=>setDecisao(null)}/>
        </>}
        <ActionButton title="Atualizar pedidos" disabled={busy} onPress={resource.reload}/>
    </Section>;
}
