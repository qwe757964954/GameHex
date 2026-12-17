import { formatBigMapResourceAmount } from '../../../core/math/CompactNumber';
import { BIGMAP_RES_ORDER, BigMapResType } from '../model/BigMapTypes';

export const BIGMAP_TOP_RES_TYPES = BIGMAP_RES_ORDER;

export const BIGMAP_TOP_HUD_HEIGHT = 340;

export interface IBigMapTopResourceSource {
    readonly type: BigMapResType;
    readonly amount: number;
    readonly cap: number;
    readonly amountKnown?: boolean;
}

export interface IBigMapTopResourceSlot {
    readonly type: BigMapResType;
    readonly text: string;
    readonly source: IBigMapTopResourceSource;
}

export interface IBigMapTopQueueSource {
    readonly busy: boolean;
    readonly locked: boolean;
}

export interface IBigMapTopHudView {
    readonly slots: readonly IBigMapTopResourceSlot[];
    readonly buildQueueText: string;
    readonly researchQueueText: string;
}

export { formatBigMapResourceAmount } from '../../../core/math/CompactNumber';

export function formatBigMapTopResourceText(view: IBigMapTopResourceSource, actionRecoverSeconds: number | null): string {
    if (view.amountKnown === false) {
        return view.type === BigMapResType.Stamina && actionRecoverSeconds !== null && actionRecoverSeconds > 0
            ? `${actionRecoverSeconds}s` : '—';
    }
    const cap = view.type === BigMapResType.Stamina && Number.isFinite(view.cap) ? `/${Math.floor(view.cap)}` : '';
    return formatBigMapResourceAmount(view.amount) + cap;
}

export function buildBigMapQueueText(queues: readonly IBigMapTopQueueSource[]): string {
    let busy = 0;
    let unlocked = 0;
    for (const queue of queues) {
        if (queue.busy) busy += 1;
        if (!queue.locked) unlocked += 1;
    }
    return `${busy}/${unlocked}`;
}

export function buildBigMapTopHudView(
    resources: readonly IBigMapTopResourceSource[],
    queues: readonly IBigMapTopQueueSource[],
    actionRecoverSeconds: number | null,
): IBigMapTopHudView {
    const slots: IBigMapTopResourceSlot[] = [];
    for (const type of BIGMAP_TOP_RES_TYPES) {
        let source: IBigMapTopResourceSource | null = null;
        for (let index = 0; index < resources.length; index += 1) {
            if (resources[index].type === type) {
                source = resources[index];
                break;
            }
        }
        slots.push({
            type,
            text: source ? formatBigMapTopResourceText(source, actionRecoverSeconds) : '—',
            source: source ?? { type, amount: 0, cap: Number.NaN, amountKnown: false },
        });
    }
    return {
        slots,
        buildQueueText: buildBigMapQueueText(queues),

        researchQueueText: '—',
    };
}
