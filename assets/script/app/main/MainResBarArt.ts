import type { SpriteFrame } from 'cc';
import { createSessionSpriteFrameCache } from '../common/SpriteFrameCache';
import { resIconRoot } from '../common/ResTypes';

const resBarCache = createSessionSpriteFrameCache('MainResBarArt');

export function loadResBarSprite(
    name: string,
    root: string = resIconRoot(name),
): Promise<SpriteFrame | null> {
    return resBarCache.loadNamed(name, root);
}