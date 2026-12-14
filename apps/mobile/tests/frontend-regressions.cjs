const {isSharedImport,loadShared}=require('./helpers/shared.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, mocks, globals = {}) {
    const exports = {};
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    vm.runInNewContext(code, { exports, process: { env: {} }, Headers, Response, AbortController, setTimeout, clearTimeout, Error, require: name => {if(name==='expo/fetch')return mocks[name]??{fetch:globals.fetch??globalThis.fetch};if(isSharedImport(name))return loadShared(name,globals);if(name.endsWith('/useThemeRevision'))return {useThemeRevision:()=> 'light'};if(name.endsWith('/themedStyles'))return {themedStyles:factory=>factory()};if(name.endsWith('/PreferenciaAparencia'))return {PreferenciaAparencia:'Appearance'};if(name.endsWith('/ThemeContext'))return {ThemeProvider:'ThemeProvider'};
        if (!(name in mocks)) throw new Error(`Unexpected import: ${name}`);
        return mocks[name];
    }, ...globals });
    return exports;
}

function componentHarness(file, name, extraMocks = {}) {
    const slots = [];
    const dependencies = [];
    const cleanups = new Map();
    let cursor = 0, effects = [];
    const react = {
        createContext: () => ({ Provider: 'Provider' }),
        useMemo: factory => factory(),
        useCallback: callback => callback,
        useState(initial) {
            const i = cursor++;
            if (!(i in slots)) slots[i] = initial;
            return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
        },
        useRef(initial) { const i = cursor++; return slots[i] ||= { current: initial }; },
        useEffect(effect, next) {
            const i = cursor++;
            if (!dependencies[i] || next.some((value, j) => value !== dependencies[i][j])) effects.push(() => {
                cleanups.get(i)?.();
                const cleanup = effect();
                if (typeof cleanup === 'function') cleanups.set(i, cleanup);
            });
            dependencies[i] = next;
        },
    };
    const element = (type, props) => ({ type, props });
    const theme = load('src/styles/theme.ts', {}).theme;
    const module = load(file, {
        react, 'react/jsx-runtime': { jsx: element, jsxs: element },
        'react-native': { StyleSheet: { create: value => value }, Text: 'Text', View: 'View', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner' },
        '@expo/vector-icons': { Ionicons: 'Icon' },
        '../styles/theme': { theme }, '../../styles/theme': { theme },
        '../config/api': { errorMessage: error => error instanceof Error ? error.message : 'Falha na operação.' },
        '../AsyncState': { AsyncState: 'AsyncState' },
        '../../contexts/AppAlertContext': { useAppAlert: () => ({ alert() {} }) },
        ...extraMocks,
    });
    const render = props => {
        cursor = 0; effects = [];
        const tree = module[name](props);
        effects.forEach(effect => effect());
        return tree;
    };
    render.unmount = () => { cleanups.forEach(cleanup => cleanup()); cleanups.clear(); };
    return render;
}

function elements(tree) {
    if (!tree || typeof tree !== 'object') return [];
    return [tree, ...[tree.props?.children].flat(Infinity).flatMap(elements)];
}

function logoutHarness() {
    const theme = load('src/styles/theme.ts', {}).theme;
    let back, appState;
    const render = componentHarness('src/components/LogoutConfirmation.tsx', 'LogoutConfirmation', {
        './FormFeedback': { FormFeedback: 'FormFeedback' },
        'react-native': { ScrollView: 'Scroll',
            StyleSheet: { create: value => value }, Text: 'Text', View: 'View', Pressable: 'Button', ActivityIndicator: 'Spinner',
            Alert: { alert: () => assert.fail('Logout must not call Android native Alert') },
            BackHandler: { addEventListener: (_, callback) => { back = callback; return { remove() {} }; } },
            AppState: { addEventListener: (_, callback) => { appState = callback; return { remove() {} }; } },
        },
        '../styles/theme': { theme },
    });
    return { render, back: () => back(), background: () => appState('background') };
}

test('logout confirmation uses in-screen controls and blocks duplicate confirmation', async () => {
    const h = logoutHarness();
    let confirmed = 0, cancelled = 0, finish;
    const props = { onCancel: () => { cancelled++; }, onConfirm: () => { confirmed++; return new Promise(resolve => { finish = resolve; }); } };
    let tree = h.render(props);
    elements(tree).find(node => node.type === 'Button' && elements(node).some(child => child.props.children === 'Cancelar')).props.onPress();
    assert.equal(cancelled, 1); assert.equal(confirmed, 0);
    const press = elements(tree).find(node => node.props.accessibilityLabel === 'Sair').props.onPress;
    const first = press(); await press();
    assert.equal(confirmed, 1);
    assert.equal(h.back(), true); h.background(); assert.equal(cancelled, 1);
    tree = h.render(props);
    assert.equal(elements(tree).find(node => node.props.accessibilityLabel === 'Encerrando sessão' && node.type === 'Button').props.disabled, true);
    finish(); await first;
    assert.equal(cancelled, 2);
    h.render.unmount();
});

test('logout failures are displayed inline and late completion does not touch a detached screen', async () => {
    const h = logoutHarness();
    const props = { onCancel: () => assert.fail('must not close on failure'), onConfirm: async () => { throw new Error('Não foi possível sair'); } };
    await elements(h.render(props)).find(node => node.props.accessibilityLabel === 'Sair').props.onPress();
    const failed = h.render(props);
    assert.equal(elements(failed).some(node => node.type === 'FormFeedback' && node.props.message === 'Não foi possível sair'), true);
    let finish;
    const retry = { ...props, onConfirm: () => new Promise(resolve => { finish = resolve; }) };
    const pending = elements(h.render(retry)).find(node => node.props.accessibilityLabel === 'Sair').props.onPress();
    h.render.unmount(); finish(); await pending;
});

test('async states distinguish loading, empty and error, with accessible actions', () => {
    const render = componentHarness('src/components/AsyncState.tsx', 'AsyncState');
    const loading = render({ loading: true, title: 'Carregando turmas...' });
    assert.equal(loading.props.accessibilityState.busy, true);
    assert.equal(elements(loading).some(node => node.type === 'Spinner'), true);
    assert.equal(elements(loading).some(node => node.type === 'Button'), false);
    const empty = render({ status: 'empty', title: 'Nenhuma turma', actionLabel: 'Criar turma', onAction: () => {} });
    assert.equal(elements(empty).some(node => node.props.children === 'Criar turma'), true);
    assert.equal(elements(empty).find(node => node.type === 'Button').props.accessibilityRole, 'button');
    const error = render({ status: 'error', message: 'Sem conexão', onRetry: async () => {} });
    assert.equal(elements(error).some(node => node.props.children === 'Tentar novamente'), true);
    assert.equal(elements(error).some(node => node.props.children === 'Sem conexão'), true);
});

test('retry blocks duplicate taps, exposes busy state and releases the action after completion', async () => {
    let calls = 0, finish;
    const render = componentHarness('src/components/AsyncState.tsx', 'AsyncState');
    const props = { message: 'Sem conexão', onRetry: () => { calls++; return new Promise(resolve => { finish = resolve; }); } };
    const press = elements(render(props)).find(node => node.type === 'Button').props.onPress;
    const first = press(); await press();
    assert.equal(calls, 1);
    const pending = render(props);
    assert.equal(pending.props.accessibilityState.busy, true);
    assert.equal(elements(pending).find(node => node.type === 'Button').props.disabled, true);
    finish(); await first;
    assert.equal(render(props).props.accessibilityState.busy, false);
});

test('a rejected retry displays the failure and enables another attempt', async () => {
    const render = componentHarness('src/components/AsyncState.tsx', 'AsyncState');
    const props = { onRetry: async () => { throw new Error('Servidor indisponível'); } };
    await elements(render(props)).find(node => node.type === 'Button').props.onPress();
    const failed = render(props);
    assert.equal(failed.props.accessibilityState.busy, false);
    assert.equal(elements(failed).find(node => node.type === 'Button').props.disabled, false);
    assert.equal(elements(failed).some(node => node.props.children === 'Servidor indisponível'), true);
});

test('passenger list does not describe failed or pending requests as an empty list', () => {
    const render = componentHarness('src/components/motorista/ListaPassageirosAprovados.tsx', 'ListaPassageirosAprovados');
    const props = { passageiros: [], turmaSelecionada: { id: 1 }, onRemoverAluno: () => {} };
    const failed = elements(render({ ...props, error: 'Sem permissão', onRetry: async () => {} }));
    assert.equal(failed.some(node => node.type === 'AsyncState' && node.props.status === 'empty'), false);
    assert.equal(failed.some(node => node.type === 'AsyncState' && node.props.message === 'Sem permissão'), true);
    const pending = elements(render({ ...props, loading: true }));
    assert.equal(pending.some(node => node.type === 'AsyncState' && node.props.loading), true);
    assert.equal(pending.some(node => node.type === 'AsyncState' && node.props.status === 'empty'), false);
    const empty = elements(render(props));
    assert.equal(empty.some(node => node.type === 'AsyncState' && node.props.status === 'empty'), true);
});

test('passenger list preserves existing data while showing a refresh failure', () => {
    const render = componentHarness('src/components/motorista/ListaPassageirosAprovados.tsx', 'ListaPassageirosAprovados');
    const tree = elements(render({ passageiros: [{ id: 10, nome: 'Ana Silva' }], error: 'Sem conexão', onRemoverAluno: () => {} }));
    assert.equal(tree.some(node => node.type === 'AsyncState' && node.props.message === 'Sem conexão'), true);
    assert.equal(tree.some(node => node.props.children === 'Ana Silva'), true);
});

test('apiFetch limita leitura do corpo mesmo após receber cabeçalhos', async () => {
    const api = apiHarness(async () => ({status:200, ok:true, text:()=>new Promise(()=>{})}));
    await assert.rejects(api.apiRequest('/private',{timeoutMs:10}), error=>error.kind==='timeout');
});

test('apiFetch preserves all HeadersInit forms and uses the current token', async () => {
    let request;
    const { apiFetch } = load('src/config/api.ts', {
        './config': { API_URL: 'https://example.test' },
        './firebase': { auth: { authStateReady: async () => {}, currentUser: { getIdToken: async () => 'fresh-token' } } },
    }, { fetch: async (url, options) => { request = { url, ...options }; return new Response('{}'); } });
    for (const headers of [{ Accept: 'application/json' }, [['Accept', 'application/json']], new Headers({ Accept: 'application/json' })]) {
        await apiFetch('/turmas', { headers });
        assert.equal(request.url, 'https://example.test/turmas');
        assert.equal(request.headers.get('Accept'), 'application/json');
        assert.equal(request.headers.get('Authorization'), 'Bearer fresh-token');
    }
});

function apiHarness(fetchImpl, user = { getIdToken: async () => 'token' }) {
    const auth = { authStateReady: async () => {}, currentUser: user };
    const api = load('src/config/api.ts', {
        './config': { API_URL: 'https://example.test' }, './firebase': { auth },
    }, { fetch: fetchImpl });
    return { ...api, auth };
}

test('missing session blocks requests before network access', async () => {
    let calls = 0;
    const api = apiHarness(async () => { calls++; }, null);
    await assert.rejects(api.apiFetch('/private'), error => error.kind === 'session');
    assert.equal(calls, 0);
});

test('401 refreshes once with a fresh token, while 403 preserves the session', async () => {
    const tokens = [], refreshed = [];
    const api = apiHarness(async (_, options) => {
        tokens.push(options.headers.get('Authorization'));
        return new Response('{}', { status: tokens.length === 1 ? 401 : 200 });
    }, { getIdToken: async force => { refreshed.push(force); return force ? 'fresh' : 'old'; } });
    await api.apiFetch('/private');
    assert.deepEqual(tokens, ['Bearer old', 'Bearer fresh']);
    assert.deepEqual(refreshed, [false, true]);
    let expired = 0;
    const denied = apiHarness(async () => new Response('{}', { status: 403 }));
    denied.onSessionExpired(() => expired++);
    assert.equal((await denied.apiFetch('/private')).status, 403);
    assert.equal(expired, 0);
});

test('persistent 401 expires session after exactly two attempts', async () => {
    let calls = 0, expired = 0;
    const api = apiHarness(async () => { calls++; return new Response('{}', { status: 401 }); });
    api.onSessionExpired(() => expired++);
    await assert.rejects(api.apiFetch('/private'), error => error.kind === 'session' && error.status === 401);
    assert.equal(calls, 2);
    assert.equal(expired, 1);
});

test('responses from a logged-out session are discarded', async () => {
    let finish;
    const api = apiHarness(() => new Promise(resolve => { finish = resolve; }));
    const request = api.apiFetch('/private');
    await new Promise(resolve => setImmediate(resolve));
    api.auth.currentUser = null;
    finish(new Response('{}'));
    await assert.rejects(request, error => error.kind === 'session');
});

test('network, caller cancellation and timeout have distinct errors', async () => {
    const offline = apiHarness(async () => { throw new TypeError('offline'); });
    await assert.rejects(offline.apiFetch('/private'), error => error.kind === 'network');
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(offline.apiFetch('/private', { signal: controller.signal }), error => error.kind === 'aborted');
    // Also bound token refresh time, before fetch has even started.
    const pending = apiHarness(async () => { throw new Error('must not fetch'); }, { getIdToken: () => new Promise(() => {}) });
    await assert.rejects(pending.apiFetch('/private', { timeoutMs: 10 }), error => error.kind === 'timeout');
});

test('JSON parser accepts empty responses and standardizes HTTP and malformed body errors', async () => {
    const api = apiHarness();
    assert.equal(await api.readApiJson(new Response(null, { status: 204 })), null);
    assert.equal((await api.readApiJson(new Response('{"ok":true}'))).ok, true);
    await assert.rejects(api.readApiJson(new Response('bad json')), error => error.kind === 'invalid-response');
    for (const body of ['{"erro":"Sem permissão"}', '{"message":"Sem permissão"}', 'Sem permissão']) {
        const error = await api.readApiError(new Response(body, { status: 403 }));
        assert.equal(error.message, 'Sem permissão');
        assert.equal(error.kind, 'http');
        assert.equal(error.status, 403);
    }
    const error = await api.readApiError(new Response('<html>proxy error</html>', { status: 502 }));
    assert.ok(!error.message.includes('<html>'));
});

test('operational HTTP conflicts retain the backend code and message without assuming a version conflict', async () => {
    const api=apiHarness();
    for(const code of ['ROTEIRO_INCONSISTENTE','ESTADO_INVALIDO','EXECUCAO_ATIVA','EXECUCAO_EXISTENTE']){
        const error=await api.readApiError(new Response(JSON.stringify({codigo:code,erro:'Motivo específico retornado pelo servidor.'}),{status:409}));
        assert.equal(error.code,code);assert.equal(error.status,409);assert.equal(error.message,'Motivo específico retornado pelo servidor.');
    }
    const legacy=await api.readApiError(new Response(JSON.stringify({erro:'Planejamento indisponível ou inconsistente; revise a excursão.'}),{status:409}));
    assert.equal(legacy.code,undefined);assert.match(legacy.message,/Planejamento indisponível/);
});

test('session profile rejects absent, zero, arbitrary and malformed user IDs and unknown roles', () => {
    const api = apiHarness();
    const { profileToUser } = load('src/services/session.ts', { '../config/api': api });
    for (const id of [undefined, null, 0, -1, 'null', 'undefined', 'abc', '1.5']) {
        assert.throws(() => profileToUser({ id, tipo: 'PASSAGEIRO' }));
    }
    assert.throws(() => profileToUser({ id: 10, tipo: 'ADMIN' }));
    assert.equal(profileToUser({ id: 10, tipo: 'MOTORISTA', nome: 'Ana' }).id, '10');
});

function sessionHarness(initialStorage = {}, profileImplementation, pushImplementation, gpsImplementation = null) {
    const slots = [], deps = [];
    let cursor = 0, effects = [], observer, expired;
    const storage = new Map(Object.entries(initialStorage));
    const auth = { currentUser: null, authStateReady:async()=>{} };
    let signOutCalls = 0, profileCalls = 0;
    const react = {
        createContext: () => ({ Provider: 'Provider' }),
        useState(initial) {
            const i = cursor++;
            if (!(i in slots)) slots[i] = initial;
            return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
        },
        useRef(initial) {
            const i = cursor++;
            return slots[i] ||= { current: initial };
        },
        useCallback(fn, next) {
            const i = cursor++;
            if (!deps[i] || next.some((v, j) => v !== deps[i][j])) slots[i] = fn;
            deps[i] = next;
            return slots[i];
        },
        useEffect(fn, next) {
            const i = cursor++;
            if (!deps[i] || next.some((v, j) => v !== deps[i][j])) effects.push(fn);
            deps[i] = next;
        },
    };
    const api = load('src/config/api.ts',{'./config':{API_URL:'https://api.example.invalid'},'./firebase':{auth}});
    const realSession = load('src/services/session.ts', { '../config/api': api });
    const sessionUser = { id: '25', nome: 'Ana', tipo: 'PASSAGEIRO', endereco: 'Casa' };
    const { AuthProvider } = load('src/contexts/AuthContext.tsx', {
        react, 'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) },
        '@react-native-async-storage/async-storage': { __esModule: true, default: {
            multiGet: async keys => keys.map(key => [key, storage.get(key) ?? null]),
            multiSet: async entries => entries.forEach(([key, value]) => storage.set(key, value)),
            multiRemove: async keys => keys.forEach(key => storage.delete(key)),
            setItem: async (key, value) => storage.set(key, value),
        } },
        'firebase/auth': {
            onAuthStateChanged: (_, fn) => { observer = fn; return () => {}; },
            signOut: async () => { signOutCalls++; auth.currentUser = null; await observer(null); },
        },
        '../config/firebase': { auth },
        '../config/api': { ...api, onSessionExpired: fn => { expired = fn; return () => {}; } },
        '../services/push': { definirSessaoPush() {}, prepararSessaoPush: async () => {}, encerrarSessaoPush: async owner => { if(pushImplementation)await pushImplementation(owner); } },
        '../services/convitesCompartilhamento': { definirSessaoConvites() {} },
        '../services/navigationLocation': { pararPublicacaoNativa: async () => { if(gpsImplementation)await gpsImplementation(); }, limparPublicacaoDeOutraConta: async () => {} },
        '../services/sessaoNavegacao': load('src/services/sessaoNavegacao.ts'),
        '../services/session': { ...realSession, fetchSessionUser: async uid => {
            assert.equal(uid, 'firebase-ana'); profileCalls++;
            return profileImplementation ? profileImplementation() : sessionUser;
        } },
    });
    const render = () => {
        cursor = 0; effects = [];
        const tree = AuthProvider({ children: null });
        effects.forEach(fn => fn());
        return tree.props.value;
    };
    render();
    return {
        render, storage, sessionUser, getSession:api.getApiSession,
        get profileCalls() { return profileCalls; },
        get signOutCalls() { return signOutCalls; },
        expire: () => expired(),
        async emit(user) { auth.currentUser = user; await observer(user); },
    };
}

test('startup never restores a cached numeric identity without Firebase authentication', async () => {
    const h = sessionHarness({ userId: '1', theme: 'dark' });
    assert.equal(h.render().isLoading, true);
    await h.emit(null);
    assert.equal(h.render().user.id, null);
    assert.equal(h.render().isLoading, false);
    assert.equal(h.storage.has('userId'), false);
    assert.equal(h.storage.get('theme'), 'dark');
});

test('startup restores backend identity for Firebase UID instead of cached userId', async () => {
    const h = sessionHarness({ userId: '1', firebaseUid: 'firebase-ana' });
    await h.emit({ uid: 'firebase-ana' });
    assert.equal(h.render().user.id, '25');
    assert.equal(h.profileCalls, 1);
});

test('startup restores a valid Firebase session without cached profile', async () => {
    const h = sessionHarness();

    await h.emit({ uid: 'firebase-ana' });

    assert.equal(h.render().user.id, '25');
    assert.equal(h.render().isLoading, false);
    assert.equal(h.profileCalls, 1);
    assert.equal(h.storage.get('userId'), '25');
    assert.equal(h.storage.get('firebaseUid'), 'firebase-ana');
});

test('cached profile from another Firebase account is not restored', async () => {
    const h = sessionHarness({ userId: '1', firebaseUid: 'another-account' });
    await h.emit({ uid: 'firebase-ana' });
    assert.equal(h.render().user.id, null);
    assert.equal(h.profileCalls, 0);
});

test('logout closes Firebase, clears profile and preserves unrelated preferences', async () => {
    const h = sessionHarness({ theme: 'dark', userId: '25', firebaseUid: 'firebase-ana' });
    await h.emit({ uid: 'firebase-ana' });
    await h.render().signOut();
    assert.equal(h.render().user.id, null);
    assert.equal(h.signOutCalls, 1);
    assert.equal(h.storage.has('userId'), false);
    assert.equal(h.storage.get('theme'), 'dark');
});
test('logout waits for push cleanup once while keeping Firebase credentials until revocation finishes',async()=>{
    let finish,calls=0;const h=sessionHarness({userId:'25',firebaseUid:'firebase-ana'},null,owner=>{assert.equal(owner,'25');calls++;return new Promise(resolve=>finish=resolve);});
    await h.emit({uid:'firebase-ana'});const provider=h.render();const first=provider.signOut(),second=provider.signOut();assert.equal(h.render().user.id,null);assert.equal(h.signOutCalls,0);await new Promise(setImmediate);assert.equal(calls,1);finish();await Promise.all([first,second]);assert.equal(h.signOutCalls,1);
});
test('logout stops GPS once before revoking push and signing out of Firebase',async()=>{
    let finishGps, gpsCalls=0, pushCalls=0;
    const h=sessionHarness({userId:'25',firebaseUid:'firebase-ana'},null,async()=>{pushCalls++;},()=>{gpsCalls++;return new Promise(resolve=>finishGps=resolve);});
    await h.emit({uid:'firebase-ana'});const provider=h.render();const first=provider.signOut(),second=provider.signOut();
    assert.equal(h.render().user.id,null);assert.equal(gpsCalls,1);assert.equal(pushCalls,0);assert.equal(h.signOutCalls,0);
    finishGps();await Promise.all([first,second]);assert.equal(pushCalls,1);assert.equal(h.signOutCalls,1);
});
test('failed remote push cleanup does not trap the user in a signed-in session',async()=>{
    const h=sessionHarness({userId:'25',firebaseUid:'firebase-ana'},null,async()=>{throw Error('offline cleanup pending');});await h.emit({uid:'firebase-ana'});await h.render().signOut();assert.equal(h.signOutCalls,1);assert.equal(h.render().user.id,null);
});

test('profile restoration failure leaves protected identity unavailable and exposes an error', async () => {
    const h = sessionHarness({ userId: '25' }, async () => { throw new Error('Servidor indisponível'); });
    await h.emit({ uid: 'firebase-ana' });
    assert.equal(h.render().user.id, null);
    assert.equal(h.render().isLoading, false);
    assert.equal(h.render().sessionError, 'Servidor indisponível');
});

test('late startup response cannot restore a profile after logout', async () => {
    let finish;
    const h = sessionHarness({ userId: '25' }, () => new Promise(resolve => { finish = resolve; }));
    const restoring = h.emit({ uid: 'firebase-ana' });
    await new Promise(resolve => setImmediate(resolve));
    await h.render().signOut();
    finish(h.sessionUser);
    await restoring;
    assert.equal(h.render().user.id, null);
    assert.equal(h.storage.has('userId'), false);
});

test('a new Firebase registration does not activate a protected profile automatically', async () => {
    const h = sessionHarness();
    await h.emit(null);
    await h.emit({ uid: 'firebase-ana' });
    assert.equal(h.render().user.id, null);
    assert.equal(h.render().isLoading, false);
    assert.equal(h.profileCalls, 0);
    await h.render().signIn(h.sessionUser,h.getSession());
    assert.equal(h.render().user.id, '25');
    assert.equal(h.storage.get('firebaseUid'), 'firebase-ana');
});

test('home refresh reuses fresh data, deduplicates requests and revalidates after writes or TTL', async () => {
    const { createRefreshTask } = load('src/services/refreshTask.ts', {});
    let clock = 0, revision = 0, calls = 0, finish;
    const refresh = createRefreshTask(() => {
        calls++; return new Promise(resolve => { finish = resolve; });
    }, () => revision, 30000, () => clock);
    const first = refresh();
    const duplicate = refresh();
    assert.equal(first, duplicate);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 1);
    finish(true); await first;
    clock = 1000; await refresh(); assert.equal(calls, 1);
    revision++;
    const afterWrite = refresh(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 2); finish(true); await afterWrite;
    clock = 31000;
    const stale = refresh(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 3); finish(true); await stale;
    const manual = refresh(true); await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 4); finish(true); await manual;
});

