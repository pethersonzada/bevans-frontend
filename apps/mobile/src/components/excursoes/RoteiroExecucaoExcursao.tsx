import { useThemeRevision } from '../../hooks/useThemeRevision';
import {useEffect,useRef,useState} from 'react';
import {apiFetch,apiRequest,getApiSession} from '../../config/api';
import {calcularDirecoesExcursao,seloExecucaoExcursao,buscarProgressoExcursao,concluirParadaExcursao,seloProgresso,type ProgressoExcursao} from '../../../../../packages/operations/excursoes/navegacao.ts';
import type {Direcoes} from '../../../../../packages/navigation/direcoes.ts';
import { AppState, Pressable, Text, View } from 'react-native';
import type { ExecucaoExcursao } from '../../services/excursoes';
import MapaPreviaPublica from '../MapaPreviaPublica';
import { trip } from './ViagemUI';

export function RoteiroExecucaoExcursao({execucao}:{execucao:ExecucaoExcursao}) {
    useThemeRevision();
    const [resultado,setResultado]=useState<{direcoes:Direcoes;selo:string;progresso:string;sessao:ReturnType<typeof getApiSession>}|null>(null),[erro,setErro]=useState(''),[ocupado,setOcupado]=useState(false);
    const [progresso,setProgresso]=useState<ProgressoExcursao|null>(null);
    const oficial=useRef<ProgressoExcursao|null>(null);
    const consulta=useRef<AbortController|null>(null);
    let selo:string|null=null;try{selo=seloExecucaoExcursao(execucao);}catch{/* Sem revisão válida: manter somente pontos. */}
    const direcoes=resultado&&resultado.selo===selo&&progresso&&resultado.progresso===seloProgresso(progresso)&&resultado.sessao===getApiSession()?resultado.direcoes:null;
    useEffect(()=>()=>{consulta.current?.abort();consulta.current=null;},[selo]);
    useEffect(()=>{
        if(!selo)return;
        const sessao=getApiSession();let ativo=true,pendente=false;const controller=new AbortController();
        oficial.current=null;setProgresso(null);
        const read=async()=>{
            if(pendente||!ativo||AppState.currentState!=='active'||!sessao||getApiSession()!==sessao)return;
            pendente=true;
            try{const p=await buscarProgressoExcursao(execucao,apiRequest,controller.signal);
                if(!ativo||getApiSession()!==sessao)return;
                if(!oficial.current||seloProgresso(oficial.current)!==seloProgresso(p)){
                    consulta.current?.abort();consulta.current=null;setResultado(null);setOcupado(false);oficial.current=p;setProgresso(p);
                }
            }catch{if(ativo){oficial.current=null;setProgresso(null);setResultado(null);consulta.current?.abort();consulta.current=null;setOcupado(false);}}
            finally{pendente=false;}
        };
        void read();const timer=setInterval(()=>void read(),5000);
        const app=AppState.addEventListener('change',estado=>{if(estado!=='active'){consulta.current?.abort();consulta.current=null;setResultado(null);setOcupado(false);}else void read();});
        return()=>{ativo=false;controller.abort();clearInterval(timer);app.remove();oficial.current=null;};
    },[selo]);
    const confirmar=async()=>{
        if(!oficial.current||consulta.current||!selo)return;
        const controller=new AbortController();consulta.current=controller;const sessao=getApiSession();setOcupado(true);setResultado(null);setErro('');
        try{const p=await concluirParadaExcursao(execucao,oficial.current,apiRequest,controller.signal);if(!controller.signal.aborted&&getApiSession()===sessao){oficial.current=p;setProgresso(p);}}
        catch(e){if(!controller.signal.aborted)setErro(e instanceof Error?e.message:'Conclusão não confirmada.');}
        finally{if(consulta.current===controller){consulta.current=null;setOcupado(false);}}
    };
    const tracar=async()=>{
        if(consulta.current||!selo||!oficial.current?.indicesPendentes.length)return;
        const controller=new AbortController();consulta.current=controller;const sessao=getApiSession();
        setOcupado(true);setErro('');setResultado(null);
        const vigente=()=>!controller.signal.aborted&&getApiSession()===sessao&&!!sessao;
        try{const r=await calcularDirecoesExcursao(execucao,null,apiRequest,apiFetch,controller.signal,vigente);if(vigente())setResultado({direcoes:r.direcoes,selo:r.selo,progresso:seloProgresso(r.progresso),sessao});}
        catch(e){if(vigente())setErro(e instanceof Error?e.message:'Percurso indisponível.');}
        finally{if(consulta.current===controller){consulta.current=null;setOcupado(false);}}
    };
    return <View style={{gap:12}}>
        <Text accessibilityRole="header" style={trip.sectionTitle}>Roteiro da execução · {execucao.sentido==='IDA'?'Ida':'Volta'}</Text>
        <Text style={trip.caption}>Pontos registrados pelo servidor ao iniciar este trecho. Alterações no cadastro não substituem este roteiro.</Text>
        <MapaPreviaPublica pontos={execucao.pontos} rota={direcoes?.coordenadas}/>
        {execucao.estado==='EM_ANDAMENTO'&&<Pressable accessibilityRole="button" disabled={ocupado||!selo||!progresso?.indicesPendentes.length} onPress={()=>void tracar()}><Text style={trip.label}>{ocupado?'Consultando percurso…':'Traçar percurso autorizado'}</Text></Pressable>}
        {execucao.estado==='EM_ANDAMENTO'&&<><Text style={trip.label}>Próxima parada oficial: {progresso?(execucao.pontos[progresso.indicesPendentes[0]]?.nome??'Todas concluídas'):'Aguardando servidor'}</Text>
        {!!progresso?.indicesPendentes.length&&<Pressable accessibilityRole="button" disabled={ocupado} onPress={()=>void confirmar()}><Text style={trip.label}>Confirmar próxima parada após resolver passageiros</Text></Pressable>}</>}
        {!!direcoes&&direcoes.duracoes[0]!=null&&<Text style={trip.caption}>ETA inicial próxima parada: {Math.ceil(direcoes.duracoes[0]/60)} min</Text>}
        {!!erro&&<Text accessibilityRole="alert" style={trip.caption}>{erro}</Text>}
        {!!direcoes&&<Text style={trip.caption}>Guia manual do trecho autorizado. Não confirma paradas automaticamente.</Text>}
        {direcoes?.manobras.map((m,i)=><Text key={i} style={trip.caption}>{i+1}. {m.instrucao}</Text>)}
        {execucao.pontos.map((p,i)=><View key={`${p.paradaId??p.tipo}-${i}`} style={{gap:4}}>
            <Text style={trip.label}>{i+1}. {p.tipo==='ORIGEM'?'Saída':p.tipo==='DESTINO'?'Destino':p.tipo==='DESEMBARQUE'?'Desembarque':'Embarque'} · {p.nome}</Text>
            {!!p.participantes?.length&&<Text style={trip.caption}>{p.participantes.length} {p.participantes.length===1?'participante autorizado':'participantes autorizados'}</Text>}
        </View>)}
    </View>;
}
