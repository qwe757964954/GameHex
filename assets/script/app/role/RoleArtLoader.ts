import type { SpriteFrame } from 'cc';
import { createSessionSpriteFrameCache } from '../common/SpriteFrameCache';
import { EQUIP_ICON_ART_ROOT, spriteFramePathOf } from '../ArtPaths';
import { loadItemIconArt, loadItemQualityFrame } from '../itemdetail/ItemDetailArtLoader';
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

/** 物品品质框复用 RewardItem 那一套通用品质框（1..7 档统一为 `image/frame/common_img_pzk_0N`），不在 role 目录另存副本。 */
export function loadRoleQualityFrame(quality: number): Promise<SpriteFrame | null> {
    return loadItemQualityFrame(quality);
}

export function loadGemDetailHeader(quality: number): Promise<SpriteFrame | null> {
    const key = gemDetailHeaderKey(quality);
    return key ? loadRoleArt(key) : Promise.resolve(null);
}

export function hasGemDetailHeader(quality: number): boolean {
    return !!gemDetailHeaderKey(quality);
}
