import type { IBigMapStorage } from './BigMapModel';

export const BIGMAP_STATE_SLOT = 'zhancheng.bigmap.state';

export interface IBigMapSaveOwner {
    readonly roleId: string;
    readonly serverId: string;
}

export function createMemoryBigMapStorage(seed: Record<string, string> = {}): IBigMapStorage {
    const map = new Map<string, string>(Object.entries(seed));
    return {
        read: (key) => map.get(key) ?? null,
        write: (key, value) => { map.set(key, value); },
    };
}
