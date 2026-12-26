const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/services/vincularGoogle.ts'), 'utf8');
function harness(options = {}) {
  const events = [];
  const user = { uid: 'uid-original', email: 'user@example.test', providerData: [] };
  const auth = { currentUser: user };
  let js = source.replace(/^import .*;\s*$/gm, '')
    .replace('export async function vincularGoogle(senha: string): Promise<boolean>', 'async function vincularGoogle(senha)')
    .replace('catch (error: unknown)', 'catch (error)')
    .replace('(error as { code?: unknown })?.code', 'error?.code')
    .replace("await import('@react-native-google-signin/google-signin')", 'await getGoogleModule()');
  js += '\nthis.run = vincularGoogle;';
  const context = { auth, Platform: { OS: 'android' }, process: { env: { EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web-client' } },
    EmailAuthProvider: { credential: (_email, password) => ({ password }) },
    GoogleAuthProvider: { credential: token => ({ token }) },
    reauthenticateWithCredential: async (u, credential) => { events.push('reauth'); if (credential.password !== 'correct') throw Object.assign(new Error(), {code:'auth/wrong-password'}); if(options.changeAfterReauth) auth.currentUser = {uid:'other'}; },
    linkWithCredential: async (u, credential) => { events.push(['link', u.uid, credential.token]); if(options.linkError) throw options.linkError; },
    getGoogleModule: async () => ({ GoogleSignin: { configure: () => {}, hasPlayServices: async () => true, signIn: async () => { events.push('select'); if(options.changeDuringSelect) auth.currentUser = {uid:'other'}; return options.cancel ? {type:'cancelled'} : {type:'success',data:{idToken:'google-token'}}; } }, isCancelledResponse: r => r.type === 'cancelled', isSuccessResponse: r => r.type === 'success', statusCodes:{SIGN_IN_CANCELLED:'CANCEL'} })
  };
  vm.runInNewContext(js, context);
  return {run:context.run, events};
}
test('reaunthentica e vincula credencial ao UID existente', async () => { const h=harness(); assert.equal(await h.run('correct'),true); assert.deepEqual(h.events,['reauth','select',['link','uid-original','google-token']]); });
test('senha incorreta impede seletor e vinculação', async () => { const h=harness(); await assert.rejects(h.run('wrong')); assert.deepEqual(h.events,['reauth']); });
test('cancelamento não vincula', async () => { const h=harness({cancel:true}); assert.equal(await h.run('correct'),false); assert.deepEqual(h.events,['reauth','select']); });
test('troca de sessão antes ou durante seletor impede vinculação', async () => { for (const opts of [{changeAfterReauth:true},{changeDuringSelect:true}]) { const h=harness(opts); await assert.rejects(h.run('correct')); assert.equal(h.events.some(e => Array.isArray(e) && e[0] === 'link'),false); } });
test('credencial já usada falha sem trocar de conta', async () => { const error=Object.assign(new Error('em uso'),{code:'auth/credential-already-in-use'}); const h=harness({linkError:error}); await assert.rejects(h.run('correct'),e => e === error); });
