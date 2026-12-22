import { findCatalogCard, type ZCDeckBonuses, type ZCDeckCard, type ZCUnitDefinition } from '../ZCCombatCatalog';
import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import { type ZCBuildingCooldownState, type ZCHexState, type IZCPendingBarracksSpawn, type ZCSnapshot, type ZCUnitState, ZCBuildingPhase, ZCBuildingType, ZCTileState, ZCUnitBattleState } from '../ZCGameTypes';
import { ZCOwner } from '../ZCMapConfig';
import type { ZCPveDefenceConfig, ZCPveDefenceWave } from '../ZCMatchConfig';
import type { ZCUnitStatPatch } from '../ZCModifierRuntime';
import type { IZCModelServices } from './ZCModelServices';

export type ZCUnitDefinitionResolver = (unitId: string) => ZCUnitDefinition;
export type ZCCardResolver = (owner: ZCOwner, cardId: string) => ZCDeckCard | undefined;

export interface IZCBarracksSpawn {
    readonly hexId: number;
    readonly portalHexId?: number;
}

export const ZC_BARRACKS_SPAWN_RADIUS = 30;

export const ZC_BARRACKS_SPAWN_INTERVAL_SECONDS = 0.25;

export const ZC_BARRACKS_SPAWN_MIN_DISTANCE = 16;

export interface ZCBarracksSpawnPoint {
    x: number;
    y: number;
}

export function zcBarracksSpawnPoints(
    center: ZCBarracksSpawnPoint,
    count: number,
    random: () => number,
    radius = ZC_BARRACKS_SPAWN_RADIUS,
    minDistance = ZC_BARRACKS_SPAWN_MIN_DISTANCE,
): ZCBarracksSpawnPoint[] {
    const points: ZCBarracksSpawnPoint[] = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const minDistanceSquared = minDistance * minDistance;
    const scoreOf = (candidate: ZCBarracksSpawnPoint): number => {
        let nearest = Number.POSITIVE_INFINITY;
        for (const point of points) {
            const dx = candidate.x - point.x;
            const dy = candidate.y - point.y;
            nearest = Math.min(nearest, dx * dx + dy * dy);
        }
        return nearest;
    };
    for (let index = 0; index < Math.max(0, Math.floor(count)); index += 1) {
        let chosen: ZCBarracksSpawnPoint | null = null;
        let best: ZCBarracksSpawnPoint | null = null;
        let bestScore = -1;
        for (let attempt = 0; attempt < 24; attempt += 1) {
            const angle = random() * Math.PI * 2;
            const distance = Math.sqrt(random()) * radius;
            const candidate = {
                x: center.x + Math.cos(angle) * distance,
                y: center.y + Math.sin(angle) * distance,
            };
            const score = scoreOf(candidate);
            if (score >= minDistanceSquared) { chosen = candidate; break; }
            if (score > bestScore) { best = candidate; bestScore = score; }
        }
        if (!chosen) {

            const samples = 72;
            for (let sample = 0; sample < samples; sample += 1) {
                const angle = goldenAngle * (sample + index * 3.7);
                const distance = radius * Math.sqrt((sample + 0.5) / samples);
                const candidate = {
                    x: center.x + Math.cos(angle) * distance,
                    y: center.y + Math.sin(angle) * distance,
                };
                const score = scoreOf(candidate);
                if (score >= minDistanceSquared) { chosen = candidate; break; }
                if (score > bestScore) { best = candidate; bestScore = score; }
            }
        }

        const point = chosen ?? best;
        if (point) points.push(point);
    }
    return points;
}

export interface ZCEconomyContext extends Pick<IZCModelServices, 'rules' | 'bonuses' | 'unitCount' | 'spawnUnit'> {
    owners: readonly ZCOwner[];
    homeId(owner: ZCOwner): number;
    cardById: ZCCardResolver;
    cycleSeconds(hex: ZCHexState, card: ZCDeckCard): number;

