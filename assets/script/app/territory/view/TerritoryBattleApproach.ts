import { easing } from 'cc';

/** 首次解锁关卡自动进战斗时的镜头推进与前奏判定（纯函数采样）。 */
export const TERRITORY_BATTLE_APPROACH_SECONDS = 1.2;
export const TERRITORY_BATTLE_APPROACH_IN_SECONDS = 0.6;
export const TERRITORY_BATTLE_APPROACH_HOLD_UNTIL = 1.0;
export const TERRITORY_BATTLE_APPROACH_OUT_SECONDS =
    TERRITORY_BATTLE_APPROACH_SECONDS - TERRITORY_BATTLE_APPROACH_HOLD_UNTIL;
export const TERRITORY_BATTLE_APPROACH_ZOOM = 1.35;

export interface ITerritoryBattleApproachFx {
    readonly scale: number;
    readonly focus: number;
    readonly done: boolean;
}

function phase(elapsed: number, start: number, seconds: number): number | null {
    if (!Number.isFinite(elapsed) || seconds <= 0 || elapsed < start) return null;
    const p = (elapsed - start) / seconds;
    return p <= 0 ? 0 : p >= 1 ? 1 : p;
}

/** 计算 elapsed 秒时的推镜倍率、对焦比例与完成状态。 */
export function territoryBattleApproachFx(elapsed: number): ITerritoryBattleApproachFx {
    const t = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    const zoom = TERRITORY_BATTLE_APPROACH_ZOOM;
    const span = zoom - 1;
    let scale = 1;
    if (t < TERRITORY_BATTLE_APPROACH_HOLD_UNTIL) {
        const push = phase(t, 0, TERRITORY_BATTLE_APPROACH_IN_SECONDS);
        scale = push === null ? 1 : 1 + span * easing.cubicOut(push);
    } else if (t < TERRITORY_BATTLE_APPROACH_SECONDS) {
        const back = phase(t, TERRITORY_BATTLE_APPROACH_HOLD_UNTIL, TERRITORY_BATTLE_APPROACH_OUT_SECONDS);
        scale = zoom + (1 - zoom) * easing.quadIn(back ?? 0);
    }
    const focus = span > 1e-6 ? Math.min(1, Math.max(0, (scale - 1) / span)) : 0;
    return { scale, focus, done: t >= TERRITORY_BATTLE_APPROACH_SECONDS };
}

/** 前奏地块生成等待上限 / 起播宽限 / 推镜收尾留白 / 推镜段总时长（秒）。 */
export const TERRITORY_BATTLE_PRELUDE_SPAWN_MAX_SECONDS = 1.2;
export const TERRITORY_BATTLE_PRELUDE_SPAWN_GRACE_SECONDS = 0.12;
export const TERRITORY_BATTLE_PRELUDE_APPROACH_TAIL_SECONDS = 0.05;
export const TERRITORY_BATTLE_PRELUDE_APPROACH_SECONDS =
    TERRITORY_BATTLE_APPROACH_SECONDS + TERRITORY_BATTLE_PRELUDE_APPROACH_TAIL_SECONDS;

export function territoryBattlePreludeSpawnSettled(
    elapsed: number,
    spawnRemaining: number,
    seenSpawn: boolean,
): boolean {
    const t = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    if (t >= TERRITORY_BATTLE_PRELUDE_SPAWN_MAX_SECONDS) return true;
    const remaining = Number.isFinite(spawnRemaining) && spawnRemaining > 0 ? spawnRemaining : 0;
    if (seenSpawn) return remaining <= 0;
    return t >= TERRITORY_BATTLE_PRELUDE_SPAWN_GRACE_SECONDS && remaining <= 0;
}

export function territoryBattlePreludeApproachSettled(elapsed: number, approachPlaying: boolean): boolean {
    if (approachPlaying) return false;
    const t = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    return t >= TERRITORY_BATTLE_PRELUDE_APPROACH_SECONDS;
}
