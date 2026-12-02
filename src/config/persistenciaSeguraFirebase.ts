import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

// Chaves do Firebase contêm ':'; SecureStore aceita apenas [A-Za-z0-9._-].
const chave = (raw: string) => 'bevans.firebase.' + Array.from(raw, c => c.codePointAt(0)!.toString(16)).join('.');
const opcoes = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const filas = new Map<string, Promise<unknown>>();
const tamanho = 400;
const maxPartes = 128;
type Manifesto = { slot: 0 | 1; partes: number };

function serial<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const proxima = (filas.get(id) ?? Promise.resolve()).catch(() => {}).then(fn);
    filas.set(id, proxima);
    void proxima.finally(() => { if (filas.get(id) === proxima) filas.delete(id); }).catch(() => {});
    return proxima;
}
async function lerManifesto(id: string): Promise<Manifesto | null> {
    const raw = await SecureStore.getItemAsync(id, opcoes);
    if (raw == null) return null;
    const m = JSON.parse(raw) as Manifesto;
    if ((m.slot !== 0 && m.slot !== 1) || !Number.isInteger(m.partes) || m.partes < 1 || m.partes > maxPartes)
        throw new Error('Persistência de autenticação inválida.');
    return m;
}
async function apagarSlot(id: string, slot: number) {
    const metadados = `${id}.${slot}.partes`;
    const partes = Number(await SecureStore.getItemAsync(metadados, opcoes) ?? '0');
    if (!Number.isInteger(partes) || partes < 0 || partes > maxPartes) throw new Error('Metadados de autenticação inválidos.');
    for (let i=0; i<partes; i++) await SecureStore.deleteItemAsync(`${id}.${slot}.${i}`, opcoes);
    await SecureStore.deleteItemAsync(metadados, opcoes);
}
async function salvar(id: string, valor: string) {
    const anterior = await lerManifesto(id);
    const slot = anterior?.slot === 0 ? 1 : 0;
    const caracteres = Array.from(valor);
    const partes = Math.max(1, Math.ceil(caracteres.length/tamanho));
    if (partes > maxPartes) throw new Error('Estado de autenticação excede o limite seguro.');
    await apagarSlot(id, slot);
    await SecureStore.setItemAsync(`${id}.${slot}.partes`, String(partes), opcoes);
    for (let i=0; i<partes; i++) await SecureStore.setItemAsync(`${id}.${slot}.${i}`, caracteres.slice(i*tamanho,(i+1)*tamanho).join(''), opcoes);
    // Publicação do manifesto é o ponto de troca; a versão anterior segue legível até aqui.
    await SecureStore.setItemAsync(id, JSON.stringify({slot,partes}),opcoes);
    if (anterior) await apagarSlot(id, anterior.slot);
}
export const persistenciaSeguraFirebase = {
    getItem(raw: string): Promise<string | null> {
        const id = chave(raw);
        return serial(id, async () => {
            const m = await lerManifesto(id);
            if (m) {
                let valor = '';
                for (let i=0;i<m.partes;i++) {
                    const parte = await SecureStore.getItemAsync(`${id}.${m.slot}.${i}`,opcoes);
                    if (parte == null) throw new Error('Sessão protegida incompleta. Entre novamente.');
                    valor += parte;
                }
                await AsyncStorage.removeItem(raw);
                return valor;
            }
            const legado = await AsyncStorage.getItem(raw);
            if (legado != null) { await salvar(id, legado); await AsyncStorage.removeItem(raw); }
            return legado;
        });
    },
    setItem(raw: string, valor: string): Promise<void> {
        return serial(chave(raw), async () => { await salvar(chave(raw),valor); await AsyncStorage.removeItem(raw); });
    },
    removeItem(raw: string): Promise<void> {
        const id = chave(raw);
        return serial(id, async () => {
            // Apagar também segmentos órfãos após falha anterior de gravação.
            await AsyncStorage.removeItem(raw);
            await SecureStore.deleteItemAsync(id,opcoes);
            await apagarSlot(id,0);
            await apagarSlot(id,1);
        });
    },
};
