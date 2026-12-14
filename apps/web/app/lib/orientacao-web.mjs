import {coordenadaValida,medirRota} from '../../../../packages/maps/index.ts';
import {criarMotorNavegacao,GPS_EXPIRA_MS} from '../../../../packages/navigation/index.ts';

// A janela de projeção só é liberada para uma única perna de visualização.
// Não confirma paradas, não publica GPS, não chama Directions e não altera o snapshot.
export function criarOrientacaoWeb({geometria=null,pernaUnica=false}={}){
 const motor=criarMotorNavegacao();
 const medidas=pernaUnica&&Array.isArray(geometria)&&geometria.length>=2&&
  geometria.every(c=>Array.isArray(c)&&c.length===2&&coordenadaValida({longitude:c[0],latitude:c[1]}))
  ?medirRota(geometria):null;
 const janela=medidas?{medidas,inicio:0,fim:medidas.coordenadas.length-1}:null;
 let ultimo=null,estado=null;
 function atual(agora=Date.now()){
  if(ultimo===null||agora-ultimo>=GPS_EXPIRA_MS||agora<ultimo-1000){motor.perderSinal();ultimo=null;estado=null;}
  return estado;
 }
 return {
  processar(position,agora=Date.now()){
   if(!position?.coords){motor.perderSinal();ultimo=null;estado=null;return null;}
   const c=position.coords;
   const resultado=motor.processar({timestamp:position.timestamp,coords:{latitude:c.latitude,longitude:c.longitude,accuracy:c.accuracy,speed:c.speed,heading:c.heading}},agora,janela);
   if(typeof resultado==='string'){
    if(resultado==='duplicada'||resultado==='fora-de-ordem')return atual(agora);
    estado=null;ultimo=null;return null;
   }
   ultimo=resultado.amostra.instante;
   const metros=resultado.estado==='alinhado'&&resultado.orientacao&&!resultado.orientacao.aproximada?resultado.orientacao.metros:null;
   estado={estado:resultado.estado,motivo:resultado.motivoOrientacao,desvio:resultado.desvio,
     metros,restante:metros!==null&&medidas?Math.max(0,medidas.acumuladas.at(-1)-metros):null,instante:ultimo};
   return estado;
  },
  atual,
  perderSinal(){motor.perderSinal();ultimo=null;estado=null;}
 };
}
