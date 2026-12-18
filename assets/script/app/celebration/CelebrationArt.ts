import { ART_ROOT, FRAME_ART_ROOT, spriteFramePath, spriteFramePathOf } from '../ArtPaths';
import { COMMON_SPRITE_TYPE } from '../common/CommonArt';
import { qualityFrameNameOfLevel } from '../common/QualityFrameArt';
import { ECelebrationRankSegment, type ICelebrationGoodsInfo } from './CelebrationTable';

import { resolveRewardIconRef as osResolveRewardIconRef } from '../common/RewardIcon';

export const OS_ART_NAMES = Object.freeze({
    bg: 'celebration/os_qd_tongyong',
    titleBg: 'common/ui/panel/titlebg',
    tagBg: 'celebration/os_bb_pic30',
    icoTitle: 'celebration/os_kfqd02',
    banner: 'celebration/os_kfqd04',
    helpPlate: 'celebration/os_zx_btn01',
    rankHeaderBg: 'celebration/os_kfqd06',
    targetTagBg: 'celebration/os_kfqd07',
    claimedMark: 'common/act_taken_stamp',
    divider: 'celebration/os_kfqd05',
    shopCardBg: 'celebration/os_kfqd03',
    strikeLine: 'celebration/os_qd_7',
    saleMark: 'celebration/os_kfqd01',
    avatarBg: 'celebration/os_img_touxiang01',
    tabIconTarget: 'celebration/os_zd_icon_qingdianMB',
    tabIconTargetOn: 'celebration/os_zd_icon_qingdianMB_1',
    tabIconRank: 'celebration/os_zd_icon_qingdianPM',
    tabIconRankOn: 'celebration/os_zd_icon_qingdianPM_1',
    tabIconShop: 'celebration/os_zd_icon_qingdianTH',
    tabIconShopOn: 'celebration/os_zd_icon_qingdianTH_1',
    entryIcon: 'activityIcon/战斗选关_按钮_开服冲榜',

    panelBg: 'common/ui/panel/cu_tybg',
    diaBan: 'common/cu_diban_bg',
    btnBack: 'common/ui/button/cu_btn_fan_hui',
    tabPlateUp: 'common/cu_ty_btn13',
    tabPlateDown: 'common/cu_ty_btn14',
    itemBg: 'common/cu_tycb_pt',
    btn2Dark: 'common/ui/button/cu_zb_btn02',
    btn1Dark: 'common/cu_ty_btn29',
    redDot: 'common/cm_red_dot',
    popPanel: 'common/ui/panel/cu_panel_window_01_9gong',
    popTitle: 'common/ui/panel/cu_title_brown',
    btnClose: 'common/ui/close/cu_btn_close_01',
    rowBg: 'common/ui/panel/cu_frame_zhikuang01',
    barBg: 'common/cu_bb_img03',
} as const);

export const OS_ART_ALL_KEYS = Object.keys(OS_ART_NAMES);

export const OS_ART_SLICED = new Set<string>([
    'titleBg',
    'tagBg',
    'rankHeaderBg',
    'targetTagBg',
    'shopCardBg',
    'panelBg',
    'diaBan',
    'itemBg',
    'btn2Dark',
    'btn1Dark',
    'popPanel',
    'popTitle',
    'rowBg',
    'barBg',
]);

export const OS_ART_TILED = new Set<string>([]);

export const OS_SPRITE_SIMPLE = COMMON_SPRITE_TYPE.SIMPLE;
const OS_SPRITE_SLICED = COMMON_SPRITE_TYPE.SLICED;

export function osArtRef(key: string): { root: string; name: string } | null {
    const value = (OS_ART_NAMES as Readonly<Record<string, string>>)[key];
    if (!value) return null;
    const cut = value.lastIndexOf('/');
    if (cut <= 0) return { root: '', name: value };
    return { root: value.slice(0, cut), name: value.slice(cut + 1) };
}

const OS_ART_ROOT = ART_ROOT;

export function osArtPath(key: string): string {
    const value = (OS_ART_NAMES as Readonly<Record<string, string>>)[key];
    if (!value) return '';
    return spriteFramePathOf(`${OS_ART_ROOT}/${value}`);
}

