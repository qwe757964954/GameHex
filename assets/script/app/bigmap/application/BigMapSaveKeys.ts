import type { IBigMapStorage } from './BigMapModel';

/**
 *运行时状态槽：只存在于内存，进程结束 / 关页即丢。
 *
 *联机形态下服务端是唯一真源，端上不落盘；这个槽只给单测和编辑器预览用，
 *避免模型在没有 `slgRepository` 时还要判断“要不要读写 localStorage”。
 */
export const BIGMAP_STATE_SLOT = 'zhancheng.bigmap.state';

/** 角色 + 区服身份：只用于校验页面归属，不再拼本地存档键。 */
export interface IBigMapSaveOwner {
    readonly roleId: string;
    readonly serverId: string;
}

/**
 *内存存储：单测 / 编辑器预览用，不进磁盘。
 *
 *单独放在这个不依赖引擎的文件里，是为了让 `tests/` 能直接 import 到它。
 */
export function createMemoryBigMapStorage(seed: Record<string, string> = {}): IBigMapStorage {
    const map = new Map<string, string>(Object.entries(seed));
    return {
        read: (key) => map.get(key) ?? null,
        write: (key, value) => { map.set(key, value); },
    };
}
