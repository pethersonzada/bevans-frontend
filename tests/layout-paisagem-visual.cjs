const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
test('homes e páginas usam o mesmo limite centralizado; login tem limite próprio e modo lateral',()=>{
 for(const p of ['src/app/home-motorista.tsx','src/app/home-passageiro.tsx','src/components/HeaderHome.tsx','src/components/excursoes/ViagemUI.tsx','src/components/ui/Primitives.tsx','src/app/(tabs)/perfil.tsx'])assert.match(read(p),/theme\.layout\?\.contentMaxWidth/,p);
 const login=read('src/app/(auth)/login.tsx');
 assert.match(login,/theme\.layout\?\.formMaxWidth/);assert.match(login,/lateral && styles\.loginLateral/);
 assert.match(read('src/app/(tabs)/_layout.tsx'),/paisagem \? 'left' : 'bottom'/);
});
test('hero de excursão usa o par de cores do tema, inclusive ícones',()=>{
 const ui=read('src/components/excursoes/ViagemUI.tsx');
 assert.match(ui,/hero:\{[^\n]*backgroundColor:theme\.colors\.brand/);
 assert.match(ui,/heroTitle:\{[^}]*color:theme\.colors\.surface/);
 assert.match(ui,/heroSubtitle:\{[^}]*color:theme\.colors\.surface/);
 assert.match(read('src/app/(tabs)/excursoes.tsx'),/name="add" size=\{32\} color=\{theme\.colors\.surface\}/);
});

test('layout não depende da presença dos novos tokens durante atualização do tema',()=>{
 for(const p of ['src/app/home-motorista.tsx','src/app/home-passageiro.tsx','src/components/HeaderHome.tsx','src/components/excursoes/ViagemUI.tsx','src/components/ui/Primitives.tsx','src/app/(tabs)/perfil.tsx','src/app/(auth)/cadastro.tsx','src/app/(auth)/login.tsx']){
  const source=read(p);assert.doesNotMatch(source,/theme\.layout\.(contentMaxWidth|formMaxWidth)/,p);
  const matches=source.match(/theme\.layout\?\.(?:contentMaxWidth|formMaxWidth)\s*\?\?\s*\d+/g);assert.ok(matches?.length,p);
  for(const expression of matches){const evaluate=new Function('theme','return '+expression);assert.equal(evaluate({}),expression.includes('contentMaxWidth')?600:440);}
 }
});