    mineIncomeAmount(owner: ZCOwner, card: ZCDeckCard): number;
    grantGold(owner: ZCOwner, amount: number, hexId: number): void;
    constructionComplete(hex: ZCHexState): void;
    recruitPatch?(owner: ZCOwner, card: ZCDeckCard): Readonly<ZCUnitStatPatch>;
    spawnHex?(hex: ZCHexState): IZCBarracksSpawn;
    random?: () => number;
    hexCenter?(hexId: number): { x: number; y: number };
    spawnUnit(owner: ZCOwner, card: ZCDeckCard, tier: number, hexId: number,
        portalHexId?: number, barracksHexId?: number, spawnPoint?: { x: number; y: number }): void;
}

export class ZCEconomySystem {
    static tickConstruction(state: ZCSnapshot, dt: number, context: ZCEconomyContext): void {
        for (const hex of state.hexes) {
            if (hex.building === ZCBuildingType.None || hex.constructionRemainingSeconds <= 0) continue;
            hex.constructionRemainingSeconds = Math.max(0, Math.round((hex.constructionRemainingSeconds - dt) * 1e9) / 1e9);
            if (hex.constructionRemainingSeconds === 0) context.constructionComplete(hex);
        }
    }

    static tickIncome(state: ZCSnapshot, dt: number, context: ZCEconomyContext): void {
        const rules = context.rules;
        state.incomeClock = Math.round((state.incomeClock + dt) * 1e9) / 1e9;
        while (state.incomeClock >= rules.hqIncomeIntervalSeconds) {
            state.incomeClock -= rules.hqIncomeIntervalSeconds;
            for (const owner of context.owners) {

                const homeId = context.homeId(owner);
                if (!this.isIncomeSource(this.hexById(state, homeId), ZCBuildingType.Hq)) continue;
                context.grantGold(owner, rules.hqIncomeAmount + context.bonuses(owner).incomeBonus * rules.hqIncomeIntervalSeconds,
                    homeId);
            }
        }
        for (const mine of state.hexes) {

            if (mine.owner === 'neutral' || !this.isIncomeSource(mine, ZCBuildingType.Mine)) continue;
            const card = mine.cardId ? context.cardById(mine.owner, mine.cardId) : undefined;
            if (!card) continue;
            const interval = context.cycleSeconds(mine, card);
            const key = this.cycleKey(mine);
            this.advanceCycle(state, key, dt);
            while (state.spawnClocks[key] >= interval) {
                state.spawnClocks[key] -= interval;

                context.grantGold(mine.owner, context.mineIncomeAmount(mine.owner, card), mine.id);
            }
        }
    }

    static tickBarracks(state: ZCSnapshot, dt: number, context: ZCEconomyContext): void {
        const rules = context.rules;
        for (const hex of state.hexes) {
            if (hex.building !== ZCBuildingType.Barracks || hex.owner === 'neutral' || !hex.cardId || !this.isBuildingOperational(hex)) continue;
            if (context.unitCount(hex.owner) >= rules.unitCapPerSide) continue;
            const card = context.cardById(hex.owner, hex.cardId) ?? findCatalogCard(hex.cardId);
            if (!card?.unitId) continue;
            const key = this.cycleKey(hex);
            const interval = this.recruitIntervalSeconds(hex, card, context);
            this.advanceCycle(state, key, dt);
            if (state.spawnClocks[key] < interval) continue;
            state.spawnClocks[key] -= interval;
            this.spawnBarracksBatch(state, hex, card, context);
        }
        this.flushBarracksSpawns(state, context);
    }

    static recruitIntervalSeconds(hex: ZCHexState, card: ZCDeckCard, context: ZCEconomyContext): number {
        const patch = hex.owner === 'neutral' ? undefined : context.recruitPatch?.(hex.owner, card);
        const cycle = context.cycleSeconds(hex, card);
        return Math.max(
            context.rules.spawnMinimumSeconds,
            (cycle + (patch?.recruitCdFlat ?? 0)) * Math.max(0.1, 1 + (patch?.recruitCdPct ?? 0) / 100),
        );
    }

