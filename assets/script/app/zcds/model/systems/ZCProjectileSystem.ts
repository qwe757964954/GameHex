import { sameSide, type IZCCombatSides } from '../ZCMapConfig';
import { ZCCombatTargetKind, ZCUnitBattleState, type ZCCombatTarget, type ZCProjectileState, type ZCUnitState } from '../ZCGameTypes';
import { HEX_GRID_LOGICAL_ROW_STEP } from '../../../../core/hex/HexGridLayout';
import type { IZCModelServices } from './ZCModelServices';

interface Point { x: number; y: number }

export interface ZCProjectileContext extends IZCCombatSides, Pick<IZCModelServices, 'effectiveDefinition'> {
    now: number;
    units: readonly ZCUnitState[];
    distanceScale: number;

    structureTargets(
        projectile: ZCProjectileState,
        fromX: number, fromY: number, toX: number, toY: number,
        out: ZCCombatTarget[],
    ): void;
    hit(projectile: ZCProjectileState, target: ZCCombatTarget): void;

    allyPass?(projectile: ZCProjectileState, unit: ZCUnitState): void;

    linger?(projectile: ZCProjectileState): void;

    arrive?(projectile: ZCProjectileState): void;
}

export function sweptCircleHit(from: Point, to: Point, center: Point, radius: number): number | null {
    return sweptCircleHitScalars(to.x - from.x, to.y - from.y, from.x - center.x, from.y - center.y, radius);
}

export function sweptCircleHitScalars(dx: number, dy: number, fx: number, fy: number, radius: number): number | null {
    const c = fx * fx + fy * fy - radius * radius;
    if (c <= 0) return 0;
    const a = dx * dx + dy * dy;
    if (a === 0) return null;
    const b = fx * dx + fy * dy;
    const discriminant = b * b - a * c;
    if (discriminant < 0) return null;
    const t = (-b - Math.sqrt(discriminant)) / a;
    return t >= 0 && t <= 1 ? t : null;
}

export class ZCProjectileSystem {
    private step = 0;
    private readonly starts = new Map<number, Point & { step: number }>();

    private readonly cells = new Map<number, ZCUnitState[]>();

    private readonly bucketPool: ZCUnitState[][] = [];
    private readonly candidates = new Set<ZCUnitState>();

    private readonly hitIds = new Set<number>();

    private readonly allyIds = new Set<number>();
    private readonly wideUnits: ZCUnitState[] = [];

    private readonly structures: ZCCombatTarget[] = [];
    private readonly cellSize = HEX_GRID_LOGICAL_ROW_STEP;

    private readonly fromPoint: Point = { x: 0, y: 0 };
    private readonly toPoint: Point = { x: 0, y: 0 };
    private boundMinX = 0;
    private boundMaxX = 0;
    private boundMinY = 0;
    private boundMaxY = 0;

    beginStep(units: readonly ZCUnitState[]): void {
        this.step++;
        for (const unit of units) {
            let start = this.starts.get(unit.id);
            if (!start) { start = { x: 0, y: 0, step: 0 }; this.starts.set(unit.id, start); }
            start.x = unit.freeX; start.y = unit.freeY; start.step = this.step;
        }
        for (const [id, start] of this.starts) if (start.step !== this.step) this.starts.delete(id);
    }

