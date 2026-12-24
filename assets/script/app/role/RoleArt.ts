import { ART_ROOT } from '../ArtPaths';

export const RL_ART_NAMES = {
    gemHeaderBlue: 'role/gem_header_01',
    gemHeaderPurple: 'role/gem_header_02',
    gemHeaderGold: 'role/gem_header_03',
    gemHeaderGreen: 'role/gem_header_04',
    gemHeaderRed: 'role/gem_header_05',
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
