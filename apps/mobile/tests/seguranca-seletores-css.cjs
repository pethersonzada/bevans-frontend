const {test}=require('node:test');const assert=require('node:assert/strict');
test('parser CSS corrigido mantém contrato do css-select',async()=>{
 const css=await import('css-what');const select=require('css-select');
 assert.equal(require('css-what/package.json').version,'8.1.0');
 assert.equal(css.parse('g > path.active')[0][0].name,'g');
 const selector=':not('.repeat(10000)+'a'+')'.repeat(10000);
 assert.equal(css.stringify(css.parse(selector)),selector);
 const {Element}=require('domhandler');
 const node=new Element('path',{class:'active'},[]);
 assert.equal(select.is(node,'path.active'),true);
 assert.equal(select.is(node,'path.inactive'),false);
});
