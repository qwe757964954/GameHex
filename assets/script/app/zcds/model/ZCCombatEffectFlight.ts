import type { ZCUnitId } from './ZCCombatCatalog';
import { ZCCombatEventType } from './ZCCombatCatalog';
import type { IZCEffectFlight, IZCEffectMissileSpec } from './ZCEffectCatalog';
import {
    zcEffectFadeSecondsOf,
    zcEffectFacingOffsetOf,
    zcEffectFlightOf,
    zcEffectMissileOf,
    zcEffectMissilePaths,
} from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

/**
 * 战斗特效的飞行轨迹、原地朝向偏移与余韵淡出配置（纯表现数据，不进入存档快照）。
 * 实际路径表统一定义在 ZCEffectCatalog，本文件仅提供纯函数查询出口。
 */

/** 一条「先飞过去再炸」的配置。*/
export type IZCCombatEffectFlight = IZCEffectFlight;

/** 「追踪导弹」类的多点打击特效，按单位登记（弹体 + 爆炸两份 prefab）。*/
export type IZCMissileFxSpec = IZCEffectMissileSpec;

/** 根据特效路径查询飞行配置，未登记路径返回 null。 */
export function zcCombatEffectFlightOf(
    effectPrefabPath: string | null | undefined,
): IZCCombatEffectFlight | null {
    return zcEffectFlightOf(effectPrefabPath);
}

/**
 * 查询特效原地播放时的朝向偏移角度（度），未登记则返回 null 并保持默认朝向；
 * 若已登记飞行段配置，则以飞行配置里的朝向偏移为准。
 */
export function zcCombatEffectFacingOffsetOf(
    effectPrefabPath: string | null | undefined,
): number | null {
    return zcEffectFacingOffsetOf(effectPrefabPath);
}

/**
 * 计算原地播放特效的旋转角度（度），传入视图坐标差以适配横纵不同的屏幕缩放比例。
 * 未登记朝向、起终点重合或坐标差非有限值时返回 null。
 */
export function zcCombatEffectHeadingDegrees(
    viewDeltaX: number,
    viewDeltaY: number,
    effectPrefabPath: string | null | undefined,
): number | null {
    const offset = zcCombatEffectFacingOffsetOf(effectPrefabPath);
    if (offset === null) return null;
    if (!Number.isFinite(viewDeltaX) || !Number.isFinite(viewDeltaY)) return null;
    if (Math.abs(viewDeltaX) < 1e-6 && Math.abs(viewDeltaY) < 1e-6) return null;
    return Math.atan2(viewDeltaY, viewDeltaX) * 180 / Math.PI + offset;
}

/** 屏上转角（度）= 弹道方向 + 登记的朝向偏移；弹道方向由视图坐标算出后传进来。*/
export function zcCombatEffectFacingDegrees(
    flightAngleDegrees: number,
    flight: IZCCombatEffectFlight | null | undefined,
): number {
    const base = Number.isFinite(flightAngleDegrees) ? flightAngleDegrees : 0;
    return base + (flight?.facingOffsetDegrees ?? 0);
}

/**
 * 计算一次攻击特效事件的表现时长（秒）：
 * 带飞行配置的近战特效按世界距离与速度计算并夹紧在上下限区间内；其余近战与区域类默认固定 0.32 秒；弹道类按弹道射程与弹速计算。
 * 入参 distance 须为与速度配对的世界坐标距离。
 */
export function zcCombatEffectTravelSeconds(
    mode: ZCCombatEventType,
    distance: number,
    projectileSpeed: number | undefined,
    effectPrefabPath: string | null | undefined,
): number {
    const flight = zcCombatEffectFlightOf(effectPrefabPath);
    if (mode === ZCCombatEventType.Melee && flight) {
        const raw = (Number.isFinite(distance) && distance > 0 ? distance : 0) / flight.speed;
        if (!Number.isFinite(raw)) return flight.minSeconds;
        return Math.min(flight.maxSeconds, Math.max(flight.minSeconds, raw));
    }
    // 未登记飞行速度时，直接采用默认攻击表现时长策略。
    return mode === ZCCombatEventType.Projectile
        ? Math.max(1e-6, (Number.isFinite(distance) ? distance : 0)
            / (projectileSpeed || ZC_EFFECT_TUNING.defaultProjectileSpeed))
        : ZC_EFFECT_TUNING.defaultAttackTravelSeconds;
}

/**
 * 这张特效消失前要淡出多少秒；`0` = 当场消失（不补表现事件）。
 *
 * 非法值（`NaN` / 负数 / 非数字）一律当 `0`：宁可闪没，也不能让一条 `NaN` 寿命的事件
 * 永远挂在 `state.combatEvents` 里。
 */
export function zcCombatEffectFadeSecondsOf(effectPrefabPath: string | null | undefined): number {
    return zcEffectFadeSecondsOf(effectPrefabPath);
}

/** 根据单位编号查询导弹特效配置，未登记则返回 null。 */
export function zcMissileFxOf(unitId: ZCUnitId): IZCMissileFxSpec | null {
    return zcEffectMissileOf(unitId);
}

/**
 * 所有登记过的导弹特效路径（弹体 + 爆炸，去重）。
 *
 * 这些路径在 pvpSkill 任何一行都不出现，纯表扫描收不到；漏收的后果是
 * 「导弹特效凭空消失且不报错」。
 */
export function zcMissileFxPaths(): readonly string[] {
    return zcEffectMissilePaths();
}