test('failed home loads are retried immediately rather than cached', async () => {
    const { createRefreshTask } = load('src/services/refreshTask.ts', {});
    let calls = 0;
    const refresh = createRefreshTask(async () => { calls++; return false; }, () => 0);
    await refresh(); await refresh();
    assert.equal(calls, 2);
});

test('a write during a pending home request causes one follow-up refresh', async () => {
    const { createRefreshTask } = load('src/services/refreshTask.ts', {});
    let revision = 0, calls = 0, finish;
    const refresh = createRefreshTask(() => {
        calls++;
        return calls === 1 ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(true);
    }, () => revision);
    const first = refresh(); await new Promise(resolve => setImmediate(resolve));
    revision++;
    const afterWrite = refresh(); finish(true);
    await first; await afterWrite;
    assert.equal(calls, 2);
});

test('only successful mutations invalidate home freshness', async () => {
    let status = 200;
    const api = apiHarness(async () => new Response('{}', { status }));
    await api.apiFetch('/turmas'); assert.equal(api.getApiDataRevision(), 0);
    await api.apiFetch('/turmas', { method: 'POST' }); assert.equal(api.getApiDataRevision(), 1);
    status = 403;
    await api.apiFetch('/turmas', { method: 'PUT' }); assert.equal(api.getApiDataRevision(), 1);
});

