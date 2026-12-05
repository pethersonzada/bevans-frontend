import { useThemeRevision } from '../hooks/useThemeRevision';
import { RemoteLoading, Section, ActionButton as Button, Field, Choice, Notice, ui } from './ui/Primitives';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { consultarCatalogoCursor, alterarFavorito, type FiltrosCatalogo, type ResumoRotaCursor } from '../services/catalogo';
import { criarBuscaCatalogo, estadoInicialCatalogo } from '../services/buscaCatalogo';
import { errorMessage } from '../config/api';
import { AsyncState } from './AsyncState';
import { SeletorDataOperacao } from './SeletorDataOperacao';
import { filtrosIniciais as initial, lerFiltrosCatalogo, normalizarFiltrosCatalogo, salvarFiltrosCatalogo } from '../services/preferenciasCatalogo';
import { theme } from '../styles/theme';

const categorias = [{value:'',label:'Todas as categorias'},{value:'ESCOLAR',label:'Escolar'},{value:'UNIVERSITARIA',label:'Universitária'},{value:'OUTROS',label:'Outros'}];
const modalidades = [{value:'',label:'Todos os trajetos'},{value:'FIXA',label:'Trajeto fixo'},{value:'FLEXIVEL',label:'Trajeto flexível'}];
const dias: Record<string,string> = {MONDAY:'Seg',TUESDAY:'Ter',WEDNESDAY:'Qua',THURSDAY:'Qui',FRIDAY:'Sex',SATURDAY:'Sáb',SUNDAY:'Dom'};
const hora = (valor: string | null) => valor ? valor.slice(0,5) : 'não informada';
const keyExtractor = (rota: ResumoRotaCursor) => String(rota.id);

