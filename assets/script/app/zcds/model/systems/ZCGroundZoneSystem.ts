import { ZCCombatEventType } from '../ZCCombatCatalog';
import { ZCCombatAudioCue, ZCDamageSourceKind, ZCUnitBattleState } from '../ZCGameTypes';
import { zcEffectDurationOf } from '../ZCEffectCatalog';
import type { ZCFloatText, ZCGroundZoneState, ZCSnapshot, ZCUnitState } from '../ZCGameTypes';
import {
    ZC_BULLET_RAIN_ORIGIN_LIFT_PX, ZC_BULLET_RAIN_SHOT_INTERVAL_SECONDS,
    zcBulletDropHeightOf, zcBulletFlyArcPx, zcBulletFlySecondsFor, zcBulletRainFieldsAt,
    zcBulletRainImpactAt, zcBulletRainStyleOf, ZCBulletRainChannel,
} from '../ZCProjectileDropCurve';
import type { ZCStatusApplyOptions, ZCStatusSystemSnapshot } from '../ZCStatusEffect';
import type { IZCModelServices } from './ZCModelServices';

/** 判定形状只关心这几列，抽出签名好测。*/
type IZCZoneShape = Pick<ZCGroundZoneState,
    'x' | 'y' | 'radius' | 'rectHalfLength' | 'rectHalfHeight' | 'angleDegrees'>;

/**
 * 区域是否覆盖世界坐标 (x, y)：圆用半径，矩形用半长/半宽（rectHalfHeight > 0 才启用）。
 * 有 angleDegrees 时先把点转回区域本地系；旋转只对矩形有意义。
*/
export function zcGroundZoneReaches(zone: IZCZoneShape, x: number, y: number): boolean {
    const halfHeight = zone.rectHalfHeight ?? 0;
    if (halfHeight > 0) {
        const halfLength = (zone.rectHalfLength ?? 0) > 0 ? (zone.rectHalfLength as number) : zone.radius;
        let dx = x - zone.x;
        let dy = y - zone.y;
        const radians = (zone.angleDegrees ?? 0) * Math.PI / 180;
        if (radians !== 0) {
            //  逆时针旋转 `-angle`：cos(-a)=cos a，sin(-a)=-sin a。
            const cos = Math.cos(radians);
            const sin = Math.sin(radians);
            const localX = dx * cos + dy * sin;
            const localY = -dx * sin + dy * cos;
            dx = localX;
            dy = localY;
        }
        return Math.abs(dx) <= halfLength && Math.abs(dy) <= halfHeight;
    }
    return Math.hypot(zone.x - x, zone.y - y) <= zone.radius;
}

/**
 * 粗筛半径（走 unitsInRadius(hexId, radiusHex)）。矩形取外接圆半径，
 * 粗筛只保证别漏人，真正的形状由 zcGroundZoneReaches 收口。
*/
export function zcGroundZoneBroadRadius(zone: IZCZoneShape): number {
    const halfHeight = zone.rectHalfHeight ?? 0;
    if (!(halfHeight > 0)) return zone.radius;
    const halfLength = (zone.rectHalfLength ?? 0) > 0 ? (zone.rectHalfLength as number) : zone.radius;
    return Math.hypot(halfLength, halfHeight);
}

export interface IZCGroundZoneContext extends Pick<IZCModelServices, 'unitPosition' | 'damageUnit'> {
    readonly hexStep: number;
    hexIdAt(x: number, y: number): number | null;
    unitsInRadius(hexId: number, radiusHex: number): ZCUnitState[];
    ensureSlowStatus(id: string, speedPct: number, durationSeconds: number): void;
    applyStatus(unit: ZCUnitState, id: string, options: ZCStatusApplyOptions): void;
    exportStatusEffects(): ZCStatusSystemSnapshot | undefined;
    /**
     * 确定性概率掷骰（0 到 1，用于麻痹等概率判定），缺省上下文按未命中处理。
    */
    random?(): number;
    /**
     * 区域伤害的吸血回调：把「源单位 + 这一跳实际掉血」丢回模型，比例与普攻同源。
     * hitText 为 damageUnit 返回值（0 或 null 不回血）。可选，缺了只是不吸血。
    */
    lifestealFromHit?(sourceUnitId: number, hitText: ZCFloatText | null): void;
    /**
     * 按单位编号查询目标位置（用于两段式追踪移动）；缺省上下文直接原地转入冲刺阶段。
    */
    unitById?(id: number): ZCUnitState | undefined;
    /**
     * 强制位移回调（世界像素增量，用于飓风牵引），与状态系统共用模型位移通道；缺省不执行牵引。
    */
    displaceUnit?(unit: ZCUnitState, dx: number, dy: number): void;
    /** 表值到世界坐标的缩放比例（用于牵引最小距离换算），缺省按 1 处理。*/
    combatDistanceScale?: number;
}

/**
 * 赶路档播放的骨架动画名。`魔术师召唤鹿` 骨架只有 idle/move/attack，`move` 就是那段走。
 * 名字写死在这里，因为 skillParamJson 只装数值。
*/
const ZONE_APPROACH_ANIMATION = 'move';
/**
 * 追踪快档阶段的骨架动画名（move），与慢档接近阶段共用移动动画；
 * 仅配置了 zoneApproachSpeed 的技能轨道会进入该追击分支。
*/
const ZONE_SPRINT_ANIMATION = 'move';

/**
 * 追踪弹原目标失效后的重索敌半径（世界像素），实际取该值与 sprintRange 的较大者。
*/
const ZONE_RETARGET_RANGE = 600;

