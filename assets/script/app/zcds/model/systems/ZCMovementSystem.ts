import { type ZCUnitState, type ZCHexState, ZCBuildingType } from '../ZCGameTypes';
import { sameSide, ZCOwner } from '../ZCMapConfig';
import type { ZCMatchMap } from '../ZCMatchConfig';
import type { IZCModelServices } from './ZCModelServices';

export interface ZCMovementContext extends Pick<IZCModelServices, 'rules' | 'geometry' | 'effectiveDefinition' | 'bonuses' | 'hex' | 'hasExposedWall'> {
    map: ZCMatchMap;
    goalHomeId(owner: ZCOwner, fromHexId: number): number;
    frozenSeconds(): number;
    frozenByAiArtifact?(owner: ZCOwner): boolean;
    moveUnitToHex(unit: ZCUnitState, id: number): void;
}

export interface IZCDashStep {

    readonly fromX: number;
    readonly fromY: number;

    readonly x: number;
    readonly y: number;

    readonly landed: boolean;
}

export class ZCMovementSystem {
    constructor(private readonly context: ZCMovementContext) {}
    position(unit: ZCUnitState, result = { x: 0, y: 0 }): { x: number; y: number } {

        if (Number.isFinite(unit.freeX) && Number.isFinite(unit.freeY)) {
            result.x = unit.freeX;
            result.y = unit.freeY;
            return result;
        }
        const source = this.context.map.hexes[unit.sourceHexId];
        const target = unit.targetHexId === null ? source : this.context.map.hexes[unit.targetHexId];
        result.x = source.x + (target.x - source.x) * unit.progress;
        result.y = source.y + (target.y - source.y) * unit.progress;
        return result;
    }

    startMarch(unit: ZCUnitState): void {
        delete unit.marchSteerHexId;
        delete unit.marchPrevHexId;
        this.aimMarch(unit);
    }

    private aimMarch(unit: ZCUnitState): void {
        const pos = this.position(unit);
        const source = this.context.map.hexes[unit.sourceHexId];
        const goal = this.context.map.hexes[this.context.goalHomeId(unit.owner, unit.sourceHexId)];
        unit.freeX = pos.x;
        unit.freeY = pos.y;
        const dx = source && goal ? goal.x - source.x : 0;
        const dy = source && goal ? goal.y - source.y : 0;
        unit.marchAngle = (dx !== 0 || dy !== 0) ? Math.atan2(dy, dx) : (goal ? Math.atan2(goal.y - pos.y, goal.x - pos.x) : 0);
    }

    advanceMarch(unit: ZCUnitState, dt: number): void {
        if (unit.marchAngle === null) return;

        if (unit.marchSteerHexId !== undefined && unit.marchSteerHexId === unit.sourceHexId) {
            delete unit.marchSteerHexId;
            this.aimMarch(unit);
        }
        const step = this.speedOf(unit) * dt;
        const nx = unit.freeX + Math.cos(unit.marchAngle) * step;
        const ny = unit.freeY + Math.sin(unit.marchAngle) * step;
        const nextHexId = this.context.geometry.hexIdAt(nx, ny);
        if (nextHexId === null) return;
        const nextHex = this.context.hex(nextHexId);

        if (nextHex && this.blocksMarch(unit, nextHex)) {
            this.steerMarch(unit);
            return;
        }
        unit.freeX = nx;
        unit.freeY = ny;
        unit.facingRadians = unit.marchAngle;
        const from = unit.sourceHexId;
        this.syncOccupiedHex(unit);
        if (unit.sourceHexId !== from) unit.marchPrevHexId = from;
    }

    private blocksMarch(unit: ZCUnitState, hex: ZCHexState): boolean {
        return !sameSide(this.context.map, hex.owner, unit.owner)
            && (this.context.hasExposedWall(hex) || hex.building !== ZCBuildingType.None);
    }

    private steerMarch(unit: ZCUnitState): void {
        const bestId = this.pickSteerHex(unit, false) ?? this.pickSteerHex(unit, true);
        if (bestId === null) return;
        const center = this.context.map.hexes[bestId];
        unit.marchSteerHexId = bestId;
        unit.marchAngle = Math.atan2(center.y - unit.freeY, center.x - unit.freeX);
        unit.facingRadians = unit.marchAngle;
    }

    private pickSteerHex(unit: ZCUnitState, allowBacktrack: boolean): number | null {
        const from = this.context.map.hexes[unit.sourceHexId];
        if (!from) return null;
        const goalId = this.context.goalHomeId(unit.owner, unit.sourceHexId);
        const heading = unit.marchAngle ?? 0;
        const headingX = Math.cos(heading);
        const headingY = Math.sin(heading);
        let bestId: number | null = null;
        let bestDistance = Infinity;
        let bestForward = -Infinity;
        for (const id of from.neighbors) {
            if (!allowBacktrack && id === unit.marchPrevHexId) continue;
            const hex = this.context.hex(id);
            if (!hex || this.blocksMarch(unit, hex)) continue;
            const config = this.context.map.hexes[id];
            if (!config) continue;
            const distance = this.context.geometry.distance(id, goalId);
            const dx = config.x - unit.freeX;
            const dy = config.y - unit.freeY;
            const length = Math.hypot(dx, dy) || 1;
            const forward = (headingX * dx + headingY * dy) / length;
            const better = distance < bestDistance
                || (distance === bestDistance && (forward > bestForward
                    || (forward === bestForward && bestId !== null && id < bestId)));
            if (!better) continue;
            bestDistance = distance;
            bestForward = forward;
            bestId = id;
        }
        return bestId;
    }

