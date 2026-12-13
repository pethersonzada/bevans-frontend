import { useThemeRevision } from '../hooks/useThemeRevision';
import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useNetInfo } from '@react-native-community/netinfo';
import { useAuth } from '../contexts/AuthContext';
import { useAppAlert } from '../contexts/AppAlertContext';
import { AsyncState } from '../components/AsyncState';
import { buscarTurmaMotorista, consultarVagasTurma } from '../services/turmas';
import { FormularioEdicaoTurma } from '../components/turmas/EditarTurma';
import { PaginaViagem } from '../components/excursoes/ViagemUI';
import { auth } from '../config/firebase';
import { errorMessage } from '../config/api';
import type { Turma, VagasTurma } from '../types/turma';

export default function EditarTurma() {
    useThemeRevision();
    const { id } = useLocalSearchParams<{ id: string }>();
    const { user, isLoading } = useAuth();
    if (isLoading) return <AsyncState loading title="Conferindo sua sessão…"/>;
    if (!user.id || user.tipo !== 'MOTORISTA') return <AsyncState title="Acesso restrito" message="Entre com uma conta de motorista para editar esta turma."/>;
    return <CarregarTurma key={`${user.id}:${auth.currentUser?.uid}:${id}`} id={id} userId={user.id}/>;
}

function CarregarTurma({ id, userId }: { id: string; userId: string }) {
    const router = useRouter(), alert = useAppAlert(), network = useNetInfo();
    const [data, setData] = useState<{ turma: Turma; vagas: VagasTurma } | null>(null);
    const [error, setError] = useState('');
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        let active = true;
        setError('');
        Promise.all([buscarTurmaMotorista(userId, id), consultarVagasTurma(id)])
            .then(([turma, vagas]) => { if (active) setData({ turma, vagas }); })
            .catch(e => { if (active) setError(errorMessage(e)); });
        return () => { active = false; };
    }, [id, userId, revision]);
    if (!data) return <PaginaViagem title="Editar turma e percurso" onBack={() => router.back()}>
        <AsyncState loading={!error} title={error ? 'Não foi possível abrir a turma' : 'Carregando a turma…'} message={error || undefined}
            onRetry={error ? () => setRevision(v => v + 1) : undefined}/>
    </PaginaViagem>;
    return <FormularioEdicaoTurma userId={userId} turma={data.turma} ocupados={data.vagas.ocupados} alert={alert} onExit={() => router.back()}
        offline={network.isConnected === false || network.isInternetReachable === false}/>;
}
