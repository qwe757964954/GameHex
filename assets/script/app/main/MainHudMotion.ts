import { easing } from 'cc';

export function resolveChestPanelX(
    fromX: number,
    toX: number,
    startedAt: number,
    now: number,
    duration: number,
): number {
    if (!(duration > 0)) return toX;
    const progress = Math.max(0, Math.min(1, (now - startedAt) / duration));
    const eased = easing.cubicOut(progress);
    return fromX + (toX - fromX) * eased;
}

export interface IMainHudIntroPlanItem {
    readonly name: string;
    readonly delay: number;
    readonly seconds: number;
    readonly offsetY: number;
    readonly scaleFrom: number;
}

export const MAIN_HUD_INTRO_PLAN: readonly IMainHudIntroPlanItem[] = Object.freeze([
    { name: 'EntranceLayer', delay: 0.06, seconds: 0.32, offsetY: -18, scaleFrom: 1 },
    { name: 'TopHud', delay: 0.10, seconds: 0.32, offsetY: 40, scaleFrom: 1 },
    { name: 'BottomHud', delay: 0.14, seconds: 0.32, offsetY: -40, scaleFrom: 1 },
    { name: 'OSRankEntry', delay: 0.18, seconds: 0.30, offsetY: 0, scaleFrom: 0.72 },
    { name: 'BeginGame', delay: 0.22, seconds: 0.30, offsetY: 0, scaleFrom: 0.80 },
    { name: 'ChestBar', delay: 0.26, seconds: 0.30, offsetY: -24, scaleFrom: 1 },
]);

export function mainHudIntroProgress(delay: number, seconds: number, elapsed: number): number {
    if (!(seconds > 0)) return 1;
    const local = (elapsed - Math.max(0, delay)) / seconds;
    if (!Number.isFinite(local)) return 1;
    if (local <= 0) return 0;
    if (local >= 1) return 1;
    return local;
}

export function mainHudIntroTotalSeconds(plan: readonly IMainHudIntroPlanItem[] = MAIN_HUD_INTRO_PLAN): number {
    let total = 0;
    for (const item of plan) {
        total = Math.max(total, Math.max(0, item.delay) + Math.max(0, item.seconds));
    }
    return total;
}
