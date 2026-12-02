import { toCount, toPositiveInt } from '../../../core/value/Coerce';

/**
 * 占城（领地）账号级章节汇总快照。
 *
 * `selectChapter` 是服务端记住的「当前选择的章节」：换设备 / 重装后仍能回到原章，
 * 也是领地页每次进入时的章节真源（见 `TerritoryChapterInfoRepository.selectedChapter`）。
 */
export interface ITerritoryChapterInfo {
    readonly idleTime: number;
    readonly chapters: readonly number[];
    /** 服务端选择的章节；0 = 没有可用值（旧包 / 脏数据），调用方回落本地口径。 */
    readonly selectChapter: number;
}

/**
 * 把任意形状的 `ChapterInfo` 归一为 {@link ITerritoryChapterInfo}。
 *
 * - `idleTime`：uint32 → 非负整数；非法给 0；
 * - `chapters`：repeated uint32 → 过滤非正整数、去重、升序；
 * - `selectChapter`：uint32 → 正整数；缺失 / 非法给 0（不猜章节，交给本地兜底）；
 * - 整个 `info` 形状都不对时返回 `null`（不抛、不落库）。
 */
export function normalizeChapterInfo(info: unknown): ITerritoryChapterInfo | null {
    if (!info || typeof info !== 'object') return null;
    const record = info as { idleTime?: unknown; chapters?: unknown; selectChapter?: unknown };
    const idle = toCount(record.idleTime);
    const rawChapters = Array.isArray(record.chapters) ? record.chapters : [];
    const chapterSet = new Set<number>();
    for (let i = 0; i < rawChapters.length; i++) {
        const n = Math.floor(toCount(rawChapters[i]));
        if (Number.isSafeInteger(n) && n >= 1) {
            chapterSet.add(n);
        }
    }
    const chapters = Array.from(chapterSet).sort((a, b) => a - b);
    return {
        idleTime: Number.isSafeInteger(idle) && idle >= 0 ? idle : 0,
        chapters,
        selectChapter: toPositiveInt(record.selectChapter) ?? 0,
    };
}

/** 服务端选择章节落在可切集合内才可用；否则返回 0（调用方从第一个可切章节开始）。 */
export function resolveSelectedChapter(
    selectChapter: number,
    availableChapters: readonly number[],
): number {
    return availableChapters.includes(selectChapter) ? selectChapter : 0;
}
