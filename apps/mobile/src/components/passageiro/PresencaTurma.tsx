import { useThemeRevision } from '../../hooks/useThemeRevision';
import {useEffect,useState,useRef,type ComponentProps} from 'react';
import {useAuth} from '../../contexts/AuthContext';
import {favoritosDisponiveis,favoritosVazios,lerFavoritosPresenca,salvarFavoritosPresenca,type FavoritosPresenca} from '../../services/favoritosPresenca';
import { useRemoteResource } from '../../hooks/useRemoteResource';
import { consultarColetaPrivada } from '../../services/coletaPrivada';
import { SeletorPresenca } from './SeletorPresenca';
export function PresencaTurma({turmaId,...props}:ComponentProps<typeof SeletorPresenca>&{turmaId:number|null}){
    useThemeRevision();
    const {user,sessionGeneration}=useAuth();
    const scope=String(user.id??'')+':'+sessionGeneration+':'+turmaId;
    const current=useRef(scope),favoritoPendente=useRef(false);current.current=scope;
    const [saved,setSaved]=useState<{scope:string;value:FavoritosPresenca}|null>(null);
    useEffect(()=>{let live=true;if(user.id&&turmaId)lerFavoritosPresenca(user.id,turmaId).then(value=>{if(live)setSaved({scope,value});}).catch(()=>{});return()=>{live=false;};},[scope,user.id,turmaId]);
    const {data}=useRemoteResource(turmaId?`coleta-presenca:${turmaId}`:false,async signal=>{
        const [ida,volta]=await Promise.all([consultarColetaPrivada(String(turmaId),'IDA','',signal),consultarColetaPrivada(String(turmaId),'VOLTA','',signal)]);return {ida,volta};
    });
    const value=saved?.scope===scope?saved.value:favoritosVazios();
    const favorites=data&&saved?.scope===scope?favoritosDisponiveis(value,props.enderecos,data.ida.modo==='PARADAS_DEFINIDAS',data.volta.modo==='PARADAS_DEFINIDAS'):undefined;
    async function save(sentido:'ida'|'volta',id:number|null){
        if(!user.id||!turmaId||!favorites||current.current!==scope||favoritoPendente.current)return;
        favoritoPendente.current=true;
        try{const next={...value,[sentido]:id};await salvarFavoritosPresenca(user.id,turmaId,next);if(current.current===scope)setSaved({scope,value:next});}finally{favoritoPendente.current=false;}
    }
    return <SeletorPresenca {...props} favoritos={favorites} onFavorito={save} usaParadasIda={data?.ida.modo==='PARADAS_DEFINIDAS'} usaParadasVolta={data?.volta.modo==='PARADAS_DEFINIDAS'}/>;
}
