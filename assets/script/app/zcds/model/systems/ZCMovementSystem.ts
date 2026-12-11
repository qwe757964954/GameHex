import { type ZCUnitState, type ZCHexState, ZCBuildingType } from '../ZCGameTypes';
import { ZCOwner } from '../ZCMapConfig';
import type { ZCMatchMap } from '../ZCMatchConfig';
import type { IZCModelServices } from './ZCModelServices';

export interface ZCMovementContext extends Pick<IZCModelServices, 'rules' | 'geometry' | 'effectiveDefinition' | 'bonuses' | 'hex' | 'hasExposedWall'> {
    map: ZCMatchMap;
    goalHomeId(owner: ZCOwner, fromHexId: number): number;
    frozenSeconds(): number;
    frozenByAiArtifact?(owner: ZCOwner): boolean;
    moveUnitToHex(unit: ZCUnitState, id: number): void;
}

/** 冲刺一步的预测落点；`landed` = 本步会到达终点快照（可能是撞墙停下的）。*/
export interface IZCDashStep {
    /** 本步起点（世界坐标，已经过 `position()` 换算）。*/
    readonly fromX: number;
    readonly fromY: number;
    /** 本步终点，尚未落盘：调用方判完碰撞再 `placeAt`。*/
    readonly x: number;
    readonly y: number;
    /** 是否已到终点 / 被挡停（两者都是「冲刺该收场了」）。*/
    readonly landed: boolean;
}

/** 连续坐标、自由行军和追击移动；跨格通过 registry 同步索引。*/
export class ZCMovementSystem {
    constructor(private readonly context: ZCMovementContext) {}
    position(unit: ZCUnitState, result = { x: 0, y: 0 }): { x: number; y: number } {
        // freeX 与 freeY 为唯一连续坐标；格子插值仅用于兼容无连续坐标的存量快照格式。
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

    /** 朝最近的敌方主城取直；只重设朝向，不动连续坐标。*/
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

    /**
     * 自由直线移动推进：跨格更新索引。
     * 撞敌方建筑 / 城墙不再原地站死 —— 沿当前格的邻格改道（`steerMarch`），绕过去再取直。
     * 走出地图（`hexIdAt` 判不出格）仍按老口径停住，那是异常位置，别让它贴着边界来回蹭。
     */
    advanceMarch(unit: ZCUnitState, dt: number): void {
        if (unit.marchAngle === null) return;
        //  绕行目标格走到了：丢掉绕行计划，重新朝敌方主城取直。
        if (unit.marchSteerHexId !== undefined && unit.marchSteerHexId === unit.sourceHexId) {
            delete unit.marchSteerHexId;
            this.aimMarch(unit);
        }
        const step = this.speedOf(unit) * dt;
        const nx = unit.freeX + Math.cos(unit.marchAngle) * step;
        const ny = unit.freeY + Math.sin(unit.marchAngle) * step;
        const nextHexId = this.context.geometry.hexIdAt(nx, ny);
        if (nextHexId === null) return; // 目标点在地图外：停在原地
        const nextHex = this.context.hex(nextHexId);
        // 敌方城墙或建筑会阻挡自由直行，改走的侧向邻格。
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

    /** 直行可不可以进这一格：敌方城墙 / 建筑都算挡路（与旧口径同一判据）。*/
    private blocksMarch(unit: ZCUnitState, hex: ZCHexState): boolean {
        return hex.owner !== unit.owner
            && (this.context.hasExposedWall(hex) || hex.building !== ZCBuildingType.None);
    }

    /**
     * 被挡改道：在当前格的邻格里挑「离敌方主城最近且走得过去」的一格，把朝向指向它。
     * 同距时先看「是不是接着往前走」（与当前朝向的点积），再按 id —— 否则主城与墙垂直时
     * 会在墙的两侧左右摆。更要紧的是**不许立刻回头**：来时的格子往往离主城最近，
     * 只按距离贪心就会 A→B→A 地在墙根反复，所以先把上一格排除，实在无路才放行。
     * 四面被围（没有可走的邻格）就保持原地，状态机每帧仍会重新索敌。
     */
    private steerMarch(unit: ZCUnitState): void {
        const bestId = this.pickSteerHex(unit, false) ?? this.pickSteerHex(unit, true);
        if (bestId === null) return;
        const center = this.context.map.hexes[bestId];
        unit.marchSteerHexId = bestId;
        unit.marchAngle = Math.atan2(center.y - unit.freeY, center.x - unit.freeX);
        unit.facingRadians = unit.marchAngle;
    }

    /** 绕行候选：`allowBacktrack` 为假时排除行军跨过的上一格。*/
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

    /** 同格追击按目标实际坐标推进；格心可能始终落在近战射程之外。*/
    advanceTowardUnit(unit: ZCUnitState, target: ZCUnitState, dt: number, speedScale = 1): void {
        const destination = this.position(target);
        this.advanceTowardPoint(unit, destination.x, destination.y, dt, speedScale);
    }

    /**
     * 朝目标点直线移动一步（不寻路且不推进格子进度），用于圈内随从短距离追击。
     */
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

    /**
     * 冲刺一步的预测落点（不落盘，调用方判完碰撞再 `placeAt`）。
     * 终点固定取起冲时拍下的 `dashX/dashY`，中途不寻路；进敌方城墙格即停，本次冲刺目标格除外。
     * 返回 `from` 是为了让调用方直接用同一口径的线段做扫掠碰撞。
    */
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
        // 敌方城墙/建筑挡住冲刺：本步即收场。两处例外：
        // 1. 本次冲刺打的就是那格，放行（撞点由碰撞圈先拦）；
        // 2. `hexIdAt` 判不出格子时不算撞墙。
        const targetHexId = unit.targetWallHexId ?? unit.targetBuildingHexId;
        const hexId = this.context.geometry.hexIdAt(nx, ny);
        const hex = hexId === null ? null : this.context.hex(hexId);
        if (hex && hexId !== targetHexId && hex.owner !== unit.owner
            && (this.context.hasExposedWall(hex) || hex.building !== ZCBuildingType.None)) {
            return { fromX: current.x, fromY: current.y, x: current.x, y: current.y, landed: true };
        }
        return { fromX: current.x, fromY: current.y, x: nx, y: ny, landed: false };
    }

    /**
     * 将单位放置到指定连续坐标并清除寻路状态，同步所在格；
     * keepFacing 为 true 时保留原朝向（用于跟随随从）。
    */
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

    /** 计算单步实际移速（世界像素每秒）：面板移速乘以卡组加成、冰冻减速与本帧倍率。*/
    speedOf(unit: ZCUnitState, speedScale = 1): number {
        const frozenMultiplier = ((unit.owner !== ZCOwner.Player && this.context.frozenSeconds() > 0)
            || this.context.frozenByAiArtifact?.(unit.owner))
            ? this.context.rules.artifactEnemySpeedMultiplier : 1;
        return this.context.effectiveDefinition(unit).moveSpeed
            * this.context.bonuses(unit.owner).moveSpeedMultiplier
            * frozenMultiplier * speedScale;
    }

    /** 按实际位置同步所在格索引；占领由统一计时系统处理。*/
    private syncOccupiedHex(unit: ZCUnitState): void {
        const hexId = this.context.geometry.hexIdAt(unit.freeX, unit.freeY);
        if (hexId === null) return;
        this.context.moveUnitToHex(unit, hexId);
    }

}

function distance(x: number, y: number, tx: number, ty: number): number {
    return Math.hypot(tx - x, ty - y);
}

