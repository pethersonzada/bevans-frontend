import { enviarPosicaoVan } from './viagens';

type Context = { userId: string | null; viagemId: number | null; online: boolean; active: boolean; mounted: boolean };
type Point = { latitude: number; longitude: number; precisao?:number;observadoEm?:string;velocidade?:number };

// This endpoint stores current position, not history. Offline points are never queued.
export function createPositionSender(ownerId: string, context: () => Context, publicar = enviarPosicaoVan) {
    let current: AbortController | null = null;
    let lastAttempt=0;
    let lastViagem:number|null=null;
    return {
        async send(point: Point): Promise<boolean> {
            const snapshot = context();
            if (!snapshot.mounted || !snapshot.online || !snapshot.active || !snapshot.viagemId ||
                snapshot.userId !== ownerId || current) return false;
            const now=Date.now();
            if (point.observadoEm != null) {
                const idade = now - Date.parse(point.observadoEm);
                if (!Number.isFinite(idade) || idade < -5000 || idade >= 30000) return false;
            }
            // Uma correção do relógio para trás não pode suspender a telemetria
            // até que a hora anterior seja alcançada novamente.
            if(lastViagem===snapshot.viagemId&&now>=lastAttempt&&now-lastAttempt<5000)return false;
            lastAttempt=now;lastViagem=snapshot.viagemId;
            const controller = new AbortController();
            current = controller;
            try {
                await publicar(snapshot.viagemId, point.latitude, point.longitude, controller.signal,
                    point.precisao!=null&&point.observadoEm?{precisao:point.precisao,observadoEm:point.observadoEm,velocidade:point.velocidade}:undefined);
                const latest = context();
                return !controller.signal.aborted && latest.mounted && latest.online && latest.active && latest.userId === ownerId &&
                    latest.viagemId === snapshot.viagemId;
            } finally {
                if (current === controller) {
                    // Conte a partir da resposta para respeitar o limite de recebimento,
                    // mesmo após uma requisição lenta.
                    lastAttempt = Date.now();
                    current = null;
                }
            }
        },
        cancel() { current?.abort(); current = null; },
    };
}
