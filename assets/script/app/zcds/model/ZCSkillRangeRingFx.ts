/**
 * 技能范围指示白环的纯逻辑配置（不依赖引擎组件）。
 * 地图逻辑到屏幕的横纵缩放不同，地面圆在屏幕上是固定纵横比的椭圆；
 * 代码用 event.effectScale 对齐横向判定半径，白环跟随活跃中心滑动，不参与伤害结算。
 */

import { ZCCombatEventType } from './ZCCombatCatalog';
import { ZCCombatAudioCue, type ZCSnapshot } from './ZCGameTypes';
import type { ZCOwner } from './ZCMapConfig';
import {
    ZC_EFFECT_PATHS,
    ZC_SKILL_RANGE_RING_UNITS,
    zcRangeRingEnabledForUnit,
    zcRangeRingPathsForUnit,
} from './ZCEffectCatalog';
import { ZC_EFFECT_SCALE } from './ZCEffectTuning';

/** 白环 prefab 路径（运行时按它取资源、按它判重）。*/
export const ZC_SKILL_RANGE_RING_PREFAB_PATH = ZC_EFFECT_PATHS.skillRangeRing;

/** 基准倍率下白环横向半径（屏幕像素）；预制体已固化地面透视纵横比 0.8361。 */
export const ZC_SKILL_RANGE_RING_REFERENCE_RADIUS = ZC_EFFECT_SCALE.rangeRingReferenceRadius;

export { ZC_SKILL_RANGE_RING_UNITS, zcRangeRingEnabledForUnit, zcRangeRingPathsForUnit };

/**
 * 根据逻辑判定半径计算白环所需的事件级缩放倍率，非法或非正数输入回退 1 以免产生 NaN。
 */
export function zcSkillRangeRingScale(logicRadius: number): number {
    if (!Number.isFinite(logicRadius) || logicRadius <= 0) return 1;
    const screenRadius = logicRadius * ZC_EFFECT_SCALE.screenPxPerLogic;
    const scale = screenRadius / ZC_SKILL_RANGE_RING_REFERENCE_RADIUS;
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/**
 * 白环在切换目标中心时的移动速度（世界像素每秒），与弹道雨保持同步，实现平滑追踪滑动效果。
 */
const ZC_SKILL_RANGE_RING_SLIDE_SPEED = 150;

export interface IZCSkillRangeRingOptions {
    readonly x: number;
    readonly y: number;
    /** 表值半径（逻辑 px）—— 只用来算 `effectScale`。 */
    readonly logicRadius: number;
    /** 判定半径（世界像素，由逻辑半径乘以距离比例算出），仅作诊断记录。 */
    readonly worldRadius: number;
    /** 范围指示环持续时长（秒），与技能持续窗口一致并在到期时回收。 */
    readonly seconds: number;
    readonly owner: ZCOwner;
    readonly sourceUnitId: number;
    readonly skillId: number;
    readonly skillName: string;
}

/**
 * 推送或续期一条纯表现范围指示白环事件（伤害值为 0）。
 * 同单位同时仅保留一条活跃指示环，避免连续开火叠加出多重同心圆；若传入 followCenter 为真，则原地滑动更新圆心并延长生命。
 */
export function pushSkillRangeRingEvent(
    state: ZCSnapshot, options: IZCSkillRangeRingOptions, followCenter = false,
): boolean {
    const { x, y, logicRadius, worldRadius, seconds, owner, sourceUnitId, skillId, skillName } = options;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (!(logicRadius > 0) || !(seconds > 0)) return false;
    const now = state.elapsedSeconds;
    const alive = state.combatEvents.find((event) => event.effectPrefabPath === ZC_SKILL_RANGE_RING_PREFAB_PATH
        && event.sourceUnitId === sourceUnitId
        && event.startedAt + event.durationSeconds > now);
    if (alive) {
        if (!followCenter) return false;
        //  续命：技能还在窗口内，圈不能因为「最早那条到点」而提前消失。
        alive.startedAt = now;
        alive.durationSeconds = seconds;
        alive.effectScale = zcSkillRangeRingScale(logicRadius);
        alive.radius = worldRadius;
        // 已有活跃指示环时仅移动中心并续期，避免重建导致入场闪烁。
        const dx = x - alive.toX;
        const dy = y - alive.toY;
        const distance = Math.hypot(dx, dy);
        if (distance > 1e-6) {
            // 位移达到半像素以上时记录起止坐标供视图插值滑动，过小位移直接跳位。
            if (distance * 10 > 1) {
                alive.slideFromX = alive.toX;
                alive.slideFromY = alive.toY;
                alive.slideStartAt = now;
                alive.slideSeconds = distance / ZC_SKILL_RANGE_RING_SLIDE_SPEED;
            } else {
                alive.slideFromX = undefined;
                alive.slideFromY = undefined;
                alive.slideStartAt = undefined;
                alive.slideSeconds = undefined;
            }
            alive.fromX = x;
            alive.fromY = y;
            alive.toX = x;
            alive.toY = y;
        }
        return true;
    }
    state.combatEvents.push({
        id: state.nextCombatEventId++,
        type: ZCCombatEventType.Area,
        owner,
        sourceUnitId,
        targetUnitId: null,
        skillId,
        skillName,
        effectKey: null,
        projectileKey: null,
        effectPrefabPath: ZC_SKILL_RANGE_RING_PREFAB_PATH,
        fromX: x,
        fromY: y,
        toX: x,
        toY: y,
        //  判定半径（世界 px）只作诊断；`area` 从不按它缩放，尺寸由 `effectScale` 决定。
        radius: worldRadius,
        damage: 0,
        empowered: false,
        audioCue: ZCCombatAudioCue.Mute,
        startedAt: now,
        durationSeconds: seconds,
        effectScale: zcSkillRangeRingScale(logicRadius),
    });
    return true;
}