function fakePollingTimers() {
    let nextId = 0;
    const timers = new Map();
    return {
        timers,
        setTimeout(fn) { const id = ++nextId; timers.set(id, fn); return id; },
        clearTimeout(id) { timers.delete(id); },
    };
}

test('polling waits for the previous request and cancels timers and requests on stop', async () => {
    const fake = fakePollingTimers();
    const { createPolling } = load('src/services/polling.ts', {}, fake);
    let calls = 0, finish, signal;
    const polling = createPolling(s => { signal = s; calls++; return new Promise(resolve => { finish = resolve; }); }, 10000);
    polling.start(); polling.start();
    assert.equal(calls, 1);
    assert.equal(fake.timers.size, 0);
    finish(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(fake.timers.size, 1);
    polling.stop();
    assert.equal(signal.aborted, true);
    assert.equal(fake.timers.size, 0);
});

test('focused polling stops on background and blur and resumes once on foreground', async () => {
    const fake = fakePollingTimers();
    const polling = load('src/services/polling.ts', {}, fake);
    let focus, appStateChange, networkChange, calls = 0, removed = false, networkRemoved = false, signal;
    const sessionController=new AbortController();const session={signal:sessionController.signal};
    const { useFocusedPolling } = load('src/hooks/useFocusedPolling.ts', {
        react: { useRef: current => ({ current }), useCallback: fn => fn, useEffect: fn => fn() },
        'expo-router': { useFocusEffect: fn => { focus = fn; } },
        'react-native': { AppState: { currentState: 'active', addEventListener: (_, fn) => {
            appStateChange = fn; return { remove: () => { removed = true; } };
        } } },
        '../services/polling': polling,
        '../config/api':{getApiSession:()=>session,isApiSessionActive:s=>s===session&&!session.signal.aborted},
        '@react-native-community/netinfo': { __esModule: true, default: { addEventListener: fn => {
            networkChange = fn; return () => { networkRemoved = true; };
        } } },
    });
    let offlineEvents = 0;
    useFocusedPolling(async s => { signal = s; calls++; }, 10000, 'user:turma', true, () => {
        assert.equal(signal.aborted, true);
        offlineEvents++;
    });
    const blur = focus();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 1);
    appStateChange('background');
    assert.equal(signal.aborted, true);
    assert.equal(fake.timers.size, 0);
    appStateChange('active'); appStateChange('active');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 2);
    networkChange({ isConnected: false });
    networkChange({ isConnected: false });
    assert.equal(offlineEvents, 1);
    assert.equal(fake.timers.size, 0); assert.equal(signal.aborted, true);
    networkChange({ isConnected: true, isInternetReachable: true });
    networkChange({ isConnected: true, isInternetReachable: true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 3);
    sessionController.abort();assert.equal(fake.timers.size,0);assert.equal(signal.aborted,true);
    appStateChange('background');appStateChange('active');networkChange({isConnected:true,isInternetReachable:true});
    await new Promise(setImmediate);assert.equal(calls,3);
    blur(); assert.equal(fake.timers.size, 0); assert.equal(removed, true); assert.equal(networkRemoved, true);
});

test('deadline bounds native/provider waits and rejects cancellation before starting work', async () => {
    const { withDeadline } = load('src/services/asyncOperation.ts', {});
    await assert.rejects(withDeadline(() => new Promise(() => {}), { timeoutMs: 5 }), error => error.kind === 'timeout');
    const controller = new AbortController(); controller.abort();
    let calls = 0;
    await assert.rejects(withDeadline(async () => { calls++; }, { signal: controller.signal }), error => error.kind === 'cancelled');
    assert.equal(calls, 0);
});

function locationHarness(permission = 'granted', enabled = true, coordinates = { latitude: 0, longitude: 0 }) {
    let gpsCalls = 0;
    const asyncOperation = load('src/services/asyncOperation.ts', {});
    const service = load('src/services/location.ts', {
        './asyncOperation': asyncOperation,
        'expo-location': { Accuracy: { Balanced: 3 },
            requestForegroundPermissionsAsync: async () => ({ status: permission }),
            hasServicesEnabledAsync: async () => enabled,
            getCurrentPositionAsync: async () => { gpsCalls++; return { coords: coordinates }; },
        },
    });
    return { ...service, calls: () => gpsCalls };
}

test('denied permission or disabled GPS does not start a position request', async () => {
    const denied = locationHarness('denied');
    await assert.rejects(denied.getCurrentCoordinates(), /não autorizada/);
    assert.equal(denied.calls(), 0);
    const disabled = locationHarness('granted', false);
    await assert.rejects(disabled.getCurrentCoordinates(), /desligado/);
    assert.equal(disabled.calls(), 0);
});

test('GPS validates finite coordinates and accepts valid zero coordinates', async () => {
    const valid = locationHarness();
    assert.equal((await valid.getCurrentCoordinates()).latitude, 0);
    for (const latitude of [NaN, Infinity, 91, '12', null]) {
        await assert.rejects(locationHarness('granted', true, { latitude, longitude: 0 }).getCurrentCoordinates(), /inválida/);
    }
});

const enderecoFixture = {
    id: 'fixture', nome: 'Rua Central', latitude: -8, longitude: -35,
    rua: 'Rua Central', numero: '', bairro: 'Centro', cidade: 'Cidade Exemplo',
    tipo: 'endereco', precisao: 'aproximada',
};
function addressService(fetchImpl, user = { getIdToken: async refresh => refresh ? 'renovado' : 'inicial' }) {
    const auth = { currentUser: user, async authStateReady() {} };
    const api = load('src/config/api.ts', { './config': { API_URL: 'https://api.example.invalid' }, './firebase': { auth } },
        { fetch: fetchImpl });
    const service = load('src/services/enderecoSearch.ts', {
        '../config/api': api, '../config/firebase': { auth }, './asyncOperation': load('src/services/asyncOperation.ts', {}),
    });
    return { ...service, api, auth };
}

test('address search sends one authenticated JSON request before a BeVans profile exists', async () => {
    const calls = [];
    const service = addressService(async (url, options) => {
        calls.push({url, options});
        return Response.json({ results: [
            enderecoFixture,
            { ...enderecoFixture, id:'poi', nome:'Campus', tipo:'estabelecimento' },
            { ...enderecoFixture, id:'invalid', latitude:999 },
        ] });
    });
    const results = await service.pesquisarEnderecos('Rua   Central', undefined, {latitude:-8.123,longitude:-35.456});
    assert.deepEqual(results.map(r => r.tipo).join(), 'endereco,estabelecimento');
    assert.equal(calls.length, 1);
    const {url, options} = calls[0];
    assert.equal(url, 'https://api.example.invalid/geocoding/search');
    assert.equal(options.headers.get('Authorization'), 'Bearer inicial');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), {query:'Rua Central',mode:'SUGGESTIONS',proximity:{latitude:-8.12,longitude:-35.46}});
    assert.equal(service.api.getApiDataRevision(), 0);
});

test('address errors distinguish absent auth, refresh, denial, unavailable backend and network', async () => {
    let calls = 0;
    const absent = addressService(async () => { calls++; }, null);
    await assert.rejects(absent.pesquisarEnderecos('Rua Central'), /Entre na sua conta/);
    assert.equal(calls, 0);
    const tokens = [];
    const denied = addressService(async (_, options) => {
        tokens.push(options.headers.get('Authorization'));
        return new Response('{}',{status:tokens.length === 1 ? 401 : 403});
    });
    await assert.rejects(denied.pesquisarEnderecos('Rua Central'), e=>e.status === 403);
    assert.deepEqual(tokens, ['Bearer inicial','Bearer renovado']);
    for (const status of [404,503]) {
        const service = addressService(async () => new Response('{}',{status}));
        await assert.rejects(service.pesquisarEnderecos('Rua Central'), /indisponível/);
    }
    await assert.rejects(addressService(async()=>{ throw Error(); }).pesquisarEnderecos('Rua Central'), /conexão/);
});

test('address search propagates Retry-After and does not send another call during recovery', async () => {
    let calls = 0;
    const service = addressService(async () => {
        calls++;
        return new Response('{}',{status:429,headers:{'Retry-After':'60'}});
    });
    await assert.rejects(service.pesquisarEnderecos('Rua Central'), /Aguarde 60 s/);
    await assert.rejects(service.pesquisarEnderecos('Outra Rua'), e=>e.status === 429);
    assert.equal(calls, 1);
});

