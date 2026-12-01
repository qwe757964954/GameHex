/**
 * 冲锋车道（charge_shield / legacy_dash）的 facade。
 *
 * 两条路径、行为键、时长与三个状态 id 前缀已迁到目录/调参表；
 * 本文件只保留原导出名与纯函数。
 */

import type { ZCSnapshot, ZCUnitState } from './ZCGameTypes';
import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_STATUS_PREFIX, ZC_EFFECT_TUNING } from './ZCEffectTuning';
import { ZCCombatEventType } from './ZCCombatCatalog';

/** 菌盾冲锋的行为键。*/
export const ZC_CHARGE_SHIELD_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.chargeShield;

/** 冲锋 / 尖刺冲锋的行为键。*/
export const ZC_LEGACY_DASH_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.legacyDash;

/**
 * 冲锋位移的表现：【战士通用剑气】（2026-11-25 第 49 批换掉「轻骑兵_冲锋」残影）。
 *
 * 三条冲锋车道（菌盾冲锋 101204 / 冲锋 102303 / 尖刺冲锋 102703）共用这一张：
 * 事件仍是 `Melee` + `from → to` 的一条线段，但视图会按目录里的 `flight` 把它当**子弹**播 ——
 * 位置逐帧从起冲点插值到落点，转角 = 弹道方向 + 180°（美术凸面朝 −X）。
 *
 * 🔴 别把 `anchor: 'midpoint'` 的旧口径搬回来：那是「残影贴在线段中点」的补丁，
 * 视图的飞行分支在锚点逻辑**之前**就 `return` 了，两套一起写只会让人以为它还在用锚点。
 */
export const ZC_DASH_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.warriorQi;

/** 冲锋残影时长（秒）。*/
export const ZC_DASH_EFFECT_SECONDS = ZC_EFFECT_TUNING.dashSeconds;

/**
 * 剑气在屏幕竖直方向上的抬升（视图 px，2026-11-25 第 49 批）。
 *
 * 原料是「线段中点残影」（画布 120×56），压着冲锋线放只低 28px，看不出问题；
 * 换成剑气后画布是 **123×141**（≈1.4 个兵种高），居中对齐就等于**一半插进地面**。
 *
 * 🔴 必须是**事件级** `visualLiftPx`，不能写进 prefab 的 `_lpos`：宿主节点会按弹道转角
 * （剑气朝右时转 180°），本地 +Y 会被一起转成「侧移 / 下沉」，四个方向表现各不相同。
 * 视图在 `setRotationFromEuler` 之后读它、加在 `mapToViewY` 上 ⇒ 永远是屏幕竖直方向。
 *
 * 取 40 ≈ 兵种视觉（画布 98）的腰线：剑气从身体高度掠过，而不是贴着地面推。
 */
export const ZC_DASH_EFFECT_LIFT_PX = 40;

/** 落地自保的表现：刀盾兵_护盾。*/
export const ZC_DASH_GUARD_PREFAB_PATH = ZC_EFFECT_PATHS.dashGuard;

/** 护盾表现播放时长（秒）= 17 帧 ÷ 12fps。*/
export const ZC_DASH_GUARD_SECONDS = ZC_EFFECT_TUNING.dashGuardSeconds;

/**
 * 推一条「刀盾兵_护盾」的纯表现事件（2026-11-21 第 37 / 38 批）。
 *
 * 两个调用点共用同一份字段口径，避免「一批的盾看得见、另一批看不见」：
 *  · 第 37 批 巨力坚果 68002「巨力护盾」（2026-11-25 前叫「亡者护盾」）—— 上盾那一刻给自己挂一圈；
 *  · 第 38 批 波利奥 68006「吃口菠萝」—— 给 `selfCastAllyRadius` 内每个己方单位
 *    （含施法者自己）各挂一圈。
 *
 * 🔴 **必须按帧数走完**：这份 prefab 是 17 帧 @12fps 的序列帧（`ZC_DASH_GUARD_SECONDS`
 * = 17 ÷ 12 ≈ 1.417s），拍一个更短的时长会把动画截断在半路（§29.7 同一条口径）。
 * 所以**不**拿技能的持续秒数 / `shieldSeconds` 当事件时长 —— 那会把一层 loop 动画
 * 钉在原地播十几秒，而本体早就走开了。
 *
 * 🔴 **纯表现**：`radius` / `damage` 都是 0，谁都不结算；护盾数值由
 * `ZCAttackResolutionSystem.applySelfShield` 单独写。
 *
 * 🔴 **跟随被上盾的那个单位**（2026-11-30 第 66 批，用户原话「护盾特效没有根据角色移动，
 * 停留在了原地」）：原来是「`from == to`，钉在推它的那一刻的坐标上」，角色一走开圈就留在原地。
 * 现在事件带 `followSourceUnit`，渲染世界每帧把它搬到 `sourceUnitId` 那个单位的当前世界坐标
 * （节点仍留在 `mapLayer`，层序与池化回收都不用改）。
 *
 * 事件里的 `sourceUnitId` = **被上盾的人**（巨力坚果那处是施法者自己；波利奥给队友上盾时
 * 传进来的是每个队友），所以跟随它天然正确 —— 别改成「跟施法者」，给队友上盾时会跟错人。
 * 坐标 `x/y` 仍照给：它是**第一帧**的落位，也是单位一时找不到时的兜底。
 *
 * 资源必须进本局清单：路径按 `self_cast` / `skill_params` 两条行为组、按单位覆盖登记在
 * `ZCEffectCatalog`（`unitPrefabPaths`）里，漏收就是「预热有、实战没有」。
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
        startedAt: now,
        durationSeconds: ZC_DASH_GUARD_SECONDS,
        //  第 66 批：这圈护盾挂在人身上，角色移动时要跟着走（见上方注释）。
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
