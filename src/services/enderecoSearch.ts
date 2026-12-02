import { ApiError, apiFetch, readApiJson } from '../config/api';
import { auth } from '../config/firebase';
import { withDeadline } from './asyncOperation';

export type EnderecoEncontrado = {
  id: string;
  nome: string;
  latitude: number;
  longitude: number;
  rua: string;
  numero: string;
  bairro: string;
  cidade?: string;
  tipo?: 'endereco' | 'estabelecimento';
  precisao?: 'aproximada' | 'endereco' | 'manual';
};

export type ProximidadeBusca = { latitude: number; longitude: number };
type Base = { rua: string; numero: string; cidade: string };
type Consulta =
  | { mode: 'SUGGESTIONS'; query: string; proximity?: ProximidadeBusca }
  | { mode: 'NUMBER'; query: string; base: Base };
type Pedido = {
  controller: AbortController;
  promise: Promise<EnderecoEncontrado[]>;
  interessados: number;
};

const emCurso = new WeakMap<object, Map<string, Pedido>>();
const bloqueadoAte = new WeakMap<object, number>();
const timeout = { timeoutMs: 9000, timeoutMessage: 'A busca de endereços demorou. Você pode marcar o ponto no mapa.' };

function coordenadasValidas(p?: Partial<ProximidadeBusca> | null): p is ProximidadeBusca {
  return typeof p?.latitude === 'number' && typeof p.longitude === 'number' &&
    Number.isFinite(p.latitude) && Number.isFinite(p.longitude) &&
    Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180 && (p.latitude !== 0 || p.longitude !== 0);
}

const normalizar = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function interpretar(body: { results?: unknown } | null, consulta: Consulta): EnderecoEncontrado[] {
  if (!Array.isArray(body?.results)) throw new Error('O serviço de endereços retornou resultados inválidos.');
  const resultados = new Map<string, EnderecoEncontrado>();
  for (const item of body.results) {
    if (!coordenadasValidas(item as ProximidadeBusca) || typeof item.id !== 'string' || !item.id.trim() ||
        typeof item.nome !== 'string' || !item.nome.trim() ||
        !['endereco', 'estabelecimento'].includes(item.tipo) ||
        !['aproximada', 'endereco'].includes(item.precisao)) continue;
    const { id, nome, latitude, longitude, tipo } = item;
    const texto = (campo: string) => typeof item[campo] === 'string' ? item[campo].trim() : '';
    const rua = texto('rua'), numero = texto('numero'), bairro = texto('bairro'), cidade = texto('cidade');
    if (consulta.mode === 'NUMBER' && (tipo !== 'endereco' || item.precisao !== 'endereco' ||
        normalizar(rua) !== normalizar(consulta.base.rua) || normalizar(numero) !== normalizar(consulta.base.numero) ||
        normalizar(cidade) !== normalizar(consulta.base.cidade))) continue;
    if (!resultados.has(id)) resultados.set(id, { id, nome, latitude, longitude, rua, numero, bairro, cidade, tipo,
      precisao: consulta.mode === 'NUMBER' ? 'endereco' : 'aproximada' });
    if (resultados.size === 8) break;
  }
  if (body.results.length && !resultados.size && consulta.mode === 'SUGGESTIONS') {
    throw new Error('O serviço de endereços retornou resultados inválidos.');
  }
  return [...resultados.values()];
}

function erroLimite(ate: number) {
  const segundos = Math.max(1, Math.ceil((ate - Date.now()) / 1000));
  return new ApiError(`Limite de buscas atingido. Aguarde ${segundos} s ou marque o ponto no mapa.`, 'http', 429);
}

