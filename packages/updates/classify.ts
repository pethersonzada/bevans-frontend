// Na dúvida, exigir APK. Uma candidatura JS não autoriza publicação OTA.
export function classifyChanges(paths:string[]){
 const list=paths.filter(Boolean);
 if(!list.length)return {web:false,android:false,nativeBuild:false,otaCandidate:false};
 // Workflows exclusivamente Web conhecidos. Qualquer novo caminho não classificado continua conservador.
 const webWorkflows=new Set(['web-quality','web-browser','assistente-publico','deploy-http-smoke','staging-readonly','jornadas-reais-staging'].map(n=>'.github/workflows/'+n+'.yml'));
 const webOnly=(p:string)=>p.startsWith('apps/web/')||webWorkflows.has(p);
 const docsOnly=(p:string)=>p.startsWith('docs/')||p.endsWith('.md');
 const relevant=list.filter(p=>!docsOnly(p));
 const web=relevant.some(p=>webOnly(p)||!p.startsWith('apps/mobile/'));
 const android=relevant.some(p=>!webOnly(p));
 const jsOnly=(p:string)=>/^apps\/mobile\/src\/(?:app|components|hooks|services|contexts|styles|types|utils)\/.*\.(?:ts|tsx|js|jsx)$/.test(p)&&!/(?:config|native|gpsSegundoPlano|sessaoNavegacao)/i.test(p);
 const nativeBuild=android&&relevant.some(p=>!webOnly(p)&&!jsOnly(p));
 return {web,android,nativeBuild,otaCandidate:android&&!nativeBuild};
}
