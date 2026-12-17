import { TerritoryMapConfig, TerritorySite, isTerritoryBattleSite, isTerritoryChestSite, TERRITORY_SITE_TYPE } from './TerritoryMapConfig';
import { TERRITORY_TEXTS } from './TerritoryTexts';

/** 章节号归一：0 / 负数 / NaN 一律当第 1 章，避免服务端收到 `levelChapter=0`。 */
export function normalizeTerritoryChapter(levelChapter: number): number {
    const parsed = Math.floor(Number(levelChapter));
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

/**
 * 巡逻宝箱组键：`battleId`（= `monsterBox.monsterBoxId`）优先，缺省退回站点 `id`。
 *
 * 与 `model/TerritoryMonsterPatrol.territoryPatrolBattleByCell` 同一口径：服务端把一场胜利
 * 记成「这一格占点」，同组靠 `battleId` 收成一片。
 */
function patrolChestGroupKey(site: TerritorySite): string {
    return site.battleId === undefined ? `id:${site.id}` : `battle:${site.battleId}`;
}

/** 发起探索前回给 UI 的报价。 */
export interface TerritoryExploreQuote {
    cellId: number;
    cells: number[];
    siteId?: string;
    silverCost: number;
    staminaCost: number;
    exploreSeconds: number;
    requiredCombatPower: number;
}

export interface TerritoryExploration extends TerritoryExploreQuote {
    startedAt: number;
    finishesAt: number;
}

/** 存档 JSON 结构，故意不包含地图定义本身。 */
export interface TerritoryProgressData {
    ownedCells?: number[];
    /** 仅服务端快照或 succ=1 的解锁结果写入；离线重进时保留已开启格。 */
    unlockedCells?: number[];
    disabledCells?: number[];
    explorations?: TerritoryExploration[];
    /** 已占领但尚未得到服务端确认的格子；随进度一起落盘。 */
    pendingPassCells?: number[];
}

export type TerritoryExploreCheck =
    | { ok: true; quote: TerritoryExploreQuote }
    | { ok: false; reason: string };

/**
 * 玩家单章领地进度。
 *
 * 静态地图留在 `TerritoryMapConfig`；本类只持有可保存的玩家状态，
 * 因此地图 JSON 重发后能安全恢复。
 */
export class TerritoryProgress {
    private readonly owned = new Set<number>();
    /** 本章内服务端确认翻开过的格。旧档、探索结算和区域通关扩散不会写入。 */
    private readonly confirmedOpened = new Set<number>();
    /**
     * **服务端快照确认**的通关格（`passCells` 原样），不含本地结算 / 旧档残留。
     *
     * 与 {@link owned} 的区别：`owned` 是「本地认为已占领」（快照 + 本地结算 + 存档合并，
     * 可能比服务端领先 —— 离线胜利未上报 / 旧档残留时服务端其实没记录）；
     * 这个集合**只由 `applyServerState` 的 `passCells` 写入**，是「服务端已确认通关」的权威。
     * asyncPvp 重复挑战的子类型分流用 `isServerOwned`（已通关传宝箱子类型 2，未通关传 1）：
     * 用 `isOwned` 会被本地旧档残留误判 ⇒ 没打过的格也传 2，服务端回「配置错误」。
     * 不落档（会话内由快照填充），切章 / 重进重新按快照建立。
     */
    private readonly serverOwned = new Set<number>();
    private readonly disabled = new Set<number>();
    private readonly explorations = new Map<number, TerritoryExploration>();
    private readonly pendingPasses = new Set<number>();
    /**
     * 服务端 `unlockCells`：已解锁、可探索的格子。
     *
     * 与 {@link disabled} 是**两回事**：这个是"服务端允许点"，那个是"玩家手动关掉"。
     */
    private readonly unlockable = new Set<number>();
    /** 服务端格子状态是否已成功拉取过；false 时 {@link isUnlockable} 一律放行。 */
    private serverStateKnownFlag = false;

    constructor(readonly map: TerritoryMapConfig, saved?: TerritoryProgressData) {
        const total = map.rows * map.columns;
        const validCell = (cell: unknown): cell is number =>
            typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < total;
        for (const cell of saved?.ownedCells ?? []) if (validCell(cell)) this.owned.add(cell);
        for (const cell of saved?.unlockedCells ?? []) if (validCell(cell)) this.unlockable.add(cell);
        // 章节必有一个立足点：旧存档没有 ownedCells 时迁回起点。
        this.owned.add(map.startCellId);
        for (const cell of saved?.pendingPassCells ?? []) {
            if (validCell(cell) && cell !== map.startCellId && this.owned.has(cell)) this.pendingPasses.add(cell);
        }
        for (const cell of saved?.disabledCells ?? []) {
            if (validCell(cell) && cell !== map.startCellId) this.disabled.add(cell);
        }
        for (const exploration of saved?.explorations ?? []) {
            if (!validCell(exploration?.cellId)
                || this.owned.has(exploration.cellId)
                || this.disabled.has(exploration.cellId)) continue;
            const rawCells = exploration.cells;
            if (!rawCells || rawCells.length === 0) continue;
            const validSet = new Set<number>();
            let conflict = false;
            for (let i = 0; i < rawCells.length; i++) {
                const cell = rawCells[i];
                if (validCell(cell)) {
                    if (this.owned.has(cell) || this.disabled.has(cell)) {
                        conflict = true;
                        break;
                    }
                    validSet.add(cell);
                }
            }
            if (conflict || validSet.size === 0) continue;
            this.explorations.set(exploration.cellId, { ...exploration, cells: Array.from(validSet) });
        }
    }

    // 以下四处的 Set/Map 展开都走 `Array.from`：release 构建会把 `[...set]`
    // 降级成 `[].concat(set)`，而 concat 不展开迭代器 → 拿到装着 Set 本身的
    // 单元素数组，`.sort()` 不报错但结果完全错误。
    get ownedCells(): readonly number[] {
        return Array.from(this.owned).sort((a, b) => a - b);
    }

    get pendingPassCells(): readonly number[] {
        return Array.from(this.pendingPasses).sort((a, b) => a - b);
    }

    get disabledCells(): readonly number[] {
        return Array.from(this.disabled).sort((a, b) => a - b);
    }

    get activeExplorations(): readonly TerritoryExploration[] {
        return Array.from(this.explorations.values())
            .sort((a, b) => a.finishesAt - b.finishesAt || a.cellId - b.cellId);
    }

    /**
     * 合并服务端下发的格子状态。
     *
     * `passCells` 对应本地的 owned，只增不减；`unlockCells` 是完整集合，
     * 完整快照时按服务端结果重建，避免本地永久领先。
     * 服务端的 unlockCells 不等于本地 disabled，后者表示玩家手动关闭的站点。
     *
     * @param options.replaceUnlocks 完整快照传 true；仅含通关信息的推包不能传。
     * @returns 新增占领的格子，升序。
     */
    applyServerState(
        state: { readonly unlockCells: readonly number[]; readonly passCells: readonly number[] },
        options?: { readonly replaceUnlocks?: boolean; readonly preserveUnlocks?: readonly number[] },
    ): number[] {
        const total = this.map.rows * this.map.columns;
        const validCell = (cell: unknown): cell is number =>
            typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < total;
        const added: number[] = [];
        for (const cell of state.passCells) {
            this.pendingPasses.delete(cell);
            if (!validCell(cell)) continue;
            // 服务端确认通关的，无条件记入权威集合（本地是否已 owned 都算确认过）。
            this.serverOwned.add(cell);
            this.confirmOpenedCell(cell);
            if (this.owned.has(cell)) continue;
            // 服务端说通关了 ⇒ 本地视为已占领（探索中的那格直接被占，无需等settle）。
            this.explorations.delete(cell);
            this.disabled.delete(cell);
            this.owned.add(cell);
            added.push(cell);
        }
        // 完整快照 ⇒ 重建解锁集；空数组不清空，否则空包会把整章格子清死。
        if (options?.replaceUnlocks && state.unlockCells.length > 0) this.unlockable.clear();
        for (const cell of state.unlockCells) {
            if (!validCell(cell)) continue;
            this.confirmOpenedCell(cell);
            this.unlockable.add(cell);
        }
        // 首份快照可能比刚完成的写请求旧。保留展示态，确认数量仍只从服务端列出的格记账。
        for (const cell of options?.preserveUnlocks ?? []) this.unlockable.add(cell);
        return added.sort((a, b) => a - b);
    }

    /**
     * 这格是否**可探索**（服务端已解锁）。
     *
     * 服务端没给过状态时（`unlockCells` 为空且尚未拉取）**一律放行** ——
     * 收紧会让玩家在离线 / 请求失败时点不动任何格子。
     */
    isUnlockable(cellId: number): boolean {
        return this.serverStateKnown ? this.unlockable.has(cellId) : true;
    }

    /** 仅服务端快照或成功的解锁回包能确认此状态；固定资源点据此判断是否已领取。 */
    isCellUnlocked(cellId: number): boolean {
        return this.unlockable.has(cellId);
    }

    get confirmedOpenedCellCount(): number {
        return this.confirmedOpened.size;
    }

    private confirmOpenedCell(cellId: number): void {
        if (cellId !== this.map.startCellId) this.confirmedOpened.add(cellId);
    }

    /** 将当前已占领格与已解锁格收集到指定的 Set 中，避免外部分配多个中间排序数组。 */
    collectOpenedCells(target: Set<number>): void {
        for (const cell of this.owned) target.add(cell);
        for (const cell of this.unlockable) target.add(cell);
    }

    /**
     * 「**已经推进到位**」的格：`owned` ∪ 已解锁里**不带战斗**的那些（见 {@link isCellAwaitingBattle}）。
     *
     * 与 {@link collectOpenedCells}（`owned ∪ unlocked`，"点得动"的邻接口径）**故意不同源**：
     * 花银币解锁、还没打过的关卡格不算推进到位 —— 它后面的地块、云、随机候选格都还没轮到
     * （用户 12-14：「只是处于激活阶段不展示」）。
     *
     * 消费点两处，必须同一份：`territoryRevealedCells` 的前沿、随机候选格的
     * 「四周有没有已开启格」（`canOpenTerritoryRandomCell.needsNeighbor`）——
     * 两处不同源就会出现"地图上没露出来、却算可开"的格，`前往` 会把镜头挪到云上。
     *
     * 只在"每次状态构建跑一遍"的路径上调（内部会重算 `isAreaPassed`，别塞进逐帧循环）。
     */
    collectSettledCells(target: Set<number>): void {
        for (const cell of this.owned) target.add(cell);
        for (const cell of this.unlockable) {
            if (this.isCellAwaitingBattle(cell)) continue;
            target.add(cell);
        }
    }

    get unlockedCells(): readonly number[] {
        return Array.from(this.unlockable).sort((a, b) => a - b);
    }

    /** 服务端格子状态是否已成功拉取过（用来区分"没解锁"与"还不知道"）。 */
    get serverStateKnown(): boolean {
        return this.serverStateKnownFlag;
    }

    /**
     * 标记服务端状态已拉取。
     *
     * 只在**成功**拉到回包时调（`TerritoryPage.mergeServerState` 里）——
     * 请求失败时保持 false，否则 {@link isUnlockable} 会用"全不放行"白送一次全图可探索。
     */
    markServerStateKnown(known = true): void {
        this.serverStateKnownFlag = known;
        if (!known) {
            this.unlockable.clear();
            this.confirmedOpened.clear();
        }
    }

    /**
     * 单格解锁成功后的本地记账（配合 `TerritoryCellRepository.unlockCell`）。
     * 服务端返回 `succ=1` 之后才调 —— **不乐观更新**。
     */
    markCellUnlocked(cellId: number): void {
        this.markCellsUnlocked([cellId]);
    }

    /**
     * 按**服务端回包给的格子清单**批量记账解锁（`CmdCityChapterUnlockCellRspMsg.cellId`）。
     *
     * 回包可能一次解锁整片区域
     *
     * 解锁回包的 `cellId` 是 **`repeated uint32`**：服务端按「相同 `configId` = 一片战斗区域」
     * 把同区域的一起解锁。实机日志：请求 `cellId:327`、回包 `cellId:[327, 328]`。
     * 只记请求的那一格 ⇒ 同区域其余格在界面上仍是锁态，玩家以为要一格格点。
     *
     * @param cellIds 服务端回的格子清单。
     * @param fallbackCellId 旧流程的展示回退格，回包未列出时不计入累计翻开数。
     * @returns 实际新增解锁的格子（升序），供调用方决定要不要刷新/ 写盘。
     */
    markCellsUnlocked(cellIds: readonly number[], fallbackCellId?: number): number[] {
        const total = this.map.rows * this.map.columns;
        const added: number[] = [];
        const cells = cellIds.length || fallbackCellId === undefined ? cellIds : [fallbackCellId];
        for (const cell of cells) {
            if (!Number.isInteger(cell) || cell < 0 || cell >= total) continue;
            if (cellIds.length) this.confirmOpenedCell(cell);
            if (this.unlockable.has(cell)) continue;
            this.unlockable.add(cell);
            added.push(cell);
        }
        return added.sort((a, b) => a - b);
    }

    /**
     * 单格通关后的本地记账，服务端返回 succ 后才调用。
     */
    markCellPassed(cellId: number): void {
        if (!Number.isInteger(cellId) || cellId < 0 || cellId >= this.map.rows * this.map.columns) return;
        this.confirmOpenedCell(cellId);
        this.explorations.delete(cellId);
        this.disabled.delete(cellId);
        this.owned.add(cellId);
    }

    /**
     * 按服务端回包的格子清单批量记录通关，用于随机格解锁即通关。
     *
     * 随机格没有独立通关步骤，解锁记账只会进入 unlockable，因此需要补记为 owned。
     * 不加入 pendingPasses，随机格不发通关请求。
     * 入参是整批解锁回包，只对 randomSites.candidateCells 内的格子生效，
     * 避免把同批的关卡或首领格误记为已通关。
     *
     * @param cellIds 服务端回包给的格子清单
     * @returns 实际新增占领的格子，升序
     */
    markCellsPassed(cellIds: readonly number[]): number[] {
        const total = this.map.rows * this.map.columns;
        const candidates = this.randomCandidateCells();
        const added: number[] = [];
        for (const cell of cellIds) {
            if (!Number.isInteger(cell) || cell < 0 || cell >= total) continue;
            // 白名单为空 = 这张图没配随机点 ⇒ 不做过滤（老图兼容）；配了就必须是候选格。
            if (candidates && !candidates.has(cell)) continue;
            this.explorations.delete(cell);
            this.disabled.delete(cell);
            if (this.owned.has(cell)) continue;
            this.owned.add(cell);
            added.push(cell);
        }
        return added.sort((a, b) => a - b);
    }

    /** 随机候选格集合（缓存）；`null` = 这张图没配 `randomSites`。 */
    private randomCandidatesCache: Set<number> | null | undefined;
    private randomCandidateCells(): Set<number> | null {
        if (this.randomCandidatesCache !== undefined) return this.randomCandidatesCache;
        const cells = this.map.randomSites?.candidateCells;
        this.randomCandidatesCache = cells?.length ? new Set(cells) : null;
        return this.randomCandidatesCache;
    }

    /**
     * 这一格是否同区域已通关：任一 configId 相同的战斗格 owned，整片都算通关。
     *
     * 只在查询时扩散，不写入 owned，避免存档出现从未单独打过的格，
     * 也避免服务端快照回来时被当成待确认通关反复上报。
     * 区域组只包含 stage、boss、asyncPvp 且 configId 为同一非空数字的站点。
     */
    isAreaPassed(cellId: number): boolean {
        if (this.owned.has(cellId)) return true;
        const area = this.areaPeers(cellId);
        return area.some((peer) => this.owned.has(peer));
    }

    /** 同区域的其它格子（不含自己）。非战斗站点或configId 非数字 ⇒ 空数组。 */
    areaPeers(cellId: number): readonly number[] {
        const { byCell, byConfig } = this.areaIndex();
        const configId = byCell.get(cellId);
        if (configId === undefined) return [];
        const peers = byConfig.get(configId);
        if (!peers || peers.length === 0) return [];
        const result: number[] = [];
        for (let i = 0; i < peers.length; i++) {
            const peer = peers[i];
            if (peer !== cellId) {
                result.push(peer);
            }
        }
        return result;
    }

    /**
     * 同区域战斗格索引（`cellId → configId` 与 `configId → cellId[]`）。
     *
     * `map` 在实例生命周期内不变 ⇒ **构建一次后缓存**，把原来 `areaPeers` 每次调用的
     * 两趟 `map.sites` 线性扫描（`find` + `filter`）降为一次性构建 + O(1) 查表。
     * `areaPeers` 走渲染热路径（`isAreaPassed` → `isCellActivated` / `levelInfoContent`
     * 每格一调），全量重渲染时原先是几千次数组扫描。
     *
     * 区域组 = 所有 `type ∈ {stage, boss, asyncPvp}` 且 `configId` 为非空数字串的站点
     * （与下方 `isPrerequisiteComplete` 一致；fixedResource 同 configId 有多格，不参与）。
     */
    private areaIndexCache: { byCell: Map<number, string>; byConfig: Map<string, number[]> } | null = null;
    private areaIndex(): { byCell: Map<number, string>; byConfig: Map<string, number[]> } {
        if (this.areaIndexCache) return this.areaIndexCache;
        const byCell = new Map<number, string>();
        const byConfig = new Map<string, number[]>();
        for (const peer of this.map.sites) {
            if (!isTerritoryBattleSite(peer)) continue;
            const configId = peer.configId;
            if (typeof configId !== 'string' || !/^\d+$/.test(configId)) continue;
            byCell.set(peer.cellId, configId);
            const list = byConfig.get(configId);
            if (list) list.push(peer.cellId);
            else byConfig.set(configId, [peer.cellId]);
        }
        this.areaIndexCache = { byCell, byConfig };
        return this.areaIndexCache;
    }

    isOwned(cellId: number): boolean { return this.owned.has(cellId); }

    /**
     * 服务端快照是否**确认过**这格通关（`passCells` 权威，不含本地结算 / 旧档残留）。
     *
     * asyncPvp 子类型分流用它：本地旧档残留的 owned 会让 `isOwned` 误判「已通关」，
     * 未打过的格也会发宝箱战斗子类型 2 ⇒ 服务端「配置错误」。
     */
    isServerOwned(cellId: number): boolean { return this.serverOwned.has(cellId); }
    isDisabled(cellId: number): boolean { return this.disabled.has(cellId); }
    explorationAt(cellId: number): TerritoryExploration | null {
        return this.explorations.get(cellId) ?? null;
    }

    setDisabled(cellId: number, disabled: boolean): boolean {
        if (!this.isCellInMap(cellId)
            || cellId === this.map.startCellId
            || this.owned.has(cellId)
            || this.isExploringCell(cellId)) return false;
        if (disabled) this.disabled.add(cellId);
        else this.disabled.delete(cellId);
        return true;
    }

    /** 只判地图门槛；钱包与战力由调用方负责。 */
    checkExplore(cellId: number, combatPower: number): TerritoryExploreCheck {
        const result = this.checkUnlock(cellId, combatPower);
        if (!result.ok) return result;
        if (this.serverStateKnownFlag && !this.unlockable.has(cellId)) {
            return { ok: false, reason: TERRITORY_TEXTS.cellNotUnlocked };
        }
        return result;
    }

    /** 申请解锁只看本地前置；是否允许解锁由写请求响应裁定。 */
    checkUnlock(cellId: number, combatPower: number): TerritoryExploreCheck {
        if (!this.isCellInMap(cellId)) return { ok: false, reason: TERRITORY_TEXTS.cellOutOfMap };
        if (this.owned.has(cellId)) return { ok: false, reason: TERRITORY_TEXTS.cellAlreadyOwned };
        if (this.disabled.has(cellId)) return { ok: false, reason: TERRITORY_TEXTS.cellDisabled };
        if (this.isExploringCell(cellId)) return { ok: false, reason: TERRITORY_TEXTS.cellExploring };
        const site = this.siteForCell(cellId);
        const cells = site ? Array.from(new Set(site.footprint)) : [cellId];
        for (let i = 0; i < cells.length; i++) {
            const cell = cells[i];
            if (this.owned.has(cell)) {
                return { ok: false, reason: TERRITORY_TEXTS.footprintAlreadyOwned };
            }
        }
        for (let i = 0; i < cells.length; i++) {
            const cell = cells[i];
            if (this.disabled.has(cell) || this.isExploringCell(cell)) {
                return { ok: false, reason: TERRITORY_TEXTS.footprintLocked };
            }
        }
        const unlock = site?.unlock ?? this.map.defaults;
        if (this.prerequisiteBlockers(cellId).length) {
            return { ok: false, reason: TERRITORY_TEXTS.prerequisiteNotOwned };
        }
        const requiredOpenedCellCount = this.openedCellCountBlocker(cellId);
        if (requiredOpenedCellCount !== undefined) {
            return { ok: false, reason: TERRITORY_TEXTS.openedCellCountNotEnough(
                this.confirmedOpenedCellCount, requiredOpenedCellCount,
            ) };
        }
        if (!Number.isFinite(combatPower) || combatPower < unlock.combatPower) {
            return { ok: false, reason: TERRITORY_TEXTS.combatPowerNotEnough };
        }
        return {
            ok: true,
            quote: {
                cellId,
                cells,
                ...(site ? { siteId: site.id } : {}),
                silverCost: unlock.silverCost,
                staminaCost: unlock.staminaCost,
                exploreSeconds: unlock.exploreSeconds,
                requiredCombatPower: unlock.combatPower,
            },
        };
    }

    /** 战斗胜利后开始探索；离线胜利不能被尚未同步的解锁快照抹掉。 */
    startExplore(
        cellId: number,
        combatPower: number,
        now = Date.now(),
    ): TerritoryExploreCheck {
        const result = this.checkUnlock(cellId, combatPower);
        if (!result.ok) return result;
        const { quote } = result;
        this.explorations.set(cellId, {
            ...quote,
            startedAt: now,
            finishesAt: now + quote.exploreSeconds * 1000,
        });
        return result;
    }

    /** 回收已完成的探索，返回本拍新占领的格子。 */
    settle(now = Date.now()): number[] {
        const claimed: number[] = [];
        for (const [cellId, exploration] of Array.from(this.explorations)) {
            if (exploration.finishesAt > now) continue;
            this.explorations.delete(cellId);
            for (const cell of exploration.cells) {
                if (!this.disabled.has(cell) && !this.owned.has(cell)) {
                    this.owned.add(cell);
                    this.pendingPasses.add(cell);
                    claimed.push(cell);
                }
            }
        }
        return claimed.sort((a, b) => a - b);
    }

    snapshot(): TerritoryProgress {
        const snapshot = new TerritoryProgress(this.map, this.toJSON());
        snapshot.serverStateKnownFlag = this.serverStateKnownFlag;
        for (const cell of this.confirmedOpened) snapshot.confirmedOpened.add(cell);
        return snapshot;
    }

    toJSON(): TerritoryProgressData {
        const active = this.activeExplorations;
        const explorations: TerritoryExploration[] = [];
        for (let i = 0; i < active.length; i++) {
            const item = active[i];
            explorations.push({
                ...item,
                cells: Array.from(item.cells),
            });
        }
        return {
            ownedCells: Array.from(this.ownedCells),
            unlockedCells: Array.from(this.unlockedCells),
            disabledCells: Array.from(this.disabledCells),
            pendingPassCells: Array.from(this.pendingPassCells),
            explorations,
        };
    }

    /**
     * 这个 cellId 落在哪个站点的 `footprint` 里（一格最多一个站点）。
     *
     * `map` 在实例生命周期内不变 ⇒ 建一次 `footprint → site` 索引后缓存：
     * 它现在走**渲染热路径**（`isPrerequisiteComplete` ← `territoryRevealedCells` 每帧逐站点判），
     * 原来的 `map.sites.find(...)` 是 O(站点数) 线性扫描，全量重渲染时是几千次数组遍历。
     */
    private siteByCellCache: Map<number, TerritorySite> | null = null;
    private siteForCell(cellId: number): TerritorySite | null {
        if (!this.siteByCellCache) {
            const index = new Map<number, TerritorySite>();
            for (const site of this.map.sites) {
                for (const cell of site.footprint) {
                    // 与原来的 `find` 同口径：一个格子只归**第一个**命中的站点。
                    if (!index.has(cell)) index.set(cell, site);
                }
            }
            this.siteByCellCache = index;
        }
        return this.siteByCellCache.get(cellId) ?? null;
    }

    /**
     * 巡逻宝箱组（`battleId`）→ 同组全部格。只服务 {@link isPrerequisiteComplete} 的
     * 「巡逻宝箱带战斗」特例，静态表 ⇒ 建一次。
     */
    private patrolGroupCache: Map<string, readonly number[]> | null = null;

    /**
     * 这一片巡逻挑战**打赢了没有**（同组任一格 `owned` 即算整片通过）。
     *
     * 为什么看整组而不是只看被引用的那一格：服务端把胜利记在**点进去的那一格**上
     * （`battle.cellId` 可能是 `patrolId` 锚点，也可能是兄弟格），玩家从 287 打进去、
     * 267 记成 owned 是常态 —— 只看 287 会漏判「这一片已经通过了」。
     */
    private isPatrolChestGroupPassed(site: TerritorySite): boolean {
        if (this.owned.has(site.cellId)) return true;
        if (!this.patrolGroupCache) {
            const index = new Map<string, number[]>();
            for (const peer of this.map.sites) {
                if (peer.type !== TERRITORY_SITE_TYPE.PatrolChest) continue;
                const key = patrolChestGroupKey(peer);
                const list = index.get(key);
                if (list) list.push(peer.cellId);
                else index.set(key, [peer.cellId]);
            }
            this.patrolGroupCache = index;
        }
        const group = this.patrolGroupCache.get(patrolChestGroupKey(site));
        if (!group) return false;
        for (let i = 0; i < group.length; i++) {
            if (this.owned.has(group[i])) return true;
        }
        return false;
    }

    /**
     * 这一格**还没满足的前置格**（`requiredCells` 里 `isPrerequisiteComplete` 为假的那些）。
     *
     * 判据与 {@link checkUnlock} 的拦截**同源**（那边直接调本方法），所以「被拦截」与
     * 「提示里列出来的那几格」永远是一回事 —— 不会出现"拦了但说不出拦在哪"。
     *
     * 用途：玩家看得见的提示要具体到前置对象，由
     * `TerritoryModel` 翻译成 `1-1 关卡通关后解锁` / `前置宝箱未打开`。
     * 返回**去重**后的 cellId；顺序沿用配置里的书写顺序（编辑器里的连线顺序）。
     */
    prerequisiteBlockers(cellId: number): number[] {
        const site = this.siteForCell(cellId);
        const required = site?.unlock?.requiredCells ?? this.map.defaults.requiredCells ?? [];
        const seen = new Set<number>();
        const blockers: number[] = [];
        for (let i = 0; i < required.length; i++) {
            const cell = required[i];
            if (!seen.has(cell)) {
                seen.add(cell);
                if (!this.isPrerequisiteComplete(cell)) {
                    blockers.push(cell);
                }
            }
        }
        return blockers;
    }

    /**
     * 这一格的前置里，**已经解锁、但还没点开领取**的固定资源（宝箱）格。
     *
     * 需要单独列出
     *
     * > 「前置地块未解锁，展示的也是锁 icon，不是银币 + 显示红色的 UI」
     *
     * 前置宝箱走在 {@link isPrerequisiteComplete} 的**固定资源特例**里（`unlockable` 即算完成），
     * 所以它既不进 {@link prerequisiteBlockers}、也不挡住点击 —— 按服务器口径就是这样
     * （`unlockCells` 里记 completed）。但**玩家眼里那只宝箱还闭着**，后继格只把银币数字
     * 染红读起来像「钱不够」，和「先把宝箱点了」完全不是一回事。
     *
     * ⇒ 显示侧把这一种也归进「前置没完成」，画锁（见 `lockBlockedCells`），
     * 红字只留给**真的缺钱**。只影响画法：点击拦截仍走 {@link checkUnlock}，
     * 这一种**照常能解锁**（服务端允许），锁只是提示。
     */
    unclaimedFixedPrerequisites(cellId: number): number[] {
        const site = this.siteForCell(cellId);
        const required = site?.unlock?.requiredCells ?? this.map.defaults.requiredCells ?? [];
        const out: number[] = [];
        for (const cell of new Set(required)) {
            if (this.owned.has(cell)) continue;
            if (!this.unlockable.has(cell)) continue;
            const chest = this.siteForCell(cell);
            if (!chest || !isTerritoryChestSite(chest)) continue;
            out.push(cell);
        }
        return out;
    }

    /**
     * 这一格是不是「被前置卡住」—— **显示侧的唯一口径**（`siteOpenableCells` 排除、`lockBlockedCells` 纳入）。
     *
     * 前置格未完成和累计数量不足都拦截解锁。前置宝箱已解锁但未领奖只显示锁标。
     */
    isPrerequisitePending(cellId: number): boolean {
        return this.prerequisiteBlockers(cellId).length > 0
            || this.openedCellCountBlocker(cellId) !== undefined
            || this.unclaimedFixedPrerequisites(cellId).length > 0;
    }

    private openedCellCountBlocker(cellId: number): number | undefined {
        const required = this.siteForCell(cellId)?.unlock.requiredOpenedCellCount;
        return required !== undefined && !this.isCellUnlocked(cellId)
            && this.confirmedOpenedCellCount < required ? required : undefined;
    }

    /**
     * 这一格**是否已经「完成」**（可以当作别人的前置了）。
     *
     * **唯一口径**：点击拦截（{@link prerequisiteBlockers} ← `checkUnlock`）与
     * **显示侧的揭示**（`territoryRevealedCells`）都走这一个方法。
     *
     * 之前显示侧自己写的是「`owned ∪ unlocked` 里有就算满足」，
     * 于是**只要把 2-9 的格子用银币解锁、根本不用打**，2-10（首领）就露出来了 ——
     * 注意：「boss 关卡的解锁关系没有绑定到 2-9 的关卡中，提前披露了」。
     * 拦截那一侧本来就是「必须通关」，两边不同源才是那个 bug 的根。
     */
    isPrerequisiteComplete(cellId: number): boolean {
        if (this.owned.has(cellId)) return true;
        const site = this.siteForCell(cellId);
        // 宝箱（固定资源据点 / 巡逻宝箱）只进入 unlockCells，不进入 passCells；后继站点仍需把它视为已完成。
        //
        // 🔴 巡逻宝箱**带战斗**（`battleId` → `monsterBox` 的巡逻关），花银币只是「能进去打」——
        //    与 `isCellAwaitingBattle` 的关卡格同一条原则（用户 12-14：「只是处于激活阶段不展示」）。
        //    这里只判 `unlockable` 会让**后继格在「买下前置那一拍」就从云里冒出来**：
        //    第 1 章买下 287（1-1 组兄弟格）而没打赢 1001 巡逻关时，346/366/368/387 与 326
        //    当场露出，玩家读成「可激活就展示了」（用户 12-14 第二次反馈）。
        //    口径：同组任一格 `owned`（这一片巡逻打赢了）才算完成；固定资源宝箱无战斗，维持原判。
        if (site && isTerritoryChestSite(site)) {
            return site.type === TERRITORY_SITE_TYPE.PatrolChest
                ? this.isPatrolChestGroupPassed(site)
                : this.unlockable.has(site.cellId);
        }
        if (site && (site.type === TERRITORY_SITE_TYPE.Stage || site.type === TERRITORY_SITE_TYPE.Boss || site.type === TERRITORY_SITE_TYPE.AsyncPvp)) {
            return this.isAreaPassed(site.cellId);
        }
        // 关卡前置遵循区域口径（同 configId 任一格 owned 即算完成），与显示侧 isAreaPassed 对齐。
        return false;
    }

    /**
     * 这一格**花了银币、可这一关还没打过**（关卡 / 首领 / 异步 PVP）。
     *
     * 唯一用途：{@link territoryRevealedCells} 的「前沿」种子 —— 银币只买到「能进这一关」，
     * 体力进去了不一定过；没过之前它后面的地块与云必须继续盖着
     * （用户 12-14：「只是处于激活阶段不展示」）。
     *
     * 固定资源宝箱 / 随机格不带战斗 ⇒ 解锁即算推进，不受这条影响（前沿照常长）。
     * **巡逻宝箱**虽然也有战斗，但这里只管「前沿种子」：它自己解锁就露出、邻格照常揭示；
     * 把「它当前置」的那些格算完成要等这一片打赢 —— 那一条在 {@link isPrerequisiteComplete}
     * 的巡逻特例里，别搬到这里（前沿变窄会让邻格多盖一层云，是另一件事）。
     */
    isCellAwaitingBattle(cellId: number): boolean {
        if (!this.unlockable.has(cellId) || this.owned.has(cellId)) return false;
        const site = this.siteForCell(cellId);
        return site !== null && isTerritoryBattleSite(site) && !this.isAreaPassed(cellId);
    }

    private isExploringCell(cellId: number): boolean {
        for (const exploration of this.explorations.values()) {
            if (exploration.cells.includes(cellId)) return true;
        }
        return false;
    }

    private isCellInMap(cellId: number): boolean {
        return Number.isInteger(cellId) && cellId >= 0 && cellId < this.map.rows * this.map.columns;
    }
}
