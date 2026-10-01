import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StatusBar, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_URL } from '../config/config';
import { colors } from '../constants/colors';
import { useAuth } from './context/AuthContext';

export default function CadastroTurma() {
    const { user } = useAuth();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [nome, setNome] = useState('');
    const [turno, setTurno] = useState('');
    const [origemNome, setOrigemNome] = useState('');
    const [destinoNome, setDestinoNome] = useState('');
    const [turmaCriadaId, setTurmaCriadaId] = useState<number | null>(null);
    const [loading, setLoading] = useState(false);

    async function garantirTurmaCriada() {
        if (turmaCriadaId) return turmaCriadaId;

        if (!nome.trim() || !turno.trim()) {
            Alert.alert("Atenção", "Preencha primeiro o nome e o turno da turma.");
            return null;
        }

        if (!user?.id) {
            Alert.alert("Erro", "Usuário não identificado.");
            return null;
        }

        try {
            const response = await fetch(`${API_URL}/turmas`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Bypass-Tunnel-Reminder': 'true'
                },
                body: JSON.stringify({
                    nome: nome.trim(),
                    turno: turno.trim(),
                    motorista: { id: Number(user.id) }
                })
            });

            if (response.ok) {
                const novaTurma = await response.json();
                setTurmaCriadaId(novaTurma.id);
                return novaTurma.id;
            } else {
                Alert.alert("Erro", "Não foi possível iniciar a turma.");
                return null;
            }
        } catch (e) {
            Alert.alert("Erro", "Falha de conexão com o servidor.");
            return null;
        }
    }

    async function abrirMapaPara(tipo: 'ORIGEM' | 'DESTINO') {
        const id = await garantirTurmaCriada();
        if (!id) return;

        router.push({ 
            pathname: '/selecionar-rota-mapa', 
            params: { turmaId: id, tipo } 
        } as any);
    }

    async function finalizarCadastro() {
        if (!nome.trim() || !turno.trim()) {
            Alert.alert("Atenção", "Preencha o nome e o turno.");
            return;
        }

        setLoading(true);
        try {
            if (turmaCriadaId) {
                // Se já criou e só ajustou os pontos, apenas dá ok e volta
                Alert.alert("Sucesso", "Turma cadastrada e percurso configurado!", [
                    { text: "OK", onPress: () => router.back() }
                ]);
            } else {
                // Se o cara digitou nome e turno mas não clicou nos mapas, cria direto sem pontos de mapa
                await garantirTurmaCriada();
                Alert.alert("Sucesso", "Turma cadastrada com sucesso!", [
                    { text: "OK", onPress: () => router.back() }
                ]);
            }
        } catch (error) {
            Alert.alert("Erro", "Falha ao finalizar cadastro.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
            <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
            
            <View style={{ paddingTop: insets.top + 15, paddingHorizontal: 20, paddingBottom: 15, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.backgroundAlt, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 15, padding: 4 }}>
                    <Ionicons name="arrow-back" size={24} color={colors.textMain} />
                </TouchableOpacity>
                <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.textMain }}>Cadastrar Nova Turma</Text>
            </View>

            <ScrollView contentContainerStyle={{ padding: 20 }} showsVerticalScrollIndicator={false}>
                <View style={{ marginBottom: 20 }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textMain, marginBottom: 8 }}>Nome da Turma / Rota</Text>
                    <TextInput
                        style={{ backgroundColor: colors.backgroundAlt, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, color: colors.textMain, fontSize: 15 }}
                        placeholder="Ex: Escola Dom Bosco - Manhã"
                        placeholderTextColor={colors.textMuted}
                        value={nome}
                        onChangeText={setNome}
                    />
                </View>

                <View style={{ marginBottom: 20 }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textMain, marginBottom: 8 }}>Turno</Text>
                    <TextInput
                        style={{ backgroundColor: colors.backgroundAlt, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, color: colors.textMain, fontSize: 15 }}
                        placeholder="Ex: Manhã, Tarde ou Noite"
                        placeholderTextColor={colors.textMuted}
                        value={turno}
                        onChangeText={setTurno}
                    />
                </View>

                {/* Botão de Mapa separado para Origem */}
                <View style={{ marginBottom: 20 }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textMain, marginBottom: 8 }}>Endereço de Saída (Origem)</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <TextInput
                            style={{ flex: 1, backgroundColor: colors.backgroundAlt, borderWidth: 1, borderColor: colors.border, borderTopLeftRadius: 12, borderBottomLeftRadius: 12, paddingHorizontal: 16, paddingVertical: 14, color: colors.textMain, fontSize: 14 }}
                            placeholder="Defina a saída no mapa"
                            placeholderTextColor={colors.textMuted}
                            value={origemNome}
                            editable={false}
                        />
                        <TouchableOpacity 
                            style={{ backgroundColor: colors.primary, paddingHorizontal: 16, paddingVertical: 14, borderTopRightRadius: 12, borderBottomRightRadius: 12, justifyContent: 'center', alignItems: 'center' }}
                            onPress={() => abrirMapaPara('ORIGEM')}
                        >
                            <Ionicons name="map" size={20} color="#FFF" />
                        </TouchableOpacity>
                    </View>
                </View>

                {/* Botão de Mapa separado para Destino */}
                <View style={{ marginBottom: 30 }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textMain, marginBottom: 8 }}>Ponto Final (Destino)</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <TextInput
                            style={{ flex: 1, backgroundColor: colors.backgroundAlt, borderWidth: 1, borderColor: colors.border, borderTopLeftRadius: 12, borderBottomLeftRadius: 12, paddingHorizontal: 16, paddingVertical: 14, color: colors.textMain, fontSize: 14 }}
                            placeholder="Defina o destino no mapa"
                            placeholderTextColor={colors.textMuted}
                            value={destinoNome}
                            editable={false}
                        />
                        <TouchableOpacity 
                            style={{ backgroundColor: colors.primary, paddingHorizontal: 16, paddingVertical: 14, borderTopRightRadius: 12, borderBottomRightRadius: 12, justifyContent: 'center', alignItems: 'center' }}
                            onPress={() => abrirMapaPara('DESTINO')}
                        >
                            <Ionicons name="map" size={20} color="#FFF" />
                        </TouchableOpacity>
                    </View>
                </View>

                <TouchableOpacity 
                    style={{ backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' }}
                    onPress={finalizarCadastro}
                    disabled={loading}
                >
                    {loading ? (
                        <ActivityIndicator color="#FFF" />
                    ) : (
                        <>
                            <Ionicons name="checkmark-circle-outline" size={20} color="#FFF" style={{ marginRight: 8 }} />
                            <Text style={{ color: '#FFF', fontWeight: 'bold', fontSize: 16 }}>Salvar e Finalizar</Text>
                        </>
                    )}
                </TouchableOpacity>
            </ScrollView>
        </View>
    );
}