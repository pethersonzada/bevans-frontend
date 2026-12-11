import { themedStyles } from '../../styles/themedStyles';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { useAppAlert } from '../../contexts/AppAlertContext';

import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
    ActivityIndicator,

    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';

import { theme } from '../../styles/theme';

import type { ConfirmacaoPresenca, EnderecoPresenca } from '../../types/presenca';
import type { FavoritosPresenca } from '../../services/favoritosPresenca';

type Props = {
    favoritos?: FavoritosPresenca;
    onSalvarFavoritos?: (f:FavoritosPresenca)=>Promise<void>;
    usaParadasIda?: boolean;
    usaParadasVolta?: boolean;
    confirmacao: ConfirmacaoPresenca | null;
    enderecos: EnderecoPresenca[];
    salvando?: boolean;
    bloqueio?: string;
    acaoViagemAtiva?: ReactNode;
    onRegistrar: (
        status: string,
        enderecoIda?: number,
        enderecoVolta?: number
    ) => Promise<boolean>;
};

const OPCOES = [
    { key: 'IDA', label: 'Ida', titulo: 'Só ida', icone: 'arrow-forward-outline' },
    { key: 'VOLTA', label: 'Volta', titulo: 'Só volta', icone: 'arrow-back-outline' },
    { key: 'AMBOS', label: 'Ambos', titulo: 'Ida e volta', icone: 'swap-horizontal-outline' },
    { key: 'NAO_VOU', label: 'Não vou', titulo: 'Não vou', icone: 'close-circle-outline' },
] as const;

const precisaIda = (status: string) =>
    status === 'IDA' || status === 'AMBOS';

const precisaVolta = (status: string) =>
    status === 'VOLTA' || status === 'AMBOS';

function nomeStatus(status: string) {
    return OPCOES.find(op => op.key === status)?.titulo
        ?? status;
}

function descricaoEndereco(endereco: EnderecoPresenca) {
    return [ [endereco.rua, endereco.numero].filter(Boolean).join(', '), endereco.bairro ].filter(Boolean).join(' · ');
}