    static spawnFirstBarracksUnit(state: ZCSnapshot, hex: ZCHexState, context: ZCEconomyContext): void {
        if (hex.building !== ZCBuildingType.Barracks || hex.owner === 'neutral' || !hex.cardId || !this.isBuildingOperational(hex)) return;
        const card = context.cardById(hex.owner, hex.cardId) ?? findCatalogCard(hex.cardId);
        if (!card?.unitId) return;
        this.spawnBarracksBatch(state, hex, card, context);
        this.flushBarracksSpawns(state, context);
    }

    static flushBarracksSpawns(state: ZCSnapshot, context: ZCEconomyContext): void {
        const pending = state.pendingBarracksSpawns;
        if (!pending || !pending.length) return;
        const now = state.elapsedSeconds;
        let write = 0;
        for (let read = 0; read < pending.length; read += 1) {
            const entry = pending[read];
            if (entry.spawnAtSeconds > now + 1e-9) {
                if (write !== read) pending[write] = entry;
                write += 1;
                continue;
            }
            const hex = state.hexes[entry.barracksHexId];
            if (!hex || hex.building !== ZCBuildingType.Barracks || hex.owner !== entry.owner
                || hex.cardId !== entry.cardId || !this.isBuildingOperational(hex)) continue;
            const card = context.cardById(entry.owner, entry.cardId) ?? findCatalogCard(entry.cardId);
            if (!card?.unitId) continue;
            if (context.unitCount(entry.owner) >= entry.maxCount) continue;
            context.spawnUnit(entry.owner, card, entry.tier, entry.spawnHexId,
                entry.portalHexId, entry.barracksHexId, { x: entry.x, y: entry.y });
        }
        pending.length = write;

        if (write === 0) delete state.pendingBarracksSpawns;
    }

    private static spawnBarracksBatch(
        state: ZCSnapshot,
        hex: ZCHexState,
        card: ZCDeckCard,
        context: ZCEconomyContext,
    ): void {
        if (hex.owner === 'neutral') return;
        const patch = context.recruitPatch?.(hex.owner, card);

        const cap = patch?.recruitMaxNumFlat && patch.recruitMaxNumFlat > 0
            ? Math.min(context.rules.unitCapPerSide, Math.round(patch.recruitMaxNumFlat))
            : context.rules.unitCapPerSide;
        const amount = Math.max(1, Math.floor(card.cycleBaseValue ?? 1)
            + Math.round(patch?.singleRecruitNumFlat ?? 0)
            + Math.round(patch?.singleRecruitLegionCountFlat ?? 0));

        let queued = 0;
        for (const entry of state.pendingBarracksSpawns ?? []) {
            if (entry.owner === hex.owner) queued += 1;
        }
        const total = Math.min(amount, cap - context.unitCount(hex.owner) - queued);
        if (total <= 0) return;
        const spawn = context.spawnHex ? context.spawnHex(hex) : { hexId: hex.id };
        const center = context.hexCenter?.(spawn.hexId) ?? { x: 0, y: 0 };
        const points = zcBarracksSpawnPoints(center, total, context.random ?? Math.random);
        const queue = (state.pendingBarracksSpawns ??= []);
        for (let index = 0; index < total; index += 1) {
            const point = points[index];
            const spawnAtSeconds = Math.round(
                (state.elapsedSeconds + index * ZC_BARRACKS_SPAWN_INTERVAL_SECONDS) * 1e9) / 1e9;
            queue.push({
                spawnAtSeconds,
                owner: hex.owner,
                cardId: card.id,
                tier: hex.tier,
                spawnHexId: spawn.hexId,
                ...(spawn.portalHexId === undefined ? {} : { portalHexId: spawn.portalHexId }),
                barracksHexId: hex.id,
                x: point.x,
                y: point.y,
                maxCount: cap,
            });
        }
    }

    private static advanceCycle(state: ZCSnapshot, key: string, dt: number): void {
        state.spawnClocks[key] = Math.round(((state.spawnClocks[key] || 0) + dt) * 1e9) / 1e9;
    }

    static isBuildingOperational(hex: ZCHexState): boolean {

        return hex.building !== ZCBuildingType.None && hex.state !== ZCTileState.Ruins
            && hex.hp > 0 && hex.constructionRemainingSeconds <= 0;
    }

    private static isIncomeSource(hex: ZCHexState | undefined, kind: ZCBuildingType): hex is ZCHexState {
        return !!hex && hex.building === kind && this.isBuildingOperational(hex);
    }

    private static hexById(state: ZCSnapshot, hexId: number): ZCHexState | undefined {
        const direct = state.hexes[hexId];
        if (direct && direct.id === hexId) return direct;
        return state.hexes.find((hex) => hex.id === hexId);
    }

    static cycleKey(hex: Pick<ZCHexState, 'id' | 'building'>): string {
        return `${hex.building}:${hex.id}`;
    }

    static buildingCycleSeconds(
        hex: ZCHexState,
        card: ZCDeckCard,
        bonuses: ZCDeckBonuses,
        rules: Readonly<ZCRuntimeRules>,
        resolveUnit: ZCUnitDefinitionResolver,
    ): number {
        if (hex.building === ZCBuildingType.Barracks) {

            const cycle = card.cycleSeconds || (card.unitId ? resolveUnit(card.unitId).spawnSeconds : 8);
            return Math.max(
                rules.spawnMinimumSeconds,
                cycle * bonuses.spawnIntervalMultiplier - hex.tier * rules.spawnTierReduction,
            );
        }
        return Math.max(0.05, card.cycleSeconds || (hex.building === ZCBuildingType.Tower ? rules.towerAttackInterval : 1));
    }

    static buildingCooldown(
        state: ZCSnapshot,
        hex: ZCHexState,
        card: ZCDeckCard | undefined,
        cycleSeconds: number,
    ): ZCBuildingCooldownState | null {
        if (hex.building === ZCBuildingType.None) return null;
        if (hex.constructionRemainingSeconds > 0) {
            const total = Math.max(0.001, hex.constructionTotalSeconds);
            const remaining = Math.min(total, hex.constructionRemainingSeconds);
            return {
                phase: ZCBuildingPhase.Construction,
                progress: Math.max(0, Math.min(1, 1 - remaining / total)),
                remainingSeconds: remaining,
                totalSeconds: total,
                ready: false,
            };
        }
        if (hex.building !== ZCBuildingType.Hq && !card && !(hex.building === ZCBuildingType.Tower && hex.towerId !== undefined)) return null;
        const phase = hex.building === ZCBuildingType.Hq ? ZCBuildingPhase.Income
            : hex.building === ZCBuildingType.Mine ? ZCBuildingPhase.Income
                : hex.building === ZCBuildingType.Barracks ? ZCBuildingPhase.Spawn : ZCBuildingPhase.Attack;
        const total = Math.max(0.001, cycleSeconds);
        const clock = hex.building === ZCBuildingType.Hq
            ? state.incomeClock
            : state.spawnClocks[ZCEconomySystem.cycleKey(hex)] || 0;
        const progress = Math.max(0, Math.min(1, clock / total));
        return {
            phase,
            progress,
            remainingSeconds: Math.max(0, total - clock),
            totalSeconds: total,
            ready: progress >= 0.999,
        };
    }

    static mineIncome(
        owner: ZCOwner,
        hexes: readonly ZCHexState[],
        resolveCard: ZCCardResolver,
        cycleSeconds: (hex: ZCHexState, card: ZCDeckCard) => number,
        incomeAmount: (owner: ZCOwner, card: ZCDeckCard) => number,
    ): number {
        return hexes
            .filter((hex) => hex.owner === owner && hex.building === ZCBuildingType.Mine && ZCEconomySystem.isBuildingOperational(hex))
            .reduce((total, hex) => {
                const card = hex.cardId ? resolveCard(owner, hex.cardId) : undefined;
                if (!card) return total;

                return total + incomeAmount(owner, card) / cycleSeconds(hex, card);
            }, 0);
    }
}

export const ZC_DEFENCE_MONSTER_SCALE_MAX = 2.5;

export const ZC_DEFENCE_SPAWN_INTERVAL_SECONDS = 0.3;

export function defenceMonsterScale(
    monsterSize: number | null | undefined,
    maxScale = ZC_DEFENCE_MONSTER_SCALE_MAX,
): number {
    const size = Number(monsterSize);
    if (!Number.isFinite(size) || size <= 1) return 1;
    return Math.min(maxScale, size);
}

export function defenceWaveRate(rate: number | null | undefined): number {
    const value = Number(rate);
    return Number.isFinite(value) && value > 0 ? value : 1;
}

interface ZCDefenceSpawnTicket {

    readonly waveIndex: number;
    readonly card: ZCDeckCard;
    readonly tier: number;

    readonly sizeScale: number;

    readonly hpRate: number;

    readonly attackRate: number;

    readonly isBoss: boolean;
    readonly count: number;

    readonly ignoreUnitCap: boolean;
    spawned: number;
    nextSpawnAt: number;
}

export interface ZCDefenceWaveProgress {
    totalWaves: number;
    spawnedWaves: number;
    currentWaveId: number | null;
    nextWaveId: number | null;
    secondsUntilNextWave: number | null;
    aliveEnemies: number;
    currentWaveHp: number;
    currentWaveMaxHp: number;
    currentWaveHpRate: number;
    currentWaveCardId: string | null;
    currentWaveIsBoss: boolean;
    /** 章节配置 `chapterBossHpShow`（首领大血条每格实际血量）；缺省时面板回退旧口径。*/
    bossHpShow?: number;
}

export interface IZCTowerDefenceContext {
    readonly state: ZCSnapshot;
    readonly enemyUnitRates: Readonly<Record<string, { readonly hpRate?: number }>> | undefined;
    readonly enemyOwnerHpRate: number | undefined;
    readonly unitsById: ReadonlyMap<number, ZCUnitState>;
    enemyCardById(cardId: string): ZCDeckCard | undefined;
    enemyHomeId(): number;
    spawnEnemyWaveUnit(
        card: ZCDeckCard,
        tier: number,
        hexId: number,
        ignoreUnitCap: boolean,
    ): ZCUnitState | null;
}

export class ZCTowerDefenceWaveSystem {
    private nextIndex = 0;
    private readonly waveLedger: Array<{ ids: number[]; maxHp: number }> = [];
    private readonly spawnQueue: ZCDefenceSpawnTicket[] = [];

    get nextWaveIndex(): number {
        return this.nextIndex;
    }

    reset(): void {
        this.nextIndex = 0;
        this.waveLedger.length = 0;
        this.spawnQueue.length = 0;
    }

    restore(pveDefence: Readonly<ZCPveDefenceConfig> | null, state: ZCSnapshot): void {
        this.reset();
        if (!pveDefence) return;
        if (state.nextDefenceWaveIndex !== undefined) {
            this.nextIndex = state.nextDefenceWaveIndex;
        } else if (state.elapsedSeconds > 0) {
            this.nextIndex = pveDefence.waves.findIndex((wave) => wave.showAtSeconds > state.elapsedSeconds + 1e-9);
            if (this.nextIndex < 0) this.nextIndex = pveDefence.waves.length;
        }
    }

    progress(
        pveDefence: Readonly<ZCPveDefenceConfig> | null,
        context: IZCTowerDefenceContext,
    ): Readonly<ZCDefenceWaveProgress> | null {
        if (!pveDefence) return null;
        const state = context.state;
        const current = this.nextIndex > 0 ? pveDefence.waves[this.nextIndex - 1] : null;
        const next = pveDefence.waves[this.nextIndex] ?? null;
        const currentUnitId = current ? context.enemyCardById(current.cardId)?.unitId : undefined;
        const levelHpRate = currentUnitId ? context.enemyUnitRates?.[currentUnitId]?.hpRate : undefined;
        const ledger = current ? this.waveLedger[this.nextIndex - 1] : undefined;
        let currentWaveHp = 0;
        for (const id of ledger?.ids ?? []) {
            const unit = context.unitsById.get(id);
            if (unit && unit.battleState !== ZCUnitBattleState.Dead) currentWaveHp += Math.max(0, unit.hp);
        }
        let aliveEnemies = 0;
        for (const unit of state.units) {
            if (unit.owner !== ZCOwner.Player && unit.battleState !== ZCUnitBattleState.Dead) aliveEnemies += 1;
        }
        return {
            totalWaves: pveDefence.waves.length,
            spawnedWaves: this.nextIndex,
            currentWaveId: current?.waveId ?? null,
            nextWaveId: next?.waveId ?? null,
            secondsUntilNextWave: next ? Math.max(0, next.showAtSeconds - state.elapsedSeconds) : null,
            aliveEnemies,
            currentWaveHp,
            currentWaveMaxHp: ledger?.maxHp ?? 0,

            currentWaveHpRate: current
                ? (levelHpRate ?? context.enemyOwnerHpRate ?? 1) * defenceWaveRate(current.hpRate)
                : 1,
            currentWaveCardId: current?.cardId ?? null,
            currentWaveIsBoss: current ? this.isBossWave(pveDefence.waves, this.nextIndex - 1) : false,
            ...(pveDefence.bossHpShow !== undefined ? { bossHpShow: pveDefence.bossHpShow } : {}),
        };
    }

    bossState(
        pveDefence: Readonly<ZCPveDefenceConfig> | null,
        context: IZCTowerDefenceContext,
    ): { spawned: boolean; alive: boolean } {
        const index = this.bossWaveIndex(pveDefence?.waves);
        if (!pveDefence || index < 0 || this.nextIndex <= index) return { spawned: false, alive: false };
        if (this.spawnQueue.some((ticket) => ticket.waveIndex === index)) {
            return { spawned: true, alive: true };
        }
        const bossCardId = pveDefence.waves[index].cardId;
        const ids = this.waveLedger[index]?.ids ?? [];
        const alive = ids.length
            ? ids.some((id) => {
                const unit = context.unitsById.get(id);
                return !!unit && unit.battleState !== ZCUnitBattleState.Dead;
            })
            : context.state.units.some((unit) => unit.owner !== ZCOwner.Player
                && unit.cardId === bossCardId
                && unit.battleState !== ZCUnitBattleState.Dead);
        return { spawned: true, alive };
    }

    spawnDueWaves(
        pveDefence: Readonly<ZCPveDefenceConfig> | null,
        context: IZCTowerDefenceContext,
        forceLastWave = false,
    ): void {
        if (!pveDefence?.waves.length) return;
        this.triggerDueWaves(pveDefence.waves, context, forceLastWave);
        this.advanceSpawnQueue(context);
    }

    private isBossWave(waves: readonly ZCPveDefenceWave[], index: number): boolean {
        return index === this.bossWaveIndex(waves);
    }

    private bossWaveIndex(waves: readonly ZCPveDefenceWave[] | undefined): number {
        if (!waves?.length) return -1;
        for (let index = waves.length - 1; index >= 0; index -= 1) {
            if (waves[index].isBoss) return index;
        }
        return waves.length - 1;
    }

    private triggerDueWaves(
        waves: readonly ZCPveDefenceWave[],
        context: IZCTowerDefenceContext,
        forceLastWave: boolean,
    ): void {
        const state = context.state;
        if (forceLastWave) {
            if (this.nextIndex >= waves.length) return;
            this.nextIndex = waves.length - 1;
        }
        while (this.nextIndex < waves.length) {
            const wave = waves[this.nextIndex];
            if (!forceLastWave && wave.showAtSeconds > state.elapsedSeconds + 1e-9) {
                if (this.nextIndex === 0 || !this.reachedEarlySpawnThreshold(wave, context)) return;
            }
            this.nextIndex += 1;
            state.nextDefenceWaveIndex = this.nextIndex;
            const ledger = { ids: [] as number[], maxHp: 0 };
            this.waveLedger[this.nextIndex - 1] = ledger;
            const card = context.enemyCardById(wave.cardId);
            if (!card?.unitId) {
                continue;
            }
            const count = Math.max(0, Math.floor(wave.monsterCount));
            if (count > 0) {
                this.spawnQueue.push({
                    waveIndex: this.nextIndex - 1,
                    card,
                    tier: Math.max(1, Math.floor(wave.tier)),
                    sizeScale: defenceMonsterScale(wave.monsterSize),
                    hpRate: defenceWaveRate(wave.hpRate),
                    attackRate: defenceWaveRate(wave.attackRate),
                    isBoss: this.isBossWave(waves, this.nextIndex - 1),
                    count,
                    ignoreUnitCap: forceLastWave,
                    spawned: 0,
                    nextSpawnAt: state.elapsedSeconds,
                });
            }
        }
    }

    /**
     * 场景剩余提前出怪：场上存活 + 本波队列未出 ≤ `restMonsterNum` 时不等配置时间直接出本波。
     * 阈值缺省 / 0 时等于「清场才提前」（旧行为）。
     */
    private reachedEarlySpawnThreshold(wave: ZCPveDefenceWave, context: IZCTowerDefenceContext): boolean {
        const threshold = wave.restMonsterNum !== undefined && Number.isFinite(wave.restMonsterNum)
            ? Math.max(0, Math.floor(wave.restMonsterNum)) : 0;
        let remaining = 0;
        for (const ticket of this.spawnQueue) remaining += Math.max(0, ticket.count - ticket.spawned);
        for (const unit of context.state.units) {
            if (unit.owner !== ZCOwner.Player && unit.battleState !== ZCUnitBattleState.Dead) remaining += 1;
        }
        return remaining <= threshold;
    }

    private advanceSpawnQueue(context: IZCTowerDefenceContext): void {
        if (!this.spawnQueue.length) return;
        const now = context.state.elapsedSeconds;
        for (let index = this.spawnQueue.length - 1; index >= 0; index -= 1) {
            const ticket = this.spawnQueue[index];
            while (ticket.spawned < ticket.count && ticket.nextSpawnAt <= now + 1e-9) {
                this.spawnWaveUnit(ticket, context);
                ticket.spawned += 1;
                ticket.nextSpawnAt = Math.round(
                    (ticket.nextSpawnAt + ZC_DEFENCE_SPAWN_INTERVAL_SECONDS) * 1e9) / 1e9;
            }
            if (ticket.spawned >= ticket.count) this.spawnQueue.splice(index, 1);
        }
    }

    private spawnWaveUnit(ticket: ZCDefenceSpawnTicket, context: IZCTowerDefenceContext): void {
        const unit = context.spawnEnemyWaveUnit(
            ticket.card,
            ticket.tier,
            context.enemyHomeId(),
            ticket.ignoreUnitCap,
        );
        if (!unit) return;
        if (ticket.isBoss) unit.defenceBoss = true;

        if (ticket.hpRate !== 1) {
            unit.maxHp = Math.max(1, Math.round(unit.maxHp * ticket.hpRate));
            unit.hp = unit.maxHp;
        }
        if (ticket.attackRate !== 1) {
            unit.attackMultiplier = (unit.attackMultiplier ?? 1) * ticket.attackRate;
        }
        if (ticket.sizeScale !== 1) unit.gateScale = ticket.sizeScale;
        const ledger = this.waveLedger[ticket.waveIndex];
        if (!ledger) return;
        ledger.ids.push(unit.id);
        ledger.maxHp += Math.max(0, unit.maxHp);
    }
}
