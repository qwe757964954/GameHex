
import { easing } from 'cc';

export const TERRITORY_SILVER_CHEST_POP_SECONDS = 0.4;

export const TERRITORY_SILVER_CHEST_POP_PEAK = 1.3;

const GROW_PORTION = 0.3;

export function territorySilverChestIconPop(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 1;
    if (elapsed >= TERRITORY_SILVER_CHEST_POP_SECONDS) return 0;
    const t = elapsed / TERRITORY_SILVER_CHEST_POP_SECONDS;
    if (t <= GROW_PORTION) {
        const k = t / GROW_PORTION;
        const eased = easing.cubicOut(k);
        return 1 + (TERRITORY_SILVER_CHEST_POP_PEAK - 1) * eased;
    }
    const k = (t - GROW_PORTION) / (1 - GROW_PORTION);
    return TERRITORY_SILVER_CHEST_POP_PEAK * (1 - easing.quadOut(k));
}