async function consultar(consulta: Consulta, signal?: AbortSignal): Promise<EnderecoEncontrado[]> {
  return withDeadline(async active => {
    await auth.authStateReady();
    if (active.aborted) throw new ApiError('Busca cancelada.', 'aborted');
    const sessao = auth.currentUser;
    if (!sessao) throw new ApiError('Entre na sua conta para pesquisar ou marque o ponto no mapa.', 'session');
    const espera = bloqueadoAte.get(sessao) ?? 0;
    if (Date.now() < espera) throw erroLimite(espera);
    const pedidos = emCurso.get(sessao) ?? new Map<string, Pedido>();
    emCurso.set(sessao, pedidos);
    const chave = JSON.stringify(consulta);
    let pedido = pedidos.get(chave);
    if (!pedido) {
      const controller = new AbortController();
      const promise = withDeadline(async requestSignal => {
        const resposta = await apiFetch('/geocoding/search', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: chave,
          signal: requestSignal, timeoutMs: timeout.timeoutMs, affectsData: false,
        });
        if (resposta.status === 429) {
          const header = resposta.headers.get('Retry-After')?.trim() ?? '';
          const duracao = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
          const ate = Date.now() + (Number.isFinite(duracao) ? Math.max(1000, duracao) : 30000);
          bloqueadoAte.set(sessao, Math.max(ate, bloqueadoAte.get(sessao) ?? 0));
          throw erroLimite(ate);
        }
        if (resposta.status === 403) throw new ApiError('Sua conta não tem acesso à busca. Você pode marcar o ponto no mapa.', 'http', 403);
        if (resposta.status === 404 || resposta.status >= 500) {
          throw new ApiError('Busca de endereços indisponível. Você pode marcar o ponto no mapa.', 'http', resposta.status);
        }
        const body = await readApiJson<{ results?: unknown }>(resposta);
        if (auth.currentUser !== sessao) throw new ApiError('Sua sessão mudou. Pesquise novamente.', 'session');
        return interpretar(body, consulta);
      }, { ...timeout, signal: controller.signal }).finally(() => {
        if (pedidos.get(chave)?.controller === controller) pedidos.delete(chave);
      });
      pedido = { controller, promise, interessados: 0 };
      pedidos.set(chave, pedido);
    }
    const atual = pedido;
    atual.interessados++;
    const sair = () => {
      if (--atual.interessados === 0 && pedidos.get(chave) === atual) {
        pedidos.delete(chave);
        atual.controller.abort();
      }
    };
    // Um consumidor pode sair sem cancelar a pesquisa de outra tela.
    active.addEventListener('abort', sair, { once: true });
    try { return await atual.promise; }
    finally {
      active.removeEventListener('abort', sair);
      if (!active.aborted) sair();
    }
  }, { ...timeout, signal });
}

export function pesquisarEnderecos(termo: string, signal?: AbortSignal, proximidade?: ProximidadeBusca) {
  const query = termo.trim().replace(/\s+/g, ' ');
  if (query.length < 3) return Promise.resolve([]);
  const proximity = coordenadasValidas(proximidade) ? {
    latitude: Math.round(proximidade.latitude * 100) / 100,
    longitude: Math.round(proximidade.longitude * 100) / 100,
  } : undefined;
  return consultar({ mode: 'SUGGESTIONS', query, ...(coordenadasValidas(proximity) ? { proximity } : {}) }, signal);
}

export async function localizarNumero(base: EnderecoEncontrado, numeroDigitado: string, signal?: AbortSignal) {
  const numero = numeroDigitado.trim();
  if (!/^[1-9][0-9]{0,8}(?:[ -]?[A-Za-z])?$/.test(numero)) throw new Error('Informe um número predial válido.');
  const rua = base.rua.trim(), cidade = base.cidade?.trim();
  if (!rua || !cidade) throw new Error('Selecione uma sugestão com rua e cidade.');
  const [resultado] = await consultar({ mode: 'NUMBER', query: `${rua}, ${numero}, ${cidade}`, base: { rua, numero, cidade } }, signal);
  if (!resultado) throw new Error('Número não localizado com precisão. Confira o endereço ou marque o ponto no mapa.');
  return resultado;
}
