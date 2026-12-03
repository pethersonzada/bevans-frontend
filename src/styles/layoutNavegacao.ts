type Margens = { top: number; bottom: number; left: number; right: number };

export function layoutNavegacao(width: number, height: number, insets: Margens, alturaRodape = 0) {
    const paisagem = width > height;
    const larguraUtil = Math.max(1, width - insets.left - insets.right);
    const alturaUtil = Math.max(1, height - insets.top - insets.bottom);
    const larguraPainel = paisagem ? Math.min(320, Math.floor(larguraUtil * 0.40)) : 0;
    const inicioMapa = paisagem ? insets.left + larguraPainel + 8 : 0;
    const alturaReservada = paisagem ? Math.min(alturaUtil * 0.58, Math.max(0, alturaRodape || 116) + 8) : 0;
    const paddingCamera = paisagem ? {
        paddingTop: Math.min(24, alturaUtil * 0.08),
        paddingBottom: insets.bottom + alturaReservada,
        paddingLeft: 0,
        paddingRight: 0,
    } : {
        paddingTop: Math.min(400, Math.max(0, alturaUtil * 0.65)),
        paddingBottom: 0,
        paddingLeft: 0,
        paddingRight: 0,
    };
    return { paisagem, larguraPainel, inicioMapa, paddingCamera };
}
