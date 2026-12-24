import { COMMON_ART_ROOT, TABBAR_ART_ROOT, spriteFramePath } from '../ArtPaths';
import { resIconRoot } from '../common/ResTypes';
import { resolveItemIconRef, type IItemIconRef } from '../common/RewardIcon';

export const GIFT_ART_ROOT = 'image/gift';

export const GIFT_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    back: 'gf_btn_back',
    bottomBar: 'gf_bottom_bar',
    panelBg: 'gf_panel_bg',
    deco: 'gf_deco',
    rowBg: 'gf_row_bg',
    soldOut: 'gf_soldout',
    discount: 'gf_discount',
    subTabOff: 'gf_subtab_off',
    subTabOn: 'gf_subtab_on',
    tabDaily: 'gf_tab_daily',
    tabWeek: 'gf_tab_week',
    tabMonth: 'gf_tab_month',
    cardBg: 'gf_card_bg',
    cardStrip: 'gf_card_strip',
    cardSquare: 'gf_card_square',
    doubleTag: 'gf_double_tag',
    btnLingYu: 'gf_btn_lingyu',
    btnJingShi: 'gf_btn_jingshi',
    btnBuy: 'gf_btn_buy',
    iconStone: 'gf_icon_stone',
});

export const GIFT_SUB_TAB_ART: Readonly<Record<string, string>> = Object.freeze({
    daily: 'tabDaily',
    week: 'tabWeek',
    month: 'tabMonth',
});

export const GIFT_RES_ICON_ART: Readonly<Record<number, string>> = Object.freeze({
    6: '图标_灵石',
    7: '图标_铜币',
    8: '图标_洗炼石',
    9: '图标_体力',
    10: '图标_钻石',
});

export function giftResIconRef(resId: number): IItemIconRef | null {
    const name = GIFT_RES_ICON_ART[resId];
    if (!name) return null;
    return { root: resIconRoot(name), name };
}

export function giftCurrencyIconRef(): IItemIconRef {
    const name = GIFT_RES_ICON_ART[10];
    return { root: resIconRoot(name), name };
}

const GIFT_SHARED_ART: Readonly<Record<string, { root: string; name: string }>> = Object.freeze({
    back: { root: COMMON_ART_ROOT, name: 'ui/button/btn_back' },
    bottomBar: { root: TABBAR_ART_ROOT, name: 'tabbar_bg' },
    btnLingYu: { root: COMMON_ART_ROOT, name: 'ui/button/btn_primary_yellow' },
    btnBuy: { root: COMMON_ART_ROOT, name: 'ui/button/btn_secondary_green' },
});

export function giftArtPath(key: string): string | null {
    const shared = GIFT_SHARED_ART[key];
    if (shared) return spriteFramePath(shared.root, shared.name);
    const name = GIFT_ART_NAMES[key];
    if (!name) return null;
    return spriteFramePath(GIFT_ART_ROOT, name);
}

export function resolveGiftIconRef(
    item: { readonly icon: string } | undefined,
    resId: number,
): IItemIconRef | null {
    const fromItem = item ? resolveItemIconRef(item.icon) : null;
    if (fromItem) return { root: fromItem.root, name: fromItem.name };
    return giftResIconRef(resId);
}
