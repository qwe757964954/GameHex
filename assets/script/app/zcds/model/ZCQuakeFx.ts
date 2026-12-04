/**
 * 仙桃行者重击与重骑兵武将技特效导出。
 * 模型侧据此推送目标脚下重击纯表现事件，视图侧按目标锚点配置定位播放。
 */

import { ZCCombatAudioCue, type ZCSnapshot } from './ZCGameTypes';
import type { ZCOwner } from './ZCMapConfig';
import { ZCCombatEventType } from './ZCCombatCatalog';
import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

/** 重击落地柱：`仙桃行者_重击技能`（29 帧一次性演出，由 `tools/build_xiantao_quake_fx.py` 生成）。*/
export const ZC_QUAKE_STRIKE_PREFAB_PATH = ZC_EFFECT_PATHS.quakeStrike;

/** 播放时长（秒），对应 29 帧每秒 24 帧，需与动画序列时长严格匹配以免截断。 */
export const ZC_QUAKE_STRIKE_SECONDS = ZC_EFFECT_TUNING.quakeStrikeSeconds;

/**
 * 武将技专属美术破例生效白名单（按强化技能编号索引）。
 * 未登记技能统一继承对应普攻造型；登记路径则在释放强化一击时按路径播放特效，登记为 null 表示由其余专属表现通道接管而不再附带贴图。
 */
export type ZCEmpoweredFxOverride = string | null;

export const ZC_EMPOWERED_FX_OVERRIDES: Readonly<Record<number, ZCEmpoweredFxOverride>> = Object.freeze({
    // 重骑兵武将技 36241（重骑兵 68015 / 运动霸 68027 共用 `30241 重骑兵普攻` 的强化那一击）。
    36241: ZC_QUAKE_STRIKE_PREFAB_PATH,
    // 仙桃行者大地之力强化一击切换为弹道并配合重击柱表现，不继承普攻刀光避免双重挥击叠图。
    30844: null,
    // 魔术师鹿神守护强化一击召唤小鹿出击，设为 null 以免继承普攻火球贴图掩盖小鹿与火焰叠层。
    30854: ZC_EFFECT_PATHS.deerGuard,
});

/**
 * 查询强化技能的专属造型覆盖；未登记返回 undefined（回退普攻造型），显式登记 null 表示隐藏强化贴图。
 */
export function zcEmpoweredFxOverrideOf(skillId: number | null | undefined): ZCEmpoweredFxOverride | undefined {
    if (skillId == null) return undefined;
    return ZC_EMPOWERED_FX_OVERRIDES[skillId];
}

/**
 * 推送一条落点重击纯表现事件，起终点均固定为目标坐标且伤害与半径为 0，仅播放固定帧长动画而不参与伤害结算。
 */
export function pushQuakeStrikeVisualEvent(
    state: ZCSnapshot,
    x: number,
    y: number,
    now: number,
    options: { readonly owner: ZCOwner; readonly sourceUnitId: number; readonly skillId?: number; readonly skillName?: string },
): void {
    state.combatEvents.push({
        id: state.nextCombatEventId++,
        type: ZCCombatEventType.Melee,
        owner: options.owner,
        sourceUnitId: options.sourceUnitId,
        targetUnitId: null,
        skillId: options.skillId ?? 0,
        skillName: options.skillName ?? '',
        effectKey: null,
        projectileKey: null,
        effectPrefabPath: ZC_QUAKE_STRIKE_PREFAB_PATH,
        fromX: x,
        fromY: y,
        toX: x,
        toY: y,
        radius: 0,
        damage: 0,
        empowered: false,
        audioCue: ZCCombatAudioCue.Mute,
        startedAt: now,
        durationSeconds: ZC_QUAKE_STRIKE_SECONDS,
    });
}
