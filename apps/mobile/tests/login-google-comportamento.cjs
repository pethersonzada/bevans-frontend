const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/services/loginGoogle.ts'), 'utf8');

function harness({ os = 'android', clientId = 'web-client-id', response = { type: 'cancelled' }, token = 'token', playServices = true, signInError = null } = {}) {
  const events = [];
  const signin = {
    configure: options => events.push(['configure', options]),
    hasPlayServices: async () => { events.push(['play-services']); if (playServices instanceof Error) throw playServices; return playServices; },
    signIn: async () => { events.push(['select-account']); if (signInError) throw signInError; return response; },
  };
  let js = source
    .replace(/^import .*;\s*$/gm, '')
    .replace('export async function entrarComGoogle()', 'async function entrarComGoogle()')
    .replace('catch (error: unknown)', 'catch (error)')
    .replace('(error as { code?: unknown })?.code', 'error?.code')
    .replace("await import('@react-native-google-signin/google-signin')", 'await getGoogleModule()');
  js += '\nthis.run = entrarComGoogle;';
  const context = {
    Platform: { OS: os },
    process: { env: { EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: clientId } },
    auth: { currentUser: null },
    GoogleAuthProvider: { credential: value => { events.push(['credential', value]); return { value }; } },
    signInWithCredential: async (_auth, credential) => { events.push(['firebase', credential.value]); return { user: { uid: 'google-uid' } }; },
    getGoogleModule: async () => ({ GoogleSignin: signin,
      isCancelledResponse: value => value.type === 'cancelled',
      isSuccessResponse: value => value.type === 'success',
      statusCodes: { SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED' } }),
  };
  vm.runInNewContext(js, context, { filename: 'loginGoogle.ts' });
  return { run: context.run, events };
}

test('cancelamento retorna sem emitir credencial Firebase', async () => {
  const h = harness();
  assert.equal(await h.run(), null);
  assert.deepEqual(h.events.map(x => x[0]), ['configure', 'play-services', 'select-account']);
});
test('token Google valido autentica no Firebase', async () => {
  const h = harness({ response: { type: 'success', data: { idToken: 'google-token' } } });
  const result = await h.run();
  assert.equal(result.user.uid, 'google-uid');
  assert.deepEqual(h.events.map(x => x[0]), ['configure', 'play-services', 'select-account', 'credential', 'firebase']);
  assert.equal(h.events[3][1], 'google-token');
});
test('sem token ID nao autentica no Firebase', async () => {
  const h = harness({ response: { type: 'success', data: { idToken: null } } });
  await assert.rejects(h.run(), /Token Google indisponível/);
  assert.ok(!h.events.some(x => x[0] === 'firebase'));
});
test('web e OAuth ausente nao iniciam seletor', async () => {
  for (const config of [{ os: 'web' }, { clientId: '' }]) {
    const h = harness(config);
    await assert.rejects(h.run());
    assert.equal(h.events.length, 0);
  }
});

test('cancelamento nativo rejeitado nao exibe erro nem autentica', async () => {
  const h = harness({ signInError: { code: 'SIGN_IN_CANCELLED' } });
  assert.equal(await h.run(), null);
  assert.ok(!h.events.some(x => x[0] === 'firebase'));
});
test('falha nativa diferente de cancelamento continua como erro', async () => {
  const h = harness({ signInError: { code: 'PLAY_SERVICES_NOT_AVAILABLE' } });
  await assert.rejects(h.run(), e => e.code === 'PLAY_SERVICES_NOT_AVAILABLE');
  assert.ok(!h.events.some(x => x[0] === 'firebase'));
});

test('Google Play Services ausente impede seletor e Firebase', async () => {
  const h = harness({ playServices: false });
  await assert.rejects(h.run(), /Google Play Services indisponível/);
  assert.deepEqual(h.events.map(x => x[0]), ['configure', 'play-services']);
});
test('falha do Google Play Services impede autenticação', async () => {
  const h = harness({ playServices: new Error('native unavailable') });
  await assert.rejects(h.run(), /Google Play Services indisponível/);
  assert.ok(!h.events.some(x => x[0] === 'select-account'));
});

test('resposta nativa de sucesso sem data nao quebra com TypeError', async () => {
  const h = harness({ response: { type: 'success' } });
  await assert.rejects(h.run(), /Token Google indisponível/);
  assert.ok(!h.events.some(x => x[0] === 'firebase'));
});
