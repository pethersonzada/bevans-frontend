const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const fs=require('node:fs');
const path=require('node:path');

test('Expo Router 57 carrega query-string corrigido com a interface que usa em runtime',()=>{
  const root=path.dirname(require.resolve('expo-router/package.json'));
  const req=createRequire(path.join(root,'package.json'));
  const qs=req('query-string').default;
  assert.equal(qs.parse('nome=Jo%C3%A3o&turma=12').nome,'João');
  assert.equal(qs.stringify({nome:'João',turma:12}),'nome=Jo%C3%A3o&turma=12');
  for(const file of ['build/fork/getPathFromState.js','build/fork/getPathFromState-forks.js','build/react-navigation/core/getPathFromState.js','build/react-navigation/core/getStateFromPath.js']){
    assert.ok(fs.readFileSync(path.join(root,file),'utf8').includes('const queryString = require("query-string").default;'),file);
  }
  const {getStateFromPath}=req('./build/react-navigation/core/getStateFromPath.js');
  const {getPathFromState}=req('./build/react-navigation/core/getPathFromState.js');
  const config={screens:{Viagem:'viagem/:id'}};
  const state=getStateFromPath('/viagem/42?nome=Jo%C3%A3o',config);
  assert.equal(state.routes[0].params.id,'42');
  assert.equal(state.routes[0].params.nome,'João');
  assert.match(getPathFromState(state,config),/\/viagem\/42\?nome=Jo%C3%A3o/);
});
test('Minimatch usado pelo fingerprint mantém construtor e comportamento',()=>{
  const req=createRequire(require.resolve('@expo/fingerprint/package.json'));
  const {Minimatch}=req('minimatch');
  const matcher=new Minimatch('**/*.js',{dot:true});
  assert.equal(matcher.match('src/a.js'),true);
  assert.equal(matcher.match('src/a.ts'),false);
});
