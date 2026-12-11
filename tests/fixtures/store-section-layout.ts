/** Store 分段几何与美术对账夹具：生产侧仅保留 `STORE_SECTIONS` 与 `storeSectionOf`。 */
import type { StoreSectionKey } from '../../assets/script/app/store/StoreTable';

export const STORE_ART = {
    root: 'image/store',
    bg: 'store_bg_office',
    npc: 'store_npc_broker',
    title: 'store_botanical_title',
    chestLow: 'store_botanical_chest_low',
    chestHigh: 'store_botanical_chest_high',
    giftCard: 'store_botanical_gift',
    rebate: 'store_botanical_rebate',
    slot: 'store_botanical_slot',
    btnGold: 'store_botanical_btn_gold',
    btnCream: 'store_botanical_btn_cream',
    cardBlue: 'store_botanical_card_blue',
    cardGreen: 'store_botanical_card_green',
    cardPurple: 'store_botanical_card_purple',
    cardGold: 'store_botanical_card_gold',
    tabBarBg: 'store_botanical_tabbar_bg',
    tabOn: 'store_botanical_tab_on',
    tabOffers: 'store_botanical_tab_offers',
    tabBasics: 'store_botanical_tab_basics',
    video: 'store_botanical_video',
    help: 'store_botanical_help',
    gemBlue: 'sd12',
    gemGold: 'sd11',
    gemPurple: 'sd10',
    sliced: new Set<string>([
        'store_botanical_btn_gold',
        'store_botanical_btn_cream',
        'store_botanical_card_blue',
        'store_botanical_card_green',
        'store_botanical_card_purple',
        'store_botanical_card_gold',
        'store_botanical_slot',
        'store_botanical_tabbar_bg',
        'store_botanical_tab_on',
    ]) as ReadonlySet<string>,
} as const;

export const STORE_GRID = {
    lineGap: { gold: 16, silver: 0, goods: 12 } as const,
    rows: { gold: 2, silver: 1, goods: 3 } as const,
    cols: { gold: 3, silver: 4, goods: 3 } as const,
} as const;

export const STORE_GRID_COL_X: readonly number[] = [-227, 0, 227];
export const STORE_SILVER_COL_X: readonly number[] = [-253.5, -84.5, 84.5, 253.5];
export const STORE_CARD_W = { gold: 212, silver: 158, goods: 212 } as const;
export const STORE_CARD_H = { gold: 272, silver: 214, goods: 252 } as const;
export const STORE_SECTION_LIST_TOP: Readonly<Record<StoreSectionKey, number>> = {
    gem: 54, gift: 0, gold: 56, silver: 56, goods: 56,
};
export const STORE_SECTION_H: Readonly<Record<StoreSectionKey, number>> = {
    gem: 590, gift: 296, gold: 616, silver: 270, goods: 836,
};
export const STORE_GROUP_GAP = { Offers: 14, Basics: 16 } as const;
export const STORE_TAB_SECTIONS = { Offers: ['gift', 'gem'], Basics: ['goods', 'silver', 'gold'] } as const;
export const STORE_OFFERS_H = STORE_SECTION_H.gift + STORE_SECTION_H.gem + STORE_GROUP_GAP.Offers;
export const STORE_BASICS_H =
    STORE_SECTION_H.goods + STORE_SECTION_H.silver + STORE_SECTION_H.gold + STORE_GROUP_GAP.Basics * 2;
export const STORE_CONTENT_PADDING_BOTTOM = 10;
