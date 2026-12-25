import type { IWallAction, WallViewState } from '../model/WallModel';

type WallSkill = WallViewState['skillRows'][number];

export function formatWallNameplate(state: WallViewState): string {
    if (!state.preview.owned) return `${state.preview.name} · 待激活`;
    return `${state.preview.name} Lv.${state.wall.level}`;
}

export function formatWallDurability(state: WallViewState): string {
    if (!state.preview.owned) {
        return `<b>激活后耐久 <color=#4ADE80>${state.activatedHp ?? '—'}</color></b>`;
    }
    const current = String(state.hp ?? '—');
    if (state.nextHp === null) {
        return `<b>耐久 ${current}</b>`;
    }
    return `<b>耐久 ${current} <color=#94A3B8>▶</color> <color=#4ADE80>${state.nextHp}</color></b>`;
}

export function formatWallSubStats(state: WallViewState): string {
    if (!state.preview.owned) {
        const buff = state.previewFirstStar?.desc;
        return buff && buff !== '无加成'
            ? `初始 ★1 · ${buff}`
            : '初始 ★1 · 解锁专属属性';
    }
    const parts: string[] = [];
    if (state.preview.type !== 0 && state.skinNow?.desc && state.skinNow.desc !== '无加成') {
        parts.push(state.skinNow.desc);
    }
    parts.push(`星级 +${state.skinHp}%`);
    parts.push(`技能 +${state.skillHp}%`);
    return parts.join(' · ');
}

export function formatWallSkillNodeTag(skill: WallSkill): string {
    return skill.unlocked ? `Lv.${skill.level}` : `Lv.${skill.unlockLevel}`;
}

export function formatWallSkillBadge(skill: WallSkill): string {
    return skill.unlocked ? `Lv.${skill.level}/${skill.maxLevel}` : `Lv.${skill.unlockLevel} 解锁`;
}

export function formatWallSkillDesc(skill: WallSkill): string {
    if (!skill.unlocked) return skill.previewDesc;
    if (!skill.next) return `${skill.current}（已满级）`;
    const currentPct = skill.current.match(/[+-]?\d+(?:\.\d+)?%/g);
    const nextPct = skill.next.match(/[+-]?\d+(?:\.\d+)?%/g);
    if (currentPct?.length === 1 && nextPct?.length === 1) {
        return `${skill.current} → ${nextPct[0]}`;
    }
    return `${skill.current}（下级：${skill.next}）`;
}

export function formatWallCost(action: IWallAction, showOwned: boolean): string {
    return action.costs.map(cost => (showOwned ? `${cost.owned}/${cost.number}` : String(cost.number))).join('   ');
}
