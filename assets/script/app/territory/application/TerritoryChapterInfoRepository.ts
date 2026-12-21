import {
    normalizeChapterInfo,
    resolveSelectedChapter,
    type ITerritoryChapterInfo,
    type ITerritoryChapterInfoGateway,
    type ITerritoryChapterInfoStorage,
} from '../model/TerritoryChapterInfo';

const STORAGE_KEY = 'territory.chapterInfo.v1';

const FALLBACK_CHAPTERS: readonly number[] = [1];

function sameChapterSelection(a: ITerritoryChapterInfo, b: ITerritoryChapterInfo): boolean {
    if (a.selectChapter !== b.selectChapter || a.chapters.length !== b.chapters.length) return false;
    for (let i = 0; i < a.chapters.length; i++) if (a.chapters[i] !== b.chapters[i]) return false;
    return true;
}

let chapterInfoStorageFactory: (() => ITerritoryChapterInfoStorage) | null = null;
let chapterInfoGatewayFactory: (() => ITerritoryChapterInfoGateway) | null = null;

export function configureTerritoryChapterInfoStorage(factory: () => ITerritoryChapterInfoStorage): void {
    if (typeof factory !== 'function') throw new Error('[TerritoryChapterInfo] 存储适配器工厂无效');
    chapterInfoStorageFactory = factory;
}

export function configureTerritoryChapterInfoGateway(factory: () => ITerritoryChapterInfoGateway): void {
    if (typeof factory !== 'function') throw new Error('[TerritoryChapterInfo] 网络适配器工厂无效');
    chapterInfoGatewayFactory = factory;
}

export class TerritoryChapterInfoRepository {
    private static _instance: TerritoryChapterInfoRepository | null = null;
    static get instance(): TerritoryChapterInfoRepository {
        if (!this._instance) {
            if (!chapterInfoStorageFactory) {
                throw new Error('[TerritoryChapterInfo] 尚未在组合根注入存储适配器');
            }
            if (!chapterInfoGatewayFactory) {
                throw new Error('[TerritoryChapterInfo] 尚未在组合根注入网络适配器');
            }
            this._instance = new TerritoryChapterInfoRepository(
                chapterInfoStorageFactory(), chapterInfoGatewayFactory());
        }
        return this._instance;
    }

    static create(
        storage: ITerritoryChapterInfoStorage,
        gateway: ITerritoryChapterInfoGateway,
    ): TerritoryChapterInfoRepository {
        return new TerritoryChapterInfoRepository(storage, gateway);
    }

    private namespace = 'preview:';
    private snapshot: ITerritoryChapterInfo | null = null;
    private broListening = false;
    private refreshing: Promise<void> | null = null;
    private ownerGeneration = 0;
    private readonly changeListeners = new Set<() => void>();

    private constructor(
        private readonly storage: ITerritoryChapterInfoStorage,
        private readonly gateway: ITerritoryChapterInfoGateway,
    ) {}

    get current(): ITerritoryChapterInfo | null {
        return this.snapshot;
    }

    get selectedChapter(): number {
        return resolveSelectedChapter(this.snapshot?.selectChapter ?? 0, this.availableChapters);
    }

    get availableChapters(): readonly number[] {
        const chapters = this.snapshot?.chapters;
        if (!chapters || chapters.length === 0) return FALLBACK_CHAPTERS;
        return chapters.includes(1) ? chapters : [1].concat(chapters);
    }

    subscribe(listener: () => void): () => void {
        this.changeListeners.add(listener);
        return () => { this.changeListeners.delete(listener); };
    }

    bindOwner(roleId: string, serverId: string): void {
        this.ownerGeneration += 1;
        this.refreshing = null;
        if (!roleId.trim() || !serverId.trim()) {
            this.namespace = 'preview:';
            this.snapshot = null;
            return;
        }
        this.namespace = `server:${encodeURIComponent(serverId)}:role:${encodeURIComponent(roleId)}:`;
        this.snapshot = this.readPersisted();
        this.ensureBroListener();
    }

    refresh(): Promise<void> {
        if (this.refreshing) return this.refreshing;
        const generation = this.ownerGeneration;
        const task = this.doRefresh(generation);
        this.refreshing = task;
        task.then(() => this.clearRefreshing(task), () => this.clearRefreshing(task));
        return task;
    }

    private clearRefreshing(task: Promise<void>): void {
        if (this.refreshing === task) this.refreshing = null;
    }

    clear(): void {
        this.ownerGeneration += 1;
        this.refreshing = null;
        this.namespace = 'preview:';
        this.snapshot = null;
    }

    applyIdleTime(seconds: number): void {
        const raw = Number(seconds);
        if (!Number.isFinite(raw) || raw <= 0) return;
        const current = this.snapshot;
        if (!current) return;
        const idleTime = Math.floor(raw);
        this.applySnapshot({
            idleTime,
            chapters: current.chapters,
            selectChapter: current.selectChapter,
        }, true);
    }

    private async doRefresh(generation: number): Promise<void> {
        const resolved = await this.gateway.request();
        if (!resolved || generation !== this.ownerGeneration) return;
        this.applySnapshot(resolved, true);
    }

    private ensureBroListener(): void {
        if (this.broListening) return;
        this.broListening = true;
        this.gateway.subscribe((info) => this.handleChapterInfoBro(info));
    }

    private handleChapterInfoBro(info: ITerritoryChapterInfo): void {
        if (this.namespace === 'preview:') return;
        const normalized = normalizeChapterInfo(info);
        if (!normalized) return;
        this.applySnapshot(normalized, true);
    }

    private applySnapshot(info: ITerritoryChapterInfo, persist: boolean): void {
        const previous = this.snapshot;
        this.snapshot = info;
        if (persist) this.writePersisted(info);
        if (previous && sameChapterSelection(previous, info)) return;
        for (const listener of Array.from(this.changeListeners)) {
            try { listener(); }
            catch (error) { console.warn('[TerritoryChapterInfo] 章节变更通知失败', error); }
        }
    }

    private storageKey(): string {
        return `${STORAGE_KEY}.${this.namespace}`;
    }

    private readPersisted(): ITerritoryChapterInfo | null {
        if (this.namespace === 'preview:') return null;
        let raw: string | null = null;
        try {
            raw = this.storage.getItem(this.storageKey());
        } catch (error) {
            console.warn('[TerritoryChapterInfo] 读本地快照失败', error);
            return null;
        }
        if (!raw) return null;
        try {
            return normalizeChapterInfo(JSON.parse(raw));
        } catch {
            return null;
        }
    }

    private writePersisted(info: ITerritoryChapterInfo): void {
        if (this.namespace === 'preview:') return;
        try {
            this.storage.setItem(this.storageKey(), JSON.stringify(info));
        } catch (error) {
            console.warn('[TerritoryChapterInfo] 写本地快照失败', error);
        }
    }
}