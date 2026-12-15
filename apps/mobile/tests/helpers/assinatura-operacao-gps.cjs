const { createHash } = require('node:crypto');

function sha256(dados) {
    return createHash('sha256').update(JSON.stringify(dados)).digest('hex');
}

function assinarOperacao(canais) {
    const { inicio, fixes, geometrias, pedidos, confirmacoes, confiancas, estadoViagem } = canais;
    const publicacoes = canais.publicacoes.map(({ amostraId, ...envio }) => envio);
    return sha256({ inicio, fixes, publicacoes, pedidos, confirmacoes, confiancas, estadoViagem, geometrias });
}

function identificarAssinatura(config, semente, assinatura) {
    const { modo, cenario, precisao, variante } = config;
    return { modo, cenario, precisao, variante, semente, assinatura };
}

module.exports = { sha256, assinarOperacao, identificarAssinatura };
