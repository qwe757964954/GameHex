/**
 * 章节选择弹窗的行数据（纯逻辑，零 cc，供 Node 测试直接引用）。
 *
 * 列表范围固定为 1 到全部章节数，未解锁章节占行并显示锁定。
 * 完成度 = 已通关格数 / 该章全部格数，格指地图站点格；通关判定与地图外观同源。
 * 章节是否已通关只看最后一个首领关卡，与完成度无关。
 */

/** 单行状态（值对象；UI 只认这三个值，不自己派生）。 */
export enum CHAPTER_SELECT_STATE {
    Locked = 'locked',
    Progress = 'progress',
    Cleared = 'cleared',
}

/**
 * 卡片上四个宝箱的达成格数（与效果图一致，纯展示用刻度）。
 *
 * 口径是**本章已通关格子数**（不是百分比）：第 1 章 100+ 格、第 2 章 122 格，
 * 用绝对值玩家才对得上地图上数出来的格子。顺序必须严格递增，UI 按索引摆 4 个宝箱。
 */
export const CHAPTER_SELECT_CHEST_TIERS: readonly number[] = Object.freeze([25, 40, 60, 80]);

export interface IChapterSelectRow {
    readonly chapterId: number;
    /** 时间轴圆点显示的序号，从 1 开始。 */
    readonly index: number;
    readonly title: string;
    /** 已通关格子百分比 0..100；锁定行固定 0。 */
    readonly percent: number;
    /** 本章已通关格子数，锁定行固定 0。 */
    readonly count: number;
    /** 本章全部格子数（完成度分母）；没有地图的章为 0。 */
    readonly total: number;
    /** `count` 达到第几个宝箱刻度（0..4，阶梯式）。 */
    readonly chestLevel: number;
    readonly state: CHAPTER_SELECT_STATE;
    /** 是否当前章节，用于高亮标题和圆点。 */
    readonly current: boolean;
    /** 是否已开放（服务端可切）；已开放 ⇒ 轴亮黄、宝箱可点亮。 */
    readonly reached: boolean;
}

/** 弹窗关心的一章地图信息（从地图 JSON 裁剪，避免把整张地图塞进数据里）。 */
export interface IChapterSelectMapInfo {
    readonly name: string;
    /** 本章**全部格子**（地图 `sites[].cellId`）；完成度的分母。 */
    readonly siteCells: readonly number[];
    /**
     * 同一片战斗区域占多格的组（`configId` 相同、`type ∈ {stage, boss, asyncPvp}`）。
     *
     * 一个关卡常常一次占好几格（chapter_01 的 `10005` 就占 7 格），打其中任意一格
     * **整片都显示已通关**。完成度必须跟着这个口径数，否则「地图上每格都通着、
     * 完成度才 6 成」。只收长度 > 1 的组；资源据点（`fixedResource` 同 `configId`
     * 有多格）**不参与** —— 它们是各自独立的据点，与 `TerritoryProgress.areaPeers` 同源。
     */
    readonly areaGroups?: readonly (readonly number[])[];
    /**
     * 本章**最后一个首领关卡**所占的全部格子（代表格 + 同 `configId` 的区域格）。
     *
     * 有它 ⇒ 「已通关」只看这几个格（与 HUD / 切章同一判据，异步据点不参与）；
     * 空 / 缺省 ⇒ 判不出来（配表缺行、地图没配这一关）⇒ 退回老的「完成度 100%」。
     * 缺数据时宁可显示"还没通关"也不要凭"完成度高"就发金牌。
     */
    readonly finalBossCells?: readonly number[];
}

/** 没有地图时序号块标题的兜底文案。 */
export function fallbackChapterTitle(chapterId: number): string {
    return `第 ${chapterId} 章`;
}

/**
 * 这一章里**处于通关状态**的格子集合（与地图上格子的外观同一个判据）。
 *
 * 两条路径，缺一不可：
 * ① 自己通了（`ownedCells` 里有它）；
 * ② 同一片战斗区域里有**任何一格**通了 —— `areaGroups` 里那一组的格子全算通，
 * 因为地图上它们本来就会一起变成"已通关"外观（`TerritoryProgress.isAreaPassed`）。
 *
 * 只补"查询态"，不动存档：这里算出来的集合只服务百分比，不会被写回 `ownedCells`。
 */
function passedCellSet(
    map: IChapterSelectMapInfo | null,
    ownedCells: readonly number[],
): Set<number> {
    const owned = new Set(ownedCells);
    const passed = new Set<number>();
    for (const cellId of map?.siteCells ?? []) if (owned.has(cellId)) passed.add(cellId);
    for (const group of map?.areaGroups ?? []) {
        let touched = false;
        for (const cellId of group) {
            if (!owned.has(cellId)) continue;
            touched = true;
            break;
        }
        if (!touched) continue;
        for (const cellId of group) passed.add(cellId);
    }
    return passed;
}

/**
 * 单章已通关格子数，供进度条和宝箱刻度使用。
 *
 * 分子口径同 {@link chapterPercentOf}：自己通了，或同一片战斗区域里有一格通了。
 * 分母为 0（地图没站点 / 加载失败）时给 0。
 */
export function chapterPassedCount(
    map: IChapterSelectMapInfo | null,
    ownedCells: readonly number[],
): number {
    const siteCells = map?.siteCells;
    if (!siteCells || siteCells.length === 0) return 0;
    const passed = passedCellSet(map, ownedCells);
    let hit = 0;
    for (let i = 0; i < siteCells.length; i++) if (passed.has(siteCells[i])) hit++;
    return hit;
}

