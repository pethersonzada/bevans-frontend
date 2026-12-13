export type Turma = {
    id: number;
    nome?: string;
    turno: string;
    capacidade?: number | null;
    codigoConvite?: string;
    codigo?: string;
    origemNome?: string;
    destinoNome?: string;
    origemLatitude?: number | null;
    origemLongitude?: number | null;
    destinoLatitude?: number | null;
    destinoLongitude?: number | null;
};

export type EnderecoConfirmadoTurma = {id:number; rua?:string|null; numero?:string|null; bairro?:string|null; latitude?:number|null; longitude?:number|null};
export type PassageiroTurma = { id: number; nome: string; telefone?: string; status?: string;
    enderecoIda?:EnderecoConfirmadoTurma|null; enderecoVolta?:EnderecoConfirmadoTurma|null };
export type SolicitacaoTurma = { id: number; aluno?: PassageiroTurma };

export type VagasTurma = { capacidade: number | null; ocupados: number; disponiveis: number | null; configurada: boolean };