test('address search distinguishes genuine zero results from malformed responses', async () => {
    const empty = addressService(async () => Response.json({ results: [] }));
    assert.equal((await empty.pesquisarEnderecos('Rua Central')).length, 0);
    const malformed = addressService(async () => Response.json({}));
    await assert.rejects(malformed.pesquisarEnderecos('Rua Central'), /inválidos/);
});

test('equivalent address requests share transport and each consumer controls cancellation', async () => {
    let calls = 0, finish, signal;
    const service = addressService(async (_, options) => {
        calls++; signal = options.signal;
        return new Promise(resolve=>finish = resolve);
    });
    const controller = new AbortController();
    const first = service.pesquisarEnderecos('Rua Central', controller.signal);
    const second = service.pesquisarEnderecos('Rua Central');
    const aborted = assert.rejects(first, /cancelada/);
    await new Promise(setImmediate);
    controller.abort();
    await aborted;
    assert.equal(signal.aborted, false);
    finish(Response.json({results:[enderecoFixture]}));
    assert.equal((await second)[0].nome,'Rua Central');
    assert.equal(calls,1);
});

test('an obsolete address response cannot overwrite a newer query after cancellation', async () => {
    const reqs = [];
    const service = addressService(async (_, options) => new Promise(resolve=>reqs.push({options,resolve})));
    const old = new AbortController(), first = service.pesquisarEnderecos('Rua antiga', old.signal);
    const aborted = assert.rejects(first, /cancelada/);
    await new Promise(setImmediate);
    old.abort();
    await aborted;
    const second = service.pesquisarEnderecos('Rua Central');
    await new Promise(setImmediate);
    assert.equal(reqs[0].options.signal.aborted,true);
    reqs[1].resolve(Response.json({results:[enderecoFixture]}));
    reqs[0].resolve(Response.json({results:[{...enderecoFixture,nome:'Rua antiga'}]}));
    assert.equal((await second)[0].nome,'Rua Central');
});

test('driver services scope endpoints and distinguish empty lists from invalid payloads', async () => {
    const paths = []; let body = null;
    const api = { apiRequest: async path => { paths.push(path); return body; } };
    const service = load('src/services/motoristaHome.ts', { '../config/api': api, './catalogo': load('src/services/catalogo.ts', {'../config/api': {}}),
        './turmas': load('src/services/turmas.ts', { '../config/api': api }) });
    assert.equal((await service.fetchTurmasMotorista(25)).length, 0);
    // O backend retorna HTTP 200 com [] quando não há passageiros ou solicitações.
    // Corpo ausente não é confirmação de lista vazia.
    body = [];
    await service.fetchPassageirosTurma(7); await service.fetchSolicitacoesTurma(7);
    assert.deepEqual(paths, ['/turmas/motorista/25', '/turmas/7/passageiros', '/turmas/7/pendentes']);
    body = null;
    await assert.rejects(service.fetchPassageirosTurma(7), /lista inválida/);
    await assert.rejects(service.fetchSolicitacoesTurma(7), /lista inválida/);
    body = [{id:1,nome:'A'},{id:1,nome:'A'}];
    await assert.rejects(service.fetchPassageirosTurma(7), /passageiros inválida/);
    body = { erro: 'invalid' };
    await assert.rejects(service.fetchPassageirosTurma(7), /lista inválida/);
});

test('turma parsing validates identity and coordinates instead of trusting a TypeScript cast', () => {
    const { parseTurma } = load('src/services/turmas.ts', { '../config/api': {} });
    const turma = parseTurma({ id: '25', nome: 'Campus', turno: 'Noite', origemLatitude: 0 });
    assert.equal(turma.id, 25); assert.equal(turma.origemLatitude, 0);
    for (const invalid of [null, [], {}, { id: 0 }, { id: -1 }, { id: 'abc' }, { id: 1, origemLatitude: NaN }]) {
        assert.throws(() => parseTurma(invalid));
    }
});

test('turma writes accept 204 responses and preserve the documented payload', async () => {
    const requests = [];
    const service = load('src/services/turmas.ts', { '../config/api': {
        apiFetch: async (path, options) => { requests.push({ path, ...options }); return new Response(null, { status: 204 }); },
    } });
    await service.atualizarTurma('7', ' Campus ', ' Noite ');
    await service.excluirTurma(7);
    assert.equal(requests[0].method, 'PUT');
    assert.deepEqual(JSON.parse(requests[0].body), { nome: 'Campus', turno: 'Noite' });
    assert.equal(requests[1].path, '/turmas/7'); assert.equal(requests[1].method, 'DELETE');
});

test('invalid turma identities are rejected before a request can be sent', async () => {
    let calls = 0;
    const service = load('src/services/turmas.ts', { '../config/api': {
        apiFetch: async () => { calls++; }, apiRequest: async () => { calls++; },
    } });
    await assert.rejects(service.criarTurma('null', 'Campus', 'Noite'));
    await assert.rejects(service.atualizarTurma('../1', 'Campus', 'Noite'));
    await assert.rejects(service.excluirTurma(0));
    assert.equal(calls, 0);
});

test('code regeneration rejects another turma or a missing code in the response', async () => {
    let response = { id: 2, codigoConvite: 'XYZ' };
    const service = load('src/services/turmas.ts', { '../config/api': { apiRequest: async () => response } });
    await assert.rejects(service.regenerarCodigoTurma(1), /não confirmou/);
    response = { id: 1 }; await assert.rejects(service.regenerarCodigoTurma(1), /não confirmou/);
    response = { id: 1, codigoConvite: 'ABC123' };
    assert.equal((await service.regenerarCodigoTurma(1)).codigoConvite, 'ABC123');
});

test('trip requests send only the backend contract and distinguish 400 from conflict', async () => {
    const calls = []; let status = 200, estado={status:'INATIVA'};
    const api = apiHarness();const scope={owner:{uid:'teste'}};
    const service = load('src/services/viagens.ts', { '../config/api': {
        getApiSession:()=>scope,apiRequest:async()=>estado,
        readApiError: api.readApiError,
        apiFetch: async (path, options) => { calls.push({ path, ...options });if(status===200)estado=path==='/rota/iniciar'?{status:'ATIVA',viagemId:11,sentido:'IDA',modalidade:'PRIVADA'}:{status:'INATIVA',estado:'FINALIZADA',ultimaViagemId:11};return new Response('{}', { status }); },
    } }, { URLSearchParams });
    await service.iniciarViagem(7, 'IDA');
    await service.encerrarViagem(7, 11);
    assert.deepEqual(JSON.parse(calls[0].body), { turmaId: 7, sentido: 'IDA', modalidade: 'PRIVADA' });
    assert.equal(calls[1].path, '/rota/encerrar?turmaId=7&viagemId=11');
    assert.equal(calls[1].body, undefined);
    status = 400;
    await assert.rejects(service.iniciarViagem(7, 'IDA'), error => error.status === 400);
    status = 409;
    await assert.rejects(service.iniciarViagem(7, 'IDA'), error => error.status === 409);
    const previous = calls.length;
    await assert.rejects(service.enviarPosicaoVan(0, 0, 0));
    await assert.rejects(service.enviarPosicaoVan(7, NaN, 0));
    assert.equal(calls.length, previous);
});

test('restart never starts a trip if ending the previous one failed', async () => {
    const paths = []; const api = apiHarness();
    const service = load('src/services/viagens.ts', { '../config/api': {
        readApiError: api.readApiError,
        apiRequest: async path => path.startsWith('/operacoes') ? {contadores:{naVan:0}} : {status:'ATIVA',viagemId:11,sentido:'IDA'},
        apiFetch: async path => { paths.push(path); return new Response('{}', { status: 503 }); },
    } });
    await assert.rejects(service.reiniciarViagem(7, 'VOLTA', 11), error => error.etapa === 'encerrar');
    assert.deepEqual(paths, ['/rota/encerrar?turmaId=7&viagemId=11']);
});

test('telemetry skips offline, inactive, missing turma and another account, without replaying old points', async () => {
    const points = [];
    const { createPositionSender } = load('src/services/telemetria.ts', { './viagens': {
        enviarPosicaoVan: async (turmaId, latitude) => { points.push({ turmaId, latitude }); },
    } });
    const context = { userId: '25', viagemId: 7, online: false, active: true, mounted: true };
    const sender = createPositionSender('25', () => context);
    await sender.send({ latitude: 1, longitude: 2, precisao:5, observadoEm:new Date().toISOString() });
    context.online = true; context.active = false;
    await sender.send({ latitude: 1, longitude: 2, precisao:5, observadoEm:new Date().toISOString() });
    context.active = true; context.viagemId = null;
    await sender.send({ latitude: 1, longitude: 2, precisao:5, observadoEm:new Date().toISOString() });
    context.viagemId = 8; context.userId = 'another';
    await sender.send({ latitude: 1, longitude: 2, precisao:5, observadoEm:new Date().toISOString() });
    assert.equal(points.length, 0);
    context.userId = '25';
    await sender.send({ latitude: 3, longitude: 4, precisao:5, observadoEm:new Date().toISOString() });
    assert.deepEqual(points, [{ turmaId: 8, latitude: 3 }]);
});

test('telemetry serializes sends and discards completion after context changes or cancellation', async () => {
    let finish, signal, calls = 0;
    const { createPositionSender } = load('src/services/telemetria.ts', { './viagens': {
        enviarPosicaoVan: async (_, __, ___, activeSignal) => { calls++; signal = activeSignal; return new Promise(resolve => { finish = resolve; }); },
    } });
    const context = { userId: '25', viagemId: 7, online: true, active: true, mounted: true };
    const sender = createPositionSender('25', () => context);
    const pending = sender.send({ latitude: 1, longitude: 2, precisao:5, observadoEm:new Date().toISOString() });
    assert.equal(await sender.send({ latitude: 3, longitude: 4, precisao:5, observadoEm:new Date().toISOString() }), false);
    assert.equal(calls, 1);
    sender.cancel(); assert.equal(signal.aborted, true);
    context.viagemId = 8; finish();
    assert.equal(await pending, false);
});

function accountHarness({ status = 200, providerFailure = false, rollbackFailure = false, networkError = false,
    commitOnError = false, readbackFailure = false, firebaseEmail = 'old@example.test', initialServerEmail = 'old@example.test' } = {}) {
    const api = apiHarness();
    const user = { uid: 'firebase-25', email: firebaseEmail };
    const auth = { currentUser: user };
    const firebaseChanges = [], requests = [];
    let reads = 0, serverEmail = initialServerEmail;
    const service = load('src/services/conta.ts', {
        '../config/firebase': { auth },
        'firebase/auth': {
            EmailAuthProvider: { credential: (email, password) => ({ email, password }) },
            reauthenticateWithCredential: async () => {},
            updateEmail: async (account, email) => {
                firebaseChanges.push(email);
                if (providerFailure || (rollbackFailure && firebaseChanges.length > 1)) throw new Error('Provider unavailable');
                account.email = email;
            },
        },
        '../config/api': {
            readApiError: api.readApiError,
            apiRequest: async () => {
                reads++;
                if (readbackFailure && reads > 1) throw new Error('Readback unavailable');
                return { id: 25, email: serverEmail };
            },
            apiFetch: async (path, options) => {
                requests.push({ path, ...options });
                if (options.method === 'PUT' && (status === 200 || commitOnError)) serverEmail = JSON.parse(options.body).email;
                if (networkError) throw new Error('Network unavailable');
                return new Response('{"erro":"Recusado pelo servidor"}', { status });
            },
        },
    });
    return { ...service, auth, firebaseChanges, requests };
}

