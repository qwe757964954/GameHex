import { EventMgr } from '../../../framework/event/EventMgr';
import {
    TerritoryChapterCellProgress,
    type ITerritoryChapterCellSnapshot,
} from '../model/TerritoryChapterCellProgress';
import { TerritoryCellEvent } from './TerritoryEvents';
import type { ITerritoryChapterCellGateway, TerritoryChapterCellUpdate } from './TerritoryChapterCellStateGateway';

let gatewayFactory: (() => ITerritoryChapterCellGateway) | null = null;

export function configureTerritoryChapterCellStateGateway(factory: () => ITerritoryChapterCellGateway): void {
    if (typeof factory !== 'function') throw new Error('[TerritoryChapterCellState] 网络适配器工厂无效');
    gatewayFactory = factory;
}

function normalizeChapterId(chapter: unknown): number {
    const n = Math.floor(Number(chapter));
    return Number.isFinite(n) && n >= 1 ? n : 0;
}

/**
 * 账号级章节格子状态仓库（登录会话内共享）。
 *
 * 数据来源（以服务端为准）：
 *  - `CmdCityChapterInfoReqMsg` → `info.chapters`，遍历章节请求 `CmdCityChapterCellInfoReqMsg`，
 *    响应里的 `unlockCells` / `passCells` 位图解码后按章节缓存；
 *  - `CmdCityChapterUnlockCellRspMsg.cellId`（一次解锁多个格子的列表）→ 并入已解锁；
 *  - `CmdCityChapterPassCellRspMsg.cellId` / `CmdCityChapterPassCellBroMsg.cellId` → 并入已通关。
 *
 * 状态变化时广播 {@link TerritoryCellEvent.StateChanged}，由功能开启锁态与入口闸门重新判定。
 */
export class TerritoryChapterCellStateRepository {
    private static _instance: TerritoryChapterCellStateRepository | null = null;

    static get instance(): TerritoryChapterCellStateRepository {
        if (!this._instance) {
            if (!gatewayFactory) throw new Error('[TerritoryChapterCellState] 尚未在组合根注入网络适配器');
            this._instance = new TerritoryChapterCellStateRepository(gatewayFactory());
        }
        return this._instance;
    }

    static create(gateway: ITerritoryChapterCellGateway): TerritoryChapterCellStateRepository {
        return new TerritoryChapterCellStateRepository(gateway);
    }

    static peek(): TerritoryChapterCellStateRepository | null {
        return this._instance;
    }

    private readonly progress = new TerritoryChapterCellProgress();
    private ownerGeneration = 0;
    private bound = false;
    private listening = false;
    private readonly inFlight = new Set<number>();

    private constructor(private readonly gateway: ITerritoryChapterCellGateway) {}

    get isBound(): boolean {
        return this.bound;
    }

    bindOwner(roleId: string, serverId: string): void {
        this.ownerGeneration += 1;
        this.progress.clear();
        this.inFlight.clear();
        if (!roleId.trim() || !serverId.trim()) {
            this.bound = false;
            return;
        }
        this.bound = true;
        this.ensureListening();
    }

    clear(): void {
        this.ownerGeneration += 1;
        this.progress.clear();
        this.inFlight.clear();
        this.bound = false;
    }

    /** 遍历玩家持有的章节拉取格子位图；已拉到的章节不重复请求。 */
    syncChapters(chapters: readonly number[]): Promise<void> {
        if (!this.bound) return Promise.resolve();
        const generation = this.ownerGeneration;
        const tasks: Promise<void>[] = [];
        for (let i = 0; i < chapters.length; i++) {
            const chapter = normalizeChapterId(chapters[i]);
            if (chapter <= 0 || this.progress.hasChapter(chapter) || this.inFlight.has(chapter)) continue;
            tasks.push(this.fetchChapter(chapter, generation));
        }
        return Promise.all(tasks).then(() => undefined);
    }

    hasChapter(chapter: number): boolean {
        return this.progress.hasChapter(chapter);
    }

    isCellUnlocked(chapter: number, cellId: number): boolean {
        return this.progress.isCellUnlocked(chapter, cellId);
    }

    isCellPassed(chapter: number, cellId: number): boolean {
        return this.progress.isCellPassed(chapter, cellId);
    }

    /** 已拉取章节的格子全量（章节列表的「通关格数」用服务端口径）；未拉取返回 `null`。 */
    readCells(chapter: number): { readonly unlocked: readonly number[]; readonly passed: readonly number[] } | null {
        return this.progress.readCells(chapter);
    }

    private async fetchChapter(chapter: number, generation: number): Promise<void> {
        this.inFlight.add(chapter);
        try {
            const snapshot = await this.gateway.fetchCells(chapter);
            if (generation !== this.ownerGeneration || !this.bound || !snapshot) return;
            if (this.progress.applySnapshot(chapter, snapshot)) this.notifyChanged();
        } catch (error) {
            console.warn(`[TerritoryChapterCellState] 拉取第 ${chapter} 章格子信息失败`, error);
        } finally {
            if (generation === this.ownerGeneration) this.inFlight.delete(chapter);
        }
    }

    private ensureListening(): void {
        if (this.listening) return;
        this.listening = true;
        this.gateway.subscribe((update) => this.handleUpdate(update));
    }

    private handleUpdate(update: TerritoryChapterCellUpdate): void {
        if (!this.bound) return;
        const chapter = normalizeChapterId(update.levelChapter);
        if (chapter <= 0) return;
        let changed = false;
        if (update.kind === 'snapshot') {
            changed = this.applySnapshot(chapter, update.snapshot);
        } else if (update.kind === 'unlock') {
            changed = this.progress.addUnlocked(chapter, update.cellIds);
        } else {
            changed = this.progress.addPassed(chapter, update.cellIds);
        }
        if (changed) this.notifyChanged();
    }

    private applySnapshot(chapter: number, snapshot: ITerritoryChapterCellSnapshot): boolean {
        return this.progress.applySnapshot(chapter, snapshot);
    }

    private notifyChanged(): void {
        EventMgr.instance.emit(TerritoryCellEvent.StateChanged);
    }
}

/** 供 `MainFeatureAccess` / 入口列表等同步读取；未登录或未注入适配器时为 `null`（按未解锁处理）。 */
export function readTerritoryChapterCellState(): TerritoryChapterCellStateRepository | null {
    return TerritoryChapterCellStateRepository.peek();
}
