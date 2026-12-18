import { COMMON_ART_ROOT, spriteFramePath } from '../ArtPaths';
import type { IItemIconRef } from '../common/RewardIcon';
import { COMMON_SPRITE_TYPE } from '../common/CommonArt';

const BT_ART_ROOT = 'image/battletoken';

export const BT_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    bg: 'bt_bg',
    panelBg: 'ui/panel/cu_tybg',
    titleBg: 'ui/panel/titlebg',
    qipao: 'bt_qipao',
    rowBg2: 'bt_row_bg_2',
    rowBg3: 'bt_row_bg_3',
    lineFill: 'bt_line_fill',
    lineBg: 'bt_line_bg',
    btnRed: 'bt_btn_red',
    btnYellow: 'bt_btn_yellow',
    btnFree: 'bt_btn_free',
    lock: 'bt_lock',
    iconMask: 'bt_icon_mask',
    barBg: 'bt_bar_bg',
    barFill: 'bt_bar_fill',
});

export const BT_PAGE_ART: Readonly<Record<string, { title: string; headbg: string; hero: string }>> = Object.freeze({
    txz: { title: 'bt_txz_title', headbg: 'bt_txz_headbg', hero: 'bt_txz_hero' },
    qrdl: { title: 'bt_qrdl_title', headbg: 'bt_qrdl_headbg', hero: 'bt_qrdl_hero' },
    djjj: { title: 'bt_djjj_title', headbg: 'bt_djjj_headbg', hero: 'bt_djjj_hero' },
    ggl: { title: 'bt_ggl_title', headbg: 'bt_ggl_headbg', hero: 'bt_ggl_hero' },
});

export enum BTPageArtPart {
    Title = 'title',
    HeadBg = 'headbg',
    Hero = 'hero',
}

export function btPageArtName(artKey: string, part: BTPageArtPart): string {
    return BT_PAGE_ART[artKey]?.[part] ?? BT_PAGE_ART.txz[part];
}

export function btPageArtPath(artKey: string, part: BTPageArtPart): string {
    return spriteFramePath(BT_ART_ROOT, btPageArtName(artKey, part));
}

export function btArtPath(key: string): string | null {
    if (key === 'panelBg') return spriteFramePath(COMMON_ART_ROOT, 'ui/panel/cu_tybg');
    if (key === 'titleBg') return spriteFramePath(COMMON_ART_ROOT, 'ui/panel/titlebg');
    const name = BT_ART_NAMES[key];
    if (!name) return null;
    return spriteFramePath(BT_ART_ROOT, name);
}

export const BT_SHARED_BOTTOM_BAR = { root: COMMON_ART_ROOT, name: 'cu_diban_bg' } as const;

export const BT_SHARED_BACK = { root: COMMON_ART_ROOT, name: 'ui/button/cu_btn_fan_hui' } as const;

export const BT_SHARED_LOCK_MASK = { root: 'image/sevenDay', name: 'sd_bb24' } as const;

export const BT_SHARED_CHECK = { root: 'image/sevenDay', name: 'sd_check' } as const;

export function btSharedPath(ref: IItemIconRef): string {
    return spriteFramePath(ref.root, ref.name);
}

export const BT_ART_SLICED: ReadonlySet<string> = new Set<string>([
    BT_ART_NAMES.btnRed,
    BT_ART_NAMES.barBg,
    BT_ART_NAMES.barFill,
    BT_ART_NAMES.lineFill,
    BT_ART_NAMES.lineBg,
    BT_ART_NAMES.bg,
    BT_ART_NAMES.panelBg,
    BT_ART_NAMES.titleBg,
    BT_ART_NAMES.qipao,
]);

export const BT_SPRITE_SIMPLE = COMMON_SPRITE_TYPE.SIMPLE;
export const BT_SPRITE_SLICED = COMMON_SPRITE_TYPE.SLICED;

export function btSpriteType(artName: string): number {
    return BT_ART_SLICED.has(artName) ? BT_SPRITE_SLICED : BT_SPRITE_SIMPLE;
}