test('Firebase email refusal leaves the backend unchanged', async () => {
    const account = accountHarness({ providerFailure: true });
    await assert.rejects(account.alterarEmailConta('25', 'new@example.test', 'password'));
    assert.equal(account.requests.length, 0);
});

test('backend email refusal restores Firebase only after confirming the old backend value', async () => {
    const account = accountHarness({ status: 409 });
    await assert.rejects(account.alterarEmailConta('25', 'new@example.test', 'password'), /Recusado/);
    assert.deepEqual(account.firebaseChanges, ['new@example.test', 'old@example.test']);
    assert.equal(account.auth.currentUser.email, 'old@example.test');
});

test('an unknown email result that committed on the server is recovered by readback', async () => {
    const account = accountHarness({ networkError: true, commitOnError: true });
    await account.alterarEmailConta('25', 'new@example.test', 'password');
    assert.deepEqual(account.firebaseChanges, ['new@example.test']);
});

test('unknown email state or failed compensation stays explicit without blind rollback', async () => {
    const unknown = accountHarness({ networkError: true, readbackFailure: true });
    await assert.rejects(unknown.alterarEmailConta('25', 'new@example.test', 'password'), error => error.name === 'EmailSyncPendingError');
    assert.deepEqual(unknown.firebaseChanges, ['new@example.test']);
    const compensation = accountHarness({ status: 409, rollbackFailure: true });
    await assert.rejects(compensation.alterarEmailConta('25', 'new@example.test', 'password'), error => error.name === 'EmailSyncPendingError');
});

test('retry can synchronize an email already changed in Firebase without changing it again', async () => {
    const account = accountHarness({ firebaseEmail: 'new@example.test' });
    await account.alterarEmailConta('25', 'new@example.test', 'password');
    assert.equal(account.firebaseChanges.length, 0);
    assert.equal(account.requests.length, 1);
    const synchronized = accountHarness({ firebaseEmail: 'new@example.test', initialServerEmail: 'new@example.test' });
    await synchronized.alterarEmailConta('25', 'new@example.test', 'password');
    assert.equal(synchronized.requests.length, 0);
});

test('account deletion invokes only the backend, which owns Firebase deletion', async () => {
    const account = accountHarness({status:202});
    assert.equal(await account.excluirContaServidor('25'),'pendente');
    assert.equal(account.requests.length, 1);
    assert.equal(account.requests[0].path, '/usuarios/25');
    assert.equal(account.requests[0].method, 'DELETE');
    assert.equal(account.firebaseChanges.length, 0);
    await assert.rejects(accountHarness({status:409}).excluirContaServidor('25'));
    await assert.rejects(accountHarness({status:200}).excluirContaServidor('25'), /não confirmou/);
});

test('a late code-regeneration response cannot replace a newly selected turma', async () => {
    let finish, calls = 0; const updates = [];
    const render = componentHarness('src/components/motorista/PainelTurmaSelecionada.tsx', 'PainelTurmaSelecionada', {
        '../../config/api': { errorMessage: error => error.message },
        '../../services/turmas': { regenerarCodigoTurma: async () => { calls++; return new Promise(resolve => { finish = resolve; }); } },
        'expo-clipboard': { setStringAsync: async () => {} },
    });
    const original = { turma: { id: 1, turno: 'Noite' }, onAtualizarTurma: value => updates.push(value) };
    const tree = render(original);
    const press = elements(tree).find(node => node.type === 'Button' && node.props.onPress.name === 'handleRegenerarCodigo').props.onPress;
    const first = press(); await press(); assert.equal(calls, 1);
    render({ ...original, turma: { id: 2, turno: 'Manhã' } });
    finish({ id: 1, turno: 'Noite', codigoConvite: 'ABC123' });
    await first;
    assert.equal(updates.length, 0);
});

test('turma search accepts code or name without adding results outside the authorized list', () => {
    const { filterTurmas } = load('src/services/turmaSearch.ts', {});
    const turmas = [
        { id: 1, nome: 'Universidade São João', codigoConvite: 'ABC123', turno: 'Manhã' },
        { id: 2, nome: 'Campus Central', codigoConvite: 'DEF456', turno: 'Noite' },
    ];
    assert.equal(filterTurmas(turmas, ' abc123 ')[0].id, 1);
    assert.equal(filterTurmas(turmas, 'sao manha')[0].id, 1);
    assert.equal(filterTurmas(turmas, 'CENTRAL')[0].id, 2);
    assert.equal(filterTurmas(turmas, 'unknown').length, 0);
    assert.equal(filterTurmas(turmas, '').length, 2);
    assert.equal(turmas.length, 2);
});

test('active passenger radar rejects stale, future and invalid GPS without showing garagem', async () => {
    for (const pos of [
        { estado: 'ATUALIZADA', observadoEm: new Date(Date.now() - 31000).toISOString(), latitude: -8, longitude: -35 },
        { estado: 'ATUALIZADA', observadoEm: new Date(Date.now() + 60000).toISOString(), latitude: -8, longitude: -35 },
        { estado: 'ATUALIZADA', observadoEm: new Date().toISOString(), latitude: 95, longitude: -35 },
        { estado: 'DESATUALIZADA', observadoEm: new Date().toISOString(), latitude: -8, longitude: -35 },
    ]) {
        const { fetchPassengerRadar } = load('src/services/passageiroHome.ts', { '../config/api': {
            apiFetch: async path => new Response(JSON.stringify(path.includes('status-atual') ? { status: 'ATIVA', viagemId: 7 } : pos)),
            readApiJson: async response => response.json(),
        } });
        const result = await fetchPassengerRadar(7, new AbortController().signal);
        assert.equal(result.status, 'ATIVA');
        assert.equal(result.gps, 'AGUARDANDO');
        assert.equal(result.position, null);
    }
});

test('radar only publishes a recent authorized position and its expiry', async () => {
    const observadoEm = new Date().toISOString();
    const paths = [];
    const { fetchPassengerRadar } = load('src/services/passageiroHome.ts', { '../config/api': {
        apiFetch: async path => {
            paths.push(path);
            return new Response(JSON.stringify(path.includes('status-atual') ? { status: 'ATIVA', viagemId: 42 }
                : { estado: 'ATUALIZADA', observadoEm, latitude: -8, longitude: -35 }));
        },
        readApiJson: async response => response.json(),
    } });
    const result = await fetchPassengerRadar(7, new AbortController().signal);
    assert.equal(result.gps, 'ONLINE');
    assert.equal(result.position.expiresAt, Date.parse(observadoEm) + 30000);
    assert.deepEqual(paths, ['/rota/status-atual?turmaId=7', '/viagens/42/localizacao']);
});

test('inactive passenger radar only queries status and never refetches turmas or addresses', async () => {
    const paths = [];
    const { fetchPassengerRadar } = load('src/services/passageiroHome.ts', { '../config/api': {
        apiFetch: async path => { paths.push(path); return new Response('{"status":"INATIVA"}'); },
        readApiJson: async response => response.json(),
    } });
    const result = await fetchPassengerRadar(7, new AbortController().signal);
    assert.equal(result.status, 'INATIVA');
    assert.deepEqual(paths, ['/rota/status-atual?turmaId=7']);
});

test('radar preserves a confirmed active trip on GPS network errors but propagates authorization failures', async () => {
    for (const kind of ['network','timeout','session']) {
        const service = load('src/services/passageiroHome.ts', { '../config/api': {
            apiFetch: async path => {
                if (path.includes('status-atual')) return new Response('{"status":"ATIVA","viagemId":7}');
                throw Object.assign(Error(kind), { kind });
            }, readApiJson: response => response.json(),
        } });
        const task = service.fetchPassengerRadar(7, new AbortController().signal);
        if(kind === 'session') await assert.rejects(task, /session/);
        else { const result=await task;assert.equal(result.status,'ATIVA');assert.equal(result.gps,'AGUARDANDO');assert.equal(result.position,null); }
    }
});

test('radar refuses contradictory trip states and never requests GPS for a negative trip ID', async () => {
    for(const data of [{status:'INATIVA',ativa:true},{status:'ATIVA',ativa:false},{status:'ATIVA',viagemId:-7}]) {
        const paths=[];
        const service=load('src/services/passageiroHome.ts', { '../config/api': {
            apiFetch:async path=>{paths.push(path);return new Response(JSON.stringify(data));},readApiJson:response=>response.json(),
        } });
        const task=service.fetchPassengerRadar(7,new AbortController().signal);
        if(data.viagemId===-7)assert.equal((await task).gps,'AGUARDANDO');
        else await assert.rejects(task,/não confirmou/);
        assert.equal(paths.length,1);
    }
});

test('private passenger operation exposes only the authorized record and formats every state', async () => {
    const paths = [];
    const service = load('src/services/passageiroHome.ts', { '../config/api': {
        apiFetch: async (path, options) => { paths.push({ path, options }); return Response.json({
            id: 91, alunoId: 7, nome: 'must not be retained', estado: 'AGUARDANDO', ordem: 3,
            paradaId: 12, versao: 2, autor: 'private', origem: 'APP', atualizadoEm: new Date().toISOString(),
        }); },
        readApiJson: response => response.json(), readApiError: async () => Error('api'),
    } });
    const signal = new AbortController().signal;
    const result = await service.fetchMinhaOperacao(42, signal);
    assert.deepEqual(JSON.parse(JSON.stringify(result)), { id: 91, estado: 'AGUARDANDO', ordem: 3, paradaId: 12, versao: 2 });
    assert.equal(paths[0].path, '/operacoes/VIAGEM/42/minha');
    assert.equal(paths[0].options.signal, signal);
    assert.equal(paths[0].options.headers['Cache-Control'], 'no-store');
    assert.equal(service.mensagemMinhaOperacao(result), 'Aguardando embarque · parada 3 no roteiro.');
    assert.equal(service.mensagemMinhaOperacao({ ...result, ordem: 1 }), 'Aguardando embarque · parada 1 no roteiro.');
    assert.match(service.mensagemMinhaOperacao({ ...result, estado: 'EMBARCADO' }), /na van/);
    assert.match(service.mensagemMinhaOperacao({ ...result, estado: 'NAO_EMBARCOU' }), /Não embarcou/);
    assert.match(service.mensagemMinhaOperacao({ ...result, estado: 'DESEMBARCADO' }), /Desembarque/);
});

test('private passenger operation handles no authorization, trip changes and malformed contracts safely', async () => {
    for (const response of [
        new Response('', { status: 404 }),
        Response.json({ id: 1, estado: 'AGUARDANDO', ordem: -1, paradaId: null, versao: 0 }),
        Response.json({ id: 1, estado: 'UNKNOWN', ordem: 1, paradaId: null, versao: 0 }),
    ]) {
        const service = load('src/services/passageiroHome.ts', { '../config/api': {
            apiFetch: async () => response, readApiJson: value => value.json(), readApiError: async () => Error('negado'),
        } });
        if (response.status === 404) assert.equal(await service.fetchMinhaOperacao(72), null);
        else await assert.rejects(service.fetchMinhaOperacao(72), /não confirmou/);
    }
    const denied = load('src/services/passageiroHome.ts', { '../config/api': {
        apiFetch: async () => new Response('', { status: 403 }), readApiJson: value => value.json(), readApiError: async () => Error('Sem autorização'),
    } });
    await assert.rejects(denied.fetchMinhaOperacao(73), /Sem autorização/);
    await assert.rejects(denied.fetchMinhaOperacao(0), /inválida/);
});