export function osSpriteType(key: string): number {
    return OS_ART_SLICED.has(key) ? OS_SPRITE_SLICED : OS_SPRITE_SIMPLE;
}

export function osSharedPath(ref: { root: string; name: string }): string {
    return spriteFramePath(ref.root, ref.name);
}

const OS_QUALITY_FRAME_ROOT = FRAME_ART_ROOT;

export function osQualityFrameLevel(quality: number): number {
    if (!Number.isFinite(quality)) return 1;
    const n = Math.floor(quality);
    if (n <= 1) return 1;
    if (n >= 4) return 4;
    return n;
}

export function osQualityFrameName(quality: number): string {
    return qualityFrameNameOfLevel(osQualityFrameLevel(quality));
}

export function osQualityFramePath(quality: number): string {
    return spriteFramePath(OS_QUALITY_FRAME_ROOT, osQualityFrameName(quality));
}

export function celebrationNeededArtPaths(
    snapshot: {
        readonly targetArr: readonly { readonly rewards: readonly { readonly resId: number }[] }[];
        readonly rankArr: readonly {
            readonly rewards1: readonly { readonly resId: number }[];
            readonly rewards2: readonly { readonly resId: number }[];
        }[];
        readonly shopArr: readonly {
            readonly rewards: readonly { readonly resId: number }[];
            readonly costType: number;
        }[];
        readonly items: ReadonlyMap<number, ICelebrationGoodsInfo>;
        readonly resources: ReadonlyMap<number, ICelebrationGoodsInfo>;
    },
    extraKeys: readonly string[] = [],
): string[] {
    const paths = new Set<string>();

    const addReward = (resId: number): void => {
        if (resId <= 0) return;
        const info = snapshot.items.get(resId) ?? snapshot.resources.get(resId) ?? null;
        const ref = osResolveRewardIconRef(info);
        if (ref) paths.add(osSharedPath(ref));
        paths.add(osQualityFramePath(info ? info.quality : 1));
    };

    for (const row of snapshot.targetArr) for (const r of row.rewards) addReward(r.resId);
    for (const row of snapshot.rankArr) {
        for (const r of row.rewards1) addReward(r.resId);
        for (const r of row.rewards2) addReward(r.resId);
    }
    for (const row of snapshot.shopArr) {
        for (const r of row.rewards) addReward(r.resId);
        if (row.costType > 0) {
            const ref = osResolveRewardIconRef(snapshot.resources.get(row.costType) ?? null);
            if (ref) paths.add(osSharedPath(ref));
        }
    }
    for (const key of extraKeys) paths.add(osArtPath(key));

    return Array.from(paths);
}

export const OS_TAB_ART_KEYS: readonly string[] = Object.freeze([
    'tabIconTarget', 'tabIconTargetOn',
    'tabIconRank', 'tabIconRankOn',
    'tabIconShop', 'tabIconShopOn',
]);

export type OsRgb = readonly [number, number, number];

function hex(value: string): OsRgb {
    const n = parseInt(value.replace('#', ''), 16);
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

const OS_RANK_TEXT_COLORS: Readonly<Record<ECelebrationRankSegment, OsRgb>> = {
    [ECelebrationRankSegment.First]: hex('#f33333'),
    [ECelebrationRankSegment.SecondThird]: hex('#33d6ff'),
    [ECelebrationRankSegment.Other]: hex('#eae2b6'),
};

export const OS_RANK_TEXT_STROKE: OsRgb = hex('#1e160f');

export const OS_POWER_TEXT_REACHED: OsRgb = hex('#818181');
const OS_POWER_TEXT_UNREACHED: OsRgb = hex('#eae2b6');

export const OS_POWER_TEXT_STROKE: OsRgb = hex('#000000');

const OS_TINT_NORMAL: OsRgb = [255, 255, 255];

const OS_TINT_GRAY: OsRgb = [132, 132, 132];

export function osTint(gray: boolean): OsRgb {
    return gray ? OS_TINT_GRAY : OS_TINT_NORMAL;
}

export function osRankTextColor(segment: ECelebrationRankSegment): OsRgb {
    return OS_RANK_TEXT_COLORS[segment];
}

export function osPowerTextColor(reached: boolean): OsRgb {
    return reached ? OS_POWER_TEXT_REACHED : OS_POWER_TEXT_UNREACHED;
}
