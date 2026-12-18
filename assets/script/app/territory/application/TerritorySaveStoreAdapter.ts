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

    markLevelsPassed(levelIds: readonly number[]): void {
        this.store.markLevelsPassed(levelIds);
    }
}

export function createTerritorySaveStore(owner: ITerritorySaveOwner | null): TerritorySaveStore {
    return new TerritorySaveStore(owner, {
        getItem: (key) => sys.localStorage.getItem(key),
        setItem: (key, value) => sys.localStorage.setItem(key, value),
    });
}

export interface ITerritoryChapterInfoStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export function createTerritoryChapterInfoStorage(): ITerritoryChapterInfoStorage {
    return {
        getItem: (key) => sys.localStorage.getItem(key),
        setItem: (key, value) => { sys.localStorage.setItem(key, value); },
    };
}

export function readTerritorySaveOwner(): ITerritorySaveOwner | null {
    const role = readRoleRow();
    return role
        ? { roleId: toIdString(role.id), serverId: toIdString(role.selectServerId) }
        : null;
}
