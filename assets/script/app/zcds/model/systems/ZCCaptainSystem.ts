import { HEX_GRID_LOGICAL_COLUMN_STEP, HEX_GRID_LOGICAL_ROW_STEP, hexGridDistance } from '../../../../core/hex/HexGridLayout';
import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import { type ZCHexState, type ZCSnapshot, type ZCUnitState, ZCUnitBattleState, ZCBuildingType } from '../ZCGameTypes';
import type { ZCOwner } from '../ZCMapConfig';
import type { ZCMapGeometry } from '../ZCMapGeometry';
import type { ZCMatchMap } from '../ZCMatchConfig';
import { ZCEconomySystem } from './ZCEconomySystem';
import type { ZCMovementSystem } from './ZCMovementSystem';
import type { ZCUnitRegistry } from './ZCUnitRegistry';

interface IZCCaptainContext {
    readonly owners: readonly ZCOwner[];
    readonly map: ZCMatchMap;
    readonly geometry: ZCMapGeometry;
    readonly rules: Readonly<ZCRuntimeRules>;
    readonly units: ZCUnitRegistry;
    readonly movement: ZCMovementSystem;
    homeId(owner: ZCOwner): number;
    random(): number;
    hex(id: number): ZCHexState | null;
    canSpawn?(owner: ZCOwner): boolean;
    spawn(owner: ZCOwner, hq: ZCHexState): void;
}

export function isCaptainAnchor(hex: ZCHexState | undefined, owner: ZCOwner): boolean {
    return !!hex && hex.owner === owner && hex.building !== ZCBuildingType.None && hex.hp > 0;
}

function captainClockKey(hexId: number): string {
    return `captain:${hexId}`;
}

/**
 * 复活进度 = 计数器 / 间隔（零 `cc` 的纯函数，用例直接断言边界）。
 *
 * 「键不存在」必须返回 null，不能当成 0 秒开算：开局那块主城从没产出过主角时
 * `tick` 当拍就出兵，不存在「正在生产」的窗口。把它当 0 会让我方基地在开局第一帧
 * 闪一下满格进度。
 */
export function captainRespawnOf(
    hexId: number,
    clock: number | undefined,
    interval: number,
): { readonly hexId: number; readonly progress: number; readonly secondsLeft: number } | null {
    if (!(interval > 0)) return null;
    if (clock === undefined) return null;
    if (!Number.isFinite(clock) || clock < 0) return null;
    if (clock >= interval) return null;
    const progress = clock / interval;
    return {
        hexId,
        progress: progress > 1 ? 1 : progress,
        secondsLeft: interval - clock,
    };
}

/** 主城产出的独立守卫，巡逻与复活共享同一个对局状态。*/
export class ZCCaptainSystem {
    private readonly nextAnchorCheck = new WeakMap<ZCUnitState, number>();
    private readonly patrolHexes = new Map<number, readonly ZCMatchMap['hexes'][number][]>();

    constructor(private readonly context: IZCCaptainContext) {}

    tick(state: ZCSnapshot, interval: number, dt: number): void {
        for (const owner of this.context.owners) {
            if (this.context.canSpawn && !this.context.canSpawn(owner)) continue;
            const hq = this.hqOf(owner);
            if (!hq) continue;
            const key = captainClockKey(hq.id);
            if (this.captainOf(owner)) {
                state.spawnClocks[key] = interval;
                continue;
            }
            const clock = state.spawnClocks[key];
            if (clock !== undefined && clock + dt + 1e-9 < interval) {
                state.spawnClocks[key] = Math.round((clock + dt) * 1e9) / 1e9;
                continue;
            }
            state.spawnClocks[key] = 0;
            this.context.spawn(owner, hq);
        }
    }

    onDeath(state: ZCSnapshot, unit: ZCUnitState): void {
        const hq = this.hqOf(unit.owner);
        // 缺键代表从未产出，阵亡时保留 0，避免下拍立即复活。
        if (hq) state.spawnClocks[captainClockKey(hq.id)] = 0;
    }

    /**
     * 这块主城正在「重新生产主角」吗？给表现层画复活进度用。
     *
     * 三个条件缺一不可：主城在且可运作、场上没有活的主角、计数器真在跑（键存在且 0 ≤ clock < interval）。
     * 主角在场时 tick 把键写成 interval；键不存在 = 从没产出过主角（tick 会当拍直接出兵），两者都不显示。
     * 键是否存在也是「开局第一次出兵」与「阵亡后复活」的分界（onDeath 才把键写成 0）。
     */
    respawnOf(state: ZCSnapshot, owner: ZCOwner, interval: number): {
        readonly hexId: number;
        readonly progress: number;
        readonly secondsLeft: number;
    } | null {
        if (!(interval > 0)) return null;
        if (this.context.canSpawn && !this.context.canSpawn(owner)) return null;
        const hq = this.hqOf(owner);
        if (!hq) return null;
        if (this.captainOf(owner)) return null;
        return captainRespawnOf(hq.id, state.spawnClocks[captainClockKey(hq.id)], interval);
    }

    onBuildingDestroyed(state: ZCSnapshot, owner: ZCOwner, hexId: number): void {
        if (hexId === this.context.homeId(owner)) delete state.spawnClocks[captainClockKey(hexId)];
        const captain = this.captainOf(owner);
        if (captain?.captainAnchorHexId === hexId) this.refreshAnchor(state, captain);
    }

