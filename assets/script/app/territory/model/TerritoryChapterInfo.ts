import { toCount, toPositiveInt } from '../../../core/value/Coerce';

export interface ITerritoryChapterInfoStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export interface ITerritoryChapterInfoGateway {
    request(): Promise<ITerritoryChapterInfo | null>;
    subscribe(listener: (info: ITerritoryChapterInfo) => void): () => void;
}

export interface ITerritoryChapterInfo {
    readonly idleTime: number;
    readonly chapters: readonly number[];
    readonly selectChapter: number;
}

export function normalizeChapterInfo(info: unknown): ITerritoryChapterInfo | null {
    if (!info || typeof info !== 'object') return null;
    const record = info as { idleTime?: unknown; chapters?: unknown; selectChapter?: unknown };
    if (!Object.prototype.hasOwnProperty.call(record, 'idleTime')
        && !Object.prototype.hasOwnProperty.call(record, 'chapters')
        && !Object.prototype.hasOwnProperty.call(record, 'selectChapter')) {
        return null;
    }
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

export function resolveSelectedChapter(
    selectChapter: number,
    availableChapters: readonly number[],
): number {
    return availableChapters.includes(selectChapter) ? selectChapter : 0;
}
