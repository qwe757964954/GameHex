import { spriteFramePath } from '../ArtPaths';
import { resIconRoot } from './ResTypes';
import type { IResGoodsInfo } from '../../core/types/Reward';

export interface IItemIconRef {
    readonly root: string;
    readonly name: string;
}

export const ITEM_ICON_ALIASES: ReadonlyMap<string, IItemIconRef> = new Map<string, IItemIconRef>([]);

const ITEM_ICON_PATH_ROOT = 'icons';

export function splitIconPath(iconPath: string): IItemIconRef | null {
    if (!iconPath.startsWith(`${ITEM_ICON_PATH_ROOT}/`)) return null;
    const slash = iconPath.lastIndexOf('/');
    const root = iconPath.slice(0, slash);
    const name = iconPath.slice(slash + 1);
    if (!root || !name) return null;
    return { root, name };
}

export function resolveItemIconRef(iconKey: string): IItemIconRef | null {
    if (!iconKey) return null;
    return ITEM_ICON_ALIASES.get(iconKey) ?? splitIconPath(iconKey);
}

export function resolveItemIconPath(iconKey: string): string | null {
    const ref = resolveItemIconRef(iconKey);
    return ref ? spriteFramePath(ref.root, ref.name) : null;
}

export function resolveRewardIconRef(info: IResGoodsInfo | null): IItemIconRef | null {
    if (!info || !info.icon) return null;
    if (info.iconIsPath) return resolveItemIconRef(info.icon);
    return { root: resIconRoot(info.icon), name: info.icon };
}
