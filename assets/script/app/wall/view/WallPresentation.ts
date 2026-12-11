import type { IWallAction, WallViewState } from '../model/WallModel';

export function formatWallSkillProgress(skill: WallViewState['skillRows'][number]): string {
    if (!skill.unlocked) return `城墙 Lv.${skill.unlockLevel} 解锁`;

    const level = `Lv.${skill.level}/${skill.maxLevel}`;
    const descriptions = [skill.current, skill.next].filter(Boolean);
    const percentages = descriptions.map(text => text.match(/[+-]?\d+(?:\.\d+)?%/g));
    if (percentages.length && percentages.every(values => values?.length === 1)) {
        const values = percentages.map(([value]) => skill.id === 1 && !value.startsWith('+') ? '+' + value : value);
        return `${level}    ${values.join(' → ')}`;
    }
    return [level, ...descriptions].join('\n');
}

export function formatWallStars(count: number): string {
    const filled = Math.min(count, 5);
    return `<outline color=#593714 width=1><color=#FFCC35>${'★'.repeat(filled)}</color><color=#65594D>${'★'.repeat(5 - filled)}</color></outline>`;
}

export function formatWallCost(action: IWallAction, owned: boolean): string {
    return action.costs.map(cost => owned ? `${cost.number} / ${cost.owned}` : String(cost.number)).join('   ');
}
