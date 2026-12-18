import { GameNet } from '../../net/GameNet';
import { RequestCityChapterInfo } from './RequestTerritoryChapterInfoMsg';
import {
    createTerritoryChapterInfoStorage,
    type ITerritoryChapterInfoStorage,
} from './TerritorySaveStoreAdapter';
import {
    normalizeChapterInfo,
    resolveSelectedChapter,
    type ITerritoryChapterInfo,
} from '../model/TerritoryChapterInfo';

import { READ_TIMEOUT_MS_LONG as READ_TIMEOUT_MS } from '../../net/Timeouts';
import { NetRequestStatus } from '../../net/RequestGuard';


const STORAGE_KEY = 'territory.chapterInfo.v1';

const FALLBACK_CHAPTERS: readonly number[] = [1];

export class TerritoryChapterInfoRepository {
    private static _instance: TerritoryChapterInfoRepository | null = null;
    static get instance(): TerritoryChapterInfoRepository {
        if (!this._instance) {
            this._instance = new TerritoryChapterInfoRepository(createTerritoryChapterInfoStorage());
        }
        return this._instance;
    }

    static create(storage: ITerritoryChapterInfoStorage): TerritoryChapterInfoRepository {
        return new TerritoryChapterInfoRepository(storage);
    }

    private namespace = 'preview:';
    private snapshot: ITerritoryChapterInfo | null = null;
    private broListening = false;
    private refreshing: Promise<void> | null = null;
    private ownerGeneration = 0;

    private constructor(private readonly storage: ITerritoryChapterInfoStorage) {}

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
        let resolved: ITerritoryChapterInfo | null = null;
        const status = await GameNet.sendRequest(() =>
                new RequestCityChapterInfo({}, this, (rsp) => {
                    const info = readInfoField(rsp);
                    resolved = normalizeChapterInfo(info);
                }),
            { timeoutMs: READ_TIMEOUT_MS, tag: 'TerritoryChapterInfo' },
        );
        if (status !== NetRequestStatus.Ok || !resolved) return;
        if (generation !== this.ownerGeneration) return;
        this.applySnapshot(resolved,  true);
    }

    private ensureBroListener(): void {
        if (this.broListening) return;
        this.broListening = true;
        GameNet.instance.addEvent('CmdCityChapterInfoBroMsg', this, this.handleChapterInfoBro);
    }

    private readonly handleChapterInfoBro = (msg: unknown): void => {
        if (this.namespace === 'preview:') return;
        const info = readInfoField(msg);
        const normalized = normalizeChapterInfo(info);
        if (!normalized) return;
        this.applySnapshot(normalized, true);
    };

    private applySnapshot(info: ITerritoryChapterInfo, persist: boolean): void {
        this.snapshot = info;
        if (persist) this.writePersisted(info);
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


function readInfoField(msg: unknown): unknown {
    if (!msg || typeof msg !== 'object') return null;
    return (msg as { info?: unknown }).info ?? null;
}
