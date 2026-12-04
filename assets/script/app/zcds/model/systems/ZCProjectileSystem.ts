import { ZCCombatTargetKind, ZCUnitBattleState } from '../ZCGameTypes';
import { HEX_GRID_LOGICAL_ROW_STEP } from '../../../../core/hex/HexGridLayout';
import type { ZCCombatTarget, ZCProjectileState, ZCUnitState } from '../ZCGameTypes';
import type { IZCModelServices } from './ZCModelServices';

interface Point { x: number; y: number }

export interface ZCProjectileContext extends Pick<IZCModelServices, 'effectiveDefinition'> {
    now: number;
    units: readonly ZCUnitState[];
    distanceScale: number;
    /**
     * 本轮扫掠段（`from…to`）可能碰到的墙体/建筑，写进 `out`（调用方每轮清空）。
     * 一帧可能跨格，给多个候选，谁先被碰到由命中比例 `t` 最小者决定。
    */
    structureTargets(
        projectile: ZCProjectileState,
        fromX: number, fromY: number, toX: number, toY: number,
        out: ZCCombatTarget[],
    ): void;
    hit(projectile: ZCProjectileState, target: ZCCombatTarget): void;
    /**
     * 弹道本帧扫掠路径穿过己方单位时的回调；友军不参与碰撞与穿透消耗，由调用方按额度与去重表回血。
    */
    allyPass?(projectile: ZCProjectileState, unit: ZCUnitState): void;
    /**
     * 弹道本帧消失（命中或被丢弃）时的回调；可选，目前用于定格光束与导弹爆炸。*/
    linger?(projectile: ZCProjectileState): void;
    /**
     * 仅落点引爆弹体（ignoresMidAirCollision）抵达终点时刻的回调，用于在落点执行范围结算。
    */
    arrive?(projectile: ZCProjectileState): void;
}

/** 线段扫掠圆：返回首次接触的位置比例，双方重叠时返回 0。*/
export function sweptCircleHit(from: Point, to: Point, center: Point, radius: number): number | null {
    return sweptCircleHitScalars(to.x - from.x, to.y - from.y, from.x - center.x, from.y - center.y, radius);
}

/**
 * 零分配标量版：热路径直接调用，避免每个候选新建 3 个 Point。
 * 运算顺序与 `sweptCircleHit` 一致，保证浮点结果不变。
*/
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

/** 每局独占；空间网格先过滤候选，再做双方相对运动的连续碰撞。*/
export class ZCProjectileSystem {
    private step = 0;
    private readonly starts = new Map<number, Point & { step: number }>();
    /** 数值 key（zigzag + Cantor 配对，单射），替代原来的 `${x}:${y}` 字符串。*/
    private readonly cells = new Map<number, ZCUnitState[]>();
    /** 空桶回收池：每帧把上一帧的桶还回来复用，Map 只保留本帧活跃格子。*/
    private readonly bucketPool: ZCUnitState[][] = [];
    private readonly candidates = new Set<ZCUnitState>();
    /** 每弹道复用，替代 `new Set(projectile.hitUnitIds ?? [])`。*/
    private readonly hitIds = new Set<number>();
    /** 每弹道复用：这颗弹道已经治疗过的友军（`projectile.allyHealIds` 的临时镜像）。*/
    private readonly allyIds = new Set<number>();
    private readonly wideUnits: ZCUnitState[] = [];
    /** 每轮复用的结构候选（墙体 / 建筑），由 `context.structureTargets` 填。*/
    private readonly structures: ZCCombatTarget[] = [];
    private readonly cellSize = HEX_GRID_LOGICAL_ROW_STEP;

    // 每帧及每弹道复用的临时数据结构，避免热路径内存分配。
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
        // 手写短路扫描：去掉 `.some(箭头函数)` 每帧一个闭包 + 一次全量遍历。
        let hasActive = false;
        for (let i = 0; i < projectiles.length; i++) {
            if (projectiles[i].startedAt < context.now) { hasActive = true; break; }
        }
        if (!hasActive) return;

        this.wideUnits.length = 0;
        // 原来的实现只清空桶、不删 key，格子 key 会随单位移动无界增长；这里清空 Map 并回收桶。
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
            // 出手发生在当前步的末端，新子弹从下一逻辑步开始飞行。
            if (projectile.startedAt >= context.now) { projectiles[kept++] = projectile; continue; }
            const travelDt = Math.max(0, Math.min(dt, projectile.startedAt + projectile.durationSeconds - (context.now - dt)));
            const from = this.fromPoint;
            const to = this.toPoint;
            from.x = projectile.x; from.y = projectile.y;
            to.x = from.x + projectile.velocityX * travelDt;
            to.y = from.y + projectile.velocityY * travelDt;
            projectile.previousX = from.x; projectile.previousY = from.y;

            //  弧线弹道（追踪导弹 101003）。
            //
            //  这条弧线原来只在视图里（`ZCCombatEffectView` 按 `sin(π·flown) × arcOffset`
            //  把节点横推），逻辑弹道仍是一条直线 ⇒ 画面上那颗导弹与判定用的线段最多差
            //  `arcOffset` 那么远。原话「提前接触到其他目标也会触发伤害和爆炸（同时销毁
            //  子弹，就不会继续往后移动了）」—— 他看到的正是「导弹明明擦过这只怪、却不炸还
            //  继续飞」，因为判定线在弧线的旁边。
            //
            //  现在把同一个位移折进逻辑弹道：每步只平移本拍的增量
            //  `sin(π·t_now) − sin(π·t_prev)`，累加后的轨迹就是那条 `sin` 弧，端点仍精确落在
            //  `to`（t=1 时 sin(π)=0，增量的总和正好归零）。这样「擦到谁就炸谁」自动成立，
            //  命中 / 溅射 / 爆炸 / 销毁全部走原有的 `hit` → `consumed` 那条链。
 //   `flown` 的分母（瞄准段秒数）= `距离(from→to) ÷ 速度`，再按寿命封顶 ——
            //  不能用 `durationSeconds`：寿命多了「打空续飞」那一截
            //  （`ZC_PROJECTILE_MISS_DISTANCE`），拿整条寿命当分母会把弧线整条拉长、
            //  导弹到瞄准点时只走了 0.4 进度，正好横在最大偏移处飘出去（看着像脱靶）。
            //  命中判定的整段扫掠也吃这条弧线，所以「擦到谁就炸谁」与画面同源。
            //  缺省 `arcOffset` 不存在 ⇒ 整段不执行，其余弹道逐字不变。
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
                        //  横向 = 弹道方向逆时针 90°（与视图那条 `perpX/perpY` 同一个方向约定）。
                        const inv = arcSpeed > 0 ? 1 / arcSpeed : 0;
                        to.x += -projectile.velocityY * inv * shift;
                        to.y += projectile.velocityX * inv * shift;
                    }
                }
            }

            // 仅落点引爆弹体跳过中途单位、墙体与建筑碰撞扫掠，抵达终点后经 settleProjectile 先触发 arrive 结算再触发 linger 表现。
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

            // 复用成员 Set，替代每弹道 new Set(...)（以及 `?? []` 的空数组）。
            this.hitIds.clear();
            const knownIds = projectile.hitUnitIds;
            if (knownIds) for (let i = 0; i < knownIds.length; i++) this.hitIds.add(knownIds[i]);

            const fraction = travelDt / dt; // 提前在循环外计算时间比例；优先处理穿过己方单位的回血逻辑，不消耗敌军穿透次数。
            if (context.allyPass && (projectile.allyHealPct ?? 0) > 0 && (projectile.allyHealLeft ?? 0) > 0) {
                this.healAllySweep(projectile, from, to, fraction, context);
            }
            let passed = 0;
            let consumed = false;
            // 穿透只消耗命中名额；本拍剩余的飞行段仍须结算，最后一拍也不能跳过。
            while (true) {
                // 循环里只记标量/引用，最终命中时再构造一次 target 对象。
                // 原实现每找到一个更优候选就 new 一个 target，绝大多数立刻被丢弃。
                let first = Infinity;
                let bestId = Infinity;
                let bestUnit: ZCUnitState | null = null;
                let bestBodyRadius = 0;

                for (const unit of this.candidates) {
                    if (unit.owner === projectile.owner || unit.hp <= 0 || unit.battleState === ZCUnitBattleState.Dead) continue;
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
                // 保留每轮重新查询：hit 可能破墙，结构目标会在同拍内变化，不能提到 while 外。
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
                    // 光柱与弹体末端对齐目标模型中心。
                    projectile.x = target.x;
                    projectile.y = target.y;
                    context.hit(projectile, target);
                    if (target.kind === ZCCombatTargetKind.Unit && (projectile.remainingPierces ?? 0) > 0) {
                        this.hitIds.add(target.id);
                        const hitUnitIds = projectile.hitUnitIds ?? (projectile.hitUnitIds = []);
                        hitUnitIds.length = 0;
                        for (const id of this.hitIds) hitUnitIds.push(id);
                        projectile.remainingPierces = Math.max(0, (projectile.remainingPierces ?? 0) - 1);
                        // 穿透衰减：每穿透一个目标，后续伤害按比例递减。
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

    /**
     * 弹体唯一回收出口：统一处理命中消耗、寿命到期与抵达落点三条路径，
     * 确保先执行 arrive 结算再触发 linger 表现，避免重复定格或漏掉渐隐。
     */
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

    /**
     * 为本帧扫掠经过的己方单位依次回血。
     * 排除施法者本人、按 allyHealIds 对同弹道同单位去重，并在 allyHealLeft 耗尽时停止。
    */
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
            //  与敌军扫掠同一套插值：单位在这一帧内是连续移动的，用帧末位置会让擦边判定偏一格。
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

    /** 计算并缓存本帧格子范围；用 4 个标量判断替代 `[...].every(...)` 的临时数组。*/
    private cellBounds(x1: number, y1: number, x2: number, y2: number, radius: number): boolean {
        const minX = Math.floor((Math.min(x1, x2) - radius) / this.cellSize);
        const maxX = Math.floor((Math.max(x1, x2) + radius) / this.cellSize);
        const minY = Math.floor((Math.min(y1, y2) - radius) / this.cellSize);
        const maxY = Math.floor((Math.max(y1, y2) + radius) / this.cellSize);
        if (!Number.isSafeInteger(minX) || !Number.isSafeInteger(maxX)
            || !Number.isSafeInteger(minY) || !Number.isSafeInteger(maxY)) return false;
        if ((maxX - minX + 1) * (maxY - minY + 1) > 4096) return false;
        // 位打包要求格坐标落在 int16 内；越界则回退成全量候选（命中结果与索引路径一致）。
        if (minX < -32768 || maxX > 32767 || minY < -32768 || maxY > 32767) return false;
        this.boundMinX = minX; this.boundMaxX = maxX;
        this.boundMinY = minY; this.boundMaxY = maxY;
        return true;
    }

    /**
     * 两个 int16 格坐标打包进一个 int32：结果恒为 V8 小整数（Smi），不产生堆对象。
     * 用位运算而非算术乘除，避免 / 的结果被装箱成 HeapNumber 制造 GC 垃圾。
    */
    private cellKey(x: number, y: number): number {
        return ((x & 0xffff) << 16) | (y & 0xffff);
    }

    /** 索引阶段：把单位放进它扫过的每个格子。内联双层循环，零闭包、零字符串。*/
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

    /** 候选阶段：把弹道扫过格子里的单位收进 candidates。桶不存在时直接跳过，不再 `?? []`。*/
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
