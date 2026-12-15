import type {PontoMapaExcursao} from './mapa.ts';
export type ParadaExcursao={id:number|null;nome:string;latitude:number;longitude:number;horario:string|null;instrucoes:string|null;pontoConfirmado?:boolean};
export type Excursao={id:number;titulo:string;destinoNome:string;destinoLatitude:number;destinoLongitude:number;
    origemNome:string|null;origemLatitude:number|null;origemLongitude:number|null;partidaEm:string;retornoEm:string|null;
    capacidade:number;estado:string;versao:number;modoColeta:'PORTA_A_PORTA'|'PARADA_UNICA'|'MULTIPLAS_PARADAS';paradas:ParadaExcursao[]};
export type DadosExcursao=Pick<Excursao,'titulo'|'destinoNome'|'destinoLatitude'|'destinoLongitude'|'origemNome'|'origemLatitude'|'origemLongitude'|'partidaEm'|'retornoEm'|'capacidade'> & {versao?:number};
export type ExecucaoExcursao={versao?:number;id:number;excursaoId:number;sentido:'IDA'|'VOLTA';estado:'EM_ANDAMENTO'|'FINALIZADA'|'CANCELADA';pontos:(PontoMapaExcursao&{participantes?:{inscricaoId:number;nome:string}[]})[]};
export type InscritoExcursao={id:number;nome:string;estado:string;paradaId:number|null;nomePonto:string|null};
