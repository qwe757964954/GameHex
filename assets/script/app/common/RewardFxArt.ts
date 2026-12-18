import { cardItemIdsOf } from '../itemdetail/ItemDetailTable';
import { TERRITORY_CARD_FRAGMENT_FX_ARTS, TERRITORY_RANDOM_GAIN_READOUT_ART } from '../ArtPaths';
import { toCount } from '../../core/value/Coerce';

export const RACE_EXP_ICON_PREFIX = 'icons/item/种族经验球_';

export const RACE_EXP_FX_ART = TERRITORY_RANDOM_GAIN_READOUT_ART;

export const CARD_FRAGMENT_FX_ARTS = TERRITORY_CARD_FRAGMENT_FX_ARTS;

export function cardFragmentColorIndex(quality: unknown): number {
    const grade = Math.floor(Number(quality));
    if (!Number.isFinite(grade) || grade < 1) return 0;
    return Math.min(CARD_FRAGMENT_FX_ARTS.length - 1, grade - 1);
}

export interface IFxItemRow {
    readonly resId?: unknown;
    readonly icon?: unknown;
    readonly quality?: unknown;
}

export interface IFxCardLevelUpRow {
    readonly costCardID?: unknown;
    readonly costArmyLevelID?: unknown;
    readonly costGeneralLevelID?: unknown;
}

export interface IRewardFxIconQuery {
    readonly itemRows: readonly IFxItemRow[];
    readonly cardItemIds: ReadonlySet<number>;
    readonly raceExpIds: ReadonlySet<number>;
}

function iconOf(row: IFxItemRow | undefined): string {
    return typeof row?.icon === 'string' ? row.icon.trim() : '';
}

const itemRowIndexCache = new WeakMap<readonly IFxItemRow[], Map<number, IFxItemRow>>();

function itemRowOf(rows: readonly IFxItemRow[], id: number): IFxItemRow | undefined {
    let index = itemRowIndexCache.get(rows);
    if (!index) {
        index = new Map<number, IFxItemRow>();
        for (const row of rows) {
            const rowId = toCount(row?.resId);
            if (rowId > 0 && !index.has(rowId)) index.set(rowId, row);
        }
        itemRowIndexCache.set(rows, index);
    }
    return index.get(id);
}

export function rewardFxIconQueryOf(
    itemRows: readonly IFxItemRow[] | null | undefined,
    cardLevelUpRows: readonly IFxCardLevelUpRow[] | null | undefined,
): IRewardFxIconQuery {
    const rows = itemRows ?? [];
    const raceExpIds = new Set<number>();
    for (const row of cardLevelUpRows ?? []) {
        const army = toCount(row?.costArmyLevelID);
        if (army > 0) raceExpIds.add(army);
        const general = toCount(row?.costGeneralLevelID);
        if (general > 0) raceExpIds.add(general);
    }
    for (const row of rows) {
        const resId = toCount(row?.resId);
        if (resId > 0 && iconOf(row).startsWith(RACE_EXP_ICON_PREFIX)) raceExpIds.add(resId);
    }
    return { itemRows: rows, cardItemIds: cardItemIdsOf(cardLevelUpRows), raceExpIds };
}

export function rewardFxIconPathOf(resId: unknown, query: IRewardFxIconQuery | null | undefined): string {
    const id = Number(resId);
    if (!Number.isSafeInteger(id) || id <= 0 || !query) return '';
    const row = itemRowOf(query.itemRows, id);
    if (query.raceExpIds.has(id) || iconOf(row).startsWith(RACE_EXP_ICON_PREFIX)) return RACE_EXP_FX_ART;
    if (query.cardItemIds.has(id)) return CARD_FRAGMENT_FX_ARTS[cardFragmentColorIndex(row?.quality)] ?? '';
    return '';
}
