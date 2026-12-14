import { useThemeRevision } from '../../hooks/useThemeRevision';
import React, { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { openBrowserAsync } from 'expo-web-browser';
import {apiRequest} from '../../config/api';
import {useRemoteResource} from '../../hooks/useRemoteResource';
import {criarExcursoesPassageiro} from '../../../../../packages/operations/excursoes/passageiro.ts';
import { auth } from '../../config/firebase';
import { validarConvitePassageiro } from '../../services/convitePassageiro';
import { validarPaginaConvite } from '../../services/paginaConvite';
import { FormFeedback } from '../FormFeedback';
import { ActionButton, Field, Notice, Section } from '../ui/Primitives';
import { trip } from './ViagemUI';
import { OperacaoPassageiroVinculado } from './OperacaoPassageiroVinculado';

export function AcessoPassageiro() {
    useThemeRevision();
    const [link,setLink]=useState(''),[erro,setErro]=useState(''),[busy,setBusy]=useState(false),[retorno,setRetorno]=useState(false);
    const lock=useRef(false),mounted=useRef(true),owner=useRef(auth.currentUser),network=useNetInfo();
    const [inscricaoSelecionada,setInscricaoSelecionada]=useState<number|null>(null);
    const [pagina,setPagina]=useState(0),[credencial,setCredencial]=useState(''),[vinculo,setVinculo]=useState('');
    const minhas=useRemoteResource('excursoes-passageiro:'+pagina,s=>criarExcursoesPassageiro(apiRequest).listar(pagina,s));
    async function vincular(){
      if(lock.current||offline||!owner.current||auth.currentUser!==owner.current)return;
      lock.current=true;setBusy(true);setVinculo('');
      try{await criarExcursoesPassageiro(apiRequest).vincular(credencial);if(mounted.current&&auth.currentUser===owner.current){setCredencial('');setVinculo('Vínculo registrado. Consulte a lista.');}}
      catch{if(mounted.current&&auth.currentUser===owner.current)setVinculo('Não foi possível confirmar o vínculo. Atualize a lista antes de repetir.');}
      finally{lock.current=false;if(mounted.current&&auth.currentUser===owner.current){setBusy(false);minhas.reload();}}
    }
    const offline=network.isConnected===false||network.isInternetReachable===false;
    const base=process.env.EXPO_PUBLIC_CONVITE_WEB_URL;
    let configurado=true;
    try {validarPaginaConvite(base);} catch {configurado=false;}
    useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
    async function abrir() {
        if(lock.current||offline||!configurado)return;
        setErro('');setRetorno(false);
        let seguro:string;
        try {seguro=validarConvitePassageiro(link,base);} catch(e) {setErro(e instanceof Error?e.message:'Confira o convite.');return;}
        if(!owner.current||auth.currentUser!==owner.current){setErro('Sua sessão mudou. Entre novamente.');return;}
        lock.current=true;setBusy(true);
        try {
            await openBrowserAsync(seguro);
            if(mounted.current&&auth.currentUser===owner.current){setLink('');setRetorno(true);}
        } catch {
            // Native failures can include the sensitive URL. Do not render or log them.
            if(mounted.current&&auth.currentUser===owner.current)setErro('Não foi possível abrir o convite. Tente novamente.');
        } finally {lock.current=false;if(mounted.current)setBusy(false);}
    }
    return <>
        <Section title="Recebeu um convite?" description="Abra a página oficial para consultar destino, datas e disponibilidade e realizar sua inscrição conforme as regras do organizador.">
            <Field label="Link do convite" value={link} editable={!busy} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="Cole o link enviado pelo organizador" onChangeText={value=>{setLink(value);setErro('');setRetorno(false);}}/>
            <FormFeedback message={erro}/>
            {!configurado&&<Notice>A página oficial de convites ainda não foi configurada neste aplicativo. Solicite ao organizador o link para abrir pelo navegador.</Notice>}
            {offline&&<Notice>Reconecte à internet para abrir o convite e consultar a disponibilidade atual.</Notice>}
            <ActionButton title="Abrir convite" icon="open-outline" variant="primary" busy={busy} disabled={!link.trim()||offline||!configurado} onPress={()=>void abrir()}/>
            {retorno&&<Notice>Você voltou da página de inscrição. Consulte o resultado nela; abrir o convite não confirma uma reserva.</Notice>}
        </Section>
        <Section title="Minhas excursões" description="Vincule uma inscrição já realizada usando a credencial individual.">
          <Field label="Credencial individual" value={credencial} secureTextEntry autoCapitalize="none" autoCorrect={false} onChangeText={setCredencial} editable={!busy}/>
          <ActionButton title="Vincular inscrição" disabled={busy||offline||!credencial.trim()} onPress={()=>void vincular()}/>
          <FormFeedback message={vinculo||minhas.error}/>
          <ActionButton title="Atualizar minhas excursões" disabled={busy||offline} onPress={minhas.reload}/>
          {minhas.data?.itens.map(i=><React.Fragment key={i.inscricaoId}><Text style={trip.body}>{i.titulo} · {i.destinoNome} · {i.estadoInscricao} · {new Date(i.partidaEm).toLocaleString('pt-BR')}</Text>{i.estadoInscricao==='CONFIRMADA'&&i.estadoExcursao!=='CANCELADA'&&<ActionButton title="Meu embarque e histórico" onPress={()=>setInscricaoSelecionada(i.inscricaoId)}/>}</React.Fragment>)}
          {inscricaoSelecionada!==null&&minhas.data?.itens.some(i=>i.inscricaoId===inscricaoSelecionada&&i.estadoInscricao==='CONFIRMADA'&&i.estadoExcursao!=='CANCELADA')&&<OperacaoPassageiroVinculado key={inscricaoSelecionada} inscricaoId={inscricaoSelecionada} offline={offline}/>}
          {minhas.data?.itens.length===0&&<Text style={trip.body}>Nenhuma inscrição vinculada.</Text>}
          {pagina>0&&<ActionButton title="Anterior" onPress={()=>setPagina(p=>p-1)}/>}
          {minhas.data&&pagina+1<minhas.data.totalPaginas&&<ActionButton title="Próxima" onPress={()=>setPagina(p=>p+1)}/>}
          <Text style={trip.body}>Para cancelar a inscrição, utilize a credencial individual na página oficial. O embarque e histórico vinculados estão disponíveis acima.</Text>
          <ActionButton title="Acessar inscrição individual" disabled={!configurado||busy||offline} onPress={()=>{if(configurado)void openBrowserAsync(validarPaginaConvite(base).toString()).catch(()=>setVinculo('Não foi possível abrir a página oficial.'));}}/>
        </Section>
    </>;
}