    refreshAnchor(state: ZCSnapshot, unit: ZCUnitState): void {
        if (isCaptainAnchor(state.hexes[unit.captainAnchorHexId], unit.owner)) return;
        if (unit.captainAnchorHexId == null && state.elapsedSeconds < (this.nextAnchorCheck.get(unit) ?? 0)) return;
        this.nextAnchorCheck.set(unit, state.elapsedSeconds + 0.5);
        let nearest: number | null = null;
        let distance = Infinity;
        for (const hex of state.hexes) {
            if (!isCaptainAnchor(hex, unit.owner)) continue;
            const center = this.context.map.hexes[hex.id];
            const squared = (center.x - unit.freeX) ** 2 + (center.y - unit.freeY) ** 2;
            if (squared < distance || (squared === distance && (nearest === null || hex.id < nearest))) {
                nearest = hex.id;
                distance = squared;
            }
        }
        if (unit.captainAnchorHexId === nearest) return;
        unit.captainAnchorHexId = nearest;
        delete unit.captainPatrolX;
        delete unit.captainPatrolY;
        delete unit.captainPatrolWaitUntil;
    }

    patrol(unit: ZCUnitState, now: number, dt: number): ZCUnitBattleState {
        const { map, movement, rules } = this.context;
        const anchor = map.hexes[unit.captainAnchorHexId];
        if (anchor && hexGridDistance(anchor, map.hexes[unit.sourceHexId]) > rules.captainPatrolRadiusHex) {
            unit.captainPhase = 'return';
            movement.advanceTowardPoint(unit, anchor.x, anchor.y, dt);
            return ZCUnitBattleState.Move;
        }
        unit.captainPhase = 'patrol';
        if (now < (unit.captainPatrolWaitUntil ?? 0)) return ZCUnitBattleState.Idle;
        if (unit.captainPatrolX === undefined || unit.captainPatrolY === undefined) this.pickPatrolPoint(unit, anchor);
        const x = unit.captainPatrolX;
        const y = unit.captainPatrolY;
        if (x !== undefined && y !== undefined
            && movement.advanceTowardPoint(unit, x, y, dt, rules.captainPatrolSpeedScale, this.blockedAt) === 'moving') return ZCUnitBattleState.Move;
        delete unit.captainPatrolX;
        delete unit.captainPatrolY;
        unit.captainPatrolWaitUntil = now + rules.captainPatrolIdleSeconds;
        return ZCUnitBattleState.Idle;
    }

    private hqOf(owner: ZCOwner): ZCHexState | null {
        const hex = this.context.hex(this.context.homeId(owner));
        return hex?.building === ZCBuildingType.Hq && hex.owner === owner && ZCEconomySystem.isBuildingOperational(hex) ? hex : null;
    }

    private captainOf(owner: ZCOwner): ZCUnitState | null {
        for (const unit of this.context.units.unitsOf(owner)) {
            if (unit.captain && unit.hp > 0 && unit.battleState !== ZCUnitBattleState.Dead) return unit;
        }
        return null;
    }

    private pickPatrolPoint(unit: ZCUnitState, anchor?: ZCMatchMap['hexes'][number]): void {
        const { map, random } = this.context;
        const candidates = anchor ? this.patrolHexesOf(anchor) : undefined;
        const left = map.hexes[0].x - HEX_GRID_LOGICAL_COLUMN_STEP / 2;
        const width = map.columns * HEX_GRID_LOGICAL_COLUMN_STEP;
        const height = map.rows * HEX_GRID_LOGICAL_ROW_STEP;
        for (let attempt = 0; attempt < 5; attempt++) {
            const hex = candidates?.[Math.floor(random() * candidates.length)];
            const x = hex ? hex.x + (random() - 0.5) * 0.7 * HEX_GRID_LOGICAL_COLUMN_STEP : left + random() * width;
            const y = hex ? hex.y + (random() - 0.5) * 0.7 * HEX_GRID_LOGICAL_ROW_STEP : (random() - 0.5) * height;
            if (hex && this.context.geometry.hexIdAt(x, y) !== hex.id) continue;
            if (this.blockedAt(unit, x, y)) continue;
            unit.captainPatrolX = x;
            unit.captainPatrolY = y;
            return;
        }
    }

    private patrolHexesOf(anchor: ZCMatchMap['hexes'][number]): readonly ZCMatchMap['hexes'][number][] {
        let candidates = this.patrolHexes.get(anchor.id);
        if (!candidates) {
            candidates = this.context.map.hexes.filter(hex =>
                hex.playable && hexGridDistance(anchor, hex) <= this.context.rules.captainPatrolRadiusHex);
            this.patrolHexes.set(anchor.id, candidates);
        }
        return candidates;
    }

    private readonly blockedAt = (unit: ZCUnitState, x: number, y: number): boolean => {
        const id = this.context.geometry.hexIdAt(x, y);
        if (id === null) return true;
        const hex = this.context.hex(id);
        return !!hex && hex.owner !== unit.owner && (hex.wallHp > 0 || hex.building !== ZCBuildingType.None);
    };
}
