import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {diaLocal,ep} from '../../apps/web/app/lib/bevans-api.mjs';
import {dataLocal} from '../../apps/mobile/src/services/dataOperacao.ts';
const src=p=>readFileSync(new URL(p,import.meta.url),'utf8');
test('calendário civil tem paridade entre plataformas, inclusive perto de meia-noite',()=>{
 for(const date of [new Date(2026,11,31,23,59),new Date(2027,0,1,0,1),new Date(2028,1,29,12)])assert.equal(dataLocal(date),diaLocal(date));
});
test('tipos operacionais mantêm o vocabulário e endpoints comuns',()=>{
 const mobile=src('../../apps/mobile/src/services/operacoes.ts');
 const web=src('../../apps/web/app/lib/operacao-web.mjs');
 for(const value of ['VIAGEM','EXCURSAO','AGUARDANDO','EMBARCADO','DESEMBARCADO','NAO_EMBARCOU']){
  assert.ok(mobile.includes("'"+value+"'"));assert.ok(web.includes("'"+value+"'"));
 }
 assert.equal(ep.operacao('VIAGEM',42,true),'/operacoes/VIAGEM/42');
 assert.equal(ep.operacao('VIAGEM',42,false),'/operacoes/VIAGEM/42/minha');
});