export function CatalogoRotas() {
    useThemeRevision();
    const { user } = useAuth(); const router = useRouter(); const account = user.id;
    const [draft, setDraft] = useState(initial), [restored,setRestored] = useState<string|null>(null);
    const [estado,setEstado] = useState(estadoInicialCatalogo);
    const [storageError,setStorageError] = useState(''), [favoriteError,setFavoriteError] = useState('');
    const [busy,setBusy] = useState<number|null>(null);
    const pending = useRef<{conta:string;id:number}|null>(null);
    const mounted = useRef(true), owner = useRef(account), focused = useRef(false);
    owner.current = account;
    const buscaRef = useRef<ReturnType<typeof criarBuscaCatalogo>|null>(null);
    if (!buscaRef.current) buscaRef.current = criarBuscaCatalogo(consultarCatalogoCursor,setEstado);
    const busca = buscaRef.current;
    const salvo = useRef<string|null>(null);
    const ready = !!account && restored === account;
    const filtros = normalizarFiltrosCatalogo(draft);
    const key = JSON.stringify([account,filtros]);
    const latest = useRef({filtros,key}); latest.current = {filtros,key};

    useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;busca.cancelar();};},[busca]);
    useEffect(()=>{
        let active = true;
        setStorageError('');setFavoriteError('');setBusy(null);pending.current=null;
        if(!account)return;
        const carregar=(value:FiltrosCatalogo)=>{if(active&&owner.current===account){salvo.current=JSON.stringify([account,value]);setDraft(value);setRestored(account);}};
        void lerFiltrosCatalogo(account).then(carregar).catch(()=>{
            if(active&&owner.current===account){carregar({...initial});setStorageError('Não foi possível recuperar sua última pesquisa. Você pode pesquisar novamente.');}
        });
        return()=>{active=false;};
    },[account]);
    useFocusEffect(useCallback(()=>{
        focused.current=true;
        if(ready)busca.pesquisar(latest.current.filtros,latest.current.key);
        return()=>{focused.current=false;busca.cancelar();};
    },[account,ready,busca]));
    useEffect(()=>{if(ready&&focused.current)busca.pesquisar(latest.current.filtros,key);},[ready,key,busca]);

    const persistir = (value:FiltrosCatalogo, chave:string) => {
        if(!ready||!account||owner.current!==account||salvo.current===chave)return;
        salvo.current=chave;setStorageError('');
        void salvarFiltrosCatalogo(account,value).catch(()=>{
            if(mounted.current&&owner.current===account&&salvo.current===chave){
                salvo.current=null;setStorageError('Sua pesquisa foi aplicada, mas não foi salva neste aparelho. Pesquise novamente para tentar salvar.');
            }
        });
    };
    useEffect(()=>{
        if(!ready||!account||salvo.current===key)return;
        const timer=setTimeout(()=>persistir(latest.current.filtros,key),350);
        return()=>clearTimeout(timer);
    },[ready,account,key]);
    const apply = (next:FiltrosCatalogo) => {
        if(!ready||!account)return;
        const value=normalizarFiltrosCatalogo(next), chave=JSON.stringify([account,value]);
        setDraft(value);persistir(value,chave);
        if(focused.current)busca.pesquisar(value,chave,true);
    };
    const alterar = <K extends keyof FiltrosCatalogo>(campo:K, value:FiltrosCatalogo[K]) => setDraft(v=>({...v,[campo]:value}));
    const favorite = async (r:ResumoRotaCursor) => {
        if(!account||pending.current||owner.current!==account)return;
        const pedido={conta:account,id:r.id};pending.current=pedido;setBusy(r.id);setFavoriteError('');
        const vigente=()=>mounted.current&&owner.current===account&&pending.current===pedido;
        try{await alterarFavorito(r.id,!r.favorita);if(vigente()&&focused.current)busca.atualizar();}
        catch(e){if(vigente())setFavoriteError(errorMessage(e));}
        finally{if(vigente()){pending.current=null;setBusy(null);}}
    };

    const view = ready&&estado.chave===key?estado:estadoInicialCatalogo;
    const chips: {label:string;clear:()=>void}[]=[];
    for(const [campo,label] of [['cidade','Cidade'],['origem','Origem'],['destino','Destino'],['campus','Faculdade/evento'],['data','Data'],['turno','Turno']] as const)
        if(filtros[campo])chips.push({label:label+': '+filtros[campo],clear:()=>alterar(campo,'')});
    if(filtros.categoria)chips.push({label:categorias.find(x=>x.value===filtros.categoria)?.label||filtros.categoria,clear:()=>alterar('categoria','')});
    if(filtros.modo)chips.push({label:modalidades.find(x=>x.value===filtros.modo)?.label||filtros.modo,clear:()=>alterar('modo','')});
    if(filtros.somenteFavoritas)chips.push({label:'Favoritas',clear:()=>alterar('somenteFavoritas',false)});
    if(filtros.somenteComVagas)chips.push({label:'Com vagas',clear:()=>alterar('somenteComVagas',false)});

    const header = <View style={{gap:16}}>
        <View style={{gap:6}}><Text accessibilityRole="header" style={ui.title}>Rotas públicas</Text><Text style={ui.body}>Encontre um serviço para o seu trajeto.</Text></View>
        {!!storageError&&<Notice>{storageError}</Notice>}
        {!!favoriteError&&<Notice>{favoriteError}</Notice>}
        {ready&&<Section title="Encontre sua rota">
            <Field label="Cidade" accessibilityLabel="Cidade de operação" placeholder="Cidade de operação" maxLength={160} value={draft.cidade} onChangeText={v=>alterar('cidade',v)}/>
            <Field label="Origem" placeholder="De onde você sai?" maxLength={160} value={draft.origem||''} onChangeText={v=>alterar('origem',v)}/>
            <Field label="Destino" placeholder="Para onde você vai?" maxLength={160} value={draft.destino} onChangeText={v=>alterar('destino',v)}/>
            <Field label="Faculdade ou evento" maxLength={160} value={draft.campus||''} onChangeText={v=>alterar('campus',v)}/>
            <Field label="Turno" placeholder="Ex.: Noite" maxLength={160} value={draft.turno||''} onChangeText={v=>alterar('turno',v)}/>
            <SeletorDataOperacao label="Data" value={draft.data||''} onChange={v=>alterar('data',v)}/>
            <View style={{gap:8}}>{categorias.map(x=><Choice key={x.value} label={x.label} selected={draft.categoria===x.value} onPress={()=>alterar('categoria',x.value)}/>)}</View>
            <View style={{gap:8}}>{modalidades.map(x=><Choice key={x.value} label={x.label} selected={(draft.modo||'')===x.value} onPress={()=>alterar('modo',x.value)}/>)}</View>
            <Pressable accessibilityRole="checkbox" accessibilityLabel="Somente favoritas" accessibilityState={{checked:draft.somenteFavoritas}} onPress={()=>alterar('somenteFavoritas',!draft.somenteFavoritas)} style={ui.choice}>
                <Text style={ui.label}>{draft.somenteFavoritas?'☑':'☐'} Somente favoritas</Text></Pressable>
            <Pressable accessibilityRole="checkbox" accessibilityLabel="Somente com vagas" accessibilityState={{checked:!!draft.somenteComVagas}} onPress={()=>alterar('somenteComVagas',!draft.somenteComVagas)} style={ui.choice}>
                <Text style={ui.label}>{draft.somenteComVagas?'☑':'☐'} Somente com vagas</Text></Pressable>
            {!!chips.length&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{chips.map(chip=><Pressable key={chip.label} accessibilityRole="button" accessibilityLabel={'Remover filtro '+chip.label} onPress={chip.clear} style={[ui.choice,{minHeight:48,padding:10,maxWidth:'100%'}]}>
                <Text style={[ui.body,{flexShrink:1}]}>{chip.label} ×</Text></Pressable>)}</View>}
            <Button variant="primary" icon="search-outline" title="Pesquisar" onPress={()=>apply(draft)}/>
            <Button title="Limpar filtros" onPress={()=>apply(initial)}/>
        </Section>}
        {!!view.erro&&!!view.itens.length&&<Notice>{view.erro}</Notice>}
    </View>;
    const renderItem = ({item:r}:{item:ResumoRotaCursor}) => {
        const disponiveis=r.vagas.disponiveis;
        const vaga=disponiveis===null?'Vagas sob consulta':disponiveis===0?'Lotada':disponiveis<=3?'Poucas vagas: '+disponiveis:disponiveis+' vagas disponíveis';
        return <Section title={r.nome} description={r.cidade+' · '+(r.modo==='FIXA'?'Trajeto fixo':'Trajeto flexível')}>
            <Text style={ui.label}>{r.origem} → {r.destino}</Text>
            {!!r.campus&&<Text style={ui.body}>{r.campus}</Text>}
            <Text style={ui.body}>Operador: {r.motoristaNome||'Não informado'}</Text>
            <Text style={ui.body}>{r.dias.map(d=>dias[d]||d).join(' · ')||'Dias não informados'}{r.turno?' · '+r.turno:''}</Text>
            <Text style={ui.body}>Ida {hora(r.horarioIda)} · Volta {hora(r.horarioVolta)}</Text>
            <View style={{alignSelf:'flex-start',backgroundColor:theme.colors.subtle,borderRadius:8,padding:8}}><Text style={ui.label}>{vaga}</Text></View>
            <Button variant="primary" title={disponiveis===0?'Ver detalhes':'Ver rota e solicitar vaga'} accessibilityLabel={'Ver rota '+r.nome+(disponiveis===0?'':' e solicitar vaga')} onPress={()=>router.push({pathname:'/detalhe-rota',params:{id:String(r.id)}})}/>
            <Button title={busy===r.id?'Salvando…':r.favorita?'Remover dos favoritos':'Favoritar'} accessibilityLabel={(r.favorita?'Remover dos favoritos':'Favoritar')+' '+r.nome} disabled={busy!==null} onPress={()=>void favorite(r)}/>
        </Section>;
    };
    const empty = !ready?<RemoteLoading title="Recuperando sua pesquisa"/>:
        view.fase==='erro'?<AsyncState message={view.erro} onRetry={()=>busca.atualizar()}/>:
        view.fase==='pronto'?<AsyncState status="empty" title="Nenhuma rota encontrada" message="Altere os filtros para ampliar sua pesquisa." onAction={()=>apply(initial)} actionLabel="Limpar filtros"/>:
        <View accessibilityLabel="Carregando rotas" accessibilityRole="progressbar" accessibilityState={{busy:true}} style={{gap:12}}>
            {[0,1,2].map(n=><View key={n} style={{backgroundColor:theme.colors.subtle,borderRadius:12,minHeight:120,padding:16,gap:12}}>
                <View style={{backgroundColor:theme.colors.border,height:18,width:'70%',borderRadius:4}}/>
                <View style={{backgroundColor:theme.colors.border,height:12,width:'90%',borderRadius:4}}/>
                <View style={{backgroundColor:theme.colors.border,height:12,width:'45%',borderRadius:4}}/>
            </View>)}<Text style={ui.caption}>Carregando rotas...</Text>
        </View>;
    const footer = view.fase==='mais'?<RemoteLoading title="Carregando mais rotas"/>:
        view.erroMais?<AsyncState message={view.erroMais} onRetry={()=>busca.carregarMais(true)}/>:
        view.itens.length&&view.proximoCursor!==null?<Button title="Carregar mais" onPress={()=>busca.carregarMais()}/>:
        view.itens.length&&view.fase==='pronto'?<Text style={ui.caption}>Fim dos resultados</Text>:null;

    return <SafeAreaView edges={['top','left','right']} style={ui.screen}>
        <FlatList data={view.itens} keyExtractor={keyExtractor} renderItem={renderItem}
            ListHeaderComponent={header} ListEmptyComponent={empty} ListFooterComponent={footer}
            contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled"
            initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
            refreshing={view.fase==='atualizando'} onRefresh={()=>busca.atualizar()}
            onEndReachedThreshold={0.4} onEndReached={()=>busca.carregarMais()} />
    </SafeAreaView>;
}
