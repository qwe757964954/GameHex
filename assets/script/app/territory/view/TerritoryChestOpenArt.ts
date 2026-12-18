import {
    COMMON_ART_ROOT,
    SHOW_REWARD_ART_ROOT,
    TERRITORY_CHEST_OPEN_ARTS,
    TERRITORY_CHEST_OPEN_BG_ART_ROOT,
    TERRITORY_CHEST_OPEN_ART_ROOT,
    spriteFramePath,
} from '../../ArtPaths';

export const CHEST_OPEN_FRAME_ORANGE = TERRITORY_CHEST_OPEN_ARTS.frameOrange;
export const CHEST_OPEN_FRAME_PURPLE = TERRITORY_CHEST_OPEN_ARTS.framePurple;
export const CHEST_OPEN_FRAME_GREEN = TERRITORY_CHEST_OPEN_ARTS.frameGreen;
export const CHEST_OPEN_FRAME_BLUE = TERRITORY_CHEST_OPEN_ARTS.frameBlue;

export function chestOpenCardFrameNameOf(quality: number): string {
    if (quality >= 5) return CHEST_OPEN_FRAME_ORANGE;
    if (quality === 4) return CHEST_OPEN_FRAME_PURPLE;
    if (quality === 3) return CHEST_OPEN_FRAME_BLUE;
    return CHEST_OPEN_FRAME_GREEN;
}

export function chestOpenArtPathOf(name: string): string {
    const root = name === TERRITORY_CHEST_OPEN_ARTS.bg
        ? TERRITORY_CHEST_OPEN_BG_ART_ROOT
        : TERRITORY_CHEST_OPEN_ART_ROOT;
    return spriteFramePath(root, name);
}

export function chestOpenGlowPathOf(): string {
    return spriteFramePath(SHOW_REWARD_ART_ROOT, 'sr_glow');
}

export function chestOpenGlowFallbackPathOf(): string {
    return spriteFramePath(COMMON_ART_ROOT, 'cu_star_01');
}