    advanceUnitMovement(unit: ZCUnitState, dt: number, speedScale = 1): void {
        if (unit.targetHexId === null) return;
        const target = this.context.map.hexes[unit.targetHexId];
        const current = this.position(unit);
        const remaining = distance(current.x, current.y, target.x, target.y);
        const step = this.speedOf(unit, speedScale) * dt;
        unit.facingRadians = Math.round(Math.atan2(target.y - current.y, target.x - current.x) / (Math.PI / 4)) * (Math.PI / 4);
        if (remaining > step && remaining > 0.001) {
            unit.freeX = current.x + (target.x - current.x) * step / remaining;
            unit.freeY = current.y + (target.y - current.y) * step / remaining;
            unit.progress = Math.min(0.999, unit.progress + step / Math.max(1, remaining));
            this.syncOccupiedHex(unit);
            return;
        }
        unit.freeX = target.x;
        unit.freeY = target.y;
        unit.targetHexId = null;
        unit.progress = 0;
        this.syncOccupiedHex(unit);
    }

    advanceTowardUnit(unit: ZCUnitState, target: ZCUnitState, dt: number, speedScale = 1): void {
        const destination = this.position(target);
        this.advanceTowardPoint(unit, destination.x, destination.y, dt, speedScale);
    }

    advanceTowardPoint(
        unit: ZCUnitState, x: number, y: number, dt: number, speedScale = 1,
        blockedAt?: (unit: ZCUnitState, x: number, y: number) => boolean,
    ): 'moving' | 'arrived' | 'blocked' {
        const current = this.position(unit);
        const remaining = distance(current.x, current.y, x, y);
        const step = Math.min(remaining, this.speedOf(unit, speedScale) * dt);
        unit.targetHexId = null;
        unit.progress = 0;
        if (remaining <= 0) return 'arrived';
        if (step <= 0) return 'blocked';
        const nextX = current.x + (x - current.x) * step / remaining;
        const nextY = current.y + (y - current.y) * step / remaining;
        if (blockedAt?.(unit, nextX, nextY)) return 'blocked';
        unit.facingRadians = Math.round(Math.atan2(y - current.y, x - current.x) / (Math.PI / 4)) * (Math.PI / 4);
        unit.freeX = nextX;
        unit.freeY = nextY;
        this.syncOccupiedHex(unit);
        return step === remaining ? 'arrived' : 'moving';
    }

    dashStep(unit: ZCUnitState, dt: number, speedScale = 1): IZCDashStep {
        const current = this.position(unit);
        const destinationX = unit.dashX ?? current.x;
        const destinationY = unit.dashY ?? current.y;
        const remaining = distance(current.x, current.y, destinationX, destinationY);
        const step = this.speedOf(unit, speedScale) * dt;
        if (remaining <= 1e-6 || remaining <= step) {
            return { fromX: current.x, fromY: current.y, x: destinationX, y: destinationY, landed: true };
        }
        const nx = current.x + (destinationX - current.x) * step / remaining;
        const ny = current.y + (destinationY - current.y) * step / remaining;

        const targetHexId = unit.targetWallHexId ?? unit.targetBuildingHexId;
        const hexId = this.context.geometry.hexIdAt(nx, ny);
        const hex = hexId === null ? null : this.context.hex(hexId);
        if (hex && hexId !== targetHexId && !sameSide(this.context.map, hex.owner, unit.owner)
            && (this.context.hasExposedWall(hex) || hex.building !== ZCBuildingType.None)) {
            return { fromX: current.x, fromY: current.y, x: current.x, y: current.y, landed: true };
        }
        return { fromX: current.x, fromY: current.y, x: nx, y: ny, landed: false };
    }

    placeAt(unit: ZCUnitState, x: number, y: number, keepFacing = false): void {
        const current = this.position(unit);
        if (!keepFacing && distance(current.x, current.y, x, y) > 1e-6) {
            unit.facingRadians = Math.round(Math.atan2(y - current.y, x - current.x) / (Math.PI / 4)) * (Math.PI / 4);
        }
        unit.targetHexId = null;
        unit.progress = 0;
        unit.freeX = x;
        unit.freeY = y;
        this.syncOccupiedHex(unit);
    }

    speedOf(unit: ZCUnitState, speedScale = 1): number {
        const frozenMultiplier = ((!sameSide(this.context.map, unit.owner, ZCOwner.Player) && this.context.frozenSeconds() > 0)
            || this.context.frozenByAiArtifact?.(unit.owner))
            ? this.context.rules.artifactEnemySpeedMultiplier : 1;
        return this.context.effectiveDefinition(unit).moveSpeed
            * this.context.bonuses(unit.owner).moveSpeedMultiplier
            * frozenMultiplier * speedScale;
    }

    private syncOccupiedHex(unit: ZCUnitState): void {
        const hexId = this.context.geometry.hexIdAt(unit.freeX, unit.freeY);
        if (hexId === null) return;
        this.context.moveUnitToHex(unit, hexId);
    }

}

function distance(x: number, y: number, tx: number, ty: number): number {
    return Math.hypot(tx - x, ty - y);
}