/**
 * 朝向翻转滞回余弦死区（与单位视图保持一致），避免正上或正下方向移动时左右频繁抖动。
*/
const ZONE_FACING_HYSTERESIS_COS = 0.15;

/**
 * 随机游走每段转向角度（弧度，约 60 度），配合转向周期与正负翻转形成蛇形路径。
*/
const ZC_ZONE_WANDER_SWING_RADIANS = Math.PI / 3;

type IZCGroundZoneStepState = Pick<ZCSnapshot,
    'elapsedSeconds' | 'groundZones' | 'combatEvents' | 'nextCombatEventId' | 'statusEffects'>;

/** 持续区域只处理已创建的 zone；模型保留技能出手与创建 zone 的编排。*/
export class ZCGroundZoneSystem {
    static tick(state: IZCGroundZoneStepState, dt: number, context: IZCGroundZoneContext): void {
        const zones = state.groundZones;
        if (!zones.length) return;
        const now = state.elapsedSeconds;
        // 原地压缩（write 索引）复用现有数组，避免每逻辑步新建 keep 数组产生 GC；
        // write 恒 <= read，写入的都是已处理槽位，不会覆盖尚未读取的元素。
        let write = 0;
        for (let read = 0; read < zones.length; read++) {
            const zone = zones[read];
            // 追踪推进：返回 true = 位移由追踪接管，不能再按 moveVelocity 推一遍。
            const chased = this.advanceChase(zone, dt, now, context);
            if (!chased) {
                // 随机游走：换方向后写回 moveVelocity，位移统一在下方推进。
                this.advanceWander(zone, now, context, dt);
                // 移动区域：先推进位置再结算当前波次，避免伤害落后一帧。
                const vx = zone.moveVelocityX ?? 0;
                const vy = zone.moveVelocityY ?? 0;
                if (vx !== 0 || vy !== 0) {
                    zone.x += vx * dt;
                    zone.y += vy * dt;
                }
            }
            // 投掷段到点落地：飞满后归零速度，剩余时间转为原地停留。
            this.settleFlight(state, zone, dt);
            // 读秒：赶路阶段不读秒，提速后才开始读秒。
            const approaching = this.isApproaching(zone);
            if (!approaching) zone.remainingSeconds -= dt;
            // 跟随本体光环：每帧将圆心对齐施法者位置。
            this.followCaster(zone, context);
            // 牵引：在圆心位置确定后计算对周围敌人的牵引位移。
            this.pullEnemies(zone, dt, context);
            // 根据本帧位移方向更新左右朝向标记，由 syncHoldVisual 透传给表现层。
            this.updateFacing(zone);
            // 整段持有视觉：将持续事件同步至新坐标。
            this.syncHoldVisual(state, zone);
            // 触碰触发：敌方踩进 contactRadius 时触发触碰伤害，并在同帧引爆。
            if (this.resolveContact(state, zone, context)) zone.remainingSeconds = 0;
            const maxHits = zone.maxHits ?? 0;
            while (!approaching && zone.wavesLeft > 0 && now >= zone.nextWaveAt) {
                this.resolveWave(state, zone, context);
                zone.wavesLeft -= 1;
                zone.nextWaveAt += zone.waveInterval;
                // 命中名额打满即提前消散。
                if (maxHits > 0 && zone.hitUnitIds && zone.hitUnitIds.length >= maxHits) {
                    zone.remainingSeconds = 0;
                    break;
                }
            }
            if (zone.remainingSeconds > 0.0001) {
                zones[write++] = zone;
            } else {
                // 区域消散：同步清除长效事件，触发到期爆炸表现与结算。
                this.dropHoldVisual(state, zone);
                const detonate = zone.expireRequiresContact !== true || zone.contactTriggered === true;
                if (detonate) this.pushExpireVisual(state, zone);
                if (detonate && (zone.expireDamage ?? 0) > 0) this.resolveExpiry(state, zone, context);
            }
        }
        zones.length = write;
    }

    /**
     * 推进投掷段读秒：飞满时长后清零移动速度并切换为地面常驻陷阱表现；
     * flightSeconds 缺省或为 0 时不执行。
     */
    private static settleFlight(state: IZCGroundZoneStepState, zone: ZCGroundZoneState, dt: number): void {
        const left = zone.flightSeconds;
        if (left === undefined || !(left > 0)) return;
        const next = left - dt;
        // 抛掷弧线抬升：逻辑位移保持地面直线，表现层的竖直抬升按抛物线 4h 乘以 p 乘以 (1 减 p) 计算。
        const arc = Math.max(0, zone.flightArcPx ?? 0);
        const total = Math.max(1e-6, zone.flightTotalSeconds ?? 0);
        if (arc > 0) {
            const progress = Math.min(1, Math.max(0, 1 - Math.max(0, next) / total));
            zone.visualLiftPx = Math.round(arc * 4 * progress * (1 - progress));
        }
        if (next > 0.0001) {
            zone.flightSeconds = next;
            return;
        }
        zone.flightSeconds = 0;
        zone.moveVelocityX = 0;
        zone.moveVelocityY = 0;
        //  落地把抬升清掉：留着的话常驻陷阱会飘在半空。
        if (arc > 0) zone.visualLiftPx = undefined;
        // 投掷落地后清除飞行朝向角，避免常驻陷阱保持倾斜角度。
        zone.angleDegrees = undefined;
        // 落地切换表现：立即结束飞行段持有事件并清除编号，使同帧 syncHoldVisual 按常驻路径重建。
        if (zone.flightVisualPath === undefined && zone.visualEventId === undefined) return;
        const live = zone.visualEventId === undefined
            ? undefined : state.combatEvents.find((event) => event.id === zone.visualEventId);
        if (live) {
            live.durationSeconds = Math.max(0, state.elapsedSeconds - live.startedAt);
        }
        zone.visualEventId = undefined;
        zone.flightVisualPath = undefined;
    }

