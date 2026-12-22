import { isTerritoryModelBuildingId, isTerritoryModelRewardId } from './TerritoryMapConfig';
import {
    TERRITORY_PREVIEW_TYPE,
    type ITerritoryPreviewRule,
} from './TerritoryPreviewConfig';

export interface ITerritoryBonusCard {
    readonly cellId: number;
    readonly cardId: number;
}

export function buildTerritoryBonusCards(
    rules: readonly ITerritoryPreviewRule[] | undefined,
    revealedCells?: readonly number[],
    hiddenCells?: ReadonlySet<number> | null,
): readonly ITerritoryBonusCard[] {
    if (!rules || rules.length === 0) return [];
    const revealed = revealedCells ? new Set<number>(revealedCells) : null;
    const out: ITerritoryBonusCard[] = [];
    for (const rule of rules) {
        if (rule.type !== TERRITORY_PREVIEW_TYPE.Cell) continue;
        if (!(rule.cardId > 0)) continue;
        if (revealed && !revealed.has(rule.target)) continue;
        // 2026-12-21：267 的女主形象在野怪片区通过后收起（救援主角 `rescueHeroes` 接手）。
        // `hiddenCells` 由调用方传「整片已通过」的格子集合；不传 = 老行为（只按披露）。
        if (hiddenCells?.has(rule.target)) continue;
        out.push(Object.freeze({ cellId: rule.target, cardId: rule.cardId }));
    }
    out.sort((a, b) => a.cellId - b.cellId);
    const unique: ITerritoryBonusCard[] = [];
    for (const item of out) {
        if (unique.length > 0 && unique[unique.length - 1].cellId === item.cellId) continue;
        unique.push(item);
    }
    return unique;
}

export function territoryCellHostsModel(
    buildingId: string | null | undefined,
    bonusCards: readonly ITerritoryBonusCard[] | undefined,
    cellId: number,
    rewardId?: number | null,
): boolean {
    if (isTerritoryModelBuildingId(buildingId)) return true;
    if (isTerritoryModelRewardId(rewardId)) return true;
    if (!bonusCards?.length) return false;
    for (let i = 0; i < bonusCards.length; i += 1) {
        if (bonusCards[i].cellId === cellId) return true;
    }
    return false;
}
