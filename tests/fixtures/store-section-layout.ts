/** Store 分段几何与美术对账夹具：生产侧仅保留 `STORE_SECTIONS` 与 `storeSectionOf`。 */
import {
    STORE_SECTIONS,
    type StoreSectionKey,
} from '../../assets/script/app/store/StoreTable';

export const STORE_ART = {
    root: 'image/store',
    bg: 'store_bg_office',
    panel: 'sd_bg_01',
    npc: 'store_npc_broker',
    title: 'title_brown',
    chestLow: 'sd_panel_01',
    chestHigh: 'sd_panel_02',
    giftCard: 'gklb',
    tag: 'kfqd01',
    rebate: 'newsd3',
    arrow: 'btn_jiantou',
    dotOn: 'sd3',
    dotOff: 'sd5',
    card: 'kfqd03',
    btnGold: 'TY_btn21',
    btnGreen: 'TY_btn22',
    btnGrey: 'TY_btn10',
    iconVideoNew: 'img_video_new',
    iconVideo: 'img_video',
    pill: 'zj3',
    itemFrame: 'icon_fg_selected',
    help: 'zx_btn01',
    sliced: new Set<string>([
        'sd_bg_01',
        'title_brown',
        'sd_panel_01',
        'sd_panel_02',
        'kfqd03',
        'TY_btn21',
        'TY_btn10',
        'zj3',
        'icon_fg_selected',
    ]) as ReadonlySet<string>,
} as const;

export const STORE_GRID = {
    lineGap: { gold: 20, silver: 10, goods: 10 } as Readonly<Record<string, number>>,
    rows: { gold: 2, silver: 2, goods: 3 } as Readonly<Record<string, number>>,
} as const;

export const STORE_GRID_COL_X: readonly number[] = [-215, 0, 215];
export const STORE_CARD_H = 276;
export const STORE_SECTION_LIST_TOP: Readonly<Record<StoreSectionKey, number>> = {
    gem: 89, gift: 85, gold: 90, silver: 79, goods: 88,
};
export const STORE_SECTION_H: Readonly<Record<StoreSectionKey, number>> = {
    gem: 842,
    gift: 365,
    gold: STORE_SECTION_LIST_TOP.gold + (STORE_GRID.rows.gold! * STORE_CARD_H + (STORE_GRID.rows.gold! - 1) * STORE_GRID.lineGap.gold!),
    silver: STORE_SECTION_LIST_TOP.silver + (STORE_GRID.rows.silver! * STORE_CARD_H + (STORE_GRID.rows.silver! - 1) * STORE_GRID.lineGap.silver!),
    goods: STORE_SECTION_LIST_TOP.goods + (STORE_GRID.rows.goods! * STORE_CARD_H + (STORE_GRID.rows.goods! - 1) * STORE_GRID.lineGap.goods!),
};
export const STORE_SECTION_GAP = 10;
export const STORE_CONTENT_H: number =
    STORE_SECTIONS.reduce((sum, section) => sum + STORE_SECTION_H[section.key], 0)
    + STORE_SECTION_GAP * (STORE_SECTIONS.length - 1);

export function storeSectionTop(key: StoreSectionKey): number {
    let y = 0;
    for (const section of STORE_SECTIONS) {
        if (section.key === key) return y;
        y -= STORE_SECTION_H[section.key] + STORE_SECTION_GAP;
    }
    return y;
}
