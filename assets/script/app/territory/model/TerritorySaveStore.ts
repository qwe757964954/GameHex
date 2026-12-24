import {
    TERRITORY_ACTIVATED_LEVELS_KEY,
    TERRITORY_PASSED_LEVELS_KEY,
    TERRITORY_STORAGE_PREFIX,
    TERRITORY_TEXTS,
} from './TerritoryTexts';
import { TERRITORY_BATTLE_STATUS } from './TerritoryBattleStatus';
import { type TerritoryIdleRewardGain, type TerritoryIdleRewardSource, idleRewardDestinationOf, settleTerritoryIdleRewards, TERRITORY_IDLE_REWARD_DESTINATION } from './TerritoryIdleReward';
import type { TerritoryProgressData } from './TerritoryProgress';

export interface ITerritorySaveOwner {
    readonly roleId: string;
    readonly serverId: string;
}

export interface ITerritoryStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export interface TerritoryWallet {
    silver: number;
    stamina: number;
}

export interface TerritoryBattleRecord {
    chapterId: number;
    cellId: number;
    levelId: number;
    status: TERRITORY_BATTLE_STATUS;
    startedAt: number;
    resolvedAt?: number;
    goods?: { resId: number; number: number }[];
}

export interface TerritoryChapterSave {
    version: 1;
    progress: TerritoryProgressData;
    wallet: TerritoryWallet;
    inventory: Record<string, number>;
    idleRewardAtByLevel: Record<string, number>;
    randomResourceCells?: number[];
    monsterBoxFailCounts?: Record<string, number>;
    battle?: TerritoryBattleRecord;
}

export interface TerritoryIdleRewardSaveResult {
    save: TerritoryChapterSave;
    rewards: TerritoryIdleRewardGain[];
    settledHours: number;
    changed: boolean;
}

export type TerritoryBeginBattleResult =
    | { ok: true; save: TerritoryChapterSave }
    | { ok: false; reason: string; save: TerritoryChapterSave };

function amount(value: unknown): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
}

function readBattleGoods(
    raw: readonly { readonly resId?: unknown; readonly number?: unknown }[] | undefined,
): { resId: number; number: number }[] {
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const out: { resId: number; number: number }[] = [];
    const indexOf = new Map<number, number>();
    for (let i = 0; i < raw.length; i++) {
        const row = raw[i];
        const resId = Number(row?.resId);
        const count = amount(row?.number);
        if (!Number.isFinite(resId) || resId <= 0 || count <= 0) continue;
        const merged = indexOf.get(resId);
        if (merged === undefined) {
            indexOf.set(resId, out.length);
            out.push({ resId, number: count });
        } else {
            out[merged].number += count;
        }
    }
    return out;
}

function clone<T>(value: T): T {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value)) as T;
}

function filterValidNonNegativeIntegers(values: unknown[]): number[] {
    const result: number[] = [];
    for (let i = 0; i < values.length; i++) {
        const val = values[i];
        if (Number.isSafeInteger(val) && (val as number) >= 0) {
            result.push(val as number);
        }
    }
    return result;
}

function countRecord(value: unknown): Record<string, number> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const result: Record<string, number> = {};
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
        const normalized = amount(obj[key]);
        if (normalized > 0) {
            result[key] = normalized;
        }
    }
    return result;
}

function timestampRecord(value: unknown): Record<string, number> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const result: Record<string, number> = {};
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
        const parsed = Number(obj[key]);
        if (Number.isFinite(parsed) && parsed >= 0) {
            result[key] = Math.floor(parsed);
        }
    }
    return result;
}

export class TerritorySaveStore {
    private static readonly memoryFallback = new Map<string, string>();
    private readonly namespace: string;
    private readonly storage: ITerritoryStorage | null;

    constructor(owner: ITerritorySaveOwner | null, storage: ITerritoryStorage | null = null) {
        if (owner && (!owner.roleId.trim() || !owner.serverId.trim())) {
            throw new Error('领地存档缺少角色或区服身份');
        }
        this.namespace = owner
            ? `server:${encodeURIComponent(owner.serverId)}:role:${encodeURIComponent(owner.roleId)}:`
            : 'preview:';
        this.storage = owner ? storage : null;
    }

    loadPassedLevels(): number[] {
        const parsed = this.readJson(this.passedLevelsKey());
        if (!Array.isArray(parsed)) return [];
        const result: number[] = [];
        for (let i = 0; i < parsed.length; i++) {
            const levelId = parsed[i];
            if (Number.isSafeInteger(levelId) && levelId > 0) result.push(levelId);
        }
        return result;
    }

