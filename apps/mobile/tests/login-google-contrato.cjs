const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('Google usa credencial Firebase, sem associar perfil por email', () => {
  const source = read('src/services/loginGoogle.ts');
  assert.match(source, /GoogleAuthProvider\.credential\(result\.data\.idToken\)/);
  assert.match(source, /signInWithCredential\(auth,/);
  assert.doesNotMatch(source, /fetchSignInMethodsForEmail|linkWithCredential|por-email/);
});
test('cancelamento nao cria sessao Firebase', () => {
  const source = read('src/services/loginGoogle.ts');
  assert.ok(source.indexOf('if (isCancelledResponse(result)) return null') < source.indexOf('signInWithCredential(auth,'));
});
test('login Google exige perfil backend e vinculo de UID', () => {
  const source = read('src/app/(auth)/login.tsx');
  assert.match(source, /session\.owner !== googleUser/);
  assert.match(source, /fetchSessionUser\(googleUser\.uid, session\)/);
  assert.match(source, /await signIn\(profile, session\)/);
  assert.match(source, /firebaseSignOut\(auth\)/);
  assert.match(source, /Platform\.OS === 'android'/);
  assert.match(source, /EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID/);
  assert.match(source, /error\.status === 404/);
});
test('configuracao Expo inclui modulo nativo', () => {
  const source = read('app.config.js');
  assert.match(source, /@react-native-google-signin\/google-signin/);
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.dependencies['@react-native-google-signin/google-signin']);
});

test('fluxos de login mantêm tratamento seguro de erros desconhecidos', () => {
  const source = read('src/app/(auth)/login.tsx');
  assert.match(source, /error\?\.code === 'auth\/invalid-credential'/);
  assert.match(source, /error\?\.code === 'auth\/network-request-failed'/);
});

test('formulário de senha bloqueia ações concorrentes durante OAuth', () => {
  const source = read('src/app/(auth)/login.tsx');
  assert.match(source, /loading=\{loading \|\| carregandoGoogle\}/);
  assert.match(source, /if \(enviando\.current \|\| carregandoSenha\) return/);
});
