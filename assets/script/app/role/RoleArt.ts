import { ART_ROOT } from '../ArtPaths';

export const RL_ART_NAMES = {
    arrowDown: 'common/cu_img_jian_tou_01',
    listRow: 'common/cu_list_02_9gong',
    tagEquipped: 'common/cu_tag_zhuang_bei_zhong',

    gemHeaderBlue: 'role/gem_header_01',
    gemHeaderPurple: 'role/gem_header_02',
    gemHeaderGold: 'role/gem_header_03',
    gemHeaderGreen: 'role/gem_header_04',
    gemHeaderRed: 'role/gem_header_05',

    bagQuality1: 'role/rl_bag_quality_01',
    bagQuality2: 'role/rl_bag_quality_02',
    bagQuality3: 'role/rl_bag_quality_03',
    bagQuality4: 'role/rl_bag_quality_04',
    bagQuality5: 'role/rl_bag_quality_05',
} as const;

export function roleArtRelPath(key: string): string {
    const rel = (RL_ART_NAMES as Readonly<Record<string, string>>)[key];
    return typeof rel === 'string' ? `${ART_ROOT}/${rel}` : '';
}

export function gemDetailHeaderKey(quality: number): string {
    const q = Math.floor(quality) || 1;
    if (q <= 1) return '';
    if (q === 2) return 'gemHeaderGreen';
    if (q === 3) return 'gemHeaderBlue';
    if (q === 4) return 'gemHeaderPurple';
    if (q === 5) return 'gemHeaderGold';
    return 'gemHeaderRed';
}
