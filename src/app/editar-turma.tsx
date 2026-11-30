import { useThemeRevision } from '../hooks/useThemeRevision';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useNetInfo } from '@react-native-community/netinfo';
import { useAuth } from '../contexts/AuthContext';
import { useAppAlert } from '../contexts/AppAlertContext';
import { AsyncState } from '../components/AsyncState';
import { useRemoteResource } from '../hooks/useRemoteResource';
import { buscarTurmaMotorista, consultarVagasTurma } from '../services/turmas';
import { FormularioEdicaoTurma } from '../components/turmas/EditarTurma';
import { PaginaViagem } from '../components/excursoes/ViagemUI';
import { auth } from '../config/firebase';

export default function EditarTurma() {
    useThemeRevision();
    const { id } = useLocalSearchParams<{ id: string }>();
    const { user, isLoading } = useAuth();
    const router = useRouter(), alert = useAppAlert(), network = useNetInfo();
    const permitido = !isLoading && !!user.id && user.tipo === 'MOTORISTA';
    const { data, error, reload } = useRemoteResource(permitido ? `editar-turma:${id}` : false, async () => {
        const [turma, vagas] = await Promise.all([buscarTurmaMotorista(user.id!, id), consultarVagasTurma(id)]);
        return { turma, vagas };
    }, 0);
    if (isLoading) return <AsyncState loading title="Conferindo sua sessão…"/>;
    if (!permitido) return <AsyncState title="Acesso restrito" message="Entre com uma conta de motorista para editar esta turma."/>;
    if (!data) return <PaginaViagem title="Editar turma e percurso" onBack={() => router.back()}>
        <AsyncState loading={!error} title={error ? 'Não foi possível abrir a turma' : 'Carregando a turma…'} message={error || undefined} onRetry={error ? reload : undefined}/>
    </PaginaViagem>;
    return <FormularioEdicaoTurma key={`${user.id}:${auth.currentUser?.uid}:${data.turma.id}`} userId={user.id!}
        turma={data.turma} ocupados={data.vagas.ocupados} alert={alert} onExit={() => router.back()}
        offline={network.isConnected === false || network.isInternetReachable === false}/>;
}
