import { test } from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL(p,import.meta.url),'utf8');
test('Android mantém identificador e recursos de plataforma',()=>{
 const config=read('../../apps/mobile/app.config.js');
 for(const token of ['com.bevans.app','expo-location','expo-notifications','expo-secure-store','@rnmapbox/maps','isAndroidBackgroundLocationEnabled','isAndroidForegroundServiceEnabled','withNavigationPip']) assert.ok(config.includes(token),token);
 const pkg=JSON.parse(read('../../apps/mobile/package.json'));
 assert.ok(pkg.dependencies['react-native']);
 assert.ok(pkg.dependencies['expo']);
});
test('Web mantém Next.js e Firebase Auth',()=>{
 const pkg=JSON.parse(read('../../apps/web/package.json'));
 assert.ok(pkg.dependencies.next);
 assert.ok(pkg.dependencies['@firebase/auth']);
});
