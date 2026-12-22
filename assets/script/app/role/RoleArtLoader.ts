import type { SpriteFrame } from 'cc';
import { createSessionSpriteFrameCache } from '../common/SpriteFrameCache';
import { EQUIP_ICON_ART_ROOT, spriteFramePathOf } from '../ArtPaths';
import { loadItemIconArt } from '../itemdetail/ItemDetailArtLoader';
import { gemDetailHeaderKey, roleArtRelPath } from './RoleArt';
import { RoleBagKind, type IRoleBagEntry } from './RoleTypes';

export function roleFramePathOf(key: string): string {
    const path = roleArtRelPath(key);
    return path ? spriteFramePathOf(path) : '';
}

const cache = createSessionSpriteFrameCache('RoleArt');

export function loadRoleArt(key: string): Promise<SpriteFrame | null> {
    const path = roleFramePathOf(key);
    if (!path) {
        console.warn(`[RoleArt] 没有 key ${key}`);
        return Promise.resolve(null);
    }
    return cache.load(path);
}

export function peekRoleArt(key: string): SpriteFrame | null {
    return cache.peek(roleFramePathOf(key));
}

export function resetRoleArtCacheForTest(): void {
    cache.clear();
    bagIconCache.clear();
}

export enum RoleBagArtKind {
    Gem = 'gem',
    Equip = 'equip',
    Militia = 'militia',
}

const BAG_ICON_ROOTS: Readonly<Record<RoleBagArtKind, string>> = {
    gem: 'icons/gem',
    equip: EQUIP_ICON_ART_ROOT,
    militia: 'icons/militia',
};

const bagIconCache = createSessionSpriteFrameCache('RoleBagArt');

export function loadRoleBagIconSprite(
    kind: RoleBagArtKind,
    iconKey: string,
): Promise<SpriteFrame | null> {
    return bagIconCache.loadNamed(iconKey, BAG_ICON_ROOTS[kind]);
}

export function loadRoleBagIcon(entry: IRoleBagEntry): Promise<SpriteFrame | null> {
    if (entry.kind === RoleBagKind.Item) {
        return entry.iconPath ? loadItemIconArt(entry.iconPath) : Promise.resolve(null);
    }
    const artKind = entry.kind === RoleBagKind.Equip ? RoleBagArtKind.Equip : RoleBagArtKind.Gem;
    return entry.iconKey ? loadRoleBagIconSprite(artKind, entry.iconKey) : Promise.resolve(null);
}

export function loadMilitiaTalentIcon(iconKey: string): Promise<SpriteFrame | null> {
    return iconKey ? loadRoleBagIconSprite(RoleBagArtKind.Militia, iconKey) : Promise.resolve(null);
}

const ROLE_BAG_QUALITY_KEYS = ['bagQuality1', 'bagQuality2', 'bagQuality3', 'bagQuality4', 'bagQuality5'] as const;

export function loadRoleQualityFrame(quality: number): Promise<SpriteFrame | null> {
    const index = Math.min(Math.max(Math.round(quality) || 1, 1), ROLE_BAG_QUALITY_KEYS.length) - 1;
    return loadRoleArt(ROLE_BAG_QUALITY_KEYS[index]);
}

export function loadGemDetailHeader(quality: number): Promise<SpriteFrame | null> {
    const key = gemDetailHeaderKey(quality);
    return key ? loadRoleArt(key) : Promise.resolve(null);
}

export function hasGemDetailHeader(quality: number): boolean {
    return !!gemDetailHeaderKey(quality);
}
