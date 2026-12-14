import { useThemeRevision } from '../../hooks/useThemeRevision';
import {useCallback,useEffect,useRef,useState} from 'react';
import {apiFetch,apiRequest,getApiSession} from '../../config/api';
import {calcularDirecoesExcursao,seloExecucaoExcursao,buscarProgressoExcursao,concluirParadaExcursao,seloProgresso,type ProgressoExcursao} from '../../../../../packages/operations/excursoes/navegacao.ts';
import {ErroDirecoes,politicaDirecoes,selecionarManobra,estimarSegundosRestantes,type Direcoes} from '../../../../../packages/navigation/direcoes.ts';
import { AppState, Pressable, Text, View } from 'react-native';
import type { ExecucaoExcursao } from '../../services/excursoes';
import MapaPreviaPublica from '../MapaPreviaPublica';
import { trip } from './ViagemUI';
import {iniciarLocalizacaoNavegacao} from '../../services/navigationLocation';
import {useCompartilhamentoGps} from '../../hooks/useCompartilhamentoGps';
import {criarMotorNavegacao,criarDetectorRecalculo,criarRecuperacaoOrientacao,fixRoteavel,GPS_EXPIRA_MS,type AmostraValidada} from '../../../../../packages/navigation/index.ts';
import {medirRota} from '../../../../../packages/maps/index.ts';