    update(projectiles: ZCProjectileState[], dt: number, context: ZCProjectileContext): void {
        if (projectiles.length === 0) return;

        let hasActive = false;
        for (let i = 0; i < projectiles.length; i++) {
            if (projectiles[i].startedAt < context.now) { hasActive = true; break; }
        }
        if (!hasActive) return;

        this.wideUnits.length = 0;

        for (const bucket of this.cells.values()) {
            bucket.length = 0;
            this.bucketPool.push(bucket);
        }
        this.cells.clear();

        const units = context.units;
        for (const unit of units) {
            if (unit.hp <= 0 || unit.battleState === ZCUnitBattleState.Dead) continue;
            const start = this.starts.get(unit.id);
            const startX = start ? start.x : unit.freeX;
            const startY = start ? start.y : unit.freeY;
            const radius = context.effectiveDefinition(unit).bodyRadius * context.distanceScale;
            if (!this.indexUnitCells(unit, startX, startY, unit.freeX, unit.freeY, radius)) {
                this.wideUnits.push(unit);
            }
        }

        let kept = 0;
        for (const projectile of projectiles) {

            if (projectile.startedAt >= context.now) { projectiles[kept++] = projectile; continue; }
            const travelDt = Math.max(0, Math.min(dt, projectile.startedAt + projectile.durationSeconds - (context.now - dt)));
            const from = this.fromPoint;
            const to = this.toPoint;
            from.x = projectile.x; from.y = projectile.y;
            to.x = from.x + projectile.velocityX * travelDt;
            to.y = from.y + projectile.velocityY * travelDt;
            projectile.previousX = from.x; projectile.previousY = from.y;

            const arc = projectile.arcOffset ?? 0;
            if (arc !== 0 && travelDt > 0) {
                const arcSpeed = Math.hypot(projectile.velocityX, projectile.velocityY);
                const aimSpan = Math.hypot(projectile.toX - projectile.fromX, projectile.toY - projectile.fromY);
                const aimSeconds = arcSpeed > 0 && aimSpan > 0
                    ? Math.min(aimSpan / arcSpeed, projectile.durationSeconds)
                    : projectile.durationSeconds;
                if (aimSeconds > 0) {
                    const agePrev = Math.max(0, (context.now - travelDt) - projectile.startedAt);
                    const ageNow = Math.max(0, context.now - projectile.startedAt);
                    const flownPrev = Math.min(1, agePrev / aimSeconds);
                    const flownNow = Math.min(1, ageNow / aimSeconds);
                    const shift = (Math.sin(Math.PI * flownNow) - Math.sin(Math.PI * flownPrev)) * arc;
                    if (shift !== 0) {

                        const inv = arcSpeed > 0 ? 1 / arcSpeed : 0;
                        to.x += -projectile.velocityY * inv * shift;
                        to.y += projectile.velocityX * inv * shift;
                    }
                }
            }

            if (projectile.ignoresMidAirCollision === true) {
                projectile.x = to.x; projectile.y = to.y;
                if (context.now + 1e-9 < projectile.startedAt + projectile.durationSeconds) {
                    projectiles[kept++] = projectile;
                } else {
                    this.settleProjectile(projectile, context);
                }
                continue;
            }

            this.candidates.clear();
            const indexed = this.collectCellCandidates(from.x, from.y, to.x, to.y, projectile.collisionRadius);
            const fallback = indexed ? this.wideUnits : units;
            for (const unit of fallback) this.candidates.add(unit);

            this.hitIds.clear();
            const knownIds = projectile.hitUnitIds;
            if (knownIds) for (let i = 0; i < knownIds.length; i++) this.hitIds.add(knownIds[i]);

            const fraction = travelDt / dt;
            if (context.allyPass && (projectile.allyHealPct ?? 0) > 0 && (projectile.allyHealLeft ?? 0) > 0) {
                this.healAllySweep(projectile, from, to, fraction, context);
            }
            let passed = 0;
            let consumed = false;

            while (true) {

                let first = Infinity;
                let bestId = Infinity;
                let bestUnit: ZCUnitState | null = null;
                let bestBodyRadius = 0;

                for (const unit of this.candidates) {
                    if (sameSide(context, unit.owner, projectile.owner) || unit.hp <= 0 || unit.battleState === ZCUnitBattleState.Dead) continue;
                    if (this.hitIds.has(unit.id)) continue;
                    const definition = context.effectiveDefinition(unit);
                    if (definition.flying && !projectile.canHitAir) continue;
                    const start = this.starts.get(unit.id);
                    const startX = start ? start.x : unit.freeX;
                    const startY = start ? start.y : unit.freeY;
                    const unitX = startX + (unit.freeX - startX) * fraction;
                    const unitY = startY + (unit.freeY - startY) * fraction;
                    const t = sweptCircleHitScalars(
                        (to.x - unitX) - (from.x - startX),
                        (to.y - unitY) - (from.y - startY),
                        from.x - startX,
                        from.y - startY,
                        projectile.collisionRadius + definition.bodyRadius * context.distanceScale,
                    );
                    if (t !== null && t >= passed && (t < first || (t === first && unit.id < bestId))) {
                        first = t;
                        bestId = unit.id;
                        bestUnit = unit;
                        bestBodyRadius = definition.bodyRadius;
                    }
                }

                let target: ZCCombatTarget | null = null;
                if (bestUnit) {
                    target = {
                        kind: ZCCombatTargetKind.Unit, id: bestUnit.id, x: bestUnit.freeX, y: bestUnit.freeY,
                        bodyRadius: bestBodyRadius, cardId: bestUnit.cardId,
                    };
                }

                this.structures.length = 0;
                context.structureTargets(projectile, from.x, from.y, to.x, to.y, this.structures);
                for (let index = 0; index < this.structures.length; index += 1) {
                    const structure = this.structures[index];
                    const t = sweptCircleHitScalars(
                        to.x - from.x, to.y - from.y,
                        from.x - structure.x, from.y - structure.y,
                        projectile.collisionRadius + structure.bodyRadius * context.distanceScale,
                    );
                    if (t !== null && t >= passed && t < first) { first = t; target = structure; }
                }

                if (target) {

                    projectile.x = target.x;
                    projectile.y = target.y;
                    context.hit(projectile, target);
                    if (target.kind === ZCCombatTargetKind.Unit && (projectile.remainingPierces ?? 0) > 0) {
                        this.hitIds.add(target.id);
                        const hitUnitIds = projectile.hitUnitIds ?? (projectile.hitUnitIds = []);
                        hitUnitIds.length = 0;
                        for (const id of this.hitIds) hitUnitIds.push(id);
                        projectile.remainingPierces = Math.max(0, (projectile.remainingPierces ?? 0) - 1);

                        const falloff = projectile.pierceFalloff ?? 0;
                        if (falloff > 0) {
                            projectile.baseDamage *= Math.max(0, 1 - Math.min(1, falloff));
                        }
                        passed = first;
                    } else {
                        consumed = true;
                        break;
                    }
                } else {
                    projectile.x = to.x; projectile.y = to.y;
                    break;
                }
            }
            if (!consumed && context.now + 1e-9 < projectile.startedAt + projectile.durationSeconds) {
                projectiles[kept++] = projectile;
            } else {
                this.settleProjectile(projectile, context);
            }
        }
        projectiles.length = kept;
    }

