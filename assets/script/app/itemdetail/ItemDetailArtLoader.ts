import type { SpriteFrame } from 'cc';
import { createSessionSpriteFrameCache } from '../common/SpriteFrameCache';
import { ART_ROOT, spriteFramePathOf } from '../ArtPaths';
import { qualityFrameArtPath } from './ItemDetailArt';
import { qualityFrameSuffixOf } from './ItemDetailTable';

const cache = createSessionSpriteFrameCache('ItemDetailArt');

export function loadItemIconArt(iconPath: string): Promise<SpriteFrame | null> {
    if (!iconPath) return Promise.resolve(null);
    return cache.load(iconPath);
}

export function itemQualityFrameRelPath(quality: number): string {
    return `${ART_ROOT}/${qualityFrameArtPath(qualityFrameSuffixOf(quality))}`;
}

export function itemQualityFramePathOf(quality: number): string {
    return spriteFramePathOf(itemQualityFrameRelPath(quality));
}

export function loadItemQualityFrame(quality: number): Promise<SpriteFrame | null> {
    return cache.load(itemQualityFramePathOf(quality));
}

export function resetIdArtCacheForTest(): void {
    cache.clear();
}
