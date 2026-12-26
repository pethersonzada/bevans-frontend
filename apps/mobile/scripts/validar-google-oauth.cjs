#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const configPath = process.env.GOOGLE_SERVICES_JSON;
const webId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const fail = msg => { console.error(`OAuth Google: ${msg}`); process.exitCode = 1; };
if (!configPath) fail('defina GOOGLE_SERVICES_JSON para o arquivo Firebase do APK.');
else if (!fs.existsSync(configPath)) fail('GOOGLE_SERVICES_JSON aponta para um arquivo inexistente.');
else {
  try {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const clients = (config.client || []).filter(c => c.client_info?.android_client_info?.package_name === 'com.bevans.app');
    if (config.project_info?.project_id !== 'bevans-auth') fail('projeto Firebase diferente de bevans-auth.');
    if (clients.length !== 1) fail('pacote com.bevans.app ausente ou duplicado.');
    const oauth = clients.flatMap(c => c.oauth_client || []);
    if (!oauth.some(c => c.client_type === 1 && c.android_info?.package_name === 'com.bevans.app')) fail('cliente OAuth Android ausente.');
    if (!webId) fail('defina EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID no ambiente de build.');
    else if (!oauth.some(c => c.client_type === 3 && c.client_id === webId)) fail('Web Client ID não corresponde ao google-services.json.');
    // A configuração nativa e a dependência precisam estar presentes no build.
    const root = path.resolve(__dirname, '..');
    const appConfig = fs.readFileSync(path.join(root, 'app.config.js'), 'utf8');
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (!appConfig.includes('"@react-native-google-signin/google-signin"') ||
        !pkg.dependencies?.['@react-native-google-signin/google-signin']) {
      fail('módulo Google Sign-In ausente da configuração nativa ou das dependências.');
    }
    if (!appConfig.includes('googleServicesFile:process.env.GOOGLE_SERVICES_JSON')) {
      fail('configuração Expo não injeta google-services.json no Android.');
    }
    const apk = process.env.BEVANS_VERIFY_APK;
    if (apk) {
      if (!fs.existsSync(apk)) fail('APK para verificação não encontrado.');
      else {
        try {
          const output = execFileSync('apksigner', ['verify', '--print-certs', apk], { encoding: 'utf8', timeout: 20000 });
          const sha1 = output.match(/Signer #1 certificate SHA-1 digest: ([a-f0-9]+)/i)?.[1]?.toLowerCase();
          const expected = oauth.filter(c => c.client_type === 1).map(c => c.android_info?.certificate_hash?.toLowerCase());
          if (!sha1 || !expected.includes(sha1)) fail('SHA-1 do certificado APK não corresponde ao cliente Android Firebase.');
          else console.log('OAuth Google: assinatura APK válida e SHA-1 confere com Firebase.');
        } catch { fail('não foi possível verificar a assinatura do APK com apksigner.'); }
      }
    }
    if (!process.exitCode) console.log('OAuth Google: projeto, pacote e clientes Android/Web coerentes. Testar login real no novo APK.');
  } catch { fail('arquivo Firebase não é JSON válido.'); }
}
