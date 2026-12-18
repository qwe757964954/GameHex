import type { SpriteFrame } from 'cc';
import { createSessionSpriteFrameCache } from '../common/SpriteFrameCache';

const artCache = createSessionSpriteFrameCache('StoreArt');

export function loadStoreIcon(artPath: string): Promise<SpriteFrame | null> {
    return artCache.load(artPath);
}

export function releaseStoreArt(): void {
    artCache.clear();
}
