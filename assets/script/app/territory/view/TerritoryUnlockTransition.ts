
import { easing } from 'cc';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';

export const TERRITORY_UNLOCK_TRANSITION_SECONDS = 1;

export const TERRITORY_UNLOCK_LOCK_PEAK = 1.2;

export const TERRITORY_UNLOCK_PRICE_PEAK = 1.15;

const LOCK_GROW_PORTION = 0.35;

const PRICE_RISE_PORTION = 0.55;

export function territoryUnlockLockScale(elapsedSeconds: number): number {
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return 1;
    if (elapsedSeconds >= TERRITORY_UNLOCK_TRANSITION_SECONDS) return 0;
    const t = elapsedSeconds / TERRITORY_UNLOCK_TRANSITION_SECONDS;
    if (t < LOCK_GROW_PORTION) {
        return 1 + (TERRITORY_UNLOCK_LOCK_PEAK - 1) * easing.cubicOut(t / LOCK_GROW_PORTION);
    }
    const k = (t - LOCK_GROW_PORTION) / (1 - LOCK_GROW_PORTION);
    return TERRITORY_UNLOCK_LOCK_PEAK * (1 - easing.cubicIn(clamp01(k)));
}

export function territoryUnlockPriceScale(elapsedSeconds: number): number {
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return 0;
    if (elapsedSeconds >= TERRITORY_UNLOCK_TRANSITION_SECONDS) return 1;
    const t = elapsedSeconds / TERRITORY_UNLOCK_TRANSITION_SECONDS;
    if (t < PRICE_RISE_PORTION) {
        return TERRITORY_UNLOCK_PRICE_PEAK * easing.cubicOut(t / PRICE_RISE_PORTION);
    }
    const k = (t - PRICE_RISE_PORTION) / (1 - PRICE_RISE_PORTION);
    return TERRITORY_UNLOCK_PRICE_PEAK + (1 - TERRITORY_UNLOCK_PRICE_PEAK) * easing.cubicOut(k);
}
