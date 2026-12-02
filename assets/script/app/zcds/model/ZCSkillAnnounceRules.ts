/**
 * 主动技能施法判据与技能名索引纯规则（模型与音频共用，无视图或 UI 样式依赖）。
 */

import { ZCCombatEventType } from './ZCCombatCatalog';

/** 判断事件是否属于「主动技能真正施法那一拍」的最小来源信息。 */
export interface IZCActiveSkillCastSource {
    readonly attackSkillId: number;
    readonly activeSkillIds?: readonly number[];
}

/** 判断事件是否属于「主动技能真正施法那一拍」的最小事件切片。 */
export interface IZCActiveSkillCastEvent {
    readonly type?: ZCCombatEventType;
    readonly skillId: number;
    readonly empowered?: boolean;
    readonly beamHold?: boolean;
    readonly damage?: number;
    readonly effectKey?: string;
}

/**
 * 判别某条战斗事件是否属于「主动技能真正施法那一拍」。
 *
 * 通报与技能音效共用同一判据：武将技必算，普攻必不算，其余仅认 `activeSkillIds` 且区域类须结算过伤害。
 */
export function isZCActiveSkillCast(
    event: Readonly<IZCActiveSkillCastEvent>,
    source: IZCActiveSkillCastSource | undefined,
): boolean {
    if (event.beamHold || event.effectKey === 'hit') return false;
    if (event.empowered) return true;
    if (!source || event.skillId <= 0) return false;
    if (event.skillId === source.attackSkillId) return false;
    if (!(source.activeSkillIds ?? []).includes(event.skillId)) return false;
    return event.type !== ZCCombatEventType.Area || (event.damage ?? 0) > 0;
}

const ZC_ANNOUNCE_SKILL_KINDS: readonly string[] = ['active_cd', 'active_attack'];

/** 这条技能类型该不该通报。 */
export function zcIsAnnounceSkillKind(kind: string | undefined | null): boolean {
    if (typeof kind !== 'string') return false;
    return ZC_ANNOUNCE_SKILL_KINDS.includes(kind.trim());
}

/** 行为车道一次真施法取技能名的最小计划切片。 */
export interface IZCAnnounceSkillPlanLike {
    readonly unitId: string;
    readonly behaviorKey?: string;
    readonly skillName?: string;
    /** `pvpSkillPlan.skillKind`（`active_cd` / `active_attack` / `passive_stat`）。 */
    readonly skillKind?: string;
}

/** unitId:behaviorKey 映射主动技能真名（仅收录主动技能）。 */
export function zcAnnounceSkillNameIndex(
    plans: Iterable<IZCAnnounceSkillPlanLike> | null | undefined,
): ReadonlyMap<string, string> {
    const index = new Map<string, string>();
    if (!plans) return index;
    for (const plan of plans) {
        if (!plan || !zcIsAnnounceSkillKind(plan.skillKind)) continue;
        const behavior = typeof plan.behaviorKey === 'string' ? plan.behaviorKey.trim() : '';
        const name = typeof plan.skillName === 'string' ? plan.skillName.trim() : '';
        const unitId = typeof plan.unitId === 'string' ? plan.unitId : '';
        if (!unitId || !behavior || !name) continue;
        const key = `${unitId}:${behavior}`;
        if (!index.has(key)) index.set(key, name);
    }
    return index;
}

/** 全表主动技能名字集合（事件路径的放行名单）。 */
export function zcAnnounceActiveNames(
    plans: Iterable<IZCAnnounceSkillPlanLike> | null | undefined,
): ReadonlySet<string> {
    const out = new Set<string>();
    if (!plans) return out;
    for (const plan of plans) {
        if (!plan || !zcIsAnnounceSkillKind(plan.skillKind)) continue;
        const name = typeof plan.skillName === 'string' ? plan.skillName.trim() : '';
        if (name) out.add(name);
    }
    return out;
}