    /**
     * 推进两段式追踪弹：慢档以 approachSpeed 追击不结算，进入 sprintRange 切快档并按波次结算。
     * 返回 true 表示位移已在本方法内推进。
    */
    private static advanceChase(
        zone: ZCGroundZoneState,
        dt: number,
        now: number,
        context: IZCGroundZoneContext,
    ): boolean {
        const slowSpeed = Math.max(0, zone.approachSpeed ?? 0);
        if (!(slowSpeed > 0)) return false;
        // 累计接近阶段实际追击耗时，供落地交还游走时从总寿命中扣除。
        zone.approachSeconds = (zone.approachSeconds ?? 0) + dt;
        // 若接近阶段已耗尽全部寿命则直接落地，避免无止境追击无法结束。
        if (zone.arriveWander === true && zone.approachSeconds >= zone.remainingSeconds) {
            this.releaseToWander(zone, now);
            return false;
        }

        // 目标：原目标存活则继续追踪，失效则重选最近敌人。
        let target: ZCUnitState | undefined;
        if (zone.approachTargetId !== undefined && context.unitById) {
            target = context.unitById(zone.approachTargetId);
        }
        if (!this.isChaseable(target)) {
            target = this.nearestChaseTarget(zone, context);
            zone.approachTargetId = target ? target.id : undefined;
        }
        // 记录目标最后已知坐标，目标丢失后继续朝该坐标飞行。
        if (target) {
            const known = context.unitPosition(target);
            zone.chaseGoalX = known.x;
            zone.chaseGoalY = known.y;
        }

        // 档位：切快档只发生一次，之后 sprinting 恒为 true。
        let fast = zone.sprinting === true;
        zone.visualAnimation = fast ? ZONE_SPRINT_ANIMATION : ZONE_APPROACH_ANIMATION;

        if (!target) {
            // 无可追击的活目标时，先飞向最后已知坐标 chaseGoalX/Y，抵达后再按技能逻辑收尾。
            const goalX = zone.chaseGoalX;
            const goalY = zone.chaseGoalY;
            // 仅配置了接近速度的投送段需回落 approachSpeed，避免速度取 0 原地停滞。
            const chaseSpeed = Math.max(0, zone.sprintSpeed ?? 0) || slowSpeed;
            const goalDx = goalX === undefined ? 0 : goalX - zone.x;
            const goalDy = goalY === undefined ? 0 : goalY - zone.y;
            const goalDistance = Math.hypot(goalDx, goalDy);
            if (goalX !== undefined && goalY !== undefined
                && goalDistance > Math.max(0, zone.sprintRange ?? 0)) {
                // 仍在飞往最后已知坐标期间保持追踪态，对 arriveWander 区域不提前提速或读秒。
                if (zone.arriveWander !== true && !fast) {
                    fast = true;
                    this.enterSprint(zone, now);
                    zone.visualAnimation = ZONE_SPRINT_ANIMATION;
                }
                const nx = goalDx / goalDistance;
                const ny = goalDy / goalDistance;
                const step = Math.min(chaseSpeed * dt, goalDistance);
                zone.moveVelocityX = nx * chaseSpeed;
                zone.moveVelocityY = ny * chaseSpeed;
                zone.x += nx * step;
                zone.y += ny * step;
                return true;
            }
            // 抵达最后已知坐标后交还随机游走，继续结算剩余波次。
            if (zone.arriveWander === true) {
                this.releaseToWander(zone, now);
                return false;
            }
            //  连最后坐标都没有（出生就没目标）或已经飞到旧坐标：沿当前速度方向继续移动直至自然到期。
            const vx = zone.moveVelocityX ?? 0;
            const vy = zone.moveVelocityY ?? 0;
            const length = Math.hypot(vx, vy);
            const dirX = length > 1e-9 ? vx / length : 1;
            const dirY = length > 1e-9 ? vy / length : 0;
            if (!fast) {
                fast = true;
                this.enterSprint(zone, now);
                zone.visualAnimation = ZONE_SPRINT_ANIMATION;
            }
            const speed = chaseSpeed;
            zone.moveVelocityX = dirX * speed;
            zone.moveVelocityY = dirY * speed;
            zone.x += dirX * speed * dt;
            zone.y += dirY * speed * dt;
            return true;
        }

        const goal = context.unitPosition(target);
        const dx = goal.x - zone.x;
        const dy = goal.y - zone.y;
        const distance = Math.hypot(dx, dy);
        if (!fast && distance <= Math.max(0, zone.sprintRange ?? 0)) {
            if (zone.arriveWander === true) {
                this.releaseToWander(zone, now);
                return false;
            }
            fast = true;
            this.enterSprint(zone, now);
            zone.visualAnimation = ZONE_SPRINT_ANIMATION;
        }
        //  快档速度同样不许掉到 0（见上面「没有可追的活目标」那段）：`sprintSpeed` 缺省时
        //  退回慢档速度，否则追到目标那一刻会「贴上去就定住」。
        const speed = fast ? (Math.max(0, zone.sprintSpeed ?? 0) || slowSpeed) : slowSpeed;
        const nx = distance > 1e-9 ? dx / distance : 1;
        const ny = distance > 1e-9 ? dy / distance : 0;
        zone.moveVelocityX = nx * speed;
        zone.moveVelocityY = ny * speed;
        const step = Math.min(speed * dt, distance);
        if (distance > 1e-9) {
            zone.x += nx * step;
            zone.y += ny * step;
        }
        return true;
    }

    /** 这个单位还值得追吗（活着、还没死透）。*/
    private static isChaseable(unit: ZCUnitState | undefined | null): unit is ZCUnitState {
        return !!unit && unit.hp > 0 && unit.battleState !== ZCUnitBattleState.Dead;
    }

    /**
     * 换目标：在区域当前位置附近找最近的活敌人，找不到返回 undefined。
     * 搜索半径取 max(sprintRange, ZONE_RETARGET_RANGE)。
    */
    private static nearestChaseTarget(
        zone: ZCGroundZoneState,
        context: IZCGroundZoneContext,
    ): ZCUnitState | undefined {
        if (!(context.hexStep > 0)) return undefined;
        const hexId = context.hexIdAt(zone.x, zone.y);
        if (hexId === null) return undefined;
        const range = Math.max(0, zone.sprintRange ?? 0) || ZONE_RETARGET_RANGE;
        const radiusHex = Math.ceil(Math.max(range, ZONE_RETARGET_RANGE) / context.hexStep) + 1;
        let best: ZCUnitState | undefined;
        let bestDistance = Infinity;
        for (const candidate of context.unitsInRadius(hexId, radiusHex)) {
            if (candidate.owner === zone.owner || !this.isChaseable(candidate)) continue;
            const pos = context.unitPosition(candidate);
            const distance = Math.hypot(pos.x - zone.x, pos.y - zone.y);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = candidate;
            }
        }
        return best;
    }

    /** 现在是不是还在慢档赶路（配了追踪且尚未提速）。*/
    private static isApproaching(zone: ZCGroundZoneState): boolean {
        return Math.max(0, zone.approachSpeed ?? 0) > 0 && zone.sprinting !== true;
    }

    /**
     * 根据本帧移动方向更新左右镜像朝向（正前方为正 X，采用 0.15 余弦滞回死区）。
     * 速度为 0 时保持当前朝向，不修改角度旋转属性。
    */
    private static updateFacing(zone: ZCGroundZoneState): void {
        const vx = zone.moveVelocityX ?? 0;
        const vy = zone.moveVelocityY ?? 0;
        const speed = Math.hypot(vx, vy);
        if (!(speed > 1e-6)) return;
        const cos = vx / speed;
        if (cos < -ZONE_FACING_HYSTERESIS_COS) zone.facingLeft = true;
        else if (cos > ZONE_FACING_HYSTERESIS_COS) zone.facingLeft = false;
    }

    /**
     * 切入快档结算阶段：重置 nextWaveAt 为当前时刻，防止切换首帧把慢档期间未结算的波次一次性打出。
    */
    private static enterSprint(zone: ZCGroundZoneState, now: number): void {
        zone.sprinting = true;
        zone.nextWaveAt = now;
    }

    /**
     * 到点后把移动权交还随机游走：扣除接近阶段已耗寿命，按剩余寿命重算波次，
     * 清空接近与冲刺速度，重置下一波计时。sprinting 保持 true，读档后不会退回接近阶段。
    */
    private static releaseToWander(zone: ZCGroundZoneState, now: number): void {
        const travelled = Math.max(0, zone.approachSeconds ?? 0);
        if (travelled > 0) {
            zone.remainingSeconds = Math.max(0, zone.remainingSeconds - travelled);
            const interval = Math.max(0.05, zone.waveInterval);
            zone.wavesLeft = Math.max(0, Math.round(zone.remainingSeconds / interval));
        }
        this.enterSprint(zone, now);
        zone.approachSpeed = undefined;
        zone.approachTargetId = undefined;
        zone.sprintSpeed = undefined;
        //  「最后已知坐标」也要一起清：留着它，游走接管后一旦再走一次 `advanceChase`
        //  （比如读档回来 `approachSpeed` 又被写回）就会朝那个旧点飞回去。
        zone.chaseGoalX = undefined;
        zone.chaseGoalY = undefined;
        zone.visualAnimation = undefined;
        zone.moveVelocityX = 0;
        zone.moveVelocityY = 0;
    }

    /**
     * 跟随本体：圆心拍回施法者坐标；给了 followForward 就落到「本体 + 朝向前移」，
     * 同时刷新 angleDegrees。施法者阵亡或缺 unitById 时保持最后位置，剩余波次照常打完。
    */
    private static followCaster(zone: ZCGroundZoneState, context: IZCGroundZoneContext): void {
        const unitId = zone.followUnitId;
        if (unitId === undefined || !context.unitById) return;
        const caster = context.unitById(unitId);
        if (!caster || caster.battleState === ZCUnitBattleState.Dead || caster.hp <= 0) return;
        const pos = context.unitPosition(caster);
        const forward = Math.max(0, zone.followForward ?? 0);
        if (!(forward > 0)) {
            zone.x = pos.x;
            zone.y = pos.y;
            return;
        }
        const radians = caster.facingRadians;
        zone.x = pos.x + Math.cos(radians) * forward;
        zone.y = pos.y + Math.sin(radians) * forward;
        zone.angleDegrees = radians * 180 / Math.PI;
    }

    /** 随机游走：定期更新朝向写入 moveVelocityX/Y。*/
    /**
     * 推进随机游走朝向并写回 moveVelocity：连续积分转向角，每个转向周期翻转角速度方向，形成蛇形路径。
     * wanderSpeed 为 0 时跳过；首帧只确定初始方向。
    */
    private static advanceWander(zone: ZCGroundZoneState, now: number,
        context: IZCGroundZoneContext, dt: number): void {
        const speed = Math.max(0, zone.wanderSpeed ?? 0);
        if (!(speed > 0)) return;
        const turnSeconds = Math.max(0.05, zone.wanderTurnSeconds ?? 1);
        // 首帧确定初始随机朝向，本帧暂不叠加角速度。
        if (zone.wanderAngleRadians === undefined) {
            const rnd = context.random ? context.random() : 0;
            zone.wanderAngleRadians = rnd * Math.PI * 2;
            zone.wanderTurnRate = ZC_ZONE_WANDER_SWING_RADIANS / turnSeconds;
            zone.wanderNextTurnAt = now + turnSeconds;
            zone.moveVelocityX = Math.cos(zone.wanderAngleRadians) * speed;
            zone.moveVelocityY = Math.sin(zone.wanderAngleRadians) * speed;
            return;
        }
        // 到达转向周期时翻转角速度符号，形成左右对称摆动。
        let rate = zone.wanderTurnRate;
        if (rate === undefined) {
            rate = ZC_ZONE_WANDER_SWING_RADIANS / turnSeconds;
        } else if (zone.wanderNextTurnAt === undefined || now >= zone.wanderNextTurnAt) {
            rate = -rate;
            zone.wanderNextTurnAt = now + turnSeconds;
        }
        zone.wanderTurnRate = rate;
        zone.wanderAngleRadians = (zone.wanderAngleRadians as number) + rate * dt;
        const angle = zone.wanderAngleRadians;
        zone.moveVelocityX = Math.cos(angle) * speed;
        zone.moveVelocityY = Math.sin(angle) * speed;
    }

    /** 牵引：将范围内的存活敌方单位向区域中心牵引。*/
    private static pullEnemies(zone: ZCGroundZoneState, dt: number,
        context: IZCGroundZoneContext): void {
        const speed = Math.max(0, zone.pullSpeed ?? 0);
        const range = Math.max(0, zone.pullRadius ?? 0);
        if (!(speed > 0) || !(range > 0) || !context.displaceUnit) return;
        const hexId = context.hexIdAt(zone.x, zone.y);
        if (hexId === null) return;
        const radiusHex = Math.ceil(range / context.hexStep) + 1;
        const minimum = 20 * Math.max(0, context.combatDistanceScale ?? 1);
        for (const target of context.unitsInRadius(hexId, radiusHex)) {
            if (target.owner === zone.owner || target.battleState === ZCUnitBattleState.Dead || target.hp <= 0) continue;
            const pos = context.unitPosition(target);
            const dx = zone.x - pos.x;
            const dy = zone.y - pos.y;
            const current = Math.hypot(dx, dy);
            if (current <= 1e-9 || current < minimum || current > range) continue;
            const step = Math.min(speed * dt, current - minimum);
            context.displaceUnit(target, dx / current * step, dy / current * step);
        }
    }

    /**
     * 同步区域整段持有表现事件的位置、缩放、染色与朝向；
     * 若事件被外部移除或快照恢复后失效则自动重建。
    */
    private static syncHoldVisual(state: IZCGroundZoneStepState, zone: ZCGroundZoneState): void {
        // 飞行段优先使用 flightVisualPath，落地清空该字段后自动切换为常驻 effectPrefabPath。
        const flying = (zone.flightSeconds ?? 0) > 0.0001;
        const holdPath = (flying ? (zone.flightVisualPath ?? zone.effectPrefabPath) : zone.effectPrefabPath);
        if (!zone.holdVisual || !holdPath) return;
        if (!(zone.remainingSeconds > 0.0001)) return;
        if (zone.visualEventId !== undefined) {
            const live = state.combatEvents.find((event) => event.id === zone.visualEventId);
            if (live) {
                live.fromX = zone.x; live.toX = zone.x;
                live.fromY = zone.y; live.toY = zone.y;
                //  朝向与抬升也跟着区域走：区域本身不转向，但快照还原 / 事件重建之后必须一致。
                live.angleDegrees = zone.angleDegrees;
                // 每帧同步左右镜像状态，undefined 表示不翻转。
                live.flipX = zone.facingLeft;
                live.visualLiftPx = zone.visualLiftPx;
                //  接近段可能走好几秒，而事件出生时的时长只有「冲刺 durationSeconds」——
                //  不续的话小鹿会在半路（2 秒后）凭空消失。每帧续成「已活时间 + 区域剩余」，
                //  两边就永远同拍到期（区域散掉时 `dropHoldVisual` 还会兜一次底）。
                live.durationSeconds = Math.max(
                    live.durationSeconds,
                    state.elapsedSeconds - live.startedAt + Math.max(0, zone.remainingSeconds),
                );
                //  阶段动画：只在名字变化时改字段，视图据此决定要不要真的 `setAnimation`。
                if (zone.visualAnimation) live.spineAnimation = zone.visualAnimation;
                // 火焰环等叠层表现仅在快档阶段激活，随 sprinting 状态同步。
                live.overlayFx = zone.sprinting === true ? true : undefined;
                return;
            }
            zone.visualEventId = undefined;
        }
        const id = state.nextCombatEventId++;
        // 若配置了延时出场，将 startedAt 后推对应秒数并延长 durationSeconds，由视图在到点后创建节点。
        const delay = Math.max(0, zone.visualDelaySeconds ?? 0);
        state.combatEvents.push({
            id,
            type: ZCCombatEventType.Area,
            owner: zone.owner,
            sourceUnitId: zone.sourceUnitId,
            targetUnitId: null,
            skillId: zone.skillId,
            skillName: zone.skillName,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: holdPath,
            fromX: zone.x,
            fromY: zone.y,
            toX: zone.x,
            toY: zone.y,
            radius: zone.radius,
            //  纯表现事件：伤害由 `resolveWave` 各自结算，这里给 0 免得任何按 `damage` 取值的
            //  下游误以为「区域每帧都在打人」。
            damage: 0,
            empowered: true,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: state.elapsedSeconds + delay,
            durationSeconds: delay + zone.remainingSeconds,
            //  入场「由小变大」：视图从 0 缓出到 1 再乘 prefab 烘焙缩放，
            //  所以「最终大小」仍然由 prefab 说了算，这里只补一段入场。
            growSeconds: zone.growSeconds,
            // 设置入场起始比例，缺省时视图按 0 处理。
            growFrom: zone.growFrom,
            //  阶段动画（接近 `move` / 快档 `attack`）：视图只在名字变化时 setAnimation。
            spineAnimation: zone.visualAnimation,
            // 叠层表现仅在快档阶段开启。
            overlayFx: zone.sprinting === true ? true : undefined,
            // 透传模型计算的方向角与竖直抬升偏移。
            angleDegrees: zone.angleDegrees,
            // 新建事件时同步写入初始左右镜像状态。
            flipX: zone.facingLeft,
            visualLiftPx: zone.visualLiftPx,
            // 写入事件级表现缩放，用于固定半径外独立控制光束长度等表现尺寸。
            effectScale: zone.effectScale,
            // 写入事件级染色配置，支持同一特效预制体按技能区分颜色。
            tint: zone.tint,
        });
        zone.visualEventId = id;
    }

    /** 摘掉「整段持有」的表现事件（区域消散时调一次）。*/
    private static dropHoldVisual(state: IZCGroundZoneStepState, zone: ZCGroundZoneState): void {
        const id = zone.visualEventId;
        if (id === undefined) return;
        const index = state.combatEvents.findIndex((event) => event.id === id);
        if (index >= 0) state.combatEvents.splice(index, 1);
        zone.visualEventId = undefined;
    }

    /**
     * 区域消失当拍的一次性表现（如陷阱爆炸）；爆炸时刻由踩中决定，只能在这时推事件。
     * 先摘常驻光环再炸，避免爆炸与完整光环同帧并存。没配路径的区域不碰。
    */
    private static pushExpireVisual(state: IZCGroundZoneStepState, zone: ZCGroundZoneState): void {
        const path = zone.expirePrefabPath;
        if (!path) return;
        const detonation = (zone.contactRadius ?? 0) > 0 && (zone.expireDamage ?? 0) > 0
            && (zone.expireRequiresContact !== true || zone.contactTriggered === true);
        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Area,
            owner: zone.owner,
            sourceUnitId: zone.sourceUnitId,
            targetUnitId: null,
            skillId: zone.skillId,
            skillName: zone.skillName,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: path,
            fromX: zone.x,
            fromY: zone.y,
            toX: zone.x,
            toY: zone.y,
            radius: zone.radius,
            //  纯表现：伤害由紧随其后的 `resolveExpiry` 结算。
            damage: 0,
            empowered: true,
            audioCue: detonation ? ZCCombatAudioCue.Explosion : ZCCombatAudioCue.Mute,
            startedAt: state.elapsedSeconds,
            durationSeconds: Math.max(0.05, zone.expireFxSeconds ?? 0.5),
            angleDegrees: zone.angleDegrees,
            visualLiftPx: zone.visualLiftPx,
            // 散场爆炸优先使用专属 expireScale，缺省回落区域常驻 effectScale。
            effectScale: zone.expireEffectScale ?? zone.effectScale,
            tint: zone.tint,
        });
    }

    /**
     * 触碰判定：按中心点检测接触半径内首个敌方单位，命中后清零区域寿命并转交到期爆炸结算；
     * contactRadius 为 0 或缺省时直接返回 false。
    */
    private static resolveContact(state: IZCGroundZoneStepState, zone: ZCGroundZoneState,
        context: IZCGroundZoneContext): boolean {
        const contact = Math.max(0, zone.contactRadius ?? 0);
        if (!(contact > 0)) return false;
        const targetHexId = context.hexIdAt(zone.x, zone.y);
        if (targetHexId === null) return false;
        const radiusHex = Math.ceil(contact / context.hexStep) + 1;
        for (const target of context.unitsInRadius(targetHexId, radiusHex)) {
            if (target.owner === zone.owner || target.battleState === ZCUnitBattleState.Dead || target.hp <= 0) continue;
            const pos = context.unitPosition(target);
            if (Math.hypot(pos.x - zone.x, pos.y - zone.y) > contact) continue;
            const contactDamage = Math.max(0, zone.contactDamage ?? 0);
            if (contactDamage > 0) {
                const hitText = context.damageUnit(target, contactDamage, {
                    owner: zone.owner, kind: ZCDamageSourceKind.Unit, unitId: zone.sourceUnitId,
                    floatTextKind: zone.floatTextKind,
                });
                if (context.lifestealFromHit) {
                    context.lifestealFromHit(zone.sourceUnitId, hitText);
                }
            }
            zone.contactTriggered = true;
            return true;
        }
        return false;
    }

    /** 计算本波第 hitIndex 个目标伤害：damage 乘以 (1 减 falloff) 的 hitIndex 次方并取整。*/
    private static waveDamage(zone: ZCGroundZoneState, falloff: number, hitIndex: number): number {
        if (!(falloff > 0) || hitIndex <= 0) return zone.damage;
        return Math.max(1, Math.round(zone.damage * Math.pow(1 - falloff, hitIndex)));
    }

    private static resolveWave(state: IZCGroundZoneStepState, zone: ZCGroundZoneState, context: IZCGroundZoneContext): void {
        let statusChanged = false;
        if (!zone.holdVisual && !zone.muteWaveVisual) {
            // 按单位配置分流纯表现位置参数（垂直下落 dropFromPx 或施法者飞入），不改动区域判定坐标。
            const source = context.unitById?.(zone.sourceUnitId);
            const sourceUnitId = source ? source.unitId : undefined;
            // 取施法者当前位置拆分为标量起点，避免复用临时位置对象在后续调用中被覆盖。
            let flyFromX: number | undefined;
            let flyFromY: number | undefined;
            let flySeconds = 0;
            if (source) {
                const origin = context.unitPosition(source);
                const originX = origin.x;
                const originY = origin.y;
                flySeconds = zcBulletFlySecondsFor(sourceUnitId, Math.hypot(zone.x - originX, zone.y - originY));
                if (flySeconds > 0) {
                    flyFromX = originX;
                    flyFromY = originY;
                }
            }
            // 为弹道雨单位生成多颗二次贝塞尔表现事件并写入 flyTo* 落点，判定圆心保持不变。
            const rain = zcBulletRainStyleOf(sourceUnitId, ZCBulletRainChannel.Zone);
            if (rain && source) {
                const origin = context.unitPosition(source);
                const originX = origin.x;
                const originY = origin.y;
                // 同波次使用相同种子保证回放与快照重算一致，波次变化时切换种子。
                const seed = state.nextCombatEventId;
                for (let index = 0; index < rain.count; index += 1) {
                    const fields = zcBulletRainFieldsAt(rain, index, {
                        originX, originY, centerX: zone.x, centerY: zone.y, radiusWorld: zone.radius,
                    }, seed);
                    // 同批子弹逐颗错开 0.1 秒出手表现时刻。
                    const fireAt = state.elapsedSeconds + index * ZC_BULLET_RAIN_SHOT_INTERVAL_SECONDS;
                    state.combatEvents.push({
                        id: state.nextCombatEventId++,
                        type: ZCCombatEventType.Area,
                        owner: zone.owner,
                        sourceUnitId: zone.sourceUnitId,
                        targetUnitId: null,
                        skillId: zone.skillId,
                        skillName: zone.skillName,
                        effectKey: null,
                        projectileKey: null,
                        effectPrefabPath: zone.effectPrefabPath ?? null,
                        fromX: zone.x,
                        fromY: zone.y,
                        toX: zone.x,
                        toY: zone.y,
                        radius: zone.radius,
                        damage: zone.damage,
                        empowered: true,
                        audioCue: ZCCombatAudioCue.Mute,
                        startedAt: fireAt,
                        // 子弹寿命截断为飞行时长，确保抵达落点后即刻消失。
                        durationSeconds: fields.flyInSeconds,
                        angleDegrees: zone.angleDegrees,
                        // 起点在角色身体中心基础上额外抬升 5 像素。
                        visualLiftPx: (zone.visualLiftPx ?? 0) + ZC_BULLET_RAIN_ORIGIN_LIFT_PX,
                        effectScale: zone.effectScale,
                        tint: zone.tint,
                        ...fields,
                    });
                    // 在每颗子弹的到达时刻生成独立受击特效 area 事件。
                    const impact = zcBulletRainImpactAt(rain, fields, fireAt);
                    state.combatEvents.push({
                        id: state.nextCombatEventId++,
                        type: ZCCombatEventType.Area,
                        owner: zone.owner,
                        sourceUnitId: zone.sourceUnitId,
                        targetUnitId: null,
                        skillId: zone.skillId,
                        skillName: zone.skillName,
                        effectKey: null,
                        projectileKey: null,
                        effectPrefabPath: impact.effectPrefabPath,
                        fromX: impact.x,
                        fromY: impact.y,
                        toX: impact.x,
                        toY: impact.y,
                        radius: 1,
                        damage: 0,
                        empowered: true,
                        audioCue: ZCCombatAudioCue.Mute,
                        startedAt: impact.startedAt,
                        durationSeconds: impact.durationSeconds,
                        //  跟着子弹的抬升走：不然「球在半空消失、爆炸在地上」对不上
                        visualLiftPx: zone.visualLiftPx,
                    });
                }
                //  多颗已经发完，不再走下面那条单颗通道（else 分支）
            } else state.combatEvents.push({
                id: state.nextCombatEventId++,
                type: ZCCombatEventType.Area,
                owner: zone.owner,
                sourceUnitId: zone.sourceUnitId,
                targetUnitId: null,
                skillId: zone.skillId,
                skillName: zone.skillName,
                effectKey: null,
                projectileKey: null,
                effectPrefabPath: zone.effectPrefabPath ?? null,
                fromX: zone.x,
                fromY: zone.y,
                toX: zone.x,
                toY: zone.y,
                radius: zone.radius,
                damage: zone.damage,
                empowered: true,
                audioCue: ZCCombatAudioCue.Mute,
                startedAt: state.elapsedSeconds,
                // 事件寿命取波次间隔与目录登记最小时长的较大值，并至少覆盖飞入时长以防半途消失。
                durationSeconds: Math.max(zone.waveInterval, zcEffectDurationOf(zone.effectPrefabPath), flySeconds),
                angleDegrees: zone.angleDegrees,
                visualLiftPx: zone.visualLiftPx,
                // 按单位配置计算垂直下落起始高度（屏幕像素），未配置单位返回 0。
                dropFromPx: zcBulletDropHeightOf(sourceUnitId),
                flyFromX,
                flyFromY,
                flyInSeconds: flySeconds > 0 ? flySeconds : undefined,
                flyArcPx: flySeconds > 0 ? zcBulletFlyArcPx(sourceUnitId) : undefined,
                effectScale: zone.effectScale,
                tint: zone.tint,
            });
        }
        const targetHexId = context.hexIdAt(zone.x, zone.y);
        if (targetHexId === null) return;
        const maxHits = Math.max(0, zone.maxHits ?? 0);
        const hitUnitIds = zone.hitUnitIds;
        if (maxHits > 0 && hitUnitIds && hitUnitIds.length >= maxHits) return;
        const radiusHex = Math.ceil(zcGroundZoneBroadRadius(zone) / context.hexStep) + 1;
        const falloff = Math.max(0, Math.min(1, zone.damageFalloff ?? 0));
        const waveCap = Math.max(0, Math.round(zone.waveMaxTargets ?? 0));
        const hitOnce = zone.hitOncePerUnit === true;
        const onceIds = hitOnce ? (zone.hitUnitIds ?? (zone.hitUnitIds = [])) : null;
        let hitIndex = 0;
        for (const target of context.unitsInRadius(targetHexId, radiusHex)) {
            if (target.owner === zone.owner || target.battleState === ZCUnitBattleState.Dead) continue;
            const pos = context.unitPosition(target);
            if (!zcGroundZoneReaches(zone, pos.x, pos.y)) continue;
            if (waveCap > 0 && hitIndex >= waveCap) break;
            if (onceIds) {
                if (onceIds.includes(target.id)) continue;
                onceIds.push(target.id);
            }
            if (maxHits > 0 && hitUnitIds) {
                if (hitUnitIds.includes(target.id)) continue;
                if (hitUnitIds.length >= maxHits) break;
                hitUnitIds.push(target.id);
            }
            const hitText = context.damageUnit(target, this.waveDamage(zone, falloff, hitIndex), {
                owner: zone.owner, kind: ZCDamageSourceKind.Unit, unitId: zone.sourceUnitId,
                floatTextKind: zone.floatTextKind,
            });
            hitIndex += 1;
            if (context.lifestealFromHit) {
                context.lifestealFromHit(zone.sourceUnitId, hitText);
            }
            if (zone.slowRatio > 0) {
                const id = `__slow:${zone.slowRatio}__`;
                context.ensureSlowStatus(id, -zone.slowRatio * 100, 1);
                context.applyStatus(target, id, { at: state.elapsedSeconds, durationSeconds: 1 });
            }
            const statusChance = Math.max(0, Math.min(1, zone.hitStatusChance ?? 0));
            if (zone.hitStatusId && statusChance > 0) {
                const roll = context.random ? context.random() : 1;
                if (roll < statusChance) {
                    context.applyStatus(target, zone.hitStatusId, {
                        at: state.elapsedSeconds,
                        durationSeconds: zone.hitStatusSeconds,
                    });
                    statusChanged = true;
                }
            }
        }
        if (zone.slowRatio > 0 || statusChanged) state.statusEffects = context.exportStatusEffects();
    }

    private static resolveExpiry(state: IZCGroundZoneStepState, zone: ZCGroundZoneState,
        context: IZCGroundZoneContext): void {
        const targetHexId = context.hexIdAt(zone.x, zone.y);
        if (targetHexId === null) return;
        const radiusHex = Math.ceil(zcGroundZoneBroadRadius(zone) / context.hexStep) + 1;
        for (const target of context.unitsInRadius(targetHexId, radiusHex)) {
            if (target.owner === zone.owner || target.battleState === ZCUnitBattleState.Dead) continue;
            const pos = context.unitPosition(target);
            if (!zcGroundZoneReaches(zone, pos.x, pos.y)) continue;
            const hitText = context.damageUnit(target, zone.expireDamage ?? 0, {
                owner: zone.owner, kind: ZCDamageSourceKind.Unit, unitId: zone.sourceUnitId,
                floatTextKind: zone.floatTextKind,
            });
            if (context.lifestealFromHit) {
                context.lifestealFromHit(zone.sourceUnitId, hitText);
            }
            if (target.hp <= 0 || !zone.expireStatusId || !zone.expireStatusDuration || !(zone.expireStatusDuration > 0)) continue;
            context.applyStatus(target, zone.expireStatusId, {
                at: state.elapsedSeconds,
                sourceUnitId: String(zone.sourceUnitId),
                durationSeconds: zone.expireStatusDuration,
            });
        }
        state.statusEffects = context.exportStatusEffects();
    }
}

