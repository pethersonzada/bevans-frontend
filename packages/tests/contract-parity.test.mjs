import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {diaLocal,ep} from '../../apps/web/app/lib/bevans-api.mjs';
import {estadosOperacionais,registroBaseValido} from '../types/validation.ts';
import {validarRegistroOperacional} from '../../apps/web/app/lib/operacao-web.mjs';
import {dataLocal} from '../../apps/mobile/src/services/dataOperacao.ts';
const src=p=>readFileSync(new URL(p,import.meta.url),'utf8');
test('calendário civil tem paridade entre plataformas, inclusive perto de meia-noite',()=>{
 for(const date of [new Date(2026,11,31,23,59),new Date(2027,0,1,0,1),new Date(2028,1,29,12)])assert.equal(dataLocal(date),diaLocal(date));
});
test('tipos operacionais mantêm o vocabulário e endpoints comuns',()=>{
 const mobile=src('../../apps/mobile/src/services/operacoes.ts');
 const web=src('../../apps/web/app/lib/operacao-web.mjs');
 const contratos=src('../types/index.ts');
 assert.match(mobile,/packages\/types\/validation\.ts/);
 assert.match(web,/packages\/types\/validation\.ts/);
 for(const value of ['VIAGEM','EXCURSAO','AGUARDANDO','EMBARCADO','DESEMBARCADO','NAO_EMBARCOU'])assert.ok(contratos.includes("'"+value+"'"));
 assert.deepEqual([...estadosOperacionais].sort(),['AGUARDANDO','EMBARCADO','DESEMBARCADO','NAO_EMBARCOU'].sort());
 for(const estado of estadosOperacionais){const registro={id:42,versao:0,estado};assert.ok(registroBaseValido(registro));assert.equal(validarRegistroOperacional(registro),registro);}
 assert.throws(()=>validarRegistroOperacional({id:42,versao:0,estado:'INVENTADO'}));
 assert.equal(ep.operacao('VIAGEM',42,true),'/operacoes/VIAGEM/42');
 assert.equal(ep.operacao('VIAGEM',42,false),'/operacoes/VIAGEM/42/minha');
});