export function SeletorPresenca({
    confirmacao,
    enderecos,
    salvando = false,
    bloqueio,
    acaoViagemAtiva,
    onRegistrar,
    usaParadasIda = false,
    usaParadasVolta = false,
    favoritos,onSalvarFavoritos,
}: Props) {
    useThemeRevision();
    const Alert = useAppAlert();
    const [editando, setEditando] = useState(false);
    const [status, setStatus] = useState('');
    const [enderecoIda, setEnderecoIda] =
        useState<number | null>(null);
    const [enderecoVolta, setEnderecoVolta] =
        useState<number | null>(null);
    const [campoAberto, setCampoAberto] =
        useState<'ida' | 'volta' | null>(null);
    const limpezaPendente = useRef(false);
    const [salvandoFavorito,setSalvandoFavorito]=useState(false);
    const favoritoPendente=useRef(false);
    const bloqueioRef = useRef(bloqueio);
    bloqueioRef.current = bloqueio;
    useEffect(() => { if (bloqueio) { setEditando(false); setCampoAberto(null); } }, [bloqueio]);

    const statusSalvo = confirmacao?.status || '';
    const idaSalva = confirmacao?.enderecoIda?.id ?? null;
    const voltaSalva = confirmacao?.enderecoVolta?.id ?? null;

    useEffect(() => {
        // Polling may update the saved confirmation while a draft is open.
        if (editando) return;
        setStatus(statusSalvo);
        setEnderecoIda(idaSalva);
        setEnderecoVolta(voltaSalva);
        setCampoAberto(null);
    }, [statusSalvo, idaSalva, voltaSalva, editando]);

    const confirmado = Boolean(confirmacao?.status);
    const exibirFormulario = !bloqueio && (!confirmado || editando);

    const limpar = () => {
        if (bloqueioRef.current || salvando || limpezaPendente.current) return;
        Alert.alert('Limpar confirmação?', 'Sua resposta de hoje nesta turma será removida. Você poderá confirmar novamente.', [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Limpar', onPress: async () => {
                if (bloqueioRef.current || salvando || limpezaPendente.current) return;
                limpezaPendente.current = true;
                try {
                    if (await onRegistrar('LIMPAR')) {
                        setStatus(''); setEnderecoIda(null); setEnderecoVolta(null);
                        setEditando(false); setCampoAberto(null);
                    }
                } finally { limpezaPendente.current = false; }
            } },
        ]);
    };

    const obterEndereco = (id: number | null) =>
        enderecos.find(e => e.id === id);

    const temFavorito=!!favoritos&&(favoritos.ida!==null||favoritos.volta!==null);
    const podeUsarFavoritos=!!favoritos&&((precisaIda(status)&&!usaParadasIda&&favoritos.ida!==null&&!!obterEndereco(favoritos.ida))||
        (precisaVolta(status)&&!usaParadasVolta&&favoritos.volta!==null&&!!obterEndereco(favoritos.volta)));
    const podeSalvarFavorito=!!onSalvarFavoritos&&((precisaIda(status)&&!usaParadasIda&&!!obterEndereco(enderecoIda))||
        (precisaVolta(status)&&!usaParadasVolta&&!!obterEndereco(enderecoVolta)));
    async function guardarFavoritos(limpar=false){
        if(bloqueioRef.current||salvando||favoritoPendente.current||!onSalvarFavoritos)return;
        favoritoPendente.current=true;setSalvandoFavorito(true);
        try{
            await onSalvarFavoritos(limpar?{ida:null,volta:null}:{
                ida:precisaIda(status)&&!usaParadasIda&&obterEndereco(enderecoIda)?enderecoIda:favoritos?.ida??null,
                volta:precisaVolta(status)&&!usaParadasVolta&&obterEndereco(enderecoVolta)?enderecoVolta:favoritos?.volta??null,
            });
            Alert.alert(limpar?'Favoritos removidos':'Favoritos salvos','Sua confirmação de presença não foi alterada.');
        }catch{Alert.alert('Favoritos indisponíveis','Não foi possível salvar a preferência neste aparelho.');}
        finally{favoritoPendente.current=false;setSalvandoFavorito(false);}
    }

    const confirmar = async () => {
        if (bloqueioRef.current || salvando) return;
        if (!status) {
            Alert.alert('Atenção', 'Escolha uma opção.');
            return;
        }

        if (precisaIda(status) && !usaParadasIda && !enderecoIda) {
            Alert.alert(
                'Atenção',
                'Selecione o endereço de embarque da ida.'
            );
            return;
        }

        if (precisaVolta(status) && !usaParadasVolta && !enderecoVolta) {
            Alert.alert(
                'Atenção',
                'Selecione o endereço de desembarque da volta.'
            );
            return;
        }

        const sucesso = await onRegistrar(
            status,
            precisaIda(status) && !usaParadasIda ? enderecoIda! : undefined,
            precisaVolta(status) && !usaParadasVolta ? enderecoVolta! : undefined
        );

        if (sucesso) {
            setEditando(false);
            setCampoAberto(null);
        }
    };

    const renderEndereco = (
        sentido: 'ida' | 'volta',
        titulo: string,
        selecionadoId: number | null,
        selecionar: (id: number) => void
    ) => {
        const selecionado = obterEndereco(selecionadoId);
        const aberto = campoAberto === sentido;

        return (
            <View style={styles.enderecoGrupo}>
                <Text style={styles.label}>{titulo}</Text>

                <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={titulo + ': ' + (selecionado?.apelido || 'Selecionar endereço')}
                    accessibilityState={{expanded:aberto,disabled:salvando}}
                    style={styles.seletorEndereco}
                    onPress={() =>
                        setCampoAberto(aberto ? null : sentido)
                    }
                    disabled={salvando}
                    activeOpacity={0.8}
                >
                    <Ionicons
                        name="location-outline"
                        size={19}
                        color={theme.colors.primary}
                    />

                    <View style={styles.enderecoTexto}>
                        <Text style={styles.apelido}>
                            {selecionado?.apelido ||
                                'Selecionar endereço'}
                        </Text>

                        {selecionado && (
                            <Text style={styles.detalhes}>
                                {descricaoEndereco(selecionado)}
                            </Text>
                        )}
                    </View>

                    <Ionicons
                        name={aberto
                            ? 'chevron-up'
                            : 'chevron-down'}
                        size={18}
                        color={theme.colors.textLight}
                    />
                </TouchableOpacity>

                {aberto && (
                    <View style={styles.lista}>
                        {enderecos.length === 0 ? (
                            <Text style={styles.aviso}>
                                Nenhum endereço cadastrado.
                            </Text>
                        ) : (
                            enderecos.map(endereco => (
                                <TouchableOpacity
                                    key={endereco.id}
                                    accessibilityRole="radio"
                                    accessibilityLabel={endereco.apelido || descricaoEndereco(endereco) || 'Endereço'}
                                    accessibilityState={{checked:selecionadoId === endereco.id,disabled:salvando}}
                                    style={[
                                        styles.opcaoEndereco,
                                        selecionadoId === endereco.id &&
                                            styles.opcaoEnderecoAtiva,
                                    ]}
                                    onPress={() => {
                                        selecionar(endereco.id);
                                        setCampoAberto(null);
                                    }}
                                    disabled={salvando}
                                >
                                    <View style={styles.enderecoTexto}>
                                        <Text style={styles.apelido}>
                                            {endereco.apelido ||
                                                'Endereço'}
                                        </Text>
                                        <Text style={styles.detalhes}>
                                            {descricaoEndereco(endereco)}
                                        </Text>
                                    </View>

                                    {selecionadoId === endereco.id && (
                                        <Ionicons
                                            name="checkmark-circle"
                                            size={20}
                                            color={theme.colors.primary}
                                        />
                                    )}
                                </TouchableOpacity>
                            ))
                        )}
                    </View>
                )}
            </View>
        );
    };

    return (
        <View style={styles.card}>
            <View style={styles.cabecalho}>
                <View style={styles.iconBox}>
                    <Ionicons name="calendar-outline" size={20} color={theme.colors.primary}/>
                </View>
                <View style={styles.enderecoTexto}>
                    <Text accessibilityRole="header" style={styles.titulo}>Presença de hoje</Text>
                    <Text style={styles.descricao}>{editando && !bloqueio ? 'Alterando sua resposta' : 'Sua programação da viagem'}</Text>
                </View>
                {!editando && <View style={[styles.statusChip, confirmado && styles.statusChipConfirmado]}>
                    <Ionicons name={confirmado ? 'checkmark-circle-outline' : 'time-outline'} size={15} color={confirmado ? theme.colors.success : theme.colors.textLight}/>
                    <Text style={[styles.statusChipText, confirmado && styles.statusChipTextConfirmado]}>{confirmado ? 'Registrada' : 'Pendente'}</Text>
                </View>}
            </View>

            {bloqueio && !acaoViagemAtiva && <View style={styles.bloqueio}><Ionicons name="lock-closed-outline" size={18} color={theme.colors.textLight}/><Text style={styles.bloqueioTexto}>{bloqueio}</Text></View>}
            {!exibirFormulario ? (
                <>
                    <View style={styles.resumoStatus}>
                        <View style={styles.enderecoTexto}>
                            <Text style={styles.label}>Sua resposta</Text>
                            <Text style={styles.statusConfirmado}>{statusSalvo ? nomeStatus(statusSalvo) : 'Sem confirmação'}</Text>
                        </View>
                        {statusSalvo && <Ionicons name={OPCOES.find(op => op.key === statusSalvo)?.icone ?? 'calendar-outline'} size={24} color={theme.colors.primary}/>}
                    </View>

                    {(precisaIda(statusSalvo) || precisaVolta(statusSalvo)) && <View style={styles.resumo}>
                        {precisaIda(statusSalvo) && <View style={styles.resumoLinha}>
                            <View style={styles.sentidoIcon}><Ionicons name="arrow-forward-outline" size={18} color={theme.colors.primary}/></View>
                            <View style={styles.enderecoTexto}>
                                <Text style={styles.label}>Embarque na ida</Text>
                                <Text style={styles.apelido}>{usaParadasIda ? 'Parada da turma' : confirmacao?.enderecoIda?.apelido || 'Endereço não informado'}</Text>
                                {!usaParadasIda && confirmacao?.enderecoIda && !!descricaoEndereco(confirmacao.enderecoIda) && <Text style={styles.detalhes}>{descricaoEndereco(confirmacao.enderecoIda)}</Text>}
                            </View>
                        </View>}
                        {precisaVolta(statusSalvo) && <View style={styles.resumoLinha}>
                            <View style={styles.sentidoIcon}><Ionicons name="arrow-back-outline" size={18} color={theme.colors.primary}/></View>
                            <View style={styles.enderecoTexto}>
                                <Text style={styles.label}>Desembarque na volta</Text>
                                <Text style={styles.apelido}>{usaParadasVolta ? 'Parada da turma' : confirmacao?.enderecoVolta?.apelido || 'Endereço não informado'}</Text>
                                {!usaParadasVolta && confirmacao?.enderecoVolta && !!descricaoEndereco(confirmacao.enderecoVolta) && <Text style={styles.detalhes}>{descricaoEndereco(confirmacao.enderecoVolta)}</Text>}
                            </View>
                        </View>}
                    </View>}

                    {bloqueio && acaoViagemAtiva}
                    {!bloqueio && <View style={styles.acoes}>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Alterar confirmação"
                            disabled={salvando} style={[styles.botaoConfirmar,styles.acaoAlterar,salvando&&styles.botaoDesabilitado]}
                            onPress={() => { if (!bloqueioRef.current && !salvando) setEditando(true); }}>
                            <Ionicons name="pencil-outline" size={17} color={theme.colors.surface}/>
                            <Text style={styles.textoConfirmar}>Alterar confirmação</Text>
                        </TouchableOpacity>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Limpar confirmação de hoje"
                            accessibilityState={{ disabled: salvando }} disabled={salvando} style={[styles.acaoLimpar,salvando&&styles.botaoDesabilitado]} onPress={limpar}>
                            <Ionicons name="trash-outline" size={19} color={theme.colors.textLight}/>
                            <Text style={styles.textoSecundario}>Limpar</Text>
                        </TouchableOpacity>
                    </View>}
                </>
            ) : (
                <>
                    <Text style={styles.descricao}>Como você vai utilizar a van?</Text>

                    <View style={styles.opcoes}>
                        {OPCOES.map(opcao => {
                            const ativo = status === opcao.key;
                            return (
                                <TouchableOpacity
                                    key={opcao.key}
                                    accessibilityRole="radio"
                                    accessibilityLabel={opcao.label}
                                    accessibilityState={{ checked: ativo, disabled: salvando }}
                                    style={[styles.opcao, ativo && styles.opcaoAtiva]}
                                    onPress={() => {
                                        if (bloqueioRef.current || salvando) return;
                                        setEditando(true);
                                        setStatus(opcao.key);
                                        setCampoAberto(null);
                                    }}
                                    disabled={salvando}
                                >
                                    <Ionicons name={opcao.icone} size={20} color={ativo ? theme.colors.surface : theme.colors.text}/>
                                    <Text style={[styles.textoOpcao, ativo && styles.textoOpcaoAtiva]}>{opcao.titulo}</Text>
                                    <Ionicons name={ativo?'checkmark-circle':'ellipse-outline'} size={17} color={ativo?theme.colors.surface:theme.colors.textLight}/>
                                </TouchableOpacity>
                            );
                        })}
                    </View>

                    {podeUsarFavoritos&&<TouchableOpacity accessibilityRole="button" disabled={salvando||salvandoFavorito}
                        style={styles.acaoLimpar} onPress={()=>{
                            if(bloqueioRef.current||salvando||!favoritos)return;
                            if(precisaIda(status)&&!usaParadasIda&&obterEndereco(favoritos.ida))setEnderecoIda(favoritos.ida);
                            if(precisaVolta(status)&&!usaParadasVolta&&obterEndereco(favoritos.volta))setEnderecoVolta(favoritos.volta);
                            setEditando(true);setCampoAberto(null);
                        }}>
                        <Ionicons name="star-outline" size={18} color={theme.colors.primary}/>
                        <Text style={styles.textoSecundario}>Usar endereços favoritos</Text>
                    </TouchableOpacity>}

                    {usaParadasIda && precisaIda(status) && <View style={styles.paradaDefinida}><Ionicons name="location-outline" size={18} color={theme.colors.primary}/><Text style={styles.bloqueioTexto}>Ida pela parada escolhida na turma.</Text></View>}
                    {precisaIda(status) && !usaParadasIda &&
                        renderEndereco(
                            'ida',
                            'Onde a van busca você?',
                            enderecoIda,
                            setEnderecoIda
                        )}

                    {usaParadasVolta && precisaVolta(status) && <View style={styles.paradaDefinida}><Ionicons name="location-outline" size={18} color={theme.colors.primary}/><Text style={styles.bloqueioTexto}>Volta pela parada escolhida na turma.</Text></View>}
                    {precisaVolta(status) && !usaParadasVolta &&
                        renderEndereco(
                            'volta',
                            'Onde a van deixa você?',
                            enderecoVolta,
                            setEnderecoVolta
                        )}

                    {(podeSalvarFavorito||temFavorito)&&<View style={styles.acoes}>
                        {podeSalvarFavorito&&<TouchableOpacity accessibilityRole="button" disabled={salvando||salvandoFavorito} style={styles.acaoLimpar} onPress={()=>void guardarFavoritos()}>
                            <Ionicons name="star-outline" size={18} color={theme.colors.primary}/><Text style={styles.textoSecundario}>Salvar como favoritos</Text>
                        </TouchableOpacity>}
                        {temFavorito&&<TouchableOpacity accessibilityRole="button" disabled={salvando||salvandoFavorito} style={styles.acaoLimpar} onPress={()=>void guardarFavoritos(true)}>
                            <Text style={styles.textoSecundario}>Remover favoritos</Text>
                        </TouchableOpacity>}
                    </View>}

                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Salvar confirmação"
                        accessibilityState={{disabled:!status || salvando,busy:salvando}}
                        style={[
                            styles.botaoConfirmar,
                            (!status || salvando) &&
                                styles.botaoDesabilitado,
                        ]}
                        onPress={confirmar}
                        disabled={!status || salvando}
                    >
                        {salvando ? (
                            <ActivityIndicator color={theme.colors.surface} />
                        ) : (
                            <><Ionicons name="checkmark-outline" size={20} color={theme.colors.surface}/><Text style={styles.textoConfirmar}>Salvar confirmação</Text></>
                        )}
                    </TouchableOpacity>

                    {confirmado && editando && (
                        <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel="Cancelar edição"
                            style={styles.botaoCancelar}
                            onPress={() => setEditando(false)}
                            disabled={salvando}
                        >
                            <Text style={styles.textoSecundario}>
                                Cancelar
                            </Text>
                        </TouchableOpacity>
                    )}
                </>
            )}
        </View>
    );
}

const styles = themedStyles(() => StyleSheet.create({
    card:{padding:14,backgroundColor:theme.colors.surface,borderRadius:16,borderWidth:1,borderColor:theme.colors.border,gap:12},
    cabecalho:{flexDirection:'row',alignItems:'center',gap:10,flexWrap:'wrap'},
    iconBox:{width:38,height:38,borderRadius:12,backgroundColor:theme.colors.subtle,alignItems:'center',justifyContent:'center'},
    titulo:{color:theme.colors.text,fontSize:18,fontWeight:'700'},
    descricao:{color:theme.colors.textLight,fontSize:12,lineHeight:17},
    statusChip:{flexDirection:'row',alignItems:'center',gap:4,backgroundColor:theme.colors.subtle,borderRadius:20,paddingHorizontal:8,paddingVertical:6},
    statusChipConfirmado:{backgroundColor:theme.colors.success+'12'},
    statusChipText:{fontSize:11,fontWeight:'600',color:theme.colors.textLight},
    statusChipTextConfirmado:{color:theme.colors.success},
    bloqueio:{flexDirection:'row',alignItems:'center',gap:8,padding:10,borderRadius:10,backgroundColor:theme.colors.subtle},
    bloqueioTexto:{flex:1,fontSize:13,lineHeight:19,color:theme.colors.textLight},
    paradaDefinida:{flexDirection:'row',alignItems:'center',gap:8,padding:10,borderRadius:10,backgroundColor:theme.colors.subtle},
    resumoStatus:{flexDirection:'row',alignItems:'center',gap:12,backgroundColor:theme.colors.subtle,borderRadius:12,padding:12},
    statusConfirmado:{color:theme.colors.text,fontSize:22,fontWeight:'700'},
    resumo:{gap:10},
    resumoLinha:{flexDirection:'row',alignItems:'flex-start',gap:10,paddingVertical:4},
    sentidoIcon:{width:34,height:34,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:theme.colors.subtle},
    opcoes:{flexDirection:'row',flexWrap:'wrap',gap:8},
    opcao:{flexGrow:1,flexBasis:'46%',minHeight:54,paddingHorizontal:9,paddingVertical:10,flexDirection:'row',alignItems:'center',gap:6,backgroundColor:theme.colors.background,borderRadius:12,borderWidth:1,borderColor:theme.colors.border},
    opcaoAtiva:{backgroundColor:theme.colors.primary,borderColor:theme.colors.primary},
    textoOpcao:{flex:1,minWidth:0,color:theme.colors.text,fontSize:13,fontWeight:'700'},
    textoOpcaoAtiva:{color:theme.colors.surface},
    enderecoGrupo:{gap:6},
    label:{color:theme.colors.textLight,fontSize:12,fontWeight:'600'},
    seletorEndereco:{minHeight:56,padding:10,borderRadius:12,borderWidth:1,borderColor:theme.colors.border,backgroundColor:theme.colors.background,flexDirection:'row',alignItems:'center',gap:8},
    enderecoTexto:{flex:1,minWidth:0,gap:3},
    apelido:{color:theme.colors.text,fontSize:15,fontWeight:'600'},
    detalhes:{color:theme.colors.textLight,fontSize:12,lineHeight:17},
    lista:{borderRadius:12,borderWidth:1,borderColor:theme.colors.border,overflow:'hidden'},
    opcaoEndereco:{minHeight:52,padding:10,flexDirection:'row',alignItems:'center',gap:8,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:theme.colors.border},
    opcaoEnderecoAtiva:{backgroundColor:theme.colors.subtle},
    aviso:{padding:10,color:theme.colors.danger},
    acoes:{flexDirection:'row',gap:8,flexWrap:'wrap'},
    botaoConfirmar:{flexDirection:'row',gap:7,backgroundColor:theme.colors.primary,minHeight:48,paddingHorizontal:12,paddingVertical:8,borderRadius:12,alignItems:'center',justifyContent:'center'},
    acaoAlterar:{flex:1,minWidth:150},
    acaoLimpar:{minHeight:48,paddingHorizontal:12,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,borderWidth:1,borderColor:theme.colors.border,borderRadius:12},
    botaoDesabilitado:{opacity:.5},
    textoConfirmar:{color:theme.colors.surface,fontWeight:'700',fontSize:14,textAlign:'center',flexShrink:1},
    botaoCancelar:{alignSelf:'center',minHeight:48,justifyContent:'center',padding:8},
    textoSecundario:{color:theme.colors.textLight,fontWeight:'600',fontSize:13},
}));
