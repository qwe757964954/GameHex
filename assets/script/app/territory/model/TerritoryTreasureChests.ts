
export const TREASURE_BOX_CONFIG_TABLE = 'newTreasureBoxConfig';
export const TREASURE_BOX_QUEUE_TABLE = 'newTreasureBoxQueueConfig';

/** 章节宝箱品质上限：品质框统一为 7 档（`common_img_pzk_01..07`），更高的 `boxLevelN` 夹到第 7 档。 */
export const TERRITORY_CHEST_QUALITY_MAX = 7;

export interface ITerritoryChapterChest {
    readonly boxId: number;
    readonly name: string;
    readonly iconPath: string;
    readonly quality: number;
}

function readInt(value: unknown, fallback = 0): number {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : fallback;
}

function boxLevelOf(iconPath: string): number {
    const match = /boxLevel(\d+)/i.exec(iconPath);
    if (!match) return 1;
    return Math.min(TERRITORY_CHEST_QUALITY_MAX, Math.max(1, Number(match[1])));
}

interface IBoxRow {
    readonly boxId: number;
    readonly name: string;
    readonly iconPath: string;
    readonly quality: number;
}

interface IQueueRow {
    readonly chapterFrom: number;
    readonly chapterTo: number;
    readonly win: boolean;
    readonly boxes: readonly number[];
}

function readBoxes(rows: unknown): Map<number, IBoxRow> {
    const map = new Map<number, IBoxRow>();
    if (!Array.isArray(rows)) return map;
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const boxId = readInt(row.cardBoxID);
        const name = typeof row.cardBoxName === 'string' ? row.cardBoxName.trim() : '';
        const iconPath = typeof row.cardBoxIconName === 'string' ? row.cardBoxIconName.trim() : '';
        if (boxId <= 0 || !name || !iconPath) continue;
        if (map.has(boxId)) continue;
        map.set(boxId, { boxId, name, iconPath, quality: boxLevelOf(iconPath) });
    }
    return map;
}

function readQueues(rows: unknown): IQueueRow[] {
    const out: IQueueRow[] = [];
    if (!Array.isArray(rows)) return out;
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const chapter = Array.isArray(row.lineBattleChapter) ? row.lineBattleChapter : [];
        const from = readInt(chapter[0]);
        if (from <= 0) continue;
        const to = readInt(chapter[1], from);
        const lineCon = readInt(row.lineCon);
        const boxes = (Array.isArray(row.lineBox) ? row.lineBox : [])
            .map((id) => readInt(id)).filter((id) => id > 0);
        if (!boxes.length) continue;
        out.push({
            chapterFrom: Math.min(from, to || from),
            chapterTo: Math.max(from, to || from),
            win: lineCon === 1,
            boxes,
        });
    }
    return out;
}

export function readTerritoryChapterChests(
    boxRows: unknown,
    queueRows: unknown,
    chapterId: number,
): ITerritoryChapterChest[] {
    const boxes = readBoxes(boxRows);
    const queues = readQueues(queueRows);
    const ordered: ITerritoryChapterChest[] = [];
    const seen = new Set<number>();
    for (const queue of queues) {
        if (!queue.win) continue;
        if (chapterId < queue.chapterFrom || chapterId > queue.chapterTo) continue;
        for (const boxId of queue.boxes) {
            if (seen.has(boxId)) continue;
            const box = boxes.get(boxId);
            if (!box) continue;
            seen.add(boxId);
            ordered.push(box);
        }
    }
    ordered.sort((a, b) => a.boxId - b.boxId);
    return ordered;
}
