const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const script = path.resolve(__dirname, '../scripts/validar-google-oauth.cjs');
const fake = {
  project_info: { project_id: 'bevans-auth' },
  client: [{ client_info: { android_client_info: { package_name: 'com.bevans.app' } }, oauth_client: [
    { client_type: 1, android_info: { package_name: 'com.bevans.app', certificate_hash: 'aabbcc' } },
    { client_type: 3, client_id: 'test-web-client' },
  ] }],
};
function validate(config, webId = 'test-web-client', apkDigest = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bevans-oauth-test-'));
  try {
    const file = path.join(dir, 'firebase.json');
    fs.writeFileSync(file, JSON.stringify(config));
    const apk = path.join(dir, 'app.apk');
    const fakeSigner = path.join(dir, 'apksigner');
    if (apkDigest !== null) {
      fs.writeFileSync(apk, 'fixture');
      fs.writeFileSync(fakeSigner, `#!/bin/sh\nprintf 'Signer #1 certificate SHA-1 digest: %s\\n' '${apkDigest}'\n`, { mode: 0o755 });
    }
    return spawnSync(process.execPath, [script], {
      env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH, GOOGLE_SERVICES_JSON: file, EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: webId, BEVANS_VERIFY_APK: apkDigest === null ? '' : apk },
      encoding: 'utf8', timeout: 5000,
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
test('aceita clientes Android e Web do mesmo projeto e pacote', () => {
  const r = validate(fake);
  assert.equal(r.status, 0, r.stderr);
});
test('rejeita OAuth Web diferente do arquivo Firebase', () => {
  const r = validate(fake, 'wrong-web-client');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Web Client ID não corresponde/);
});
test('rejeita projeto Firebase diferente', () => {
  const r = validate({ ...fake, project_info: { project_id: 'outro-projeto' } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /projeto Firebase diferente/);
});
test('rejeita cliente Android sem pacote correto', () => {
  const config = structuredClone(fake);
  config.client[0].oauth_client[0].android_info.package_name = 'com.outro.app';
  const r = validate(config);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /cliente OAuth Android ausente/);
});
test('rejeita configuração sem client ID Web', () => {
  const r = validate(fake, '');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /defina EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID/);
});

test('rejeita APK com certificado diferente do cadastrado no Firebase', () => {
  const r = validate(fake, 'test-web-client', 'ddeeff');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /SHA-1 do certificado APK não corresponde/);
});
test('aceita APK cujo certificado coincide com o Firebase', () => {
  const r = validate(fake, 'test-web-client', 'aabbcc');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /SHA-1 confere com Firebase/);
});

