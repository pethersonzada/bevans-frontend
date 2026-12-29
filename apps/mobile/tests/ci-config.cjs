const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function config(env){let loads=0;const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('app.config.js','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,process:{env},require:name=>{assert.equal(name,'dotenv');return {config:()=>{loads++;}};}});return {loads,expo:exports.default.expo};}
test('credential-free CI config never explicitly loads dotenv',()=>{const r=config({EXPO_NO_DOTENV:'1'});assert.equal(r.loads,0);assert.equal(r.expo.android.googleServicesFile,undefined);assert.equal(r.expo.plugins.find(p=>Array.isArray(p)&&p[0]==='expo-notifications')[1].defaultChannel,'operacional');});
test('normal local configuration preserves dotenv loading and HTTPS release behavior',()=>{assert.equal(config({}).loads,1);assert.equal(config({EXPO_PUBLIC_APP_ENV:'staging'}).expo.android.usesCleartextTraffic,false);assert.equal(config({EXPO_PUBLIC_APP_ENV:'production'}).expo.android.usesCleartextTraffic,false);});

test('geocoding ships without direct provider endpoints or a Geoapify build secret', () => {
    const service = fs.readFileSync('src/services/enderecoSearch.ts', 'utf8');
    assert.match(service, /apiFetch\('\/geocoding\/search'/);
    assert.doesNotMatch(service, /api\.mapbox\.com|api\.geoapify\.com|permanent=true|EXPO_PUBLIC_GEOAPIFY_API_KEY/);
    const workflows = require('node:path').resolve(__dirname, '../../../.github/workflows');
    for (const name of fs.readdirSync(workflows).filter(name => name.endsWith('.yml'))) {
        assert.doesNotMatch(fs.readFileSync(require('node:path').join(workflows, name), 'utf8'), /EXPO_PUBLIC_GEOAPIFY_API_KEY/, name);
    }
});

test('GPS headless usa entry própria e plugin Android com serviço de localização em segundo plano',()=>{
    const p=require('../package.json');
    assert.equal(p.main,'index.js');
    assert.ok(p.dependencies['expo-task-manager']);
    const entry=fs.readFileSync('index.js','utf8');
    assert.ok(entry.indexOf('gpsSegundoPlano')>=0&&entry.indexOf('gpsSegundoPlano')<entry.indexOf('expo-router/entry'));
    const loc=config({EXPO_NO_DOTENV:'1'}).expo.plugins.find(p=>Array.isArray(p)&&p[0]==='expo-location');
    assert.equal(loc[1].isAndroidBackgroundLocationEnabled,true);
    assert.equal(loc[1].isAndroidForegroundServiceEnabled,true);
});

// No monorepo, somente workflows na raiz são executáveis pelo GitHub Actions.
test('workflows canônicos da raiz e ausência das cópias antigas',()=>{
 const root=require('node:path').resolve(__dirname,'../../..');
 for(const name of ['frontend','assistente-publico','web-browser','deploy-http-smoke','jornadas-reais-staging','web-quality','staging-readonly','bevans-update-release'])assert.ok(fs.existsSync(require('node:path').join(root,'.github/workflows',name+'.yml')),name);
 for(const name of ['android-preview','android-release-pair'])assert.equal(fs.existsSync(require('node:path').join(root,'.github/workflows',name+'.yml')),false,name);
 assert.equal(fs.existsSync(require('node:path').join(root,'apps/mobile/.github/workflows/android-preview.yml')),false);
 assert.equal(fs.existsSync(require('node:path').join(root,'apps/web/.github/workflows/quality.yml')),false);
});
