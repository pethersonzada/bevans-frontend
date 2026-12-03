import { useThemeRevision } from '../hooks/useThemeRevision';
import { VisaoGeralViagem } from '../components/excursoes/VisaoGeralViagem';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { useRemoteResource } from '../hooks/useRemoteResource';
import { buscarExcursao, acaoExcursao, listarExecucoes, type Excursao } from '../services/excursoes';
import { useNetInfo } from '@react-native-community/netinfo';
import { AsyncState } from '../components/AsyncState';
import { AppModal } from '../components/AppModal';
import { Notice, RemoteLoading } from '../components/ui/Primitives';
import { ExcursaoActionContext } from '../components/ExcursaoActionContext';
import { GestaoExcursao } from '../components/GestaoExcursao';
import { PlanejarExcursao } from '../components/excursoes/PlanejarExcursao';
import type { Momento } from '../components/excursoes/Planejamento';
import { OperacaoExcursao } from '../components/excursoes/OperacaoExcursao';
import { ConvitesViagem } from '../components/excursoes/ConvitesViagem';
import { AsyncAction } from '../components/excursoes/AcaoExcursao';
import { ActionButton, BlocoViagem, CabecalhoViagem, DestinoHero, DadoViagem, PaginaViagem, dataViagem, horaViagem, trip } from '../components/excursoes/ViagemUI';
export { AsyncAction } from '../components/excursoes/AcaoExcursao';
export { PlanejarExcursao as Editor } from '../components/excursoes/PlanejarExcursao';
type Vista='visao'|'planejar'|'convites'|'participantes'|'operacao'|'publicacao';
export default function EditarExcursao() {
    useThemeRevision();
    const {id}=useLocalSearchParams<{id?:string}>(),{user}=useAuth();
    return <TelaExcursao key={`${user.id}:${id||'nova'}`} id={id} motorista={user.tipo==='MOTORISTA'}/>;
}
export function TelaExcursao({id,motorista}:{id?:string;motorista:boolean}) {
    useThemeRevision();
    const router=useRouter(),network=useNetInfo();
    const [snapshot,setSnapshot]=useState<Excursao|null>(null),[vista,setVista]=useState<Vista>(id?'visao':'planejar');
    const [momento,setMomento]=useState<Momento>('Destino'),[command,setCommand]=useState(0),[revision,setRevision]=useState(0);
    const [dirty,setDirty]=useState(false),[confirmarSaida,setConfirmarSaida]=useState(false),[descartar,setDescartar]=useState(false);
    const lock=useRef(false),mounted=useRef(true);
    useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
    const effectiveId=id||(snapshot?String(snapshot.id):undefined);
    const resource=useRemoteResource(effectiveId&&motorista?`excursao:${effectiveId}`:false,signal=>buscarExcursao(effectiveId!,signal));
    const execucoes=useRemoteResource(effectiveId&&motorista?`execucoes-excursao:${effectiveId}`:false,signal=>listarExecucoes(Number(effectiveId),signal));
    useEffect(()=>{
        if(!resource.data)return;
        if(!snapshot){setSnapshot(resource.data);return;}
        // Refresh the read-only journey without replacing a plan being edited.
        if(!dirty&&vista!=='planejar'&&!lock.current&&(resource.data.versao>snapshot.versao||(resource.data.versao===snapshot.versao&&resource.data.estado!==snapshot.estado))){
            setSnapshot(resource.data);setRevision(v=>v+1);
        }
    },[resource.data,snapshot,dirty,vista]);
    const locked=useCallback(()=>lock.current,[]);
    const onDirty=useCallback((value:boolean)=>setDirty(value),[]);
    const edit=(m:Momento)=>{setMomento(m);setCommand(v=>v+1);setVista('planejar');};
    const leave=()=>{if(lock.current)return;if(dirty){setConfirmarSaida(true);return;}router.back();};
    const back=()=>{if(lock.current)return;if(vista==='visao'||(!snapshot&&vista==='planejar'))leave();else setVista('visao');};
    useFocusEffect(useCallback(()=>{
        if(vista==='planejar')return;
        const sub=BackHandler.addEventListener('hardwareBackPress',()=>{back();return true;});return()=>sub.remove();
    },[vista,dirty,router]));
    const saved=async(newId:number,e:Excursao)=>{
        if(!mounted.current)return;
        setSnapshot(e);setDirty(false);setRevision(v=>v+1);resource.reload();execucoes.reload();setVista('visao');
        if(!id)router.replace({pathname:'/editar-excursao',params:{id:String(newId)}});
    };
    const updateSaved=(e:Excursao)=>{if(mounted.current)setSnapshot(e);};
    const e=snapshot;
    const offline=network.isConnected===false||network.isInternetReachable===false;
    const active=execucoes.data?.find(v=>v.estado==='EM_ANDAMENTO');
    const podeEditar=!!e&&!['CONCLUIDA','CANCELADA'].includes(e.estado)&&!!execucoes.data&&!execucoes.data.length&&Date.parse(e.partidaEm)>Date.now();
    const bloqueioPublicacao=!e||e.estado!=='RASCUNHO'?'Somente uma viagem em planejamento pode ser publicada.':!execucoes.data?'Aguarde a consulta das execuções.':!podeEditar?'A publicação está encerrada para esta viagem.':'';
    if(!motorista)return <PaginaViagem title="Excursão" onBack={()=>router.back()}><AsyncState message="A gestão exige perfil de motorista."/></PaginaViagem>;
    return <ExcursaoActionContext.Provider value={lock}>
        {(e||!id)&&<PlanejarExcursao key={revision} initial={e||undefined} visible={vista==='planejar'} initialMoment={momento} command={command} latestVersion={resource.data?.versao} onClose={back} onPersisted={updateSaved} onSaved={saved} onDirty={onDirty} locked={locked}/>}
        {vista!=='planejar'&&<PaginaViagem key={vista} title={vista==='visao'?'Sua viagem':vista==='convites'?'Convites':vista==='participantes'?'Participantes':vista==='operacao'?'Acompanhar viagem':'Revisar publicação'} onBack={back}>
            {offline&&<Notice>Sem conexão. Os dados salvos podem estar desatualizados.</Notice>}
            {!!resource.error&&<AsyncState message={resource.error} onRetry={resource.reload}/>}
            {!e?!resource.error&&<RemoteLoading/>:<>
                {resource.data&&resource.data.versao>e.versao&&<Notice>Há uma versão mais recente no servidor. Atualize a versão salva para revisar, sem sobrescrever seu planejamento.</Notice>}
                {vista==='visao'&&<VisaoGeralViagem e={e} active={active} hasExecutions={!execucoes.data||!!execucoes.data.length} dirty={dirty} onEdit={edit} onSection={setVista} onResume={()=>edit(momento)} onRefresh={()=>setDescartar(true)}/>}
                {vista==='convites'&&<ConvitesViagem key={e.id} e={e} execucoesCriadas={!!execucoes.data?.length} consultandoExecucoes={!execucoes.data}/>}
                {vista==='participantes'&&<><CabecalhoViagem title="Quem vai com a gente?" subtitle={e.titulo}/><ActionButton title="Convites do grupo" onPress={()=>setVista('convites')}/><GestaoExcursao key={e.id} id={e.id} secao="participantes"/></>}
                {vista==='publicacao'&&<><CabecalhoViagem title="Tudo pronto para convidar?" subtitle="Confira o que está salvo antes de publicar."/><DestinoHero destino={e.destinoNome} titulo={e.titulo} estado={e.estado}/><View style={trip.travelCard}><DadoViagem icon="calendar-outline" text={`${dataViagem(e.partidaEm)} · ${horaViagem(e.partidaEm)}`}/><DadoViagem icon="people-outline" text={`${e.capacidade} lugares no total`}/><DadoViagem icon="location-outline" text={e.modoColeta==='PORTA_A_PORTA'?'Porta a porta':`${e.paradas.length} ${e.paradas.length===1?'ponto de encontro':'pontos de encontro'}`}/></View>{dirty&&<Notice>Há alterações não salvas. Retome o planejamento antes de publicar.</Notice>}{!!bloqueioPublicacao&&<Notice>{bloqueioPublicacao}</Notice>}<AsyncAction title="Publicar excursão" disabled={dirty||offline||!!bloqueioPublicacao} confirmMessage="Publicar a versão salva e permitir criar convites?" action={async()=>{const actual=await acaoExcursao(e.id,'publicacao',e.versao);await saved(actual.id,actual);}}/></>}
                {vista==='operacao'&&<>
                    <CabecalhoViagem title="Hora de viajar" subtitle={e.titulo}/>
                    {!!execucoes.error&&<AsyncState message={execucoes.error} onRetry={execucoes.reload}/>}
                    {!execucoes.data&&!execucoes.error&&<RemoteLoading/>}
                    <OperacaoExcursao e={e} execucoes={execucoes.data} offline={offline} dirty={dirty} onRefresh={()=>{resource.reload();execucoes.reload();}} onEdit={podeEditar?edit:undefined} onPublicar={()=>setVista('publicacao')} onControle={execucao=>router.push({pathname:'/controle-viagem',params:{tipo:'EXCURSAO',id:String(execucao),excursaoId:String(e.id)}})}/>
                    <GestaoExcursao id={e.id} excursao={e} secao="roteiro" origemConfigurada={e.origemLatitude!=null&&e.origemLongitude!=null} onConfigurarOrigem={podeEditar?()=>edit('Destino'):undefined} onEditarPontos={podeEditar?()=>edit(e.modoColeta==='PORTA_A_PORTA'?'Destino':'Pontos'):undefined} executados={execucoes.data?.map(v=>v.sentido)}/>
                    <AsyncAction variant="danger" title="Cancelar excursão" disabled={offline||!execucoes.data||['CONCLUIDA','CANCELADA'].includes(e.estado)} confirmMessage="Cancelar esta viagem? A ação afeta as inscrições e não reabre a excursão." action={async()=>{const actual=await acaoExcursao(e.id,'cancelamento',e.versao);await saved(actual.id,actual);}}/>
                </>}
            </>}
        </PaginaViagem>}
        {vista==='planejar'&&id&&!e&&<PaginaViagem title="Sua viagem" onBack={back}>{resource.error?<AsyncState message={resource.error} onRetry={resource.reload}/>:<RemoteLoading/>}</PaginaViagem>}
        <AppModal visible={confirmarSaida||descartar} transparent animationType="fade" onRequestClose={()=>{setConfirmarSaida(false);setDescartar(false);}}>
            <View style={{flex:1,backgroundColor:'#0008',justifyContent:'center',padding:12}}><ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0,flexShrink:1,width:'100%',maxWidth:560,alignSelf:'center'}} contentContainerStyle={trip.travelCard}><Text style={trip.sectionTitle}>{descartar?'Atualizar o planejamento?':'Sair desta viagem?'}</Text><Text style={trip.body}>{descartar?'A versão do servidor substituirá as alterações ainda não salvas.':'O planejamento ainda não salvo será perdido ao sair desta tela.'}</Text>
                {descartar?<AsyncAction title="Confirmar descarte" action={async()=>{if(effectiveId){const actual=await buscarExcursao(effectiveId);setSnapshot(actual);setRevision(v=>v+1);setDirty(false);resource.reload();}setDescartar(false);}}/>:<ActionButton title="Sair sem salvar" variant="danger" onPress={()=>{setConfirmarSaida(false);router.back();}}/>}
                <ActionButton title="Manter planejamento" onPress={()=>{setConfirmarSaida(false);setDescartar(false);}}/>
            </ScrollView></View>
        </AppModal>
    </ExcursaoActionContext.Provider>;
}
