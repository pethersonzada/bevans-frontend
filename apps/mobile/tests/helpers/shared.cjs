// Executa as bibliotecas reais, preservando relógio e transporte injetados pela bancada.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.resolve(__dirname,'../../../../packages');
const prefix=/^(?:\.\.\/)+packages\/(?:types|api|auth|tracking|operations|notifications)\//;
const scripts=new Map();
function loadShared(name,globals={}){
 const relative=name.replace(/^(?:\.\.\/)+packages\//,'');
 if(!prefix.test(name))throw Error('Import compartilhado inesperado: '+name);
 const modules=new Map();
 function load(file){
  let target=path.resolve(file);
  if(!path.extname(target))target+='.ts';
  if(!target.startsWith(root+path.sep)||!target.endsWith('.ts'))throw Error('Módulo compartilhado fora da raiz: '+target);
  if(modules.has(target))return modules.get(target);
  const source=fs.readFileSync(target,'utf8');
  let cached=scripts.get(target);
  if(cached?.source!==source){
   cached={source,script:new vm.Script(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{filename:target})};
   scripts.set(target,cached);
  }
  const exports={};modules.set(target,exports);
  cached.script.runInNewContext({exports,Error,TypeError,URL,URLSearchParams,Headers,Response,AbortController,setTimeout,clearTimeout,Date,console,...globals,require:dep=>{
   if(!dep.startsWith('.'))throw Error('Dependência compartilhada inesperada: '+dep);
   return load(path.resolve(path.dirname(target),dep));
  }});
  return exports;
 }
 return load(path.resolve(root,relative));
}
module.exports={isSharedImport:name=>prefix.test(name),loadShared};
