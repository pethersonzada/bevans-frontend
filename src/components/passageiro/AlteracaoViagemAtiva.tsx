import { useEffect,useRef,useState } from 'react';
import { Text,View } from 'react-native';
import { useRemoteResource } from '../../hooks/useRemoteResource';
import { cancelarAlteracao,consultarMinhaAlteracao,planejarVoltaDuranteIda,solicitarAlteracao,solicitarCancelamentoPresenca } from '../../services/alteracaoViagem';
import type { EnderecoPresenca } from '../../types/presenca';
import { ActionButton,Choice,Notice,Section,ui } from '../ui/Primitives';
import { errorMessage } from '../../config/api';

export function AlteracaoViagemAtiva({viagemId,enderecos}:{viagemId:number;enderecos:EnderecoPresenca[]}){
    const resource=useRemoteResource(`alteracao-minha:${viagemId}`,signal=>consultarMinhaAlteracao(viagemId,signal),10000);
    const [confirmarCancelamento,setConfirmarCancelamento]=useState(false);
    const [volta,setVolta]=useState<number|null>(null);
    const [endereco,setEndereco]=useState<number|null>(null),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState('');
    const pending=useRef(false),mounted=useRef(true);
    useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
    const data=resource.data,pedido=data?.solicitacao;
    const executar=async(action:()=>Promise<unknown>,mensagem:string)=>{
        if(pending.current)return;
        pending.current=true;setBusy(true);setFeedback('');
        try{await action();if(mounted.current){setFeedback(mensagem);setConfirmarCancelamento(false);setEndereco(null);setVolta(null);}}
        catch(e){if(mounted.current)setFeedback(errorMessage(e));}
        finally{pending.current=false;if(mounted.current){setBusy(false);resource.reload();}}
    };
    if(!data&&!resource.error&&!feedback)return null;
    if(data&&!data.habilitada&&!data.podePlanejarVolta&&!pedido&&!feedback)return <Notice>{data.motivo||'Alteração indisponível nesta viagem.'}</Notice>;
    return <Section title="Alterar viagem em andamento" description="A alteração do sentido em andamento exige aprovação. A volta futura pode ser confirmada separadamente.">
        {!!resource.error&&<><Notice>{resource.error}</Notice><ActionButton title="Atualizar pedido" onPress={resource.reload}/></>}
        {!!feedback&&<Text accessibilityLiveRegion="polite" style={ui.body}>{feedback}</Text>}
        {pedido&&<View style={{gap:8}}>
            <Text style={ui.label}>{pedido.estado==='PENDENTE'?'Aguardando aprovação':pedido.estado==='APROVADA'?(pedido.cancelamento?'Presença cancelada':'Pedido aprovado'):pedido.estado==='RECUSADA'?'Pedido recusado':'Pedido cancelado'}</Text>
            <Text style={ui.caption}>{data?.sentido==='VOLTA'?'Volta · Desembarque':'Ida · Embarque'}</Text>
            {pedido.cancelamento&&<Text style={ui.label}>Cancelamento da presença</Text>}
            <Text style={ui.body}>{pedido.enderecoNome}</Text>
            {pedido.estado==='PENDENTE'&&<>
                <Notice>{pedido.cancelamento?'Sua presença continua confirmada até o motorista aprovar o cancelamento.':'Continue considerando o ponto original até o motorista aprovar. Se ainda não estava confirmado, aguarde a aprovação antes de contar com a viagem.'}</Notice>
                <ActionButton title="Cancelar pedido" disabled={busy||!!resource.error} onPress={()=>void executar(()=>cancelarAlteracao(viagemId,pedido.id),'Cancelamento recebido. Consultando o servidor…')}/>
            </>}
        </View>}
        {data?.habilitada&&pedido?.estado!=='PENDENTE'&&<>
            <Text style={ui.label}>{data.sentido==='IDA'?'Endereço de busca nesta ida':'Endereço de desembarque nesta volta'}</Text>
            <Text style={ui.body}>Selecione um endereço cadastrado para confirmar sua presença neste sentido ou alterar o ponto atual.</Text>
            {!enderecos.length&&<Notice>Cadastre um endereço no perfil e volte para solicitar.</Notice>}
            {enderecos.map(e=><Choice key={e.id} label={e.apelido||e.rua||'Endereço cadastrado'}
                description={[e.rua,e.numero,e.bairro].filter(Boolean).join(' · ')}
                selected={endereco===e.id} disabled={busy} onPress={()=>setEndereco(e.id)}/>)}
            <ActionButton title={data.sentido==='IDA'?'Solicitar embarque na ida':'Solicitar presença na volta'} variant="primary" busy={busy} disabled={endereco===null||!!resource.error}
                onPress={()=>{if(endereco!==null)void executar(()=>solicitarAlteracao(viagemId,endereco),'Pedido enviado. Aguarde a decisão do motorista.');}}/>
        </>}
        {data?.podeCancelarPresenca&&pedido?.estado!=='PENDENTE'&&<View style={{gap:8}}>
            {confirmarCancelamento?<><Notice>Cancelar a presença apenas neste sentido? O motorista precisa confirmar que você não está na van. O outro sentido será mantido.</Notice>
                <ActionButton title="Enviar pedido de cancelamento" variant="danger" busy={busy} disabled={!!resource.error}
                    onPress={()=>void executar(()=>solicitarCancelamentoPresenca(viagemId),'Cancelamento solicitado. Aguarde a aprovação.')}/>
                <ActionButton title="Voltar" disabled={busy} onPress={()=>setConfirmarCancelamento(false)}/>
            </>:<ActionButton title={data.sentido==='IDA'?'Cancelar presença na ida':'Cancelar presença na volta'} variant="danger" disabled={busy||!!resource.error} onPress={()=>setConfirmarCancelamento(true)}/>}
        </View>}
        {data&&!data.habilitada&&!!data.motivo&&<Notice>{data.motivo}</Notice>}
        {data?.podePlanejarVolta&&<View style={{gap:10}}>
            <Text accessibilityRole="header" style={ui.label}>Volta · Confirmar presença e desembarque</Text>
            <Notice>A volta ainda não começou. Você pode confirmar ou mudar o endereço de desembarque sem alterar a ida.</Notice>
            {data.enderecoVoltaPlanejadoId!=null&&<Text style={ui.body}>Volta confirmada: {enderecos.find(e=>e.id===data.enderecoVoltaPlanejadoId)?.apelido||enderecos.find(e=>e.id===data.enderecoVoltaPlanejadoId)?.rua||'Endereço cadastrado'}</Text>}
            {enderecos.map(e=><Choice key={e.id} label={e.apelido||e.rua||'Endereço cadastrado'}
                description={[e.rua,e.numero,e.bairro].filter(Boolean).join(' · ')}
                selected={(volta??data.enderecoVoltaPlanejadoId)===e.id} disabled={busy} onPress={()=>setVolta(e.id)}/>)}
            <ActionButton title="Confirmar volta" variant="primary" busy={busy} disabled={volta===null||volta===data.enderecoVoltaPlanejadoId||!!resource.error}
                onPress={()=>{if(volta!==null)void executar(()=>planejarVoltaDuranteIda(viagemId,volta),'Volta confirmada. O roteiro da ida permanece igual.');}}/>
        </View>}
    </Section>;
}
