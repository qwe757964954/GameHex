/**
 * 「战斗奖励」宝箱池：`X-新宝箱配置` 两张表的解析。
 *
 * ## 这两张表是什么
 *
 * - `newTreasureBoxConfig`：宝箱定义。这里只取三列 —— `cardBoxID`（宝箱 id）、
 *   `cardBoxName`（宝箱名，异步据点弹窗格下方的文案）、`cardBoxIconName`（图标，如
 *   `image/main/chest/boxLevel1`，相对 `assets/resources`）。
 * - `newTreasureBoxQueueConfig`：宝箱派发队列。每章三条 —— 每周首胜（`lineCon=1`）、
 *   胜利循环（`lineCon=1`）、失败循环（`lineCon=0`），`lineBox` 是这一队列按次数轮换的宝箱 id 序列。
 *
 * ## 「当前进度对应的可能掉落的宝箱」怎么算
 *
 * 队列触发次数在服务端，客户端拿不到「这是本章第几次胜利」，所以这里**不猜第几个**，
 * 只把本章**胜利类队列**（`lineCon=1`：每周首胜 + 胜利循环 + 新账号福利这类胜利队列）
 * 出现过的宝箱去重后全部给出。玩家打赢后可能拿到的箱子一定在这一组里。
 *
 * 口径确认（2026-12-10 用户选择）：「本章掉落池全部宝箱」。
 */

/** `X-新宝箱配置` 的「宝箱配置」页签。 */
export const TREASURE_BOX_CONFIG_TABLE = 'newTreasureBoxConfig';
/** `X-新宝箱配置` 的「宝箱队列配置」页签。 */
export const TREASURE_BOX_QUEUE_TABLE = 'newTreasureBoxQueueConfig';

/** 格子下方写宝箱名时的品质框上限（`cu_quality_01..08` 共 8 档）。 */
export const TERRITORY_CHEST_QUALITY_MAX = 8;

/** 一格「战斗奖励」：宝箱本身（图标 + 名字），不是箱里的道具。 */
export interface ITerritoryChapterChest {
    /** `cardBoxID`。 */
    readonly boxId: number;
    /** `cardBoxName`，如「普通补给箱」。 */
    readonly name: string;
    /** `cardBoxIconName`，相对 `assets/resources` 的图路径（如 `image/main/chest/boxLevel1`）。 */
    readonly iconPath: string;
    /** 品质框档位（1..8）。表里没有品质列，按图标名里的 `boxLevelN` 近似。 */
    readonly quality: number;
}

/** 表可能出现的脏值：非整数一律当 `fallback`，不抛。 */
function readInt(value: unknown, fallback = 0): number {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : fallback;
}

/** 图标名里的档位（`boxLevel12` ⇒ 12）；没有就 1。 */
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
    /** `lineBattleChapter` 展开成的闭区间（首元素 to 可省略）。 */
    readonly chapterFrom: number;
    readonly chapterTo: number;
    /** `lineCon`：`1` = 胜利，`0` = 失败。 */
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
        // 没有名字就没法在格子下方写出来；没有图标一格就是空框 —— 两种都当「没有这个箱子」。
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
        // 单值写法（`[1,1]` / `[1]`）都算同一章；表里始终是闭区间。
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

/**
 * 一章的「战斗奖励」宝箱：本章胜利类队列里出现过的宝箱，去重后按 **id 升序**（低档在前）。
 *
 * 任何一张表缺失 / 该章没队列 ⇒ 空数组（弹窗把第二块留空，不阻断整章）。
 */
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