test('passenger queue uses the current authorized trip, supports legacy 404 and never falls back on denial', async () => {
    const paths = [];
    const signal = new AbortController().signal;
    let payload = { viagemId: 42, estado: 'AGUARDANDO', ordem: 4, paradasAntes: 2, proximo: false };
    let status = 200;
    const service = load('src/services/passageiroHome.ts', { '../config/api': {
        apiFetch: async (path, options) => {
            paths.push(path);
            assert.equal(options.signal, signal);
            assert.equal(options.headers['Cache-Control'], 'no-store');
            if (path.endsWith('/minha')) return Response.json({ id: 1, ordem: 4, versao: 0, paradaId: null, estado: 'AGUARDANDO' });
            if (status === 0) throw Error('offline');
            return Response.json(payload, { status });
        },
        readApiJson: response => response.json(),
        readApiError: async response => Error(String(response.status)),
    } });
    const mensagem = async () => service.mensagemMinhaOperacao(await service.fetchMinhaPosicao(42, signal));
    assert.equal(await mensagem(), 'Faltam 2 paradas antes da sua.');
    payload = { ...payload, paradasAntes: 1 };
    assert.equal(await mensagem(), 'Falta 1 parada antes da sua.');
    payload = { ...payload, paradasAntes: 0, proximo: true };
    assert.equal(await mensagem(), 'Você é o próximo.');
    payload = { ...payload, estado: 'EMBARCADO', paradasAntes: null, proximo: false };
    assert.match(await mensagem(), /Embarque confirmado/);
    payload = { ...payload, viagemId: 43 };
    await assert.rejects(mensagem(), /não confirmou/);
    for (status of [401, 403, 0]) {
        const antes = paths.length;
        await assert.rejects(mensagem(), /401|403|offline/);
        assert.equal(paths.length, antes + 1);
    }
    status = 404;
    assert.match(await mensagem(), /posição na fila indisponível/);
    assert.deepEqual(paths.slice(-2), ['/operacoes/VIAGEM/42/minha/posicao', '/operacoes/VIAGEM/42/minha']);
});

// Exercise the component's hooks and event handlers without native services.
function presenceHarness({ onRegistrar = async () => true, alert = () => {} } = {}) {
    const state = [], deps = [];
    let cursor, effects;
    const react = {
        useRef(initial) { const i = cursor++; return state[i] ?? (state[i] = { current: initial }); },
        useState(initial) {
            const i = cursor++;
            if (!(i in state)) state[i] = initial;
            return [state[i], value => { state[i] = value; }];
        },
        useEffect(effect, next) {
            const i = cursor++;
            if (!deps[i] || next.some((value, j) => !Object.is(value, deps[i][j]))) effects.push(effect);
            deps[i] = next;
        },
    };
    const element = (type, props) => ({ type, props });
    const theme = load('src/styles/theme.ts', {}).theme;
    const { SeletorPresenca } = load('src/components/passageiro/SeletorPresenca.tsx', {
        '../../contexts/AppAlertContext': { useAppAlert: () => ({ alert }) },
        react, 'react/jsx-runtime': { jsx: element, jsxs: element },
        '@expo/vector-icons': { Ionicons: 'Icon' },
        'react-native': { StyleSheet: { create: x => x }, Alert: {}, View: 'View', Text: 'Text', TouchableOpacity: 'Button' },
        '../../styles/theme': { theme },
    });
    return {
        state,
        render(confirmacao, bloqueio) {
            cursor = 0; effects = [];
            const tree = SeletorPresenca({ confirmacao, enderecos: [], onRegistrar, bloqueio });
            effects.forEach(effect => effect());
            return tree;
        },
    };
}

function buttons(node, found = []) {
    if (!node || typeof node !== 'object') return found;
    if (node.type === 'Button') found.push(node);
    for (const child of [node.props?.children].flat(Infinity)) buttons(child, found);
    return found;
}

test('presence draft survives polling, including changed server data; cancel restores saved values', () => {
    const h = presenceHarness();
    const saved = { status: 'IDA', enderecoIda: { id: 10 }, enderecoVolta: null };
    h.render(saved);
    buttons(h.render(saved))[0].props.onPress(); // Alterar confirmação
    buttons(h.render(saved))[2].props.onPress(); // Ambos
    assert.equal(h.state[1], 'AMBOS');
    const changed = { ...saved, status: 'VOLTA', enderecoVolta: { id: 20 } };
    h.render(changed);
    assert.equal(h.state[0], true);
    assert.equal(h.state[1], 'AMBOS');
    const tree = h.render({ ...changed });
    assert.equal(buttons(tree).find(button => button.props.accessibilityLabel === 'Ambos').props.accessibilityState.checked, true);
    buttons(tree).at(-1).props.onPress(); // Cancelar
    h.render(changed);
    assert.equal(h.state[1], 'VOLTA');
    assert.equal(h.state[3], 20);
});

test('first presence selection survives a polling result without confirmation', () => {
    const h = presenceHarness();
    h.render(null);
    buttons(h.render(null))[0].props.onPress();
    h.render(null);
    assert.equal(h.state[1], 'IDA');
    h.render({ status: 'VOLTA', enderecoIda: null, enderecoVolta: null });
    assert.equal(h.state[1], 'IDA');
});

test('limpeza de presença exige confirmação, bloqueia toque repetido e mantém dados se falhar', async () => {
    let dialog, calls=0, finish;
    const h=presenceHarness({alert:(...args)=>{dialog=args;},onRegistrar:async status=>{assert.equal(status,'LIMPAR');calls++;return new Promise(resolve=>{finish=resolve;});}});
    const saved={status:'IDA',enderecoIda:{id:10,apelido:'Ponto de teste'},enderecoVolta:null};
    const open=()=>buttons(h.render(saved)).find(b=>b.props.accessibilityLabel==='Limpar confirmação de hoje').props.onPress();
    open();assert.equal(calls,0);const confirm=dialog[2].find(b=>b.text==='Limpar').onPress;
    const first=confirm();await confirm();assert.equal(calls,1);finish(false);await first;
    assert.ok(elements(h.render(saved)).some(n=>n.props?.children==='Ponto de teste'));
    open();const last=dialog[2].find(b=>b.text==='Limpar').onPress();finish(true);await last;h.render(null);assert.equal(h.state[1],'');
});

test('resumo da presença exibe somente os sentidos confirmados mesmo se API preserva endereços antigos', () => {
    const h=presenceHarness(),saved={enderecoIda:{id:10},enderecoVolta:{id:20}};
    const texts=status=>elements(h.render({...saved,status})).map(n=>n.props?.children).filter(x=>typeof x==='string');
    assert.ok(!texts('NAO_VOU').includes('Embarque na ida'));assert.ok(!texts('NAO_VOU').includes('Desembarque na volta'));
    assert.ok(!texts('VOLTA').includes('Embarque na ida'));assert.ok(texts('VOLTA').includes('Desembarque na volta'));
});

function alertHarness() {
    const events = {};
    const render = componentHarness('src/contexts/AppAlertContext.tsx', 'AppAlertProvider', {
        'expo-router': { useFocusEffect() {} },
        'react-native': {
            StyleSheet: { create: value => value }, Text: 'Text', View: 'View', Pressable: 'Button', ScrollView: 'Scroll',
            AppState: { currentState: 'active', addEventListener: (_, callback) => { events.state = callback; return { remove() {} }; } },
            BackHandler: { addEventListener: (_, callback) => { events.back = callback; return { remove() {} }; } },
        },
    });
    const tree = render({ children: null });
    return { render: () => render({ children: null }), host: tree.props.value, events };
}

test('in-app alerts queue messages, preserve destructive actions and ignore detached owners', () => {
    const h = alertHarness();
    const owner = {};
    let active = true, calls = 0;
    h.host.show({ owner, valid: () => active, title: 'Delete', buttons: [{ text: 'Delete', style: 'destructive', onPress: () => calls++ }] });
    h.host.show({ owner: {}, valid: () => true, title: 'Next' });
    let tree = h.render();
    const button = elements(tree).find(node => node.type === 'Button' && node.props.accessibilityRole === 'button');
    assert.equal(elements(tree).some(node => node.props?.children === 'Delete'), true);
    active = false;
    button.props.onPress();
    button.props.onPress();
    assert.equal(calls, 0);
    tree = h.render();
    assert.equal(elements(tree).some(node => node.props?.children === 'Next'), true);
    h.events.state('background');
    assert.equal(elements(h.render()).some(node => node.props?.children === 'Next'), false);
});

test('in-app alert honors noncancelable back and removes all messages belonging to a closed screen', () => {
    const h = alertHarness();
    const owner = {};
    let dismissed = 0;
    h.host.show({ owner, valid: () => true, title: 'Required', options: { cancelable: false, onDismiss: () => dismissed++ } });
    h.render();
    assert.equal(h.events.back(), true);
    assert.equal(elements(h.render()).some(node => node.props?.children === 'Required'), true);
    assert.equal(dismissed, 0);
    h.host.remove(owner);
    assert.equal(elements(h.render()).some(node => node.props?.children === 'Required'), false);
});

function navigationLocationHarness({ before, permission = { granted: true }, enabled = true, active = () => true } = {}) {
    let requests = 0, reads = 0;
    const module = load('src/services/navigationLocation.ts', {
        'react-native': { Platform: { OS: 'android' } },
        './motorNavegacao': {},
        'expo-location': {
            getForegroundPermissionsAsync: async () => { reads++; return before ?? permission; },
            requestForegroundPermissionsAsync: async () => { requests++; return permission; },
            hasServicesEnabledAsync: async () => enabled,
        },
    });
    return { run: (ask = true) => module.ensureNavigationLocation(active, ask), counts: () => [reads, requests] };
}

test('localização solicita as permissões na primeira autorização e distingue precisão aproximada', async () => {
    const h = navigationLocationHarness({
        before: { granted: false, canAskAgain: true },
        permission: { granted: true, android: { accuracy: 'coarse' } },
    });
    assert.equal(await h.run(), 'aproximada');
    assert.deepEqual(h.counts(), [1, 1]);
});

test('localização distingue bloqueio, recusa, serviços desligados e tela desmontada', async () => {
    const blocked = navigationLocationHarness({ permission: { granted: false, canAskAgain: false } });
    await assert.rejects(blocked.run(), error => error.reason === 'blocked');
    assert.deepEqual(blocked.counts(), [1, 0]);
    const denied = navigationLocationHarness({ permission: { granted: false, canAskAgain: true } });
    await assert.rejects(denied.run(false), error => error.reason === 'denied');
    assert.deepEqual(denied.counts(), [1, 0]);
    await assert.rejects(navigationLocationHarness({ enabled: false }).run(), error => error.reason === 'services');
    const detached = navigationLocationHarness({ active: () => false });
    assert.equal(await detached.run(), null);
    assert.deepEqual(detached.counts(), [0, 0]);
});


