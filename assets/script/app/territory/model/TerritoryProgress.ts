import { TerritoryMapConfig, TerritorySite, isTerritoryBattleSite, isTerritoryChestSite, TERRITORY_SITE_TYPE } from './TerritoryMapConfig';
import { TERRITORY_TEXTS } from './TerritoryTexts';

export function normalizeTerritoryChapter(levelChapter: number): number {
    const parsed = Math.floor(Number(levelChapter));
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

function patrolChestGroupKey(site: TerritorySite): string {
    return site.battleId === undefined ? `id:${site.id}` : `battle:${site.battleId}`;
}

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

export interface TerritoryProgressData {
    ownedCells?: number[];
    unlockedCells?: number[];
    disabledCells?: number[];
    explorations?: TerritoryExploration[];
    pendingPassCells?: number[];
}

export type TerritoryExploreCheck =
    | { ok: true; quote: TerritoryExploreQuote }
    | { ok: false; reason: string };

export class TerritoryProgress {
    private readonly owned = new Set<number>();
    private readonly confirmedOpened = new Set<number>();
    private readonly serverOwned = new Set<number>();
    private readonly disabled = new Set<number>();
    private readonly explorations = new Map<number, TerritoryExploration>();
    private readonly pendingPasses = new Set<number>();
    private readonly unlockable = new Set<number>();
    private serverStateKnownFlag = false;

    constructor(readonly map: TerritoryMapConfig, saved?: TerritoryProgressData) {
        const total = map.rows * map.columns;
        const validCell = (cell: unknown): cell is number =>
            typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < total;
        for (const cell of saved?.ownedCells ?? []) if (validCell(cell)) this.owned.add(cell);
        for (const cell of saved?.unlockedCells ?? []) if (validCell(cell)) this.unlockable.add(cell);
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
            this.serverOwned.add(cell);
            this.confirmOpenedCell(cell);
            if (this.owned.has(cell)) continue;
            this.explorations.delete(cell);
            this.disabled.delete(cell);
            this.owned.add(cell);
            added.push(cell);
        }
        if (options?.replaceUnlocks && state.unlockCells.length > 0) this.unlockable.clear();
        for (const cell of state.unlockCells) {
            if (!validCell(cell)) continue;
            this.confirmOpenedCell(cell);
            this.unlockable.add(cell);
        }
        for (const cell of options?.preserveUnlocks ?? []) this.unlockable.add(cell);
        return added.sort((a, b) => a - b);
    }

    isUnlockable(cellId: number): boolean {
        return this.serverStateKnown ? this.unlockable.has(cellId) : true;
    }

    isCellUnlocked(cellId: number): boolean {
        return this.unlockable.has(cellId);
    }

    get serverPassedCellCount(): number {
        return this.serverOwned.size;
    }

    /** 同步后只认服务端通关记录。加载快照前沿用本地已占领格，排除默认起始格。 */
    get passedCellCount(): number {
        if (this.serverStateKnown) return this.serverPassedCellCount;
        let localOnly = 0;
        for (const cell of this.owned) {
            if (cell === this.map.startCellId || this.serverOwned.has(cell)) continue;
            localOnly += 1;
        }
        return this.serverOwned.size + localOnly;
    }

    get confirmedOpenedCellCount(): number {
        return this.confirmedOpened.size;
    }

    private confirmOpenedCell(cellId: number): void {
        if (cellId !== this.map.startCellId) this.confirmedOpened.add(cellId);
    }

    collectOpenedCells(target: Set<number>): void {
        for (const cell of this.owned) target.add(cell);
        for (const cell of this.unlockable) target.add(cell);
    }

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

    get serverStateKnown(): boolean {
        return this.serverStateKnownFlag;
    }

    markServerStateKnown(known = true): void {
        this.serverStateKnownFlag = known;
        if (!known) {
            this.unlockable.clear();
            this.confirmedOpened.clear();
        }
    }

    markCellUnlocked(cellId: number): void {
        this.markCellsUnlocked([cellId]);
    }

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

    markCellPassed(cellId: number): void {
        if (!Number.isInteger(cellId) || cellId < 0 || cellId >= this.map.rows * this.map.columns) return;
        this.confirmOpenedCell(cellId);
        this.explorations.delete(cellId);
        this.disabled.delete(cellId);
        this.owned.add(cellId);
    }

    markServerCellPassed(cellId: number): boolean {
        if (!Number.isInteger(cellId) || cellId < 0 || cellId >= this.map.rows * this.map.columns) return false;
        const isFresh = !this.serverOwned.has(cellId);
        this.serverOwned.add(cellId);
        this.pendingPasses.delete(cellId);
        this.markCellPassed(cellId);
        return isFresh;
    }

    markCellsPassed(cellIds: readonly number[]): number[] {
        const total = this.map.rows * this.map.columns;
        const candidates = this.randomCandidateCells();
        const added: number[] = [];
        for (const cell of cellIds) {
            if (!Number.isInteger(cell) || cell < 0 || cell >= total) continue;
            if (candidates && !candidates.has(cell)) continue;
            this.explorations.delete(cell);
            this.disabled.delete(cell);
            if (this.owned.has(cell)) continue;
            this.owned.add(cell);
            added.push(cell);
        }
        return added.sort((a, b) => a - b);
    }

    private randomCandidatesCache: Set<number> | null | undefined;
    private randomCandidateCells(): Set<number> | null {
        if (this.randomCandidatesCache !== undefined) return this.randomCandidatesCache;
        const cells = this.map.randomSites?.candidateCells;
        this.randomCandidatesCache = cells?.length ? new Set(cells) : null;
        return this.randomCandidatesCache;
    }

    isAreaPassed(cellId: number): boolean {
        if (this.owned.has(cellId)) return true;
        const area = this.areaPeers(cellId);
        return area.some((peer) => this.owned.has(peer));
    }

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

    checkExplore(cellId: number, combatPower: number): TerritoryExploreCheck {
        const result = this.checkUnlock(cellId, combatPower);
        if (!result.ok) return result;
        if (this.serverStateKnownFlag && !this.unlockable.has(cellId)) {
            return { ok: false, reason: TERRITORY_TEXTS.cellNotUnlocked };
        }
        return result;
    }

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
        for (const cell of this.serverOwned) snapshot.serverOwned.add(cell);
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

    private siteByCellCache: Map<number, TerritorySite> | null = null;
    private siteForCell(cellId: number): TerritorySite | null {
        if (!this.siteByCellCache) {
            const index = new Map<number, TerritorySite>();
            for (const site of this.map.sites) {
                for (const cell of site.footprint) {
                    if (!index.has(cell)) index.set(cell, site);
                }
            }
            this.siteByCellCache = index;
        }
        return this.siteByCellCache.get(cellId) ?? null;
    }

    private patrolGroupCache: Map<string, readonly number[]> | null = null;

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

    isPrerequisiteComplete(cellId: number): boolean {
        if (this.owned.has(cellId)) return true;
        const site = this.siteForCell(cellId);
        if (site && isTerritoryChestSite(site)) {
            return site.type === TERRITORY_SITE_TYPE.PatrolChest
                ? this.isPatrolChestGroupPassed(site)
                : this.unlockable.has(site.cellId);
        }
        if (site && (site.type === TERRITORY_SITE_TYPE.Stage || site.type === TERRITORY_SITE_TYPE.Boss || site.type === TERRITORY_SITE_TYPE.AsyncPvp)) {
            return this.isAreaPassed(site.cellId);
        }
        return false;
    }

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
