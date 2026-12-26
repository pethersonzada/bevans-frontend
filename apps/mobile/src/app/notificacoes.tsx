import { Ionicons } from '@expo/vector-icons';
import { useNetInfo } from '@react-native-community/netinfo';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AsyncState, ResourceFreshness } from '../components/AsyncState';
import { PedidosNaCentral } from '../components/PedidosNaCentral';
import {
    IconButton,
    Pagination,
    Screen,
    ui,
} from '../components/ui/Primitives';

import { useAuth } from '../contexts/AuthContext';
import { useAppAlert } from '../contexts/AppAlertContext';
import { useNotificacoesRevision } from '../hooks/useNotificacoesRevision';
import { useRemoteResource } from '../hooks/useRemoteResource';
import { useThemeRevision } from '../hooks/useThemeRevision';

import {
    contarNaoLidas,
    destinoAutorizadoNotificacao,
    lerNotificacao,
    listarNotificacoes,
    localizarNotificacaoComPagina,
    paginaDisponivelNotificacoes,
    marcarTodasComoLidas,
    limparNotificacoes,
    mensagemErroNotificacao,
    tituloEvento,
    type Notificacao,
} from '../services/notificacoes';

import {notificacaoTemDestino} from '../../../../packages/notifications/index.ts';
import { theme } from '../styles/theme';
import { themedStyles } from '../styles/themedStyles';

type Aba = 'avisos' | 'pedidos';

const contextos: Record<string, string> = {
    VIAGEM: 'Viagem',
    EXCURSAO: 'Excursão',
    EXECUCAO_EXCURSAO: 'Viagem de excursão',
    ROTA_PUBLICA: 'Rota pública',
    TURMA: 'Turma',
    EMBARQUE: 'Embarque',
    SOLICITACAO_VAGA: 'Entrada na turma',
};

const contextoPedido = (n: Notificacao) =>
    n.contextoTipo === 'SOLICITACAO_VAGA' ||
    n.contextoTipo === 'EMBARQUE';

function dataAviso(value: string) {
    const data = new Date(value);

    const hora = data.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
    });

    if (data.toDateString() === new Date().toDateString()) {
        return `Hoje, ${hora}`;
    }

    return `${data.toLocaleDateString('pt-BR')}, ${hora}`;
}

export default function Notificacoes() {
    useThemeRevision();

    const { notificacaoId, aba } = useLocalSearchParams<{
        notificacaoId?: string;
        aba?: string;
    }>();

    const { user } = useAuth();

    return (
        <Central
            key={user.id}
            usuarioId={user.id || undefined}
            motorista={user.tipo === 'MOTORISTA'}
            notificacaoId={notificacaoId}
            abaInicial={aba === 'pedidos' ? 'pedidos' : 'avisos'}
        />
    );
}

