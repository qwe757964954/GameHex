import { findCatalogCard, type ZCDeckBonuses, type ZCDeckCard, type ZCUnitDefinition } from '../ZCCombatCatalog';
import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import { type ZCBuildingCooldownState, type ZCHexState, type ZCSnapshot, type ZCUnitState, ZCBuildingPhase, ZCBuildingType, ZCTileState, ZCUnitBattleState } from '../ZCGameTypes';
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

export interface ZCEconomyContext extends Pick<IZCModelServices, 'rules' | 'bonuses' | 'unitCount' | 'spawnUnit'> {
    owners: readonly ZCOwner[];
    homeId(owner: ZCOwner): number;
    cardById: ZCCardResolver;
    cycleSeconds(hex: ZCHexState, card: ZCDeckCard): number;
    /**
     * 查询金矿每次产金数量（按服务端席位等级读取 mineLevelUp.digGoldNum）；
     * 缺失等级或配置时回落卡表默认值。
     */
    mineIncomeAmount(owner: ZCOwner, card: ZCDeckCard): number;
    grantGold(owner: ZCOwner, amount: number, hexId: number): void;
    constructionComplete(hex: ZCHexState): void;
    recruitPatch?(owner: ZCOwner, card: ZCDeckCard): Readonly<ZCUnitStatPatch>;
    spawnHex?(hex: ZCHexState): IZCBarracksSpawn;
    spawnUnit(owner: ZCOwner, card: ZCDeckCard, tier: number, hexId: number,
        portalHexId?: number, barracksHexId?: number): void;
}

/** 建筑建造、周期推进、主城和金矿收入、兵营产兵规则。*/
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
                // 主城收入先确认主城还在：废墟不再产金币，也不再飘字。
                const homeId = context.homeId(owner);
                if (!this.isIncomeSource(this.hexById(state, homeId), ZCBuildingType.Hq)) continue;
                context.grantGold(owner, rules.hqIncomeAmount + context.bonuses(owner).incomeBonus * rules.hqIncomeIntervalSeconds,
                    homeId);
            }
        }
        for (const mine of state.hexes) {
            // 与主城同一条闸（`isIncomeSource` = 还是金矿 + 还在运转），废墟金矿不再产出。
            if (mine.owner === 'neutral' || !this.isIncomeSource(mine, ZCBuildingType.Mine)) continue;
            const card = mine.cardId ? context.cardById(mine.owner, mine.cardId) : undefined;
            if (!card) continue;
            const interval = context.cycleSeconds(mine, card);
            const key = this.cycleKey(mine);
            this.advanceCycle(state, key, dt);
            while (state.spawnClocks[key] >= interval) {
                state.spawnClocks[key] -= interval;
                // 优先按服务端下发的金矿等级计算产金数量，缺失时回落卡表基础值。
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
            this.spawnBarracksBatch(hex, card, context);
        }
    }

    static recruitIntervalSeconds(hex: ZCHexState, card: ZCDeckCard, context: ZCEconomyContext): number {
        const patch = hex.owner === 'neutral' ? undefined : context.recruitPatch?.(hex.owner, card);
        const cycle = context.cycleSeconds(hex, card);
        return Math.max(
            context.rules.spawnMinimumSeconds,
            (cycle + (patch?.recruitCdFlat ?? 0)) * Math.max(0.1, 1 + (patch?.recruitCdPct ?? 0) / 100),
        );
    }

    static spawnFirstBarracksUnit(hex: ZCHexState, context: ZCEconomyContext): void {
        if (hex.building !== ZCBuildingType.Barracks || hex.owner === 'neutral' || !hex.cardId || !this.isBuildingOperational(hex)) return;
        const card = context.cardById(hex.owner, hex.cardId) ?? findCatalogCard(hex.cardId);
        if (!card?.unitId) return;
        this.spawnBarracksBatch(hex, card, context);
    }

    private static spawnBarracksBatch(hex: ZCHexState, card: ZCDeckCard, context: ZCEconomyContext): void {
        if (hex.owner === 'neutral') return;
        const patch = context.recruitPatch?.(hex.owner, card);
        // 配表上限与全局人口上限都作用于该方当前存活单位数。
        const cap = patch?.recruitMaxNumFlat && patch.recruitMaxNumFlat > 0
            ? Math.min(context.rules.unitCapPerSide, Math.round(patch.recruitMaxNumFlat))
            : context.rules.unitCapPerSide;
        const amount = Math.max(1, Math.floor(card.cycleBaseValue ?? 1)
            + Math.round(patch?.singleRecruitNumFlat ?? 0)
            + Math.round(patch?.singleRecruitLegionCountFlat ?? 0));
        if (context.unitCount(hex.owner) >= cap) return;
        const spawn = context.spawnHex ? context.spawnHex(hex) : { hexId: hex.id };
        for (let index = 0; index < amount; index += 1) {
            if (context.unitCount(hex.owner) >= cap) break;
            context.spawnUnit(hex.owner, card, hex.tier, spawn.hexId, spawn.portalHexId, hex.id);
        }
    }

    private static advanceCycle(state: ZCSnapshot, key: string, dt: number): void {
        state.spawnClocks[key] = Math.round(((state.spawnClocks[key] || 0) + dt) * 1e9) / 1e9;
    }

    static isBuildingOperational(hex: ZCHexState): boolean {
        // 有建筑且未成废墟、未在施工。`state` 判断是脏存档的保险。
        return hex.building !== ZCBuildingType.None && hex.state !== ZCTileState.Ruins
            && hex.hp > 0 && hex.constructionRemainingSeconds <= 0;
    }

    /** 这一格是不是某类正在运转的产出建筑；`hex` 缺失视为没有产出。*/
    private static isIncomeSource(hex: ZCHexState | undefined, kind: ZCBuildingType): hex is ZCHexState {
        return !!hex && hex.building === kind && this.isBuildingOperational(hex);
    }

    /**
     * 按 id 取格。`state.hexes` 按 id 稠密排列，绝大多数情况一次下标就够；
     * `find` 只兜住快照被裁剪/重排的异常情况。
    */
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
            // 产兵间隔优先取 card.cycleSeconds，缺失才回落到单位表的 spawnSeconds；
            // 单位定义延迟求值，避免卡表引用未配好的行时第一个 tick 就崩。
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
                // 每次产金数量：跟着服务端下发的等级走，见 `ZCEconomyContext.mineIncomeAmount`。
                return total + incomeAmount(owner, card) / cycleSeconds(hex, card);
            }, 0);
    }
}

/**
 * 塔防怪物体型的缩放上限。
 *
 * `defenceModWave.monsterSize` 当倍率用（1 = 原尺寸，2 = 两倍），这里只做防御性封顶：
 * 策划手滑写成 20 时不至于把整个棋盘糊住。
 */
export const ZC_DEFENCE_MONSTER_SCALE_MAX = 2.5;

/**
 * 塔防「同一波内逐只出怪」的时间间隔（秒）。
 * 同一波怪按固定时间错峰生成形成行进纵队，平衡队列视觉表现与出兵推进节奏。
 */
export const ZC_DEFENCE_SPAWN_INTERVAL_SECONDS = 0.15;

/**
 * `defenceModWave.monsterSize` → 单位模型缩放倍率：1 = 原始，2 = BOSS 两倍，封顶 MAX。
 * 缺省/0/负数/非数字按 1；值直接当倍率，不再另设档位映射表。
 */
export function defenceMonsterScale(
    monsterSize: number | null | undefined,
    maxScale = ZC_DEFENCE_MONSTER_SCALE_MAX,
): number {
    const size = Number(monsterSize);
    if (!Number.isFinite(size) || size <= 1) return 1;
    return Math.min(maxScale, size);
}

/**
 * `defenceModWave.hpRate` / `atkRate` → 波次乘区。缺省 / 非数字 / 非正数按 1（不缩放）。
 *
 * 这一层乘在**服务端下发的关卡级倍率之后**：服务端算关卡整体难度，本表只表达波内起伏。
 */
export function defenceWaveRate(rate: number | null | undefined): number {
    const value = Number(rate);
    return Number.isFinite(value) && value > 0 ? value : 1;
}

/** 一张「这一波还要再出 N 只」的票；`spawned` 到 `count` 就出队。 */
interface ZCDefenceSpawnTicket {
    /** 波序（0 基），账本按它记账。 */
    readonly waveIndex: number;
    readonly card: ZCDeckCard;
    readonly tier: number;
    /** 表 `defenceModWave.monsterSize` 投影出的模型缩放，1 = 不缩放。 */
    readonly sizeScale: number;
    /** 表 `defenceModWave.hpRate` 投影出的本波生命乘区，1 = 关卡基准。 */
    readonly hpRate: number;
    /** 表 `defenceModWave.atkRate` 投影出的本波攻击乘区，1 = 关卡基准。 */
    readonly attackRate: number;
    readonly count: number;
    /** 拆城跳末波时为真：末波不能被已有兵力上限吞掉。 */
    readonly ignoreUnitCap: boolean;
    spawned: number;
    nextSpawnAt: number;
}

/** HUD 只读的塔防进度，不进入战斗快照；恢复时可由配置、时间与存活单位重新推导。 */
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
        lineUpIndex: number,
        lineUpCount: number,
    ): ZCUnitState | null;
}

/** 领地塔防波次调度、错峰出怪队列与 BOSS 胜负波次账本。 */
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

    /** 塔防 HUD 的当前波次、下波倒计时与剩余敌人数；普通对局返回 null。 */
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
            // HUD 的 `X{n}` 是玩家实际看到的强度：关卡级（服务端）× 本波系数，不是单看哪一层。
            currentWaveHpRate: current
                ? (levelHpRate ?? context.enemyOwnerHpRate ?? 1) * defenceWaveRate(current.hpRate)
                : 1,
            currentWaveCardId: current?.cardId ?? null,
            currentWaveIsBoss: current ? this.isBossWave(pveDefence.waves, this.nextIndex - 1) : false,
        };
    }

    /**
     * BOSS 波进度：`spawned` = 末波已经出场过，`alive` = 末波还有活着的单位。
     * 胜负判定只认它（「只有击败 BOSS 才算胜利」）。
     */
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

    /** 到配置时间或已出怪物全部被击退时，在敌方主城生成下一波；首波只按时间。 */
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
                if (this.nextIndex === 0 || this.forceOnField(state)) return;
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
                    count,
                    ignoreUnitCap: forceLastWave,
                    spawned: 0,
                    nextSpawnAt: state.elapsedSeconds,
                });
            }
        }
    }

    private forceOnField(state: ZCSnapshot): boolean {
        if (this.spawnQueue.length) return true;
        return state.units.some((unit) => unit.owner !== ZCOwner.Player && unit.battleState !== ZCUnitBattleState.Dead);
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
        const isBoss = ticket.sizeScale > 1;
        const lineUpCount = isBoss ? 1 : ticket.count;
        const unit = context.spawnEnemyWaveUnit(
            ticket.card,
            ticket.tier,
            context.enemyHomeId(),
            ticket.ignoreUnitCap,
            ticket.spawned,
            lineUpCount,
        );
        if (!unit) return;
        // 波次乘区：生成时的 `maxHp` 已含服务端关卡级倍率（`unitRates` 在 `resolveZCUnitCombatStats`
        // 里乘过），这里再乘本波相对差。同一张卡多波复用且系数不同，所以只能落在单位身上，
        // 不能写回按 `unitId` 聚合的 `unitRates`。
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