    private settleProjectile(projectile: ZCProjectileState, context: ZCProjectileContext): void {
        if (projectile.ignoresMidAirCollision === true) context.arrive?.(projectile);
        context.linger?.(projectile);
    }

    reset(): void {
        this.starts.clear();
        for (const bucket of this.cells.values()) bucket.length = 0;
        this.cells.clear();
        this.bucketPool.length = 0;
        this.candidates.clear();
        this.hitIds.clear();
        this.allyIds.clear();
        this.wideUnits.length = 0;
        this.structures.length = 0;
        this.step = 0;
    }

    private healAllySweep(projectile: ZCProjectileState, from: Point, to: Point,
        fraction: number, context: ZCProjectileContext): void {
        const pass = context.allyPass;
        if (!pass) return;
        this.allyIds.clear();
        const known = projectile.allyHealIds;
        if (known) for (let i = 0; i < known.length; i++) this.allyIds.add(known[i]);
        let left = projectile.allyHealLeft ?? 0;
        for (const unit of this.candidates) {
            if (left <= 0) break;
            if (unit.owner !== projectile.owner) continue;
            if (unit.id === projectile.sourceUnitId) continue;
            if (unit.hp <= 0 || unit.battleState === ZCUnitBattleState.Dead) continue;
            if (this.allyIds.has(unit.id)) continue;
            const definition = context.effectiveDefinition(unit);

            const start = this.starts.get(unit.id);
            const startX = start ? start.x : unit.freeX;
            const startY = start ? start.y : unit.freeY;
            const unitX = startX + (unit.freeX - startX) * fraction;
            const unitY = startY + (unit.freeY - startY) * fraction;
            const contact = sweptCircleHitScalars(
                (to.x - unitX) - (from.x - startX),
                (to.y - unitY) - (from.y - startY),
                from.x - startX,
                from.y - startY,
                projectile.collisionRadius + definition.bodyRadius * context.distanceScale,
            );
            if (contact === null) continue;
            this.allyIds.add(unit.id);
            const ids = projectile.allyHealIds ?? (projectile.allyHealIds = []);
            ids.push(unit.id);
            left -= 1;
            projectile.allyHealLeft = left;
            pass(projectile, unit);
        }
    }

    private cellBounds(x1: number, y1: number, x2: number, y2: number, radius: number): boolean {
        const minX = Math.floor((Math.min(x1, x2) - radius) / this.cellSize);
        const maxX = Math.floor((Math.max(x1, x2) + radius) / this.cellSize);
        const minY = Math.floor((Math.min(y1, y2) - radius) / this.cellSize);
        const maxY = Math.floor((Math.max(y1, y2) + radius) / this.cellSize);
        if (!Number.isSafeInteger(minX) || !Number.isSafeInteger(maxX)
            || !Number.isSafeInteger(minY) || !Number.isSafeInteger(maxY)) return false;
        if ((maxX - minX + 1) * (maxY - minY + 1) > 4096) return false;

        if (minX < -32768 || maxX > 32767 || minY < -32768 || maxY > 32767) return false;
        this.boundMinX = minX; this.boundMaxX = maxX;
        this.boundMinY = minY; this.boundMaxY = maxY;
        return true;
    }

    private cellKey(x: number, y: number): number {
        return ((x & 0xffff) << 16) | (y & 0xffff);
    }

    private indexUnitCells(unit: ZCUnitState, x1: number, y1: number, x2: number, y2: number, radius: number): boolean {
        if (!this.cellBounds(x1, y1, x2, y2, radius)) return false;
        for (let x = this.boundMinX; x <= this.boundMaxX; x++) {
            for (let y = this.boundMinY; y <= this.boundMaxY; y++) {
                const key = this.cellKey(x, y);
                let bucket = this.cells.get(key);
                if (!bucket) {
                    bucket = this.bucketPool.pop();
                    if (!bucket) bucket = [];
                    this.cells.set(key, bucket);
                }
                bucket.push(unit);
            }
        }
        return true;
    }

    private collectCellCandidates(x1: number, y1: number, x2: number, y2: number, radius: number): boolean {
        if (!this.cellBounds(x1, y1, x2, y2, radius)) return false;
        for (let x = this.boundMinX; x <= this.boundMaxX; x++) {
            for (let y = this.boundMinY; y <= this.boundMaxY; y++) {
                const bucket = this.cells.get(this.cellKey(x, y));
                if (!bucket) continue;
                for (let i = 0; i < bucket.length; i++) this.candidates.add(bucket[i]);
            }
        }
        return true;
    }
}