    markLevelsPassed(levelIds: readonly number[]): number[] {
        const passed = this.loadPassedLevels();
        const known = new Set(passed);
        const added: number[] = [];
        for (const levelId of levelIds) {
            if (!Number.isSafeInteger(levelId) || levelId <= 0 || known.has(levelId)) continue;
            known.add(levelId);
            added.push(levelId);
        }
        if (!added.length) return added;
        this.writeRaw(this.passedLevelsKey(), JSON.stringify([...passed, ...added]));
        return added;
    }

    loadOwnedCells(chapterId: number): readonly number[] {
        return this.loadCellList(chapterId, 'ownedCells');
    }

    /** 本地存档里的「已解锁」格（随机资源格只解锁不过关，章节列表要一并算进已开格）。 */
    loadUnlockedCells(chapterId: number): readonly number[] {
        return this.loadCellList(chapterId, 'unlockedCells');
    }

    private loadCellList(chapterId: number, field: 'ownedCells' | 'unlockedCells'): readonly number[] {
        const save = this.readJson(this.key(chapterId));
        if (!save || typeof save !== 'object' || !('progress' in save)) return [];
        const progress = save.progress;
        if (!progress || typeof progress !== 'object' || !(field in progress)) return [];
        const cells = (progress as Record<string, unknown>)[field];
        return Array.isArray(cells) ? filterValidNonNegativeIntegers(cells) : [];
    }

    load(
        chapterId: number,
        walletSeed: TerritoryWallet = { silver: 0, stamina: 0 },
    ): TerritoryChapterSave {
        const key = this.key(chapterId);
        const raw = this.readRaw(key);
        if (raw) {
            try {
                const parsed = JSON.parse(raw) as Partial<TerritoryChapterSave>;
                const failCounts = countRecord(parsed.monsterBoxFailCounts);
                return {
                    version: 1,
                    progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {},
                    wallet: {
                        silver: amount(parsed.wallet?.silver),
                        stamina: amount(parsed.wallet?.stamina),
                    },
                    inventory: countRecord(parsed.inventory),
                    idleRewardAtByLevel: timestampRecord(parsed.idleRewardAtByLevel),
                    ...(Array.isArray(parsed.randomResourceCells)
                        ? { randomResourceCells: filterValidNonNegativeIntegers(parsed.randomResourceCells) }
                        : {}),
                    ...(Object.keys(failCounts).length > 0 ? { monsterBoxFailCounts: failCounts } : {}),
                    ...(parsed.battle ? { battle: parsed.battle } : {}),
                };
            } catch (error) {
                console.warn(`[TerritorySaveStore] 章节 ${chapterId} 存档损坏，已重建`, error);
            }
        }
        const created: TerritoryChapterSave = {
            version: 1,
            progress: {},
            wallet: {
                silver: amount(walletSeed.silver),
                stamina: amount(walletSeed.stamina),
            },
            inventory: {},
            idleRewardAtByLevel: {},
        };
        this.save(chapterId, created);
        return created;
    }

    saveProgress(
        chapterId: number,
        progress: TerritoryProgressData,
        source?: TerritoryChapterSave,
    ): TerritoryChapterSave {
        const save = source ? clone(source) : this.load(chapterId);
        save.progress = clone(progress);
        this.save(chapterId, save);
        return save;
    }

    saveWallet(
        chapterId: number,
        wallet: TerritoryWallet,
        source: TerritoryChapterSave,
    ): TerritoryChapterSave {
        const save = clone(source);
        save.wallet = { silver: amount(wallet.silver), stamina: amount(wallet.stamina) };
        this.save(chapterId, save);
        return save;
    }

    saveMonsterBoxFailCounts(
        chapterId: number,
        counts: Readonly<Record<string, number>>,
        source?: TerritoryChapterSave,
    ): TerritoryChapterSave {
        const save = source ? clone(source) : this.load(chapterId);
        const normalized = countRecord(counts);
        if (Object.keys(normalized).length > 0) save.monsterBoxFailCounts = normalized;
        else delete save.monsterBoxFailCounts;
        this.save(chapterId, save);
        return save;
    }

    settleIdleRewards(
        chapterId: number,
        sources: readonly TerritoryIdleRewardSource[],
        maxHours: number,
        now = Date.now(),
        source?: TerritoryChapterSave,
        random: () => number = Math.random,
    ): TerritoryIdleRewardSaveResult {
        const save = source ? clone(source) : this.load(chapterId);
        const settlement = settleTerritoryIdleRewards(
            save.idleRewardAtByLevel,
            sources,
            now,
            maxHours,
            random,
        );
        save.idleRewardAtByLevel = settlement.claimedAtByLevel;
        for (const reward of settlement.rewards) {
            switch (idleRewardDestinationOf(reward.resId)) {
                case TERRITORY_IDLE_REWARD_DESTINATION.WalletSilver:
                    save.wallet.silver += reward.amount;
                    break;
                case TERRITORY_IDLE_REWARD_DESTINATION.WalletStamina:
                    save.wallet.stamina += reward.amount;
                    break;
                default: {
                    const key = String(reward.resId);
                    save.inventory[key] = amount(save.inventory[key]) + reward.amount;
                    break;
                }
            }
        }
        if (settlement.changed) this.save(chapterId, save);
        return { save, ...settlement };
    }

