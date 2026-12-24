import type { SpriteFrame } from 'cc';
import { CARD_HEAD_ART_ROOT, HEAD_ART_ROOT, ICON_PACKAGE_ART_ROOT } from './ArtPaths';
import { toCount } from './net/RequestGuard';

export interface HeadRow {
    resId?: unknown;
    icon?: unknown;
    type?: unknown;
}

export interface IconRow {
    key?: unknown;
    path?: unknown;
}

export interface HeadArtResolver {
    artName(avatarId: string): string;
}

export const EMPTY_HEAD_ART: HeadArtResolver = Object.freeze({ artName: () => '' });

export function artNameFromHeadIconPath(path: string): string {
    if (!path) return '';
    const cut = path.lastIndexOf('/');
    return cut < 0 ? path : path.slice(cut + 1);
}

export function packageFromIconPath(path: string): string {
    if (!path) return '';
    const body = path.startsWith('ui://') ? path.slice('ui://'.length) : path;
    const cut = body.indexOf('/');
    return cut < 0 ? '' : body.slice(0, cut);
}

export interface IconArtTarget {
    readonly art: string;
    readonly root: string;
}

export interface IconArtResolver {
    resolve(iconKey: string): IconArtTarget | null;
}

export const EMPTY_ICON_ART: IconArtResolver = Object.freeze({ resolve: () => null });

const ICON_ART_ROOTS: ReadonlySet<string> = new Set<string>([
    HEAD_ART_ROOT,
    CARD_HEAD_ART_ROOT,
    ...Object.values(ICON_PACKAGE_ART_ROOT),
]);

export function iconArtTargetOfPath(path: string): IconArtTarget | null {
    const raw = typeof path === 'string' ? path.trim() : '';
    if (raw.indexOf('/') < 0) return null;
    const body = raw.startsWith('ui://') ? raw.slice('ui://'.length) : raw;
    const value = body.endsWith('/spriteFrame') ? body.slice(0, -'/spriteFrame'.length) : body;
    const cut = value.lastIndexOf('/');
    const dir = value.slice(0, cut);
    const art = value.slice(cut + 1);
    if (!dir || !art) return null;
    const root = ICON_ART_ROOTS.has(dir) ? dir : ICON_PACKAGE_ART_ROOT[dir];
    return root ? { art, root } : null;
}

export function createIconArtResolver(iconRows?: readonly IconRow[] | null): IconArtResolver {
    const targets = new Map<string, IconArtTarget>();
    for (const row of iconRows ?? []) {
        if (!row) continue;
        const key = typeof row.key === 'string' ? row.key : '';
        const path = typeof row.path === 'string' ? row.path : '';
        const art = artNameFromHeadIconPath(path);
        const root = ICON_PACKAGE_ART_ROOT[packageFromIconPath(path)];
        if (!key || !art || !root) continue;
        targets.set(key, { art, root });
    }
    return {
        resolve: (iconKey: string): IconArtTarget | null =>
            targets.get(iconKey) ?? iconArtTargetOfPath(iconKey),
    };
}

export function createHeadArtResolver(
    headRows?: readonly HeadRow[] | null,
    iconRows?: readonly IconRow[] | null,
): HeadArtResolver {
    const icons = createIconArtResolver(iconRows);
    const heads = new Map<number, string>();
    for (const row of headRows ?? []) {
        if (!row) continue;
        const id = toCount(row.resId);
        const key = typeof row.icon === 'string' ? row.icon : '';
        const art = key ? icons.resolve(key)?.art ?? '' : '';
        if (id <= 0 || !art) continue;
        heads.set(id, art);
    }
    return {
        artName: (avatarId: string): string => {
            const id = toCount(avatarId);
            if (id <= 0) return '';
            return heads.get(id) ?? '';
        },
    };
}

export interface HeadArtSlot {
    avatarIcon: string;
    avatarRoot?: string;
}

export function applyHeadArt<T extends HeadArtSlot>(
    data: T,
    avatarId: string,
    resolver?: HeadArtResolver | null,
    root: string = HEAD_ART_ROOT,
): boolean {
    const art = resolver ? resolver.artName(avatarId) : '';
    if (!art) return false;
    data.avatarIcon = art;
    data.avatarRoot = root;
    return true;
}

export type HeadSpriteLoader = (name: string, root: string) => Promise<SpriteFrame | null>;

export function loadHeadById(
    avatarId: string,
    resolver: HeadArtResolver | null | undefined,
    loader: HeadSpriteLoader,
): Promise<SpriteFrame | null> {
    const art = resolver ? resolver.artName(avatarId) : '';
    if (!art) return Promise.resolve(null);
    return loader(art, HEAD_ART_ROOT);
}

export function loadIconByKey(
    iconKey: string,
    resolver: IconArtResolver | null | undefined,
    loader: HeadSpriteLoader,
): Promise<SpriteFrame | null> {
    const target = resolver && iconKey ? resolver.resolve(iconKey) : null;
    if (!target) return Promise.resolve(null);
    return loader(target.art, target.root);
}

export function preloadIconKeys(
    iconKeys: readonly string[],
    resolver: IconArtResolver | null | undefined,
    loader: HeadSpriteLoader,
): Promise<void> {
    const one = (key: string): Promise<unknown> => loadIconByKey(key, resolver, loader).catch((error) => {
        console.warn(`[HeadArt] 图标预取失败：${key}`, error);
        return null;
    });
    return Promise.all(iconKeys.map(one)).then(() => undefined);
}

export function preloadHeadByIds(
    ids: readonly string[],
    resolver: HeadArtResolver | null | undefined,
    loader: HeadSpriteLoader,
): Promise<void> {
    const one = (id: string): Promise<unknown> => loadHeadById(id, resolver, loader).catch((error) => {
        console.warn(`[HeadArt] 头像预取失败：${id}`, error);
        return null;
    });
    return Promise.all(ids.map(one)).then(() => undefined);
}
