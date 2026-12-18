export enum StoreSectionKey {
    Gem = 'gem',
    Gift = 'gift',
    Gold = 'gold',
    Silver = 'silver',
    Goods = 'goods',
}

export interface IStoreSection {
    readonly key: StoreSectionKey;
    readonly title: string;
    readonly prefab: string;
    readonly rows: number;
    readonly cards: number;
    readonly lineGap: number;
}

const STORE_GRID = {
    lineGap: { gold: 16, silver: 0, goods: 12 } as Readonly<Record<string, number>>,
    rows: { gold: 2, silver: 1, goods: 3 } as Readonly<Record<string, number>>,
} as const;

export const STORE_SECTIONS: readonly IStoreSection[] = [
    { key: StoreSectionKey.Gem, title: '宝石宝箱', prefab: 'StoreGemBox', rows: 0, cards: 2, lineGap: 0 },
    { key: StoreSectionKey.Gift, title: '50关卡礼包', prefab: 'StoreLevelGift', rows: 0, cards: 1, lineGap: 0 },
    { key: StoreSectionKey.Gold, title: '金币', prefab: 'StoreGold', rows: STORE_GRID.rows.gold, cards: 6, lineGap: STORE_GRID.lineGap.gold },
    { key: StoreSectionKey.Silver, title: '银币', prefab: 'StoreSilver', rows: STORE_GRID.rows.silver, cards: 4, lineGap: STORE_GRID.lineGap.silver },
    { key: StoreSectionKey.Goods, title: '黑市宝物', prefab: 'StoreGoods', rows: STORE_GRID.rows.goods, cards: 7, lineGap: STORE_GRID.lineGap.goods },
] as const;

const STORE_SECTION_BY_KEY: Readonly<Record<StoreSectionKey, IStoreSection>> = Object.freeze(
    STORE_SECTIONS.reduce(
        (table, section) => {
            table[section.key] = section;
            return table;
        },
        {} as Record<StoreSectionKey, IStoreSection>,
    ),
);

export function storeSectionOf(key: string): IStoreSection {
    const section = STORE_SECTION_BY_KEY[key as StoreSectionKey];
    if (!section) throw new Error(`[StoreTable] 未知商城段键「${key}」`);
    return section;
}