test('address search uses one field and passes approximate streets to the map without requiring a house number', async () => {
    const item = { id: 'street', nome: 'Rua Central', rua: 'Rua Central', numero: '', bairro: '', latitude: -8, longitude: -35, precisao: 'aproximada' };
    const changes = [];
    const render = componentHarness('src/components/EnderecoSearchInput.tsx', 'default', {
        'react-native': { StyleSheet: { create: value => value }, Text: 'Text', TextInput: 'Input', View: 'View', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner' },
        './AsyncState': { AsyncState: 'AsyncState' },
        '../services/enderecoSearch': { pesquisarEnderecos: async () => [item] },
    });
    const props = { onSelecionar: value => changes.push(value) };
    elements(render(props)).find(n => n.type === 'Input').props.onChangeText('Rua Central');
    render(props);
    await new Promise(resolve => setTimeout(resolve, 480));
    const tree = render(props);
    elements(tree).find(n => n.props.accessibilityLabel === item.nome).props.onPress();
    const selected = render(props);
    assert.equal(elements(selected).filter(n => n.type === 'Input').length, 1);
    assert.equal(changes.at(-1), item);
    render.unmount();
});

test('address search keeps provider attribution visible and can refine a number', async () => {
    const changes = [], precisao = {...enderecoFixture, numero:'12', precisao:'endereco'};
    const render = componentHarness('src/components/EnderecoSearchInput.tsx', 'default', {
        'react-native': { StyleSheet: { create: v=>v }, Text:'Text', TextInput:'Input', View:'View',
            ScrollView:'Scroll', TouchableOpacity:'Button', ActivityIndicator:'Spinner' },
        './AsyncState': { AsyncState: 'AsyncState' },
        '../services/enderecoSearch': { pesquisarEnderecos: async () => [enderecoFixture],
            localizarNumero: async (base, numero) => { assert.equal(base,enderecoFixture); assert.equal(numero,'12'); return precisao; } },
    });
    const props = {onSelecionar:p=>changes.push(p)};
    elements(render(props)).find(n=>n.type==='Input').props.onChangeText('Rua Central');
    render(props);
    await new Promise(resolve=>setTimeout(resolve,480));
    const lista = elements(render(props));
    assert.deepEqual(lista.filter(n=>n.props.accessibilityRole==='link').map(n=>n.props.children), ['Geoapify','OpenStreetMap']);
    lista.find(n=>n.props.accessibilityLabel===enderecoFixture.nome).props.onPress();
    elements(render(props)).find(n=>n.props.accessibilityLabel==='Número do imóvel').props.onChangeText('12');
    elements(render(props)).find(n=>n.props.accessibilityLabel==='Número do imóvel').props.onSubmitEditing();
    await new Promise(setImmediate);
    assert.equal(changes.at(-1),precisao);
    assert.equal(elements(render(props)).filter(n=>n.props.accessibilityRole==='link').length,2);
    render.unmount();
});

function addressMapHarness(changes, saved = true) {
    const render = componentHarness('src/components/EnderecoMapaPicker.tsx', 'default', {
        '@rnmapbox/maps': { __esModule: true, default: { MapView: 'Map', Camera: 'Camera', PointAnnotation: 'Pin', StyleURL: { Dark: 'dark' }, setAccessToken() {} } },
        '../services/location': { getCurrentCoordinates: async () => {
            if (saved) assert.fail('saved location must not request GPS');
            throw Error('GPS desligado');
        } },
        'react-native': { ScrollView: 'Scroll', StyleSheet: { create: value => value }, Text: 'Text', TextInput:'Input', View: 'View',
            TouchableOpacity: 'Button', ActivityIndicator: 'Spinner' },
        './EnderecoSearchInput': { __esModule: true, default: 'Search' },
        './MapMarker': { __esModule: true, default: 'Marker' },
    });
    const props = { localizacaoInicial: saved ? { latitude: -8, longitude: -35 } : null, onChange: value => changes.push(value) };
    return { render: () => render(props), unmount: () => render.unmount() };
}

test('street result never becomes a saved residential point until the user marks the map', () => {
    const changes = [], h = addressMapHarness(changes);
    const street = { id: 'street', nome: 'Rua Central', rua: 'Rua Central', numero: '', bairro: '', latitude: -8.1, longitude: -35.1, precisao: 'aproximada' };
    elements(h.render()).find(n => n.type === 'Search').props.onSelecionar(street);
    assert.equal(changes.at(-1), null);
    elements(h.render()).find(n => n.type === 'Map').props.onPress({ geometry: { type: 'Point', coordinates: [-35.123, -8.456] } });
    assert.equal(changes.at(-1).latitude, -8.456);
    assert.equal(changes.at(-1).longitude, -35.123);
    assert.equal(changes.at(-1).precisao, 'manual');
    assert.equal(changes.at(-1).nome, street.nome);
    const pin = elements(h.render()).find(n => n.type === 'Pin' && n.props.draggable);
    pin.props.onDragEnd({ geometry: { coordinates: [-35.2, -8.3] } });
    assert.equal(changes.at(-1).latitude, -8.3);
    h.unmount();
});

test('manual address works with no GPS or provider and invalid coordinates are ignored', () => {
    const changes = [], h = addressMapHarness(changes, false);
    assert.equal(changes.length, 0);
    elements(h.render()).find(n => n.type === 'Map').props.onPress({ geometry: { type: 'Point', coordinates: [-35.2, -8.3] } });
    assert.equal(changes.at(-1), null);
    elements(h.render()).find(n => n.props.accessibilityLabel === 'Endereço manual').props.onChangeText('Rua Exemplo, 12');
    elements(h.render()).find(n => n.type === 'Button' && n.props.children?.props?.children === 'Usar endereço digitado').props.onPress();
    assert.equal(changes.at(-1).precisao,'manual');
    assert.equal(changes.at(-1).nome,'Rua Exemplo, 12');
    assert.equal(changes.at(-1).latitude,-8.3);
    elements(h.render()).find(n => n.type === 'Search').props.onSelecionar(null);
    assert.equal(changes.at(-1), null);
    const count = changes.length;
    elements(h.render()).find(n => n.type === 'Map').props.onPress({ geometry: { type: 'Point', coordinates: [999, NaN] } });
    assert.equal(changes.length, count);
    h.unmount();
});


test('even a precise NUMBER response requires explicit confirmation in the map picker', () => {
    const changes = [], h = addressMapHarness(changes);
    const point = {...enderecoFixture, numero:'12', precisao:'endereco'};
    elements(h.render()).find(n => n.type === 'Search').props.onSelecionar(point);
    assert.equal(changes.at(-1),null);
    elements(h.render()).find(n => n.props.accessibilityLabel === 'Confirmar ponto mostrado no mapa').props.onPress();
    assert.equal(changes.at(-1).numero,'12');
    assert.equal(changes.at(-1).precisao,'manual');
    h.unmount();
});

test('map save verifies coordinates and rejects a success response for a different or incomplete turma', async () => {
    let data = { id: 7, origemLatitude: -8, origemLongitude: -35 };
    const requests = [];
    const service = load('src/services/turmas.ts', { '../config/api': { apiRequest: async (path, options) => { requests.push({path, options}); return data; } } });
    const point = { nome: 'Garagem', latitude: -8, longitude: -35 };
    assert.equal((await service.salvarPontoTurma('1','7','ORIGEM',point)).id, 7);
    assert.deepEqual(JSON.parse(requests[0].options.body), { origemNome: 'Garagem', origemLatitude: -8, origemLongitude: -35 });
    for (const invalid of [{ id: 8, origemLatitude: -8, origemLongitude: -35 }, { id: 7 }, { id: 7, origemLatitude: -8.1, origemLongitude: -35 }]) {
        data = invalid;
        await assert.rejects(service.salvarPontoTurma('1','7','ORIGEM',point), /não confirmou/);
    }
});

test('empty map save response is verified by reading the authorized driver list', async () => {
    const paths = [];
    const service = load('src/services/turmas.ts', { '../config/api': { apiRequest: async (path, options) => {
        paths.push(path); return options ? null : [{ id: 7, destinoLatitude: -8.2, destinoLongitude: -35.3 }];
    } } });
    await service.salvarPontoTurma('1','7','DESTINO',{ nome: 'Campus', latitude: -8.2, longitude: -35.3 });
    assert.deepEqual(paths, ['/turmas/7', '/turmas/motorista/1']);
});

test('invalid map points or identities never send a save request', async () => {
    let calls=0;
    const service=load('src/services/turmas.ts',{'../config/api':{apiRequest:async()=>{calls++;}}});
    for (const point of [{nome:'Campus',latitude:NaN,longitude:-35},{nome:'Campus',latitude:-8,longitude:181},{nome:'',latitude:-8,longitude:-35}]) {
        await assert.rejects(service.salvarPontoTurma('1','7','DESTINO',point));
    }
    await assert.rejects(service.salvarPontoTurma('null','7','DESTINO',{nome:'Campus',latitude:-8,longitude:-35}));
    assert.equal(calls,0);
});

test('NUMBER uses structured fields and accepts only a matching precise address', async () => {
    const calls = [];
    const precise = {...enderecoFixture, id:'number', numero:'12', precisao:'endereco'};
    const service = addressService(async (_, options) => {
        calls.push(JSON.parse(options.body));
        return Response.json({results:[
            {...precise,id:'wrong',cidade:'Outra Cidade'}, enderecoFixture, precise,
        ]});
    });
    assert.equal((await service.pesquisarEnderecos('Rua Central 12')).find(r=>r.id==='number').precisao,'aproximada');
    assert.equal((await service.localizarNumero(enderecoFixture,'12')).id,'number');
    assert.deepEqual(calls[1],{mode:'NUMBER',query:'Rua Central, 12, Cidade Exemplo',
        base:{rua:'Rua Central',numero:'12',cidade:'Cidade Exemplo'}});
    await assert.rejects(service.localizarNumero(enderecoFixture,'13'), /não localizado/);
    await assert.rejects(service.localizarNumero(enderecoFixture,'S/N'), /válido/);
});

test('seats require a positive integer and invalid values never make a request', async () => {
    let calls=0;
    const service=load('src/services/turmas.ts',{'../config/api':{apiRequest:async()=>{calls++;},apiFetch:async()=>{calls++;}}});
    for (const text of ['', '0', '-1', '1.5', '1e2', '2147483648', 'NaN']) assert.throws(()=>service.lerAssentos(text));
    assert.equal(service.lerAssentos('12'),12);
    for(const capacity of [0,-1,1.5,NaN,Infinity,'12',null]) {
        await assert.rejects(service.criarTurma('1','A','Noite',capacity));
        await assert.rejects(service.atualizarTurma('7','A','Noite',capacity));
    }
    assert.equal(calls,0);
});

test('different turmas persist their own seat counts and edits target only the chosen turma', async () => {
    const requests=[];
    const service=load('src/services/turmas.ts',{'../config/api':{
        apiRequest:async(path,options)=>{requests.push({path,body:JSON.parse(options.body)}); return {id:requests.length,...JSON.parse(options.body)};},
        apiFetch:async(path,options)=>{requests.push({path,body:JSON.parse(options.body)}); return new Response(null,{status:204});}
    }});
    const a=await service.criarTurma('1','A','Noite',12), b=await service.criarTurma('1','B','Manhã',18);
    assert.equal(a.capacidade,12);assert.equal(b.capacidade,18);
    await service.atualizarTurma(a.id,'A','Noite',15);
    assert.equal(requests[2].path,'/turmas/1'); assert.equal(requests[2].body.capacidade,15); assert.equal(b.capacidade,18);
});

test('occupancy reads authenticated API values and distinguishes legacy unconfigured capacity', async () => {
    let data={capacidade:12,ocupados:9,disponiveis:3,configurada:true};
    const paths=[];
    const service=load('src/services/turmas.ts',{'../config/api':{apiRequest:async path=>{paths.push(path);return data;}}});
    assert.equal((await service.consultarVagasTurma(7)).disponiveis,3);
    assert.equal(paths[0],'/turmas/7/vagas');
    data={capacidade:null,ocupados:9,disponiveis:null,configurada:false};
    assert.equal((await service.consultarVagasTurma(7)).disponiveis,null);
    data={capacidade:12,ocupados:9,disponiveis:10,configurada:true};
    await assert.rejects(service.consultarVagasTurma(7),/inconsistente/);
});


function rotaPublicaFixture(extra={}) {
    return {id:9,turmaId:7,nome:'Campus',cidade:'Caruaru',categoria:'UNIVERSITARIA',modo:'FIXA',origemNome:'Terminal',origemLatitude:-8.2,origemLongitude:-35.9,
        destinoNome:'Campus',destinoLatitude:-8.3,destinoLongitude:-36,dias:['MONDAY'],horarioIda:'07:00',horarioVolta:null,descricao:null,regiao:null,campus:null,
        publicada:false,ativa:true,vagas:{capacidade:12,ocupados:0,disponiveis:12,configurada:true},paradas:[],...extra};
}
test('public route parser only keeps permitted fields and rejects invalid coordinates and vacancies',()=>{
    const service=load('src/services/rotasPublicas.ts',{'../config/api':{}});
    const parsed=service.parseRotaPublica(rotaPublicaFixture({telefone:'private',passageiros:[{nome:'secret'}],gps:{latitude:-8}}));
    assert.equal('telefone' in parsed,false);assert.equal('passageiros' in parsed,false);assert.equal('gps' in parsed,false);
    assert.throws(()=>service.parseRotaPublica(rotaPublicaFixture({origemLatitude:NaN})));
    assert.throws(()=>service.parseRotaPublica(rotaPublicaFixture({vagas:{capacidade:12,ocupados:2,disponiveis:12,configurada:true}})));
});
test('public route service rejects swapped stop order and verifies the coordinates before accepting success',async()=>{
    const pontos=[{id:1,nome:'A',latitude:-8.21,longitude:-35.91,horario:null},{id:2,nome:'B',latitude:-8.22,longitude:-35.92,horario:null}];
    let data=rotaPublicaFixture({paradas:pontos});const requests=[];
    const service=load('src/services/rotasPublicas.ts',{'../config/api':{apiRequest:async(path,options)=>{requests.push({path,options});return data;}}});
    await service.salvarParadasPublicas(9,pontos);assert.equal(requests[0].path,'/rotas-publicas/9/paradas');
    data=rotaPublicaFixture({paradas:[pontos[1],pontos[0]]});await assert.rejects(service.salvarParadasPublicas(9,pontos),/não confirmou/);
    data=rotaPublicaFixture({origemLatitude:-8.4});await assert.rejects(service.salvarRotaPublica(9,rotaPublicaFixture()),/não confirmou/);
});
test('public route service never sends invalid identity or unconfirmed geographic points',async()=>{
    let calls=0;const service=load('src/services/rotasPublicas.ts',{'../config/api':{apiRequest:async()=>{calls++;}}});
    await assert.rejects(service.buscarRotaPublica('../1'));
    await assert.rejects(service.salvarRotaPublica(null,rotaPublicaFixture({destinoLatitude:NaN})));
    await assert.rejects(service.salvarParadasPublicas(9,[{id:null,nome:'Rua',latitude:999,longitude:-35}]));
    assert.equal(calls,0);
});
test('urban route editor keeps map choices in the draft and saves ordered stops through the API',async()=>{
    const {harness,press,input,point,tick,nodes}=require('./helpers/rotasPublicas.cjs');const h=harness();
    input(h,'Nome da rota','Campus');input(h,'Cidade de operação','Caruaru');press(h,'Continuar');
    point(h,'Escolher origem','Terminal',-8.2,-35.9);point(h,'Escolher destino','Campus',-8.3,-36);press(h,'Continuar');
    point(h,'Adicionar parada no mapa','Parada',-8.25,-35.95);press(h,'Ajustar parada 1');input(h,'Nome da parada 1','Ponto confirmado');
    assert.equal(h.writes.length,0);press(h,'Continuar');
    nodes(h.tree()).find(n=>n.props?.accessibilityLabel==='Segunda').props.onPress();
    nodes(h.tree()).find(n=>n.props?.label==='Horário de ida').props.onChange('07:00');press(h,'Continuar');h.tree();await tick();
    press(h,'Turma operacional');press(h,'Salvar rota pública');await tick();
    assert.equal(h.writes.length,2);assert.equal(h.writes[0].data.origemNome,'Terminal');
    assert.equal(h.writes[1].paradas[0].nome,'Ponto confirmado');assert.equal(h.published.length,0);h.unmount();
});

test('tunnel bypass is restricted to development and stripped from release requests', async () => {
    for (const environment of ['development', 'staging', 'production']) {
        let sent;
        const api = load('src/config/api.ts', {
            './config': { API_URL: 'https://app.loca.lt' },
            './firebase': { auth: { authStateReady: async () => {}, currentUser: { getIdToken: async () => 'token' } } },
        }, { process: { env: { EXPO_PUBLIC_APP_ENV: environment } }, fetch: async (_url, options) => { sent = options.headers; return new Response('{}'); } });
        await api.apiFetch('/turmas', { headers: { 'Bypass-Tunnel-Reminder': 'true' } });
        assert.equal(sent.get('Bypass-Tunnel-Reminder'), environment === 'development' ? 'true' : null);
    }
});

test('remoção de passageiro usa somente turma e vínculo válidos e aceita 204 sem JSON',async()=>{
 let calls=0,status=204,lastPath;const api={apiFetch:async path=>{calls++;lastPath=path;return new Response(null,{status});},readApiError:async()=>Object.assign(Error('Sem permissão'),{status:403})};
 const service=load('src/services/motoristaHome.ts',{'../config/api':api,'./turmas':{},'./catalogo':load('src/services/catalogo.ts',{'../config/api':{}})});
 await assert.rejects(service.removerPassageiroTurma(0,7));await assert.rejects(service.removerPassageiroTurma(7,-1));assert.equal(calls,0);await service.removerPassageiroTurma(7,8);assert.equal(lastPath,'/turmas/7/alunos/8');status=403;await assert.rejects(service.removerPassageiroTurma(7,8),e=>e.status===403);
});

test('presença em viagem ativa mantém resumo, fecha rascunho e bloqueia confirmação de limpeza antiga', async () => {
    let dialog, calls=0;
    const h=presenceHarness({alert:(...args)=>{dialog=args;},onRegistrar:async()=>{calls++;return true;}});
    const saved={status:'IDA',enderecoIda:{id:10,apelido:'Ponto confirmado'},enderecoVolta:null};
    h.render(saved);
    buttons(h.render(saved)).find(b=>b.props.accessibilityLabel==='Limpar confirmação de hoje').props.onPress();
    const confirmar=dialog[2].find(b=>b.text==='Limpar').onPress;
    buttons(h.render(saved))[0].props.onPress();
    h.render(saved);
    const bloqueada=h.render(saved,'A viagem está em andamento.');
    assert.equal(buttons(bloqueada).length,0);
    assert.ok(elements(bloqueada).some(n=>n.props?.children==='Ponto confirmado'));
    assert.ok(elements(bloqueada).some(n=>n.props?.children==='A viagem está em andamento.'));
    await confirmar();assert.equal(calls,0);
    assert.equal(buttons(h.render(null,'Aguardando estado oficial.')).length,0);
    assert.ok(buttons(h.render(saved)).length>0);
});

 test('presença usa opções claras, resumo compacto e preserva os quatro estados',()=>{
 const h=presenceHarness();h.render(null);const form=h.render(null);
 const radios=buttons(form).filter(b=>b.props.accessibilityRole==='radio');
 assert.deepEqual(radios.map(b=>b.props.accessibilityLabel),['Ida','Volta','Ambos','Não vou']);
 assert.ok(elements(form).some(n=>n.props?.children==='Ida e volta'));
 const saved={status:'AMBOS',enderecoIda:{id:1,apelido:'Casa'},enderecoVolta:{id:2,apelido:'Trabalho'}};
 h.render(saved);const resumo=h.render(saved);assert.ok(elements(resumo).some(n=>n.props?.children==='Registrada'));
 assert.ok(elements(resumo).some(n=>n.props?.children==='Casa'));assert.ok(elements(resumo).some(n=>n.props?.children==='Trabalho'));
 assert.equal(buttons(resumo).length,2);
 assert.equal(buttons(h.render(saved,'Viagem ativa')).length,0);
 });

test('definitive auth invalidation stops GPS immediately and clears the authenticated profile',async()=>{
    let stopped=0;const gps=()=>{stopped++;return Promise.resolve();};
    const h=sessionHarness({userId:'25',firebaseUid:'firebase-ana'},null,null,gps);
    await h.emit({uid:'firebase-ana'});
    const generation=h.render().sessionGeneration;
    h.expire();assert.equal(stopped,1);assert.equal(h.render().user.id,null);
    assert.ok(h.render().sessionGeneration>generation);
    await new Promise(setImmediate);assert.equal(h.signOutCalls,1);assert.equal(h.storage.has('userId'),false);
});

test('signIn não vincula perfil antigo à conta nova entre a consulta e a confirmação',async()=>{
    const h=sessionHarness();
    await h.emit(null);await h.emit({uid:'firebase-ana'});
    const old=h.getSession();
    await h.emit({uid:'firebase-b'});
    await assert.rejects(h.render().signIn(h.sessionUser,old),e=>e.kind==='session');
    assert.equal(h.render().user.id,null);assert.equal(h.storage.has('userId'),false);
});
test('perfil de login exige UID e geração correspondentes antes de acessar a API',async()=>{
    const auth={currentUser:{uid:'firebase-a',getIdToken:async()=> 'synthetic-a'},authStateReady:async()=>{}};
    let calls=0;const api=load('src/config/api.ts',{'./config':{API_URL:'https://api.example.invalid'},'./firebase':{auth}},{fetch:async()=>{calls++;return Response.json({id:25,tipo:'PASSAGEIRO'});}});
    const service=load('src/services/session.ts',{'../config/api':api});
    const owner=api.getApiSession();
    await assert.rejects(service.fetchSessionUser('firebase-b',owner),e=>e.kind==='session');assert.equal(calls,0);
    assert.equal((await service.fetchSessionUser('firebase-a',owner)).id,'25');assert.equal(calls,1);
    auth.currentUser={uid:'firebase-b',getIdToken:async()=> 'synthetic-b'};
    await assert.rejects(service.fetchSessionUser('firebase-a',owner),e=>e.kind==='session');assert.equal(calls,1);
});

test('resumo de partida detecta troca de passageiros mesmo com totais iguais',()=>{
 const m=load('src/services/motoristaHome.ts',{'../config/api':{},'./catalogo':{},'./turmas':{}});
 const a=[{id:1,nome:'A',status:'IDA'},{id:2,nome:'B',status:'NAO_VOU'}];
 const b=[{...a[0],status:'NAO_VOU'},{...a[1],status:'IDA'}];
 assert.equal(m.resumoPresencas(a).ida,1);
 assert.equal(m.resumoPresencas(b).ida,1);
 assert.equal(m.resumoPresencas([{id:3,nome:'C'}]).pendentes,1);
 assert.equal(m.assinaturaPresencas(a),m.assinaturaPresencas([...a].reverse()));
 assert.notEqual(m.assinaturaPresencas(a),m.assinaturaPresencas(b));
});