    beginBattle(
        chapterId: number,
        request: { cellId: number; levelId: number; silverCost: number; staminaCost: number },
        source?: TerritoryChapterSave,
    ): TerritoryBeginBattleResult {
        const save = source ? clone(source) : this.load(chapterId);
        const silverCost = amount(request.silverCost);
        const staminaCost = amount(request.staminaCost);
        if (save.wallet.silver < silverCost) {
            return { ok: false, reason: TERRITORY_TEXTS.silverNotEnough, save };
        }
        if (save.wallet.stamina < staminaCost) {
            return { ok: false, reason: TERRITORY_TEXTS.staminaNotEnough, save };
        }
        save.wallet.silver -= silverCost;
        save.wallet.stamina -= staminaCost;
        save.battle = {
            chapterId,
            cellId: request.cellId,
            levelId: request.levelId,
            status: TERRITORY_BATTLE_STATUS.Pending,
            startedAt: Date.now(),
        };
        this.save(chapterId, save);
        return { ok: true, save };
    }

    resolveBattle(
        chapterId: number,
        cellId: number,
        levelId: number,
        victory: boolean,
        goods?: readonly { readonly resId?: unknown; readonly number?: unknown }[],
    ): TerritoryChapterSave {
        const save = this.load(chapterId);
        const current = save.battle;
        const drops = victory ? readBattleGoods(goods) : [];
        save.battle = {
            chapterId,
            cellId,
            levelId,
            status: victory ? TERRITORY_BATTLE_STATUS.Victory : TERRITORY_BATTLE_STATUS.Defeat,
            startedAt: current?.startedAt ?? Date.now(),
            resolvedAt: Date.now(),
            ...(drops.length > 0 ? { goods: drops } : {}),
        };
        this.save(chapterId, save);
        return save;
    }

    clearBattle(
        chapterId: number,
        source?: TerritoryChapterSave,
    ): TerritoryChapterSave {
        const save = source ? clone(source) : this.load(chapterId);
        delete save.battle;
        this.save(chapterId, save);
        return save;
    }

    save(chapterId: number, state: TerritoryChapterSave): void {
        this.writeRaw(this.key(chapterId), JSON.stringify(state));
    }

    private passedLevelsKey(): string {
        return `${TERRITORY_PASSED_LEVELS_KEY}.${this.namespace}`;
    }

    loadActivatedLevels(): number[] {
        const parsed = this.readJson(this.activatedLevelsKey());
        if (!Array.isArray(parsed)) return [];
        const result: number[] = [];
        for (let i = 0; i < parsed.length; i++) {
            const levelId = parsed[i];
            if (Number.isSafeInteger(levelId) && levelId > 0) result.push(levelId);
        }
        return result;
    }

    markLevelsActivated(levelIds: readonly number[]): number[] {
        const activated = this.loadActivatedLevels();
        const known = new Set(activated);
        const added: number[] = [];
        for (const levelId of levelIds) {
            if (!Number.isSafeInteger(levelId) || levelId <= 0 || known.has(levelId)) continue;
            known.add(levelId);
            added.push(levelId);
        }
        if (!added.length) return added;
        this.writeRaw(this.activatedLevelsKey(), JSON.stringify([...activated, ...added]));
        return added;
    }

    private activatedLevelsKey(): string {
        return `${TERRITORY_ACTIVATED_LEVELS_KEY}.${this.namespace}`;
    }

    private readRaw(key: string): string | null {
        if (this.storage) {
            try {
                return this.storage.getItem(key);
            } catch {
                return TerritorySaveStore.memoryFallback.get(key) ?? null;
            }
        }
        return TerritorySaveStore.memoryFallback.get(key) ?? null;
    }

    private readJson(key: string): unknown {
        const raw = this.readRaw(key);
        if (!raw) return null;
        try {
            return JSON.parse(raw) as unknown;
        } catch {
            return null;
        }
    }

    private writeRaw(key: string, raw: string): void {
        if (this.storage) {
            try {
                this.storage.setItem(key, raw);
                TerritorySaveStore.memoryFallback.delete(key);
                return;
            } catch (error) {
                console.warn('[TerritorySaveStore] localStorage 不可用，本次会话改用内存存档', error);
            }
        }
        TerritorySaveStore.memoryFallback.set(key, raw);
    }

    private key(chapterId: number): string {
        return `${TERRITORY_STORAGE_PREFIX}${this.namespace}${Math.max(1, Math.floor(chapterId))}`;
    }
}
