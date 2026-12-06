import type { ExecucaoRoteiro, PontoNavegacao } from './roteiroNavegacao';
import type { LatLng, Coordenada } from './geometriaNavegacao';
import type { Manobra } from './direcoesNavegacao';

export const COOLDOWN_DIRECTIONS_MS = 12_000; // reposição do token bucket do servidor (1 a cada 12 s)
const INTERVALO_URGENTE_MS = 5_000;

export type GeometriaSessao = {
    coordenadas: Coordenada[];
    manobras: Manobra[];
    paradas: { chave: string; nome: string; ponto: LatLng; indiceRota: number }[];
    duracoes: (number | null)[];
};
type Cache = { assinatura: string; revisao: number; geometria: GeometriaSessao };
export type SessaoDirecoes = {
    consultas: number; orcamentoEsgotado: boolean; emCurso: boolean; ultimoInicio: number; ultimoSucesso: number;
    ultimaUrgencia: number; esperaProvedor: number; cache: Cache | null;
};

// Apenas memória do processo JS; não persiste dados de rota nem respostas externas.
const sessoes = new Map<string, SessaoDirecoes>();
let usuario: string | null = null;
let sessaoComGeometria: SessaoDirecoes | null = null;
function chave(e: ExecucaoRoteiro) {
    return JSON.stringify([e.usuarioId,e.turmaId,e.viagemId,e.sentido,e.rotaPublicaId ?? null]);
}
export function obterSessaoDirecoes(e: ExecucaoRoteiro): SessaoDirecoes {
    if (usuario !== e.usuarioId) {
        sessoes.clear();
        sessaoComGeometria = null;
        usuario = e.usuarioId;
    }
    const id = chave(e);
    let s = sessoes.get(id);
    if (!s) {
        s = { consultas: 0, orcamentoEsgotado: false, emCurso: false, ultimoInicio: -Infinity, ultimoSucesso: -Infinity,
            ultimaUrgencia: -Infinity, esperaProvedor: 0, cache: null };
        sessoes.set(id,s);
    }
    return s;
}
export function limparGeometria(s: SessaoDirecoes) {
    s.cache = null;
    if (sessaoComGeometria === s) sessaoComGeometria = null;
}
export function guardarGeometria(s: SessaoDirecoes, assinatura: string, revisao: number, geometria: GeometriaSessao) {
    // Uma única geometria em memória, mesmo se alternar entre viagens.
    if (sessaoComGeometria && sessaoComGeometria !== s) limparGeometria(sessaoComGeometria);
    s.cache = { assinatura, revisao, geometria };
    sessaoComGeometria = s;
}
export function recuperarGeometria(s: SessaoDirecoes, assinatura: string, revisao: number, pendentes: PontoNavegacao[]) {
    const c = s.cache;
    if (!c || c.assinatura !== assinatura || c.revisao !== revisao ||
        c.geometria.paradas.length !== pendentes.length ||
        !c.geometria.paradas.every((p,i) => p.chave === pendentes[i].chave &&
            p.ponto.latitude === pendentes[i].latitude && p.ponto.longitude === pendentes[i].longitude)) return null;
    return c.geometria;
}
export function encerrarSessaoDirecoes(e: ExecucaoRoteiro) {
    const s = sessoes.get(chave(e));
    if (s) limparGeometria(s);
    sessoes.delete(chave(e));
}

export function podeConsultar(s: SessaoDirecoes, agora: number, urgente = false, mudancaOficial = false) {
    if (s.orcamentoEsgotado || s.emCurso || agora < s.esperaProvedor) return false;
    const ultimo = Math.max(s.ultimoInicio,s.ultimoSucesso);
    if (agora - ultimo >= COOLDOWN_DIRECTIONS_MS) return true;
    if (mudancaOficial) return true;
    // Exceção única por janela, com intervalo absoluto entre envios.
    return urgente && agora - ultimo >= INTERVALO_URGENTE_MS &&
        agora - s.ultimaUrgencia >= COOLDOWN_DIRECTIONS_MS;
}
export function iniciarConsulta(s: SessaoDirecoes, agora: number, urgente = false, mudancaOficial = false) {
    if (!podeConsultar(s,agora,urgente,mudancaOficial)) return false;
    if (urgente) s.ultimaUrgencia = agora;
    s.ultimoInicio = agora;
    s.emCurso = true;
    return true;
}
export function reservarEnvio(s: SessaoDirecoes) {
    if (!s.emCurso || s.orcamentoEsgotado) return false;
    return true;
}
// Apenas o servidor confirma reservas cobradas; rejeições e falhas locais
// não podem fabricar consumo ou encerrar a sessão.
export function confirmarContador(s: SessaoDirecoes,n:number) {
    if(Number.isSafeInteger(n)&&n>=0)s.consultas=Math.max(s.consultas,n);
}
export function finalizarConsulta(s: SessaoDirecoes, sucessoEm?: number) {
    if (sucessoEm !== undefined) s.ultimoSucesso = sucessoEm;
    s.emCurso = false;
}
