import { useThemeRevision } from '../../hooks/useThemeRevision';
import {useEffect,useRef,useState} from 'react';
import {apiFetch,apiRequest,getApiSession} from '../../config/api';
import {calcularDirecoesExcursao,seloExecucaoExcursao} from '../../../../../packages/operations/excursoes/navegacao.ts';
import type {Direcoes} from '../../../../../packages/navigation/direcoes.ts';
import { Pressable, Text, View } from 'react-native';
import type { ExecucaoExcursao } from '../../services/excursoes';
import MapaPreviaPublica from '../MapaPreviaPublica';
import { trip } from './ViagemUI';

export function RoteiroExecucaoExcursao({execucao}:{execucao:ExecucaoExcursao}) {
    useThemeRevision();
    const [resultado,setResultado]=useState<{direcoes:Direcoes;selo:string;sessao:ReturnType<typeof getApiSession>}|null>(null),[erro,setErro]=useState(''),[ocupado,setOcupado]=useState(false);
    const consulta=useRef<AbortController|null>(null);
    let selo:string|null=null;try{selo=seloExecucaoExcursao(execucao);}catch{/* Sem revisão válida: manter somente pontos. */}
    const direcoes=resultado&&resultado.selo===selo&&resultado.sessao===getApiSession()?resultado.direcoes:null;
    useEffect(()=>()=>{consulta.current?.abort();consulta.current=null;},[selo]);
    const tracar=async()=>{
        if(consulta.current||!selo)return;
        const controller=new AbortController();consulta.current=controller;const sessao=getApiSession();
        setOcupado(true);setErro('');setResultado(null);
        const vigente=()=>!controller.signal.aborted&&getApiSession()===sessao&&!!sessao;
        try{const r=await calcularDirecoesExcursao(execucao,1,apiRequest,apiFetch,controller.signal,vigente);if(vigente())setResultado({direcoes:r.direcoes,selo:r.selo,sessao});}
        catch(e){if(vigente())setErro(e instanceof Error?e.message:'Percurso indisponível.');}
        finally{if(consulta.current===controller){consulta.current=null;setOcupado(false);}}
    };
    return <View style={{gap:12}}>
        <Text accessibilityRole="header" style={trip.sectionTitle}>Roteiro da execução · {execucao.sentido==='IDA'?'Ida':'Volta'}</Text>
        <Text style={trip.caption}>Pontos registrados pelo servidor ao iniciar este trecho. Alterações no cadastro não substituem este roteiro.</Text>
        <MapaPreviaPublica pontos={execucao.pontos} rota={direcoes?.coordenadas}/>
        {execucao.estado==='EM_ANDAMENTO'&&<Pressable accessibilityRole="button" disabled={ocupado||!selo} onPress={()=>void tracar()}><Text style={trip.label}>{ocupado?'Consultando percurso…':'Traçar percurso autorizado'}</Text></Pressable>}
        {!!erro&&<Text accessibilityRole="alert" style={trip.caption}>{erro}</Text>}
        {!!direcoes&&<Text style={trip.caption}>Guia manual do trecho autorizado. Não confirma paradas automaticamente.</Text>}
        {direcoes?.manobras.map((m,i)=><Text key={i} style={trip.caption}>{i+1}. {m.instrucao}</Text>)}
        {execucao.pontos.map((p,i)=><View key={`${p.paradaId??p.tipo}-${i}`} style={{gap:4}}>
            <Text style={trip.label}>{i+1}. {p.tipo==='ORIGEM'?'Saída':p.tipo==='DESTINO'?'Destino':p.tipo==='DESEMBARQUE'?'Desembarque':'Embarque'} · {p.nome}</Text>
            {!!p.participantes?.length&&<Text style={trip.caption}>{p.participantes.length} {p.participantes.length===1?'participante autorizado':'participantes autorizados'}</Text>}
        </View>)}
    </View>;
}
