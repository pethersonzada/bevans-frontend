/** Gesto intencional, concluído somente ao liberar o indicador. */
export function deslizeCompleto(dx:number,dy:number,largura:number,cancelado:boolean) {
    if(cancelado||![dx,dy,largura].every(Number.isFinite)||largura<72)return false;
    return dx>=largura*0.85&&Math.abs(dy)<=Math.max(28,dx*0.3);
}
export function criarTravaConfirmacao(){
    let pendente=false;
    return {iniciar(){if(pendente)return false;pendente=true;return true;},finalizar(){pendente=false;},ocupada(){return pendente;}};
}
