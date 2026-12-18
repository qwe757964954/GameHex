import type { SpriteFrame } from 'cc';
import { createSessionSpriteFrameCache } from './SpriteFrameCache';
import { COMMON_ART_ROOT, spriteFramePath } from '../ArtPaths';
import { RedDotArtKey } from './RedDotState';

export const RED_DOT_ART_ROOT = COMMON_ART_ROOT;

export const RED_DOT_ART_NAMES: Readonly<Record<RedDotArtKey, string>> = Object.freeze({
    [RedDotArtKey.Ordinary]: 'cm_red_dot',
    [RedDotArtKey.Number]: 'cm_red_dot_num',
    [RedDotArtKey.New]: 'cm_red_dot_new',
});

export const RED_DOT_ART_KEYS: readonly RedDotArtKey[] = Object.freeze([RedDotArtKey.Ordinary, RedDotArtKey.Number, RedDotArtKey.New]);

const RED_DOT_ICON_SIZES: Readonly<Record<RedDotArtKey, readonly [number, number]>> = {
    [RedDotArtKey.Ordinary]: [30, 29],
    [RedDotArtKey.Number]: [30, 30],
    [RedDotArtKey.New]: [30, 29],
};

export function redDotArtPath(key: RedDotArtKey): string {
    const name = RED_DOT_ART_NAMES[key];
    return spriteFramePath(RED_DOT_ART_ROOT, name);
}

export function redDotIconSize(key: RedDotArtKey): readonly [number, number] {
    return RED_DOT_ICON_SIZES[key];
}

export const RED_DOT_SPINE_ANIMATION = 'anmation';

const frameCache = createSessionSpriteFrameCache('RedDot');

export function peekRedDotFrame(key: RedDotArtKey): SpriteFrame | null {
    return frameCache.peek(redDotArtPath(key));
}

export function loadRedDotFrame(key: RedDotArtKey): Promise<SpriteFrame | null> {
    return frameCache.load(redDotArtPath(key));
}

export function preloadRedDotFrames(): Promise<void> {
    return Promise.all(RED_DOT_ART_KEYS.map((key) => loadRedDotFrame(key))).then(() => undefined);
}

export function releaseRedDotFrames(): void {
    frameCache.clear();
}
