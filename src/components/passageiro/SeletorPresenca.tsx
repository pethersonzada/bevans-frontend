import { themedStyles } from '../../styles/themedStyles';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { useAppAlert } from '../../contexts/AppAlertContext';

import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,

    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';

import { theme } from '../../styles/theme';

import type { ConfirmacaoPresenca, EnderecoPresenca } from '../../types/presenca';

type Props = {
    usaParadasIda?: boolean;
    usaParadasVolta?: boolean;
    confirmacao: ConfirmacaoPresenca | null;
    enderecos: EnderecoPresenca[];
    salvando?: boolean;
    bloqueio?: string;
    onRegistrar: (
        status: string,
        enderecoIda?: number,
        enderecoVolta?: number
    ) => Promise<boolean>;
};

const OPCOES = [
    { key: 'IDA', label: 'Ida' },
    { key: 'VOLTA', label: 'Volta' },
    { key: 'AMBOS', label: 'Ambos' },
    { key: 'NAO_VOU', label: 'Não vou' },
];

const precisaIda = (status: string) =>
    status === 'IDA' || status === 'AMBOS';

const precisaVolta = (status: string) =>
    status === 'VOLTA' || status === 'AMBOS';

function nomeStatus(status: string) {
    return OPCOES.find(op => op.key === status)?.label
        ?? status;
}

function descricaoEndereco(endereco: EnderecoPresenca) {
    return `${endereco.rua}, ${endereco.numero} - ${endereco.bairro}`;
}

