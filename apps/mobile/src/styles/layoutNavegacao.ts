type Margens = { top: number; bottom: number; left: number; right: number };

export function layoutNavegacao(width: number, height: number, insets: Margens, alturaRodape = 0, alturaCabecalho = 0) {
    const paisagem = width > height;
    const larguraUtil = Math.max(1, width - insets.left - insets.right);
    const alturaUtil = Math.max(1, height - insets.top - insets.bottom);
    const esquerdaPainel = insets.left + (paisagem ? 8 : 12);
    const topoPainel = insets.top + 8;
    const larguraPainel = Math.max(1, paisagem
        ? Math.min(300, Math.floor(larguraUtil * 0.36))
        : larguraUtil - 24);
    const limitePainel = Math.max(1, paisagem ? alturaUtil - 16 : Math.floor(alturaUtil * 0.40));
    const painel = {
        left: esquerdaPainel, top: topoPainel, width: larguraPainel,
        height: paisagem ? limitePainel : 'auto' as const, maxHeight: limitePainel,
    };
    const inicioMapa = paisagem ? esquerdaPainel + larguraPainel + 8 : 0;
    const fimMapa = paisagem ? insets.right : 0;
    // As medidas são da orientação atual. Os limites deixam uma faixa útil mesmo
    // enquanto as medidas nativas ainda não chegaram ou a fonte está ampliada.
    const reservaSuperior = paisagem ? 8 : 16 + Math.min(limitePainel, alturaCabecalho || 184);
    const reservaInferior = Math.min(alturaUtil * 0.46, Math.max(0, alturaRodape || 112) + 8);
    const topo = insets.top + reservaSuperior;
    const base = insets.bottom + reservaInferior;
    const livre = Math.max(1, height - topo - base);
    // 55% da altura livre: seta centralizada horizontalmente e ligeiramente
    // abaixo do centro vertical, para mostrar mais da via à frente.
    const paddingCamera = {
        paddingTop: Math.round(topo + livre * 0.10),
        paddingBottom: Math.round(base),
        paddingLeft: paisagem ? 0 : insets.left,
        paddingRight: paisagem ? 0 : insets.right,
    };
    return { paisagem, larguraPainel, painel, inicioMapa, fimMapa, paddingCamera, pitch: paisagem ? 48 : 55 };
}

export type PainelNavegacaoLayout = ReturnType<typeof layoutNavegacao>['painel'];