export function Central({
    motorista,
    notificacaoId,
    usuarioId,
    abaInicial = 'avisos',
}: {
    motorista: boolean;
    notificacaoId?: string;
    usuarioId?: string;
    abaInicial?: Aba;
}) {
    useThemeRevision();

    const Alert = useAppAlert();
    const connection = useNetInfo();

    const offline =
        connection.isConnected === false ||
        connection.isInternetReachable === false;

    const router = useRouter();
    const revision = useNotificacoesRevision();

    const [aba, setAba] = useState<Aba>(abaInicial);

    const [page, setPage] = useState(0);
    const [feedback, setFeedback] = useState('');
    const [busy, setBusy] = useState(false);

    const pending = useRef(false);
    const mounted = useRef(true);
    const opened = useRef('');

    useEffect(() => {
        mounted.current = true;

        return () => {
            mounted.current = false;
        };
    }, []);

    useEffect(() => {
        if (motorista) {
            setAba(abaInicial);
        }
    }, [abaInicial, motorista]);

    const avisos = useRemoteResource(
        `notificacoes:${page}:${revision}`,
        async signal => {
            try {
                return await listarNotificacoes(page, signal);
            } catch (e) {
                throw new Error(mensagemErroNotificacao(e));
            }
        },
        30000,
        `notificacoes:${page}`,
        { trackFetching: true }
    );

    useEffect(() => {
        if (offline || avisos.error || avisos.isRetained || avisos.isFetching || avisos.data?.pagina !== page) return;
        const disponivel = paginaDisponivelNotificacoes(page, avisos.data.totalPaginas);
        if (disponivel !== page) setPage(disponivel);
    }, [avisos.data, avisos.error, avisos.isRetained, avisos.isFetching, offline, page]);

    const naoLidas = useRemoteResource(
        `central:nao-lidas:${revision}`,
        contarNaoLidas,
        30000,
        'central:nao-lidas',
        { trackFetching: true }
    );
    const contagemAtual = !offline && !naoLidas.error && !naoLidas.isRetained && !naoLidas.isFetching;
    const historicoAtual = !offline && !avisos.error && !avisos.isRetained && !avisos.isFetching;

    const destino = useRemoteResource(
        notificacaoId ? `push:${notificacaoId}` : false,
        async signal => {
            try {
                return await localizarNotificacaoComPagina(
                    notificacaoId!,
                    signal
                );
            } catch (e) {
                throw new Error(mensagemErroNotificacao(e));
            }
        }
    );

    const run = async (task: () => Promise<void>) => {
        if (!mounted.current || pending.current || offline) return;

        pending.current = true;
        setBusy(true);
        setFeedback('');

        try {
            await task();
        } catch (e) {
            if (mounted.current) {
                setFeedback(mensagemErroNotificacao(e));
            }
        } finally {
            pending.current = false;

            if (mounted.current) {
                avisos.reload();
                naoLidas.reload();
                setBusy(false);
            }
        }
    };

    const read = (n: Notificacao) => {
        if (!n.lidaEm) void run(() => lerNotificacao(n.id));
    };

    useEffect(() => {
        if (!offline && destino.data && notificacaoId &&
            opened.current !== notificacaoId && !pending.current) {
            opened.current = notificacaoId;
            setAba('avisos');
            setPage(destino.data.pagina);
            read(destino.data.aviso);
        }
    }, [destino.data, notificacaoId, offline, busy]);

    const abrirDestino=(n:Notificacao)=>void run(async()=>{
        const route=await destinoAutorizadoNotificacao(n,motorista,usuarioId);
        if (!n.lidaEm) await lerNotificacao(n.id);
        if(mounted.current)router.push(route);
    });
    const marcarTodas = () => void run(marcarTodasComoLidas);

    const confirmarLimpeza = () => {
        if (offline || pending.current) return;
        Alert.alert(
            'Limpar notificações?',
            'Todos os avisos da sua conta serão removidos do histórico. Suas viagens e solicitações continuam intactas.',
            [
                { text: 'Cancelar', style: 'cancel' },
                { text: 'Limpar avisos', style: 'destructive', onPress: () => {
                    void run(async () => {
                        await limparNotificacoes();
                        if (mounted.current) setPage(0);
                    });
                } },
            ]
        );
    };

    const refresh = () => {
        avisos.reload();
        naoLidas.reload();
    };

    return (
        <Screen
            title="Notificações"
            onBack={() => router.back()}
            action={
                <IconButton
                    icon="settings-outline"
                    label="Configurações de notificações"
                    onPress={() =>
                        router.push('/configuracoes-notificacoes')
                    }
                />
            }
        >
            {offline && (
                <Text
                    style={ui.body}
                    accessibilityLiveRegion="polite"
                >
                    Sem conexão. Reconecte para atualizar seus
                    avisos e solicitações.
                </Text>
            )}

            {motorista && (
                <View style={styles.tabs}>
                    {(['avisos', 'pedidos'] as const).map(a => (
                        <Pressable
                            key={a}
                            accessibilityRole="tab"
                            accessibilityState={{
                                selected: aba === a,
                            }}
                            onPress={() => {
                                setFeedback('');
                                setAba(a);
                            }}
                            style={[
                                styles.tab,
                                aba === a && styles.activeTab,
                            ]}
                        >
                            <Text
                                style={[
                                    styles.tabText,
                                    aba === a && styles.activeText,
                                ]}
                            >
                                {a === 'avisos'
                                    ? 'Avisos'
                                    : 'Solicitações'}
                            </Text>

                            {a === 'avisos' && contagemAtual && !!naoLidas.data && (
                                <View style={styles.badge}>
                                    <Text style={styles.badgeText}>
                                        {naoLidas.data > 99
                                            ? '99+'
                                            : naoLidas.data}
                                    </Text>
                                </View>
                            )}
                        </Pressable>
                    ))}
                </View>
            )}

            {!!feedback && (
                <Text
                    style={styles.error}
                    accessibilityLiveRegion="polite"
                >
                    {feedback}
                </Text>
            )}

            {notificacaoId && destino.error && (
                <AsyncState
                    message={destino.error}
                    onRetry={destino.reload}
                />
            )}

            {notificacaoId &&
                !destino.data &&
                !destino.error &&
                !offline && (
                    <AsyncState
                        loading
                        title="Localizando seu aviso"
                    />
                )}

            {motorista && aba === 'pedidos' ? (
                <PedidosNaCentral
                    usuarioId={usuarioId}
                    offline={offline}
                    revision={revision}
                />
            ) : (
                <>
                    <View style={styles.toolbar}>
                        <View style={styles.toolbarTop}>
                            <View style={styles.toolbarCopy}>
                                <Text style={styles.toolbarTitle}>
                                    {contagemAtual && naoLidas.data === 0
                                        ? 'Tudo em dia'
                                        : 'Seus avisos'}
                                </Text>

                                <Text style={styles.toolbarCaption}>
                                    {naoLidas.error
                                        ? 'Contagem indisponível'
                                        : naoLidas.data == null
                                            ? 'Atualizando avisos'
                                            : !contagemAtual
                                                ? `Última contagem: ${naoLidas.data} não lidos`
                                                : naoLidas.data === 0
                                                ? 'Nenhum aviso não lido'
                                                : `${naoLidas.data} aviso${naoLidas.data === 1 ? ' não lido' : 's não lidos'}`}
                                </Text>
                            </View>

                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="Atualizar notificações"
                                disabled={offline || busy}
                                onPress={refresh}
                                style={[
                                    styles.refresh,
                                    (offline || busy) && styles.disabled,
                                ]}
                            >
                                <Ionicons
                                    name="refresh-outline"
                                    size={22}
                                    color={theme.colors.text}
                                />
                            </Pressable>
                        </View>

                        <View style={styles.toolbarActions}>
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="Marcar todas como lidas"
                                disabled={!contagemAtual || busy || !naoLidas.data}
                                onPress={marcarTodas}
                                style={[
                                    styles.toolbarAction,
                                    (!contagemAtual || busy || !naoLidas.data) && styles.disabled,
                                ]}
                            >
                                <Ionicons
                                    name="checkmark-done-outline"
                                    size={21}
                                    color={theme.colors.text}
                                />
                                <Text style={styles.toolbarActionText}>
                                    Ler todas
                                </Text>
                            </Pressable>

                            <View style={styles.toolbarDivider} />

                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="Limpar notificações"
                                disabled={!historicoAtual || busy || !avisos.data?.total}
                                onPress={confirmarLimpeza}
                                style={[
                                    styles.toolbarAction,
                                    (!historicoAtual || busy || !avisos.data?.total) && styles.disabled,
                                ]}
                            >
                                <Ionicons
                                    name="trash-outline"
                                    size={20}
                                    color={theme.colors.danger}
                                />
                                <Text style={styles.toolbarClearText}>
                                    Limpar avisos
                                </Text>
                            </Pressable>
                        </View>
                    </View>

                    {!!avisos.data && (
                        <ResourceFreshness lastUpdatedAt={avisos.lastUpdatedAt ?? null} retained={avisos.isRetained}
                            fetching={avisos.isFetching} offline={offline} error={avisos.error} />
                    )}

                    {avisos.error && !avisos.data ? (
                        <AsyncState
                            message={avisos.error}
                            onRetry={refresh}
                        />
                    ) : !avisos.data ? (
                        offline ? (
                            <Text style={ui.body}>
                                Reconecte para carregar seu histórico
                                de notificações.
                            </Text>
                        ) : (
                            <AsyncState loading />
                        )
                    ) : (
                        <>
                            {!avisos.data.itens.length && (
                                <AsyncState
                                    status="empty"
                                    title="Nenhum aviso por enquanto"
                                    message="As atualizações das suas viagens e solicitações aparecerão aqui."
                                />
                            )}

                            {avisos.data.itens.map(n => (
                                <View
                                    key={n.id}
                                    style={styles.notice}
                                >
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel={`${tituloEvento(n)}, ${
                                            n.lidaEm
                                                ? 'lida'
                                                : 'não lida'
                                        }`}
                                        accessibilityHint={n.lidaEm ? undefined : 'Marcar aviso como lido'}
                                        accessibilityState={{ disabled: busy || offline || !!n.lidaEm }}
                                        disabled={busy || offline || !!n.lidaEm}
                                        onPress={() => read(n)}
                                        style={styles.row}
                                    >
                                        <View
                                            style={[
                                                styles.icon,
                                                !n.lidaEm &&
                                                    styles.unreadIcon,
                                            ]}
                                        >
                                            <Ionicons
                                                name={
                                                    contextoPedido(n)
                                                        ? 'person-add-outline'
                                                        : n.contextoTipo ===
                                                            'VIAGEM'
                                                          ? 'bus-outline'
                                                          : 'notifications-outline'
                                                }
                                                size={23}
                                                color={theme.colors.primary}
                                            />
                                        </View>

                                        <View style={styles.copy}>
                                            <Text style={styles.meta}>
                                                {contextos[
                                                    n.contextoTipo
                                                ] || 'Aviso'}{' '}
                                                · {dataAviso(n.criadaEm)}
                                            </Text>

                                            <Text style={styles.title}>
                                                {tituloEvento(n)}
                                            </Text>

                                            <Text
                                                style={styles.message}
                                            >
                                                {n.mensagem}
                                            </Text>
                                        </View>

                                        {!n.lidaEm && (
                                            <View style={styles.dot} />
                                        )}
                                    </Pressable>
                                    {notificacaoTemDestino(n,motorista)&&<Pressable accessibilityRole="button" disabled={busy||offline||!historicoAtual} onPress={()=>abrirDestino(n)} style={ui.choice}><Text style={ui.label}>Abrir destino do aviso</Text></Pressable>}
                                </View>
                            ))}

                            <Pagination
                                page={page}
                                pages={avisos.data.totalPaginas}
                                onChange={v => {
                                    setPage(v);
                                }}
                                disabled={busy || offline}
                            />
                        </>
                    )}
                </>
            )}
        </Screen>
    );
}

const styles = themedStyles(() =>
    StyleSheet.create({
        tabs: {
            flexDirection: 'row',
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.border,
        },

        tab: {
            flex: 1,
            flexDirection: 'row',
            gap: 6,
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 50,
            borderBottomWidth: 3,
            borderBottomColor: 'transparent',
            paddingHorizontal: 4,
        },

        activeTab: {
            borderBottomColor: theme.colors.primary,
        },

        tabText: {
            fontSize: 16,
            fontWeight: '600',
            color: theme.colors.textLight,
        },

        activeText: {
            color: theme.colors.primary,
            fontWeight: '700',
        },

        badge: {
            backgroundColor: theme.colors.primary,
            borderRadius: 12,
            paddingHorizontal: 6,
            minWidth: 22,
            alignItems: 'center',
        },

        badgeText: {
            color: theme.colors.surface,
            fontSize: 12,
            fontWeight: '700',
        },

        toolbar: {
            backgroundColor: theme.colors.surface,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: 18,
            paddingHorizontal: 14,
            paddingTop: 14,
            paddingBottom: 2,
        },

        toolbarTop: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingBottom: 12,
        },

        toolbarCopy: {
            flex: 1,
            gap: 4,
        },

        toolbarTitle: {
            fontSize: 18,
            fontWeight: '700',
            color: theme.colors.text,
        },

        toolbarCaption: {
            fontSize: 13,
            color: theme.colors.textLight,
        },

        refresh: {
            width: 44,
            height: 44,
            borderRadius: 12,
            backgroundColor: theme.colors.subtle,
            alignItems: 'center',
            justifyContent: 'center',
        },

        toolbarActions: {
            flexDirection: 'row',
            alignItems: 'center',
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: theme.colors.border,
        },

        toolbarAction: {
            flex: 1,
            minHeight: 48,
            paddingHorizontal: 6,
            paddingVertical: 8,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 7,
        },

        toolbarActionText: {
            color: theme.colors.text,
            fontSize: 13,
            fontWeight: '600',
            flexShrink: 1,
        },

        toolbarClearText: {
            color: theme.colors.danger,
            fontSize: 13,
            fontWeight: '600',
            flexShrink: 1,
        },

        toolbarDivider: {
            width: 1,
            height: 24,
            backgroundColor: theme.colors.border,
        },

        notice: {
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: theme.colors.border,
        },

        row: {
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 12,
            paddingBottom: 16,
        },

        icon: {
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: theme.colors.surface,
            alignItems: 'center',
            justifyContent: 'center',
        },

        unreadIcon: {
            backgroundColor: theme.colors.subtle,
        },

        copy: {
            flex: 1,
            minWidth: 0,
            gap: 5,
        },

        meta: {
            color: theme.colors.textLight,
            fontSize: 12,
        },

        title: {
            color: theme.colors.text,
            fontSize: 16,
            fontWeight: '700',
        },

        message: {
            color: theme.colors.textLight,
            fontSize: 14,
            lineHeight: 20,
        },

        dot: {
            width: 9,
            height: 9,
            borderRadius: 5,
            backgroundColor: theme.colors.primary,
            marginTop: 8,
        },

        disabled: { opacity: 0.45 },

        error: {
            color: theme.colors.danger,
            fontSize: 14,
        },
    })
);