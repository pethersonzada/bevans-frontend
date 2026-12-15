import { useThemeRevision } from '../../hooks/useThemeRevision';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { useAppAlert } from '../../contexts/AppAlertContext';
import { auth } from '../../config/firebase';
import { errorMessage } from '../../config/api';
import { AsyncState } from '../AsyncState';
import { Field, Choice, Notice } from '../ui/Primitives';
import { ActionButton, AtalhoViagem, BlocoViagem, CabecalhoViagem, PaginaViagem, ProgressoViagem, trip } from '../excursoes/ViagemUI';
import EnderecoMapaPicker from '../EnderecoMapaPicker';
import { resolverEnderecoExcursao } from '../../services/enderecoReversoExcursao';
import { etapasTurma, pontoTurmaValido, validarTrajetoTurma, type CadastroTurma, type PontoTurma } from '../../services/cadastroTurma';
import { dadosEdicaoTurma, salvarEdicaoTurma, validarEdicaoTurma } from '../../services/edicaoTurma';
import { excluirTurma } from '../../services/turmas';
import type { Turma } from '../../types/turma';

export function FormularioEdicaoTurma({ userId, turma, ocupados, onExit, alert, offline }: {
    userId: string; turma: Turma; ocupados: number; onExit: () => void; alert: ReturnType<typeof useAppAlert>; offline: boolean;
}) {
    useThemeRevision();
    const [base] = useState(turma);
    const [d, setD] = useState(() => dadosEdicaoTurma(base));
    const [erro, setErro] = useState('');
    const [busy, setBusy] = useState(false);
    const [mapa, setMapa] = useState<'origem' | 'destino' | null>(null);
    const [candidato, setCandidato] = useState<PontoTurma | null>(null);
    const mounted = useRef(true), lock = useRef(false), draft = useRef(d);
    const owner = useRef(auth.currentUser);
    const onExitRef = useRef(onExit); onExitRef.current = onExit;
    const offlineRef = useRef(offline); offlineRef.current = offline;
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const assertCurrent = useCallback(() => {
        if (!mounted.current || !owner.current || auth.currentUser !== owner.current)
            throw new Error('A sessão mudou. Entre novamente para editar a turma.');
    }, []);
    const update = (patch: Partial<CadastroTurma>) => {
        if (lock.current) return;
        setErro(''); const next = { ...draft.current, ...patch }; draft.current = next; setD(next);
    };
    const sair = useCallback(() => {
        if (lock.current) return;
        const atual = { ...draft.current, etapa: 0 };
        if (JSON.stringify(atual) === JSON.stringify(dadosEdicaoTurma(base))) { onExitRef.current(); return; }
        alert.alert('Descartar alterações?', 'Os dados e pontos escolhidos ainda não foram salvos.', [
            { text: 'Continuar editando', style: 'cancel' },
            { text: 'Descartar e sair', style: 'destructive', onPress: () => { if (!lock.current && mounted.current) onExitRef.current(); } },
        ]);
    }, [base, alert]);
    const fecharMapa = () => { setMapa(null); setCandidato(null); };
    const back = useCallback(() => {
        if (lock.current) return;
        if (mapa) { setMapa(null); setCandidato(null); return; }
        if (draft.current.etapa > 0) {
            const next = { ...draft.current, etapa: draft.current.etapa - 1 }; draft.current = next; setD(next); setErro('');
        } else sair();
    }, [mapa, sair]);
    useFocusEffect(useCallback(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; }); return () => sub.remove(); }, [back]));
    async function salvar() {
        if (lock.current || offlineRef.current) return;
        lock.current = true; setBusy(true); setErro('');
        try {
            assertCurrent();
            await salvarEdicaoTurma(userId, String(base.id), base, draft.current, assertCurrent);
            assertCurrent();
            onExitRef.current();
        } catch (e) { if (mounted.current) setErro(errorMessage(e)); }
        finally { lock.current = false; if (mounted.current) setBusy(false); }
    }
    function confirmarExclusao() {
        if (lock.current || offlineRef.current) return;
        alert.alert('Excluir turma?', 'Esta turma será removida. Confirme somente se não precisar mais dela.', [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Excluir turma', style: 'destructive', onPress: async () => {
                if (lock.current || offlineRef.current) return;
                lock.current = true; setBusy(true); setErro('');
                try { assertCurrent(); await excluirTurma(base.id); assertCurrent(); onExitRef.current(); }
                catch (e) { if (mounted.current) setErro(errorMessage(e)); }
                finally { lock.current = false; if (mounted.current) setBusy(false); }
            } },
        ]);
    }
    function continuar() {
        try {
            validarEdicaoTurma(draft.current, ocupados);
            if (d.etapa === 1) validarTrajetoTurma(draft.current);
            update({ etapa: d.etapa + 1 });
        } catch (e) { setErro(errorMessage(e)); }
    }
    if (mapa) return <PaginaViagem title={mapa === 'origem' ? 'Escolher origem' : 'Escolher destino'} onBack={fecharMapa} footer={<>
        {!pontoTurmaValido(candidato) && <Text style={trip.caption}>Busque um lugar e confirme o ponto no mapa.</Text>}
        <ActionButton title="Usar este ponto" variant="primary" disabled={!pontoTurmaValido(candidato)} onPress={() => {
            if (pontoTurmaValido(candidato)) { update({ [mapa]: { nome: candidato.nome, latitude: candidato.latitude, longitude: candidato.longitude } }); fecharMapa(); }
        }}/>
    </>}>
        <Text style={trip.muted}>Confira o pin e o nome do local. A alteração só será salva na revisão final.</Text>
        <View style={{ height: 540 }}><EnderecoMapaPicker key={mapa} tipo={mapa} localizacaoInicial={d[mapa]} resolverEndereco={resolverEnderecoExcursao} onChange={setCandidato}/></View>
    </PaginaViagem>;
    return <PaginaViagem key={d.etapa} title="Editar turma e percurso" onBack={back} footer={<>
        {d.etapa === 2 ? <ActionButton title="Salvar alterações" variant="primary" icon="checkmark" busy={busy} disabled={offline} onPress={() => void salvar()}/> :
            <ActionButton title="Continuar" variant="primary" icon="arrow-forward" disabled={busy} onPress={continuar}/>}
        <ActionButton title={d.etapa ? 'Etapa anterior' : 'Cancelar edição'} disabled={busy} onPress={back}/>
    </>}>
        <ProgressoViagem steps={etapasTurma} current={d.etapa}/>
        {!!erro && <AsyncState message={erro}/>}
        {offline && <Notice>Sem conexão. Você pode preparar as alterações e salvar quando estiver online.</Notice>}
        {d.etapa === 0 && <>
            <CabecalhoViagem title="Dados da turma" subtitle="Atualize o nome, turno e os assentos disponíveis."/>
            <BlocoViagem title="Identificação">
                <Field label="Nome da turma" value={d.nome} onChangeText={nome => update({ nome })} placeholder="Ex.: Faculdade · Manhã"/>
                <Text style={trip.label}>Turno</Text>
                {['Manhã', 'Tarde', 'Noite', 'Personalizado'].map(turno => <Choice key={turno} label={turno}
                    selected={turno === 'Personalizado' ? !['Manhã', 'Tarde', 'Noite', ''].includes(d.turno) : d.turno === turno}
                    onPress={() => update({ turno: turno === 'Personalizado' ? 'Outro' : turno })}/>)}
                {!['Manhã', 'Tarde', 'Noite', ''].includes(d.turno) && <Field label="Informe o turno" value={d.turno} onChangeText={turno => update({ turno })}/>}
                <Field label="Quantidade de assentos" hint={`${ocupados} passageiros aprovados. A capacidade não pode ficar abaixo desse total.`} keyboardType="number-pad" value={d.capacidade} onChangeText={capacidade => update({ capacidade })}/>
                <Text style={trip.caption}>{/^[1-9]\d*$/.test(d.capacidade) ? `${Math.max(0, Number(d.capacidade) - ocupados)} vagas após salvar` : 'Informe a capacidade para calcular as vagas.'}</Text>
            </BlocoViagem>
        </>}
        {d.etapa === 1 && <>
            <CabecalhoViagem title="De onde até onde?" subtitle="Revise os pontos de saída e destino da turma."/>
            {(['origem', 'destino'] as const).map(tipo => <AtalhoViagem key={tipo} icon={tipo === 'origem' ? 'navigate-outline' : 'flag-outline'}
                title={d[tipo]?.nome || `Escolher ${tipo}`} detail={`${tipo === 'origem' ? 'Saída' : 'Destino'} · escolher no mapa`}
                onPress={() => { setCandidato(null); setMapa(tipo); }}/>)}
            <Notice>Alterações de percurso ou turno podem ser recusadas enquanto houver uma viagem ativa.</Notice>
        </>}
        {d.etapa === 2 && <>
            <CabecalhoViagem title="Confira antes de salvar" subtitle="Revise os dados e o percurso. As alterações serão enviadas juntas."/>
            <BlocoViagem title="Dados da turma"><Text style={trip.label}>{d.nome}</Text><Text style={trip.body}>{d.turno} · {d.capacidade} assentos</Text>
                <ActionButton title="Editar dados" disabled={busy} onPress={() => update({ etapa: 0 })}/></BlocoViagem>
            <BlocoViagem title="Trajeto"><Text style={trip.label}>Saída</Text><Text style={trip.body}>{d.origem?.nome}</Text>
                <Text style={trip.label}>Destino</Text><Text style={trip.body}>{d.destino?.nome}</Text>
                <ActionButton title="Editar trajeto" disabled={busy} onPress={() => update({ etapa: 1 })}/></BlocoViagem>
            <BlocoViagem title="Gerenciar turma"><ActionButton title="Excluir turma" variant="danger" icon="trash-outline" disabled={busy || offline} onPress={confirmarExclusao}/></BlocoViagem>
        </>}
    </PaginaViagem>;
}
