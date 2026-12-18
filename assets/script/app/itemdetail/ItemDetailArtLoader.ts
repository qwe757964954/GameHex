import type { SpriteFrame } from 'cc';
import { createSessionSpriteFrameCache } from '../common/SpriteFrameCache';
import { ART_ROOT, spriteFramePathOf } from '../ArtPaths';
import { ID_ART_NAMES, qualityFrameArtPath } from './ItemDetailArt';
import { qualityFrameSuffixOf } from './ItemDetailTable';

export function idFramePathOf(rel: string): string {
    return spriteFramePathOf(`${ART_ROOT}/${rel}`);
}

const cache = createSessionSpriteFrameCache('ItemDetailArt');

export function loadIdArtByRel(rel: string): Promise<SpriteFrame | null> {
    if (!rel) return Promise.resolve(null);
    return cache.load(idFramePathOf(rel));
}

export function loadItemIconArt(iconPath: string): Promise<SpriteFrame | null> {
    if (!iconPath) return Promise.resolve(null);
    return cache.load(iconPath);
}

export function loadIdArt(key: string): Promise<SpriteFrame | null> {
    const rel = ID_ART_NAMES[key];
    if (!rel) {
        console.warn(`[ItemDetailArt] 没有 key ${key}`);
        return Promise.resolve(null);
    }
    return loadIdArtByRel(rel);
}

export function loadQualityFrameArt(suffix: string): Promise<SpriteFrame | null> {
    return loadIdArtByRel(qualityFrameArtPath(suffix));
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

export function peekIdArt(key: string): SpriteFrame | null {
    const rel = ID_ART_NAMES[key];
    if (!rel) return null;
    return cache.peek(idFramePathOf(rel));
}

export function resetIdArtCacheForTest(): void {
    cache.clear();
}