/**
 * 单章完成度百分比 = **已通关格子数 / 本章全部格子数**。
 *
 * 分母 = 地图里的所有格子（`siteCells`，关卡 / 首领 / 异步据点 / 资源据点 / 宝箱都算），
 * **空格不算** —— 空格没有"通关"这回事，算进去 100% 就永远到不了。
 * 分子 = {@link passedCellSet}：自己通了，或同区域有一格通了（与格子外观同口径）。
 *
 * 分子里的非站点格不计（`ownedCells` 可能混着资源扩散 / 旧档残留）；
 * 分母为 0（地图没站点 / 加载失败）时给 0，不给 NaN。
 */
export function chapterPercentOf(
    map: IChapterSelectMapInfo | null,
    ownedCells: readonly number[],
): number {
    const siteCells = map?.siteCells;
    if (!siteCells || siteCells.length === 0) return 0;
    return Math.max(0, Math.min(100, Math.round((chapterPassedCount(map, ownedCells) / siteCells.length) * 100)));
}

/**
 * 已通关格数落在第几个宝箱刻度之后（0..`CHAPTER_SELECT_CHEST_TIERS.length`）。
 *
 * 阶梯式：25 格点亮第 1 个、80 格点亮第 4 个；超过最后一档仍在最后一档。
 */
export function chapterChestLevelOf(count: number): number {
    let level = 0;
    for (let i = 0; i < CHAPTER_SELECT_CHEST_TIERS.length; i++) {
        if (count < CHAPTER_SELECT_CHEST_TIERS[i]) break;
        level = i + 1;
    }
    return level;
}

/**
 * 这一章**是否已通关**（弹窗的金色状态块）。
 *
 * *「章节通关条件：通过该章节的最后 1 个 boss 关卡」*（异步据点不参与）。
 * 所以有 `finalBossCells` 时就**只看那几个格**——完成度 100% 但首领没打（理论上不会出现，
 * 但服务端下发顺序 / 旧档残留都会造成）不算通关；反过来只打了首领、一堆据点没占，也算通关。
 *
 * `finalBossCells` 缺失是"判不出来"，不是"没首领"。缺数据时退回完成度 100%：
 * 显示成"进行中"顶多让金牌晚一格出现，而反向出错会把没打完的章标成已通关。
 */
export function chapterClearedOf(
    map: IChapterSelectMapInfo | null,
    ownedCells: readonly number[],
): boolean {
    const finalBossCells = map?.finalBossCells;
    if (finalBossCells && finalBossCells.length > 0) {
        const owned = new Set(ownedCells);
        for (let i = 0; i < finalBossCells.length; i++) {
            if (owned.has(finalBossCells[i])) {
                return true;
            }
        }
        return false;
    }
    return chapterPercentOf(map, ownedCells) >= 100;
}

/**
 * 组装弹窗列表。
 *
 * @param availableChapters 服务端可切章节（乱序/重复由调用方归一，这里只做 `includes` 判定）
 * @param currentChapterId 当前章节（画金环）
 * @param maps 已加载到的地图信息；**缺项 = 该章没有地图资源**
 * @param ownedCellsByChapter 各章本地存档的已占领格（完成度的分子取自它 + 区域扩散）
 * @param chapterNames 配表中的章节名称，以 chapterId 对应
 * @param totalChapters 展示的章节总数（配表全集）；缺省回落「最高可切章节 + 1（下一章预告）」旧口径
 */
export function buildChapterSelectRows(
    availableChapters: readonly number[],
    currentChapterId: number,
    maps: ReadonlyMap<number, IChapterSelectMapInfo>,
    ownedCellsByChapter: ReadonlyMap<number, readonly number[]>,
    chapterNames: ReadonlyMap<number, string> = new Map(),
    totalChapters?: number,
): IChapterSelectRow[] {
    const available = new Set(availableChapters);
    let highest = 0;
    for (const chapterId of available) if (chapterId > highest) highest = chapterId;
    const upper = totalChapters ?? Math.max(highest + 1, 1);

    const rows: IChapterSelectRow[] = [];
    for (let chapterId = 1; chapterId <= upper; chapterId++) {
        const unlocked = available.has(chapterId);
        const map = maps.get(chapterId) ?? null;
        const ownedCells = ownedCellsByChapter.get(chapterId) ?? [];
        // 全部章节都占行：未解锁一律显示为锁定；地图有无只影响分母，不影响是否展示。
        // 锁定行不数格子 —— 存档里就算有残留，也不该点亮宝箱。
        const count = unlocked ? chapterPassedCount(map, ownedCells) : 0;
        const total = map?.siteCells.length ?? 0;
        const percent = unlocked && total > 0
            ? Math.max(0, Math.min(100, Math.round((count / total) * 100)))
            : 0;
        rows.push({
            chapterId,
            index: rows.length + 1,
            title: chapterNames.get(chapterId) ?? map?.name ?? fallbackChapterTitle(chapterId),
            percent,
            count,
            total,
            chestLevel: unlocked ? chapterChestLevelOf(count) : 0,
            state: !unlocked
                ? CHAPTER_SELECT_STATE.Locked
                : chapterClearedOf(map, ownedCells) ? CHAPTER_SELECT_STATE.Cleared : CHAPTER_SELECT_STATE.Progress,
            current: chapterId === currentChapterId,
            reached: unlocked,
        });
    }
    return rows;
}
