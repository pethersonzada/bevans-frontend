import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { useRemoteResource } from '../hooks/useRemoteResource';
import { buscarTurmaMotorista } from '../services/turmas';
import { LembretesHome } from '../components/LembretesHome';
import { AsyncState } from '../components/AsyncState';
import { RemoteLoading, Screen } from '../components/ui/Primitives';

export default function LembretesTurma() {
    useThemeRevision();
    const { turmaId } = useLocalSearchParams<{ turmaId: string }>();
    const router = useRouter();
    const { user } = useAuth();
    const allowed = user.tipo === 'MOTORISTA' && !!user.id && /^\d+$/.test(String(turmaId ?? ''));
    const { data, error, reload } = useRemoteResource(allowed ? `lembretes-turma:${turmaId}` : false,
        signal => buscarTurmaMotorista(user.id!, turmaId, signal), 30000);
    return <Screen title="Lembretes da turma" onBack={() => router.back()}>
        {!allowed ? <AsyncState message="Somente o motorista pode configurar os lembretes da turma." />
            : error ? <AsyncState message={error} onRetry={reload} />
            : !data ? <RemoteLoading />
            : <LembretesHome owner={user.id!} turma={data.id} turno={data.turno}
                perfil="motorista" concluidos={[]} ready permissionRevision={0} />}
    </Screen>;
}
