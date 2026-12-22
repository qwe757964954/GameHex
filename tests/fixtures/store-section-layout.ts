import type { StoreSectionKey } from '../../assets/script/app/store/StoreTable';

export const STORE_ART = {
    root: 'image/store',
    bg: 'store_scene_bg',
    panel: 'store_panel_dark',
    title: 'store_title_ribbon',
    cardBlue: 'store_card_blue',
    cardGreen: 'store_card_green',
    cardPurple: 'store_card_purple',
    tabBarBg: 'store_tabbar_bg',
    tabOn: 'store_tab_active',
    saleTag: 'store_sale_tag',
    chestLow: 'store_botanical_chest_low',
    chestHigh: 'store_botanical_chest_high',
    giftCard: 'store_botanical_gift',
    rebate: 'store_botanical_rebate',
    slot: 'store_botanical_slot',
    btnGold: 'store_botanical_btn_gold',
    btnCream: 'store_botanical_btn_cream',
    cardGold: 'store_botanical_card_gold',
    oldCardBlue: 'store_botanical_card_blue',
    video: 'store_botanical_video',
    help: 'store_botanical_help',
    gemBlue: 'sd12',
    gemGold: 'sd11',
    gemPurple: 'sd10',
    newArt: [
        'store_scene_bg',
        'store_panel_dark',
        'store_title_ribbon',
        'store_card_purple',
        'store_card_blue',
        'store_card_green',
        'store_tabbar_bg',
        'store_tab_active',
        'store_sale_tag',
        'store_gold_first_tag',
        'store_gold_bonus_badge',
        'store_gold_coin',
        'store_gold_pile_01',
        'store_gold_pile_02',
        'store_gold_pile_03',
        'store_gold_pile_04',
        'store_gold_pile_05',
        'store_gold_pile_06',
    ],
} as const;

export const STORE_GRID = {
    lineGap: { gold: 20, silver: 0, goods: 20 } as const,
    rows: { gold: 2, silver: 1, goods: 3 } as const,
    cols: { gold: 3, silver: 4, goods: 3 } as const,
} as const;

export const STORE_GRID_COL_X: readonly number[] = [-231, 0, 231];
export const STORE_GOODS_COL_X: readonly number[] = [-230, 0, 230];
export const STORE_SILVER_COL_X: readonly number[] = [-253.5, -84.5, 84.5, 253.5];
export const STORE_CARD_W = { gold: 196, silver: 158, goods: 196 } as const;
export const STORE_CARD_H = { gold: 261, silver: 214, goods: 261 } as const;
export const STORE_SECTION_LIST_TOP: Readonly<Record<StoreSectionKey, number>> = {
    gem: 87, gift: 0, gold: 87, silver: 87, goods: 87,
};
export const STORE_SECTION_H: Readonly<Record<StoreSectionKey, number>> = {
    gem: 623, gift: 296, gold: 629, silver: 301, goods: 910,
};
export const STORE_GROUP_GAP = { Offers: 14, Gold: 16, Goods: 16 } as const;
export const STORE_TAB_SECTIONS = {
    Offers: ['gift', 'gem'],
    Gold: ['gold'],
    Goods: ['silver', 'goods'],
} as const;
export const STORE_OFFERS_H = STORE_SECTION_H.gift + STORE_SECTION_H.gem + STORE_GROUP_GAP.Offers;
export const STORE_GOLD_H = STORE_SECTION_H.gold;
export const STORE_GOODS_H = STORE_SECTION_H.silver + STORE_SECTION_H.goods + STORE_GROUP_GAP.Goods;
export const STORE_CONTENT_PADDING_BOTTOM = 10;