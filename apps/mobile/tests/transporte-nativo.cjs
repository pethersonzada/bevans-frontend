const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
test('Expo instalado aplica redirect:error antes de iniciar a chamada OkHttp',()=>{
 const expoRoot=path.dirname(require.resolve('expo/package.json'));
 const native=fs.readFileSync(path.join(expoRoot,'android/src/main/java/expo/modules/fetch/NativeRequest.kt'),'utf8');
 assert.match(native,/requestInit\.redirect\s*!=\s*NativeRequestRedirect\.FOLLOW/);
 assert.match(native,/followRedirects\(false\)/);
 assert.match(native,/followSslRedirects\(false\)/);
 assert.ok(native.indexOf('followRedirects(false)')<native.indexOf('newCall('));
 const api=fs.readFileSync('src/config/api.ts','utf8');
 assert.match(api,/import \{fetch as expoFetch\} from 'expo\/fetch'/);
 assert.equal((api.match(/requisitarHTTP\(transporteNativo,/g)||[]).length,2);
 const radar=fs.readFileSync('src/config/radarStream.ts','utf8');
 assert.match(radar,/requisitarHTTP\(streamingFetch/);
});
