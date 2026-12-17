import { ZCCombatEventType } from './ZCCombatCatalog';

export interface IZCActiveSkillCastSource {
    readonly attackSkillId: number;
    readonly activeSkillIds?: readonly number[];
}

export interface IZCActiveSkillCastEvent {
    readonly type?: ZCCombatEventType;
    readonly skillId: number;
    readonly empowered?: boolean;
    readonly beamHold?: boolean;
    readonly damage?: number;
    readonly effectKey?: string;
}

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

export function zcIsAnnounceSkillKind(kind: string | undefined | null): boolean {
    if (typeof kind !== 'string') return false;
    return ZC_ANNOUNCE_SKILL_KINDS.includes(kind.trim());
}

export interface IZCAnnounceSkillPlanLike {
    readonly unitId: string;
    readonly behaviorKey?: string;
    readonly skillName?: string;

    readonly skillKind?: string;
}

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
