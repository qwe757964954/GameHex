/**
 * 冲锋车道（charge_shield / legacy_dash）的 facade。
 *
 * 两条路径、行为键、时长与三个状态 id 前缀已迁到目录/调参表；
 * 本文件只保留原导出名与纯函数。
 */

import { ZCCombatAudioCue, type ZCSnapshot, type ZCUnitState } from './ZCGameTypes';
import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_STATUS_PREFIX, ZC_EFFECT_TUNING } from './ZCEffectTuning';
import { ZCCombatEventType } from './ZCCombatCatalog';
import { zcWarriorQiTotalSeconds } from './ZCWarriorQiFx';

/** 菌盾冲锋的行为键。*/
export const ZC_CHARGE_SHIELD_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.chargeShield;

/** 冲锋 / 尖刺冲锋的行为键。*/
export const ZC_LEGACY_DASH_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.legacyDash;

/**
 * 冲锋位移的表现：战士通用剑气。三条冲锋车道（菌盾冲锋 101204 / 冲锋 102303 / 尖刺冲锋 102703）共用。
 * 事件仍是 Melee + from → to 线段，视图按目录的 flight 当子弹播：位置逐帧从起冲点插值到落点，
 * 转角 = 弹道方向 + 180°（美术凸面朝 -X）。别把 anchor: 'midpoint' 的旧口径搬回来。
 */
export const ZC_DASH_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.warriorQi;

/** 冲锋残影**飞行段**时长（秒）：剑气从起冲点走到落点。*/
export const ZC_DASH_EFFECT_SECONDS = ZC_EFFECT_TUNING.dashSeconds;

/**
 * 剑气事件的**总寿命**（秒）= 飞行段 + 命中段（1_24 … 1_34 共 11 张，每张停 1 帧 @24fps）。
 * 只给飞行段会把命中帧提前摘掉 —— 屏幕上永远停在 1_24，正是「没有后续序列帧」那次报障。
 * 视图按 `event.flightSeconds` 单独算位置插值，尾段不会把剑气拖慢。
 */
export const ZC_DASH_EFFECT_TOTAL_SECONDS = zcWarriorQiTotalSeconds(ZC_DASH_EFFECT_SECONDS);

/**
 * 剑气在屏幕竖直方向的抬升（视图 px）。
 * 画布 123×141，居中对齐会有一半插进地面；必须用事件级 visualLiftPx，
 * 不能写进 prefab 的 _lpos：宿主会按弹道转角，本地 +Y 会被转成侧移/下沉。
 * 取 40 ≈ 兵种视觉腰线，剑气从身体高度掠过。
 */
export const ZC_DASH_EFFECT_LIFT_PX = 40;

/** 落地自保的表现：刀盾兵_护盾。*/
export const ZC_DASH_GUARD_PREFAB_PATH = ZC_EFFECT_PATHS.dashGuard;

/** 护盾表现播放时长（秒）= 17 帧 ÷ 12fps。*/
export const ZC_DASH_GUARD_SECONDS = ZC_EFFECT_TUNING.dashGuardSeconds;

/**
 * 推一条「刀盾兵_护盾」的纯表现事件。两个调用点共用同一份字段口径：
 * 巨力坚果 68002「巨力护盾」给自己挂一圈；波利奥 68006「吃口菠萝」给 selfCastAllyRadius 内每个己方单位各挂一圈。
 * 时长必须按帧数走完：prefab 是 17 帧 @12fps（≈1.417s），拍短会截断动画；不要拿技能持续秒数当事件时长。
 * 纯表现：radius / damage 都是 0；护盾数值由 applySelfShield 单独写。
 * 事件带 followSourceUnit，渲染层每帧搬到 sourceUnitId 的当前坐标；sourceUnitId 是被上盾的人，
 * 别改成施法者，给队友上盾时会跟错人。x/y 是第一帧落位，也是单位找不到时的兜底。
 * 资源必须按 self_cast / skill_params 两条行为组登记进 ZCEffectCatalog.unitPrefabPaths，漏收就是「预热有、实战没有」。
 */
export function pushDashGuardVisualEvent(
    state: ZCSnapshot, unit: ZCUnitState, x: number, y: number, now: number,
    skillId = 0, skillName = '',
): void {
    state.combatEvents.push({
        id: state.nextCombatEventId++,
        type: ZCCombatEventType.Melee,
        owner: unit.owner,
        sourceUnitId: unit.id,
        targetUnitId: null,
        skillId,
        skillName,
        effectKey: null,
        projectileKey: null,
        effectPrefabPath: ZC_DASH_GUARD_PREFAB_PATH,
        fromX: x,
        fromY: y,
        toX: x,
        toY: y,
        radius: 0,
        damage: 0,
        empowered: false,
        audioCue: ZCCombatAudioCue.Mute,
        startedAt: now,
        durationSeconds: ZC_DASH_GUARD_SECONDS,
        //  这圈护盾挂在人身上，角色移动时要跟着走（见上方注释）。
        followSourceUnit: true,
    });
}

/** 这条行为键走不走「冲锋」车道。*/
export function zcIsChargeBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey === ZC_CHARGE_SHIELD_BEHAVIOR_KEY
        || behaviorKey === ZC_LEGACY_DASH_BEHAVIOR_KEY;
}

/** 行为键 → 这条车道需要的 prefab 路径；不是这条车道返回空数组。*/
export function zcChargeEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsChargeBehavior(behaviorKey) ? zcEffectPathsForBehavior(behaviorKey) : [];
}

/** 冲锋后「自身受到伤害降低 N%」的状态 id。*/
export function dashGuardStatusId(reducePct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.dashGuard}:${reducePct.toFixed(4)}:${seconds.toFixed(2)}__`;
}

/** 冲锋命中后「目标受到的伤害提高 N%」的状态 id。*/
export function dashVulnerableStatusId(pct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.dashVulnerable}:${pct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
