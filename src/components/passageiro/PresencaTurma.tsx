import { useThemeRevision } from '../../hooks/useThemeRevision';
import { useEffect,useRef,useState,type ComponentProps } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { favoritosDisponiveis, favoritosVazios, lerFavoritosPresenca, salvarFavoritosPresenca, type FavoritosPresenca } from '../../services/favoritosPresenca';
import { useRemoteResource } from '../../hooks/useRemoteResource';
import { consultarColetaPrivada } from '../../services/coletaPrivada';
import { SeletorPresenca } from './SeletorPresenca';
export function PresencaTurma({turmaId,...props}:ComponentProps<typeof SeletorPresenca>&{turmaId:number|null}){
    useThemeRevision();
    const {data}=useRemoteResource(turmaId?`coleta-presenca:${turmaId}`:false,async signal=>{
        const [ida,volta]=await Promise.all([consultarColetaPrivada(String(turmaId),'IDA','',signal),consultarColetaPrivada(String(turmaId),'VOLTA','',signal)]);return {ida,volta};
    });
    const {user,sessionGeneration}=useAuth();
    const scope=user.id&&turmaId?JSON.stringify([user.id,sessionGeneration,turmaId]):null;
    const atual=useRef(scope);atual.current=scope;
    const [registro,setRegistro]=useState<{scope:string;favoritos:FavoritosPresenca}|null>(null);
    useEffect(()=>{
        if(!scope||!turmaId||!user.id)return;
        let ativo=true;
        void lerFavoritosPresenca(user.id,turmaId).then(f=>{
            if(ativo&&atual.current===scope)setRegistro({scope,favoritos:f});
        }).catch(()=>{if(ativo&&atual.current===scope)setRegistro({scope,favoritos:favoritosVazios()});});
        return()=>{ativo=false;};
    },[scope,turmaId,user.id]);
    const idaFixa=data?.ida.modo==='PARADAS_DEFINIDAS',voltaFixa=data?.volta.modo==='PARADAS_DEFINIDAS';
    const favoritos=scope&&registro?.scope===scope&&data?favoritosDisponiveis(registro.favoritos,props.enderecos,idaFixa,voltaFixa):undefined;
    async function salvar(f:FavoritosPresenca){
        if(!scope||atual.current!==scope||!turmaId||!user.id||!data)return;
        const validos=favoritosDisponiveis(f,props.enderecos,idaFixa,voltaFixa);
        await salvarFavoritosPresenca(user.id,turmaId,validos);
        if(atual.current===scope)setRegistro({scope,favoritos:validos});
    }
    return <SeletorPresenca {...props} usaParadasIda={idaFixa} usaParadasVolta={voltaFixa} favoritos={favoritos} onSalvarFavoritos={favoritos?salvar:undefined}/>;
}
