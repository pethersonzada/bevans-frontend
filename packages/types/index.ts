// Contratos de wire do backend (69ecc7d7acf7f79beaa1e398d31a5d3325171c58).
// Não usar PerfilUsuarioDTO como relacionamento público: contém dados privados.
export type Id = number;
export type Sentido = 'IDA'|'VOLTA';
export type TipoOperacao = 'VIAGEM'|'EXCURSAO';
export type EstadoOperacional = 'AGUARDANDO'|'EMBARCADO'|'NAO_EMBARCOU'|'DESEMBARCADO';
export type StatusEmbarque = 'PENDENTE'|'APROVADO'|'REJEITADO'|'CANCELADO';
export type EstadoExcursao = 'RASCUNHO'|'PUBLICADA'|'CANCELADA'|'CONCLUIDA';
export type EstadoExecucaoExcursao = 'EM_ANDAMENTO'|'FINALIZADA'|'CANCELADA';
export type ModoColetaExcursao = 'PORTA_A_PORTA'|'PARADA_UNICA'|'MULTIPLAS_PARADAS';
export type PerfilUsuarioDTO = {id:Id;nome:string;telefone:string|null;email:string|null;firebaseUid:string|null;tipo:string;enderecoCompleto:string|null;latitude:number|null;longitude:number|null};
export type UsuarioPublico = Pick<PerfilUsuarioDTO,'id'|'nome'|'tipo'>;
export type PassageiroRotaDTO = {id:Id;nome:string;latitude:number;longitude:number};
export type PaginaDTO<T> = {itens:T[];total:number;pagina:number;tamanho:number;totalPaginas:number};
// Visão parcial utilizada por adaptadores antigos e paginação normalizada.
export type Pagina<T> = Omit<PaginaDTO<T>,'tamanho'> & {tamanho?:number};
export type PosicaoRequest = {amostraId:string;latitude:number;longitude:number;observadoEm:string;precisao:number;velocidade?:number|null};
type PosicaoBase = {estado:string;latitude:number|null;longitude:number|null;observadoEm:string|null;recebidoEm:string|null;precisao:number|null;velocidade:number|null;consultarAposSegundos:number};
export type PosicaoDTO = PosicaoBase & {viagemId:Id};
export type PosicaoExcursaoDTO = PosicaoBase & {execucaoId:Id};
export type RegistroOperacional = {id:Id;alunoId:Id|null;inscricaoId:Id|null;paradaId:Id|null;nome:string;estado:EstadoOperacional;versao:number;autor:string|null;origem:string|null;atualizadoEm:string|null;ordem:number};
export type ContadoresOperacionais = {esperados:number;aguardando:number;naVan:number;naoEmbarcaram:number;desembarcados:number};
export type OperacaoDTO = {id:Id;referenciaId:Id;tipo:TipoOperacao;sentido:string;modalidade:string|null;ordemRevisao:number;alteracoesPendentes:number;contadores:ContadoresOperacionais;registros:RegistroOperacional[]};
// Projeção de leitura legada do Android.
export type Operacao = Pick<OperacaoDTO,'referenciaId'|'tipo'|'sentido'|'contadores'|'registros'> & {modalidade?:'PRIVADA'|'PUBLICA'|null;alteracoesPendentes?:number};
export type EmbarqueDTO = {id:Id;rotaId:Id;alunoId:Id;dataOperacao:string;sentido:string;paradaId:Id|null;nomePonto:string;latitude:number;longitude:number;observacao:string|null;status:StatusEmbarque;criadoEm:string;analisadoEm:string|null};
export type EstadoViagem = {status:'ATIVA'|'INATIVA';viagemId?:Id;sentido?:string;modalidade?:'PRIVADA'|'PUBLICA';rotaPublicaId?:Id;estado?:string;ultimaViagemId?:Id};
export type VagasTurma = {capacidade:number|null;ocupados:number;disponiveis:number|null;configurada:boolean};
export type Turma = {id:Id;nome?:string;turno:string;capacidade?:number|null;codigoConvite?:string;codigo?:string;origemNome?:string;destinoNome?:string;origemLatitude?:number|null;origemLongitude?:number|null;destinoLatitude?:number|null;destinoLongitude?:number|null};
export type EnderecoConfirmadoTurma = {id:Id;rua?:string|null;numero?:string|null;bairro?:string|null;latitude?:number|null;longitude?:number|null};
export type PassageiroTurma = {id:Id;nome:string;telefone?:string;status?:string;enderecoIda?:EnderecoConfirmadoTurma|null;enderecoVolta?:EnderecoConfirmadoTurma|null};
export type SolicitacaoTurma = {id:Id;aluno?:PassageiroTurma};
export type EnderecoPresenca = {id:Id;apelido:string;rua:string;numero:string;bairro:string};
export type ConfirmacaoPresenca = {status:string;enderecoIda:EnderecoPresenca|null;enderecoVolta:EnderecoPresenca|null};