export function RoteiroExecucaoExcursao({execucao}:{execucao:ExecucaoExcursao}) {
    useThemeRevision();
    const [resultado,setResultado]=useState<{direcoes:Direcoes;selo:string;progresso:string;sessao:ReturnType<typeof getApiSession>}|null>(null),[erro,setErro]=useState(''),[ocupado,setOcupado]=useState(false);
    const [progresso,setProgresso]=useState<ProgressoExcursao|null>(null);
    const [navegando,setNavegando]=useState(false),[gpsAviso,setGpsAviso]=useState('');
    const [orientacao,setOrientacao]=useState<{estado:string;manobra:string|null;eta:number|null}|null>(null);
    const informarGps=useCallback((s:string)=>setGpsAviso(s),[]);
    useCompartilhamentoGps('EXCURSAO',String(execucao.id),navegando&&execucao.estado==='EM_ANDAMENTO',informarGps);
    const fix=useRef<AmostraValidada|null>(null),desvio=useRef(false),rota=useRef<Direcoes|null>(null);
    const limite=useRef({ultimo:-Infinity,ate:0,bloqueio:false});
    const tracarRef=useRef<(()=>Promise<void>)|null>(null);
    const oficial=useRef<ProgressoExcursao|null>(null);
    const consulta=useRef<AbortController|null>(null);
    let selo:string|null=null;try{selo=seloExecucaoExcursao(execucao);}catch{/* Sem revisão válida: manter somente pontos. */}
    const direcoes=resultado&&resultado.selo===selo&&progresso&&resultado.progresso===seloProgresso(progresso)&&resultado.sessao===getApiSession()?resultado.direcoes:null;
    rota.current=direcoes;
    useEffect(()=>{limite.current={ultimo:-Infinity,ate:0,bloqueio:false};return()=>{consulta.current?.abort();consulta.current=null;};},[selo]);
    useEffect(()=>{
        if(!navegando||!selo)return;
        const sessao=getApiSession(),motor=criarMotorNavegacao(),detector=criarDetectorRecalculo(),recuperacao=criarRecuperacaoOrientacao();
        let anterior:Direcoes|null=null,medidas:ReturnType<typeof medirRota>|null=null;
        const perder=()=>{fix.current=null;desvio.current=false;motor.perderSinal();detector.reiniciar();recuperacao.interromper();consulta.current?.abort();setOrientacao(null);};
        const loc=iniciarLocalizacaoNavegacao({
            aoMudarVisibilidade:visivel=>{if(!visivel)perder();},
            aoMudarAquisicao:estado=>{if(estado!=='recebendo')setGpsAviso('GPS: '+estado);},
            aoMudarPermissao:p=>{if(p!=='precisa')perder();},
            aoFalharProvedor:fonte=>{if(fonte!=='cache')perder();},
            aoReceber:(position,fonte,permissao)=>{
                if(!sessao||getApiSession()!==sessao||fonte==='cache'||permissao!=='precisa')return 'rejeitada';
                const atual=rota.current;
                if(atual!==anterior){anterior=atual;medidas=atual?medirRota(atual.coordenadas):null;motor.perderSinal();detector.reiniciar();recuperacao.interromper();}
                const fim=atual?.indicesWaypoints[1],janela=medidas&&fim!==undefined&&fim>0?{medidas,inicio:0,fim}:null;
                const r=motor.processar(position,Date.now(),janela);
                if(typeof r==='string')return 'rejeitada';
                fix.current=fixRoteavel(r.amostra,Date.now())?r.amostra:null;
                const evento=detector.avaliar(r.amostra,janela,r.movimento).evento;
                const metros=r.estado==='alinhado'&&r.orientacao&&!r.orientacao.aproximada?r.orientacao.metros:null;
                desvio.current=!!evento||recuperacao.avaliar(r.amostra,r.movimento,!!janela&&metros===null,Date.now());
                const manobra=metros!==null&&janela&&atual&&!r.desvio?selecionarManobra(atual.manobras,janela.medidas.acumuladas,0,janela.fim,metros):null;
                const eta=metros!==null&&janela&&atual&&!r.desvio?estimarSegundosRestantes([atual.duracoes[0]],[janela.fim],janela.medidas.acumuladas,metros):null;
                setOrientacao({estado:r.estado,manobra:manobra?.instrucao??null,eta:eta===null?null:Math.ceil(eta/60)});
                return fix.current?'navegacao':'visual';
            },
        });
        const timer=setInterval(()=>{
            if(!sessao||getApiSession()!==sessao||AppState.currentState!=='active')return;
            const amostra=fix.current,idade=amostra?Date.now()-amostra.instante:Infinity;
            if(!fixRoteavel(amostra,Date.now())){if(idade>=GPS_EXPIRA_MS&&idade!==Infinity)perder();return;}
            const p=limite.current,agora=Date.now();
            if(!consulta.current&&oficial.current?.indicesPendentes.length&&!p.bloqueio&&agora>=p.ate&&agora-p.ultimo>=20000&&(!rota.current||desvio.current)){
                recuperacao.registrarEnvio(amostra,agora);void tracarRef.current?.();
            }
        },1000);
        return()=>{clearInterval(timer);loc.remover();perder();};
    },[navegando,selo]);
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
        if(consulta.current||!selo||!oficial.current?.indicesPendentes.length||!fixRoteavel(fix.current,Date.now()))return;
        const p=limite.current;if(p.bloqueio||Date.now()<p.ate||Date.now()-p.ultimo<20000)return;p.ultimo=Date.now();
        const controller=new AbortController();consulta.current=controller;const sessao=getApiSession();
        setOcupado(true);setErro('');setResultado(null);
        const vigente=()=>!controller.signal.aborted&&getApiSession()===sessao&&!!sessao;
        try{const r=await calcularDirecoesExcursao(execucao,null,apiRequest,apiFetch,controller.signal,vigente);if(vigente())setResultado({direcoes:r.direcoes,selo:r.selo,progresso:seloProgresso(r.progresso),sessao});}
        catch(e){if(vigente()){if(e instanceof ErroDirecoes){p.ate=Date.now()+Math.max(20000,e.tentarAposMs);p.bloqueio=['fim','configuracao','contexto'].includes(politicaDirecoes(e.codigo));}setErro(e instanceof Error?e.message:'Percurso indisponível.');}}
        finally{if(consulta.current===controller){consulta.current=null;setOcupado(false);}}
    };
    tracarRef.current=tracar;
    return <View style={{gap:12}}>
        <Text accessibilityRole="header" style={trip.sectionTitle}>Roteiro da execução · {execucao.sentido==='IDA'?'Ida':'Volta'}</Text>
        <Text style={trip.caption}>Pontos registrados pelo servidor ao iniciar este trecho. Alterações no cadastro não substituem este roteiro.</Text>
        <MapaPreviaPublica pontos={execucao.pontos} rota={direcoes?.coordenadas}/>
        {execucao.estado==='EM_ANDAMENTO'&&<Pressable accessibilityRole="button" disabled={!selo||!progresso?.indicesPendentes.length&&!navegando} onPress={()=>setNavegando(v=>!v)}><Text style={trip.label}>{navegando?'Pausar navegação':'Ativar navegação e compartilhar GPS'}</Text></Pressable>}
        {execucao.estado==='EM_ANDAMENTO'&&<><Text style={trip.label}>Próxima parada oficial: {progresso?(execucao.pontos[progresso.indicesPendentes[0]]?.nome??'Todas concluídas'):'Aguardando servidor'}</Text>
        {!!progresso?.indicesPendentes.length&&<Pressable accessibilityRole="button" disabled={ocupado} onPress={()=>void confirmar()}><Text style={trip.label}>Confirmar próxima parada após resolver passageiros</Text></Pressable>}</>}
        {navegando&&<Text style={trip.caption}>{gpsAviso||('GPS: '+(orientacao?.estado??'aguardando fix'))}{orientacao?.manobra?' · '+orientacao.manobra:''}{orientacao?.eta!=null?' · ETA '+orientacao.eta+' min':''}</Text>}
        {!!direcoes&&direcoes.duracoes[0]!=null&&<Text style={trip.caption}>ETA inicial próxima parada: {Math.ceil(direcoes.duracoes[0]/60)} min</Text>}
        {!!erro&&<Text accessibilityRole="alert" style={trip.caption}>{erro}</Text>}
        {!!direcoes&&<Text style={trip.caption}>Orientação do trecho autorizado. Não confirma paradas automaticamente.</Text>}
        {direcoes?.manobras.map((m,i)=><Text key={i} style={trip.caption}>{i+1}. {m.instrucao}</Text>)}
        {execucao.pontos.map((p,i)=><View key={`${p.paradaId??p.tipo}-${i}`} style={{gap:4}}>
            <Text style={trip.label}>{i+1}. {p.tipo==='ORIGEM'?'Saída':p.tipo==='DESTINO'?'Destino':p.tipo==='DESEMBARQUE'?'Desembarque':'Embarque'} · {p.nome}</Text>
            {!!p.participantes?.length&&<Text style={trip.caption}>{p.participantes.length} {p.participantes.length===1?'participante autorizado':'participantes autorizados'}</Text>}
        </View>)}
    </View>;
}
