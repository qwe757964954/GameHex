import { sys } from 'cc';
import { readRoleRow } from '../../main/MainRoleRow';
import { toIdString } from '../../net/RequestGuard';
import type { ITerritoryChapterStore } from './TerritoryModel';
import type { TerritoryProgressData } from '../model/TerritoryProgress';
import {
    TerritorySaveStore,
    type ITerritorySaveOwner,
    type TerritoryChapterSave,
    type TerritoryWallet,
} from '../model/TerritorySaveStore';
import type { TerritoryIdleRewardSource } from '../model/TerritoryIdleReward';

/**
 * 本地存档适配器：捕获角色归属并提供引擎存储端口，Controller 不接触 Cocos。
 */
export class TerritorySaveStoreAdapter implements ITerritoryChapterStore {
    private readonly store: TerritorySaveStore;

    constructor(owner: ITerritorySaveOwner | null) {
        this.store = createTerritorySaveStore(owner);
    }

    load(chapterId: number, walletSeed: TerritoryWallet): TerritoryChapterSave {
        return this.store.load(chapterId, walletSeed);
    }

    saveProgress(
        chapterId: number,
        progress: TerritoryProgressData,
        source: TerritoryChapterSave,
    ): TerritoryChapterSave {
        return this.store.saveProgress(chapterId, progress, source);
    }

    saveWallet(chapterId: number, wallet: TerritoryWallet, source: TerritoryChapterSave): TerritoryChapterSave {
        return this.store.saveWallet(chapterId, wallet, source);
    }

    saveMonsterBoxFailCounts(
        chapterId: number,
        counts: Readonly<Record<string, number>>,
        source: TerritoryChapterSave,
    ): TerritoryChapterSave {
        return this.store.saveMonsterBoxFailCounts(chapterId, counts, source);
    }

    settleIdleRewards(
        chapterId: number,
        sources: readonly TerritoryIdleRewardSource[],
        maxHours: number,
        now: number,
        source: TerritoryChapterSave,
    ) {
        return this.store.settleIdleRewards(
            chapterId, sources, maxHours, now, source);
    }

    beginBattle(
        chapterId: number,
        request: {
            cellId: number;
            levelId: number;
            silverCost: number;
            staminaCost: number;
        },
        source: TerritoryChapterSave,
    ) {
        return this.store.beginBattle(chapterId, request, source);
    }

    clearBattle(chapterId: number, source: TerritoryChapterSave): TerritoryChapterSave {
        return this.store.clearBattle(chapterId, source);
    }

    /** 打赢就记这一关已通关（与页面按 `owned` 扫的那条路互补，见端口注释）。 */
    markLevelsPassed(levelIds: readonly number[]): void {
        this.store.markLevelsPassed(levelIds);
    }
}

/** 页面与战斗结算使用同一命名空间；引擎 I/O 只在此边界接入。 */
export function createTerritorySaveStore(owner: ITerritorySaveOwner | null): TerritorySaveStore {
    return new TerritorySaveStore(owner, {
        getItem: (key) => sys.localStorage.getItem(key),
        setItem: (key, value) => sys.localStorage.setItem(key, value),
    });
}

/**
 * 存档 owner（`server:…:role:…` 那个命名空间）。
 *
 * 放在这里而不是页面里：领地章节存档与「账号级已通关关卡」必须同一个 owner，
 * 两处各拼一份迟早会飘（切章后进度就分成两套了）。`ChapterSelectLoader` 原样转出，
 * 保持既有导入点不变。
 */
export function readTerritorySaveOwner(): ITerritorySaveOwner | null {
    const role = readRoleRow();
    return role
        ? { roleId: toIdString(role.id), serverId: toIdString(role.selectServerId) }
        : null;
}