export function SeletorPresenca({
    confirmacao,
    enderecos,
    salvando = false,
    bloqueio,
    onRegistrar,
    usaParadasIda = false,
    usaParadasVolta = false,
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
                <Text style={styles.titulo}>
                    Sua presença de hoje
                </Text>

                {confirmado && !editando && (
                    <Ionicons
                        name="checkmark-circle"
                        size={22}
                        color={theme.colors.success}
                    />
                )}
            </View>

            {bloqueio && <Text style={styles.aviso}>{bloqueio}</Text>}
            {!exibirFormulario ? (
                <>
                    <Text style={styles.statusConfirmado}>
                        {confirmacao?.status ? nomeStatus(confirmacao.status) : 'Sem confirmação'}
                    </Text>

                    {precisaIda(confirmacao?.status ?? '') && confirmacao?.enderecoIda && (
                        <View style={styles.resumo}>
                            <Text style={styles.label}>
                                Embarque na ida
                            </Text>
                            <Text style={styles.apelido}>
                                {confirmacao.enderecoIda.apelido}
                            </Text>
                            <Text style={styles.detalhes}>
                                {descricaoEndereco(
                                    confirmacao.enderecoIda
                                )}
                            </Text>
                        </View>
                    )}

                    {precisaVolta(confirmacao?.status ?? '') && confirmacao?.enderecoVolta && (
                        <View style={styles.resumo}>
                            <Text style={styles.label}>
                                Desembarque na volta
                            </Text>
                            <Text style={styles.apelido}>
                                {confirmacao.enderecoVolta.apelido}
                            </Text>
                            <Text style={styles.detalhes}>
                                {descricaoEndereco(
                                    confirmacao.enderecoVolta
                                )}
                            </Text>
                        </View>
                    )}

                    {!bloqueio && <>
                    <TouchableOpacity
                        style={styles.botaoConfirmar}
                        onPress={() => { if (!bloqueioRef.current) setEditando(true); }}
                    >
                        <Text style={styles.textoConfirmar}>
                            Alterar confirmação
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Limpar confirmação de hoje"
                        accessibilityState={{ disabled: salvando }} disabled={salvando} style={styles.botaoCancelar} onPress={limpar}>
                        <Text style={styles.textoSecundario}>Limpar confirmação de hoje</Text>
                    </TouchableOpacity>
                    </>}
                </>
            ) : (
                <>
                    <Text style={styles.descricao}>
                        Como você vai utilizar a van?
                    </Text>

                    <View style={styles.opcoes}>
                        {OPCOES.map(opcao => {
                            const ativo = status === opcao.key;

                            return (
                                <TouchableOpacity
                                    key={opcao.key}
                                    accessibilityRole="radio"
                                    accessibilityLabel={opcao.label}
                                    accessibilityState={{ checked: ativo, disabled: salvando }}
                                    style={[
                                        styles.opcao,
                                        ativo && styles.opcaoAtiva,
                                    ]}
                                    onPress={() => {
                                        setEditando(true);
                                        setStatus(opcao.key);
                                        setCampoAberto(null);
                                    }}
                                    disabled={salvando}
                                >
                                    <Text style={[
                                        styles.textoOpcao,
                                        ativo && styles.textoOpcaoAtiva,
                                    ]}>
                                        {opcao.label}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>

                    {usaParadasIda && precisaIda(status) && <Text style={{ color: theme.colors.text }}>Ida pela parada escolhida na turma.</Text>}
                    {precisaIda(status) && !usaParadasIda &&
                        renderEndereco(
                            'ida',
                            'Onde a van busca você?',
                            enderecoIda,
                            setEnderecoIda
                        )}

                    {usaParadasVolta && precisaVolta(status) && <Text style={{ color: theme.colors.text }}>Volta pela parada escolhida na turma.</Text>}
                    {precisaVolta(status) && !usaParadasVolta &&
                        renderEndereco(
                            'volta',
                            'Onde a van deixa você?',
                            enderecoVolta,
                            setEnderecoVolta
                        )}

                    <TouchableOpacity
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
                            <Text style={styles.textoConfirmar}>
                                Salvar confirmação
                            </Text>
                        )}
                    </TouchableOpacity>

                    {confirmado && editando && (
                        <TouchableOpacity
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
    card: {
        padding: theme.spacing.md,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.borderRadius.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        gap: theme.spacing.sm,
    },
    cabecalho: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    titulo: {
        color: theme.colors.text,
        fontSize: theme.typography.size.large,
        fontWeight: '700',
    },
    descricao: {
        color: theme.colors.textLight,
        fontSize: theme.typography.size.small,
    },
    opcoes: {
        flexDirection: 'row',
        gap: 5,
        marginVertical: theme.spacing.sm,
    },
    opcao: {
        flex: 1,
        minHeight: 48,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.background,
        borderRadius: theme.borderRadius.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
    },
    opcaoAtiva: {
        backgroundColor: theme.colors.primary,
        borderColor: theme.colors.primary,
    },
    textoOpcao: {
        color: theme.colors.text,
        fontSize: 12,
        fontWeight: '600',
    },
    textoOpcaoAtiva: {
        color: theme.colors.surface,
    },
    enderecoGrupo: {
        gap: 6,
        marginTop: theme.spacing.sm,
    },
    label: {
        color: theme.colors.textLight,
        fontSize: theme.typography.size.small,
        fontWeight: '600',
    },
    seletorEndereco: {
        minHeight: 58,
        padding: theme.spacing.sm,
        borderRadius: theme.borderRadius.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.background,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
    },
    enderecoTexto: {
        flex: 1,
        gap: 3,
    },
    apelido: {
        color: theme.colors.text,
        fontSize: theme.typography.size.regular,
        fontWeight: '600',
    },
    detalhes: {
        color: theme.colors.textLight,
        fontSize: theme.typography.size.small,
    },
    lista: {
        borderRadius: theme.borderRadius.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
        overflow: 'hidden',
    },
    opcaoEndereco: {
        padding: theme.spacing.sm,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.colors.border,
    },
    opcaoEnderecoAtiva: {
        backgroundColor: `${theme.colors.primary}12`,
    },
    aviso: {
        padding: theme.spacing.sm,
        color: theme.colors.danger,
    },
    statusConfirmado: {
        color: theme.colors.primary,
        fontSize: theme.typography.size.regular,
        fontWeight: '700',
    },
    resumo: {
        gap: 3,
        paddingVertical: theme.spacing.xs,
    },
    botaoConfirmar: {
        backgroundColor: theme.colors.primary,
        minHeight: 48,
        borderRadius: theme.borderRadius.md,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: theme.spacing.sm,
    },
    botaoDesabilitado: {
        opacity: 0.5,
    },
    textoConfirmar: {
        color: theme.colors.surface,
        fontWeight: '700',
    },
    botaoSecundario: {
        alignSelf: 'flex-start',
        paddingVertical: theme.spacing.sm,
    },
    botaoCancelar: {
        alignSelf: 'center',
        minHeight: 48,
        justifyContent: 'center',
        padding: theme.spacing.sm,
    },
    textoSecundario: {
        color: theme.colors.primary,
        fontWeight: '600',
        fontSize: theme.typography.size.small,
    },
}));
