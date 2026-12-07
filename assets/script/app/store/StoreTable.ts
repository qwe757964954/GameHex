/**
 * 商城版面表。引擎无关，构建器和单测都直接 import；美术清单见 `tests/fixtures/store-section-layout.ts`。
 *
 * FGUI 真源是 `主界面_商店/组件/组件_商店_界面.xml`：一条长滚动，外壳
 * `Store` + 5 个独立分段 prefab，顺序与外壳 list 的 item 一致。
 * 分段高度按段内 list 的实际内容计算，不能直接取设计稿里的占位尺寸。
 */

// 分段版面。key 顺序即外壳 list 的 item 顺序。
export enum StoreSectionKey {
    Gem = 'gem',
    Gift = 'gift',
    Gold = 'gold',
    Silver = 'silver',
    Goods = 'goods',
}

export interface IStoreSection {
    readonly key: StoreSectionKey;
    /** 段标题（截图逐字）。 */
    readonly title: string;
    /** 分段 prefab（`resources/ui/Store/<prefab>.prefab`）。 */
    readonly prefab: string;
    /** 该段竖排或横排的行数；gem/gift 为 0，表示不走三列网格。 */
    readonly rows: number;
    /** 段内卡片总数。gem 2 张，gift 1 张，其余与对应段的行表一致。 */
    readonly cards: number;
    /** 行距（FGUI `list lineGap`）；`gem`/`gift` 为 0。 */
    readonly lineGap: number;
}

/** 三列网格分段排版常量（STORE_SECTIONS 由此派生）。 */
const STORE_GRID = {
    /** FGUI 段内 `list lineGap`：元宝页 20，铜钱/杂货页 10。 */
    lineGap: { gold: 20, silver: 10, goods: 10 } as Readonly<Record<string, number>>,
    /** 三列网格段的行数（STORE_SECTIONS[].rows 由此派生）。 */
    rows: { gold: 2, silver: 2, goods: 3 } as Readonly<Record<string, number>>,
} as const;

/** 分段列表。gem/gift 不走三列网格，行数为 0。 */
export const STORE_SECTIONS: readonly IStoreSection[] = [
    { key: StoreSectionKey.Gem, title: '宝石宝箱', prefab: 'StoreGemBox', rows: 0, cards: 2, lineGap: 0 },
    { key: StoreSectionKey.Gift, title: '50关卡礼包', prefab: 'StoreLevelGift', rows: 0, cards: 1, lineGap: 0 },
    { key: StoreSectionKey.Gold, title: '金币', prefab: 'StoreGold', rows: STORE_GRID.rows.gold, cards: 6, lineGap: STORE_GRID.lineGap.gold },
    { key: StoreSectionKey.Silver, title: '银币', prefab: 'StoreSilver', rows: STORE_GRID.rows.silver, cards: 4, lineGap: STORE_GRID.lineGap.silver },
    { key: StoreSectionKey.Goods, title: '黑市宝物', prefab: 'StoreGoods', rows: STORE_GRID.rows.goods, cards: 7, lineGap: STORE_GRID.lineGap.goods },
] as const;

/**
 * 段键 → 段配置的索引。`STORE_SECTIONS` 仍是版面顺序的唯一真源，这张表由它派生。
 */
const STORE_SECTION_BY_KEY: Readonly<Record<StoreSectionKey, IStoreSection>> = Object.freeze(
    STORE_SECTIONS.reduce(
        (table, section) => {
            table[section.key] = section;
            return table;
        },
        {} as Record<StoreSectionKey, IStoreSection>,
    ),
);

/**
 * 取段配置。`key` 来自 prefab（运行时是普通字符串），这里做**一次**收窄并校验：
 * 配错的段键当场抛、报出键名，而不是返回 `null` 让每个调用方各写一遍
 * 「找不到就告警、界面保持 prefab 现状」的降级分支。
 */
export function storeSectionOf(key: string): IStoreSection {
    const section = STORE_SECTION_BY_KEY[key as StoreSectionKey];
    if (!section) throw new Error(`[StoreTable] 未知商城段键「${key}」`);
    return section;
}


/** 资源条显示哪些格由 Store.prefab 的 ResBar.resKeys 决定，代码不再保留第二份配置。 */
