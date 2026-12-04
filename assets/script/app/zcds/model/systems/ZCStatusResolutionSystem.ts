import { ZCDamageSourceKind, ZCUnitBattleState } from '../ZCGameTypes';
import { pushDashGuardVisualEvent } from '../ZCDashFx';
import type { ZCSnapshot, ZCUnitState } from '../ZCGameTypes';
import { ZCOwner } from '../ZCMapConfig';
import type { ZCPeriodicEvent } from '../ZCStatusEffect';
import { ZCStatusBasis, ZCStatusBehaviorKind, ZCStatusEffectKind, ZCStatusRefreshPolicy } from '../ZCStatusEffect';
import type { IZCModelServices } from './ZCModelServices';

export interface IZCStatusResolutionContext extends Pick<IZCModelServices, 'statusSystem' | 'effectiveDefinition' | 'unitPosition' | 'damageUnit'> {
    readonly unitById: ReadonlyMap<number, ZCUnitState>;
    readonly owners: readonly ZCOwner[];
    readonly combatDistanceScale: number;
    displaceUnit(unit: ZCUnitState, dx: number, dy: number): void;
    presentHeal(unit: ZCUnitState, amount: number): void;
}

/** 推进状态效果；跨系统的伤害与表现由调用方处理。*/
export class ZCStatusResolutionSystem {
    private readonly alive = new Map<string, ZCUnitState>();
    private readonly aliveIds: string[] = [];
    private readonly previousMaxHp = new Map<number, number>();
    private readonly tractionSources: ZCUnitState[] = [];
    private readonly statusIds: string[] = [];
    private readonly periodicEvents: ZCPeriodicEvent[] = [];

    tick(state: ZCSnapshot, dt: number, context: IZCStatusResolutionContext): void {
        const statusSystem = context.statusSystem;
        // 每局独占 scratch；结算完成或抛错都释放单位引用，不进入快照。
        const { alive, aliveIds, previousMaxHp, tractionSources } = this;
        try {
            const statusIds = statusSystem.unitIdsWithStatuses(this.statusIds);
            if (statusIds.length === 0) {
                if (statusSystem.isDirty() || state.statusEffects == null) {
                    state.statusEffects = statusSystem.exportSnapshot();
                }
                return;
            }
            for (const unit of state.units) {
                if (unit.battleState === ZCUnitBattleState.Dead) continue;
                const unitId = String(unit.id);
                alive.set(unitId, unit);
                aliveIds.push(unitId);
            }
            for (const unitId of statusIds) {
                if (!alive.has(unitId)) statusSystem.removeAll(unitId);
            }
            for (const [unitId, unit] of alive) {
                if (statusSystem.hasAny(unitId)) previousMaxHp.set(unit.id, context.effectiveDefinition(unit).maxHp);
            }
            ZCStatusResolutionSystem.tickLegacyTraction(dt, alive, tractionSources, context);
            // 到期帧的事件先结算，再移除最后一秒持续时间。
            for (const event of statusSystem.collectPeriodicEvents(state.elapsedSeconds, this.periodicEvents)) {
                ZCStatusResolutionSystem.resolvePeriodicEvent(event, context);
            }
            statusSystem.tick(aliveIds, dt);
            for (const unit of alive.values()) {
                const before = previousMaxHp.get(unit.id);
                if (before == null) continue;
                ZCStatusResolutionSystem.rescaleUnitMaxHp(unit, before, context.effectiveDefinition(unit).maxHp);
            }
            if (statusSystem.isDirty() || state.statusEffects == null) {
                state.statusEffects = statusSystem.exportSnapshot();
            }
        } finally {
            alive.clear();
            aliveIds.length = 0;
            previousMaxHp.clear();
            tractionSources.length = 0;
            this.statusIds.length = 0;
            this.periodicEvents.length = 0;
        }
    }

    private static resolvePeriodicEvent(event: ZCPeriodicEvent, context: IZCStatusResolutionContext): void {
        const target = context.unitById.get(Number(event.targetId));
        if (!target || target.battleState === ZCUnitBattleState.Dead) return;
        const sourceUnit = event.sourceUnitId ? context.unitById.get(Number(event.sourceUnitId)) : undefined;
        let amount: number;
        if (event.flatDamagePerStack != null) {
            const hpDamage = target.maxHp * event.amountPct / 100 * event.stacks;
            const capAttack = event.senderAttack
                ?? (sourceUnit ? context.effectiveDefinition(sourceUnit).attack * (sourceUnit.attackMultiplier ?? 1) : 0);
            const cappedHpDamage = event.capAttackMultiplier != null
                ? Math.min(hpDamage, capAttack * event.capAttackMultiplier)
                : hpDamage;
            amount = event.flatDamagePerStack * event.stacks + cappedHpDamage + (event.extraFlatDamage ?? 0);
        } else if (event.basis === ZCStatusBasis.TargetMaxHp) {
            amount = target.maxHp * event.amountPct / 100 * event.stacks;
            if (sourceUnit && event.capAttackMultiplier != null) {
                amount = Math.min(
                    amount,
                    context.effectiveDefinition(sourceUnit).attack
                        * (sourceUnit.attackMultiplier ?? 1)
                        * event.capAttackMultiplier,
                );
            }
        } else {
            if (!sourceUnit) return;
            const senderAttack = context.effectiveDefinition(sourceUnit).attack * (sourceUnit.attackMultiplier ?? 1);
            amount = senderAttack * event.amountPct / 100 * event.stacks;
            if (event.capAttackMultiplier != null) {
                amount = Math.min(amount, senderAttack * event.capAttackMultiplier);
            }
        }
        if (!(amount > 0)) return;
        if (event.effect === ZCStatusEffectKind.Damage) {
            const owner = event.sourceOwner ?? (sourceUnit ? sourceUnit.owner : undefined)
                ?? context.owners.find((owner) => owner !== target.owner) ?? ZCOwner.Player;
            context.damageUnit(target, amount, {
                owner,
                kind: ZCDamageSourceKind.Unit,
                unitId: sourceUnit ? sourceUnit.id : undefined,
            });
        } else {
            this.healUnit(target, amount, context);
        }
    }

    private static tickLegacyTraction(dt: number, alive: ReadonlyMap<string, ZCUnitState>,
        sources: ZCUnitState[], context: IZCStatusResolutionContext): void {
        for (const unit of alive.values()) sources.push(unit);
        sources.sort(compareUnitIds);
        for (const source of sources) {
            for (const instance of context.statusSystem.instancesOf(String(source.id))) {
                const runtime = instance.runtimeBehavior;
                if (!runtime || runtime.kind !== ZCStatusBehaviorKind.LegacyTraction) continue;
                const origin = context.unitPosition(source);
                const minimumDistance = 20 * context.combatDistanceScale;
                for (const target of sources) {
                    if (target.owner === source.owner || target.battleState === ZCUnitBattleState.Dead) continue;
                    const position = context.unitPosition(target);
                    const dx = origin.x - position.x, dy = origin.y - position.y;
                    const currentDistance = Math.hypot(dx, dy);
                    if (currentDistance < minimumDistance || currentDistance > runtime.range || currentDistance <= 1e-9) continue;
                    const step = Math.min(runtime.speed * dt, currentDistance - minimumDistance);
                    context.displaceUnit(target, dx / currentDistance * step, dy / currentDistance * step);
                }
            }
        }
    }

    static healUnit(target: ZCUnitState, amount: number, context: IZCStatusResolutionContext): void {
        if (target.battleState === ZCUnitBattleState.Dead || !(amount > 0)) return;
        // 治疗削弱：读取被治疗单位的 healTakenRate 修正（负值减疗，不产生反转伤害）。
        const rate = context.statusSystem.statModsOf(String(target.id)).healTakenRate ?? 0;
        const effective = rate === 0 ? amount : amount * Math.max(0, 1 + rate / 100);
        if (!(effective > 0)) return;
        const before = target.hp;
        target.hp = Math.min(target.maxHp, target.hp + effective);
        const applied = target.hp - before;
        if (applied > 0) context.presentHeal(target, applied);
    }

    private static rescaleUnitMaxHp(unit: ZCUnitState, before: number, after: number): void {
        if (!Number.isFinite(before) || before <= 0 || !Number.isFinite(after) || after <= 0) return;
        const ratio = Math.max(0, Math.min(1, unit.hp / before));
        unit.maxHp = after;
        unit.hp = Math.min(after, Math.max(0, after * ratio));
    }

    static ensureMoveSpeedStatus(
        context: Pick<IZCModelServices, 'statusSystem'>,
        id: string,
        moveSpeedPct: number,
        durationSeconds: number,
    ): void {
        if (context.statusSystem.hasDef(id)) return;
        context.statusSystem.register({
            id, name: id, durationSeconds, refreshPolicy: ZCStatusRefreshPolicy.Refresh,
            statMods: { moveSpeedPct }, behavior: { kind: ZCStatusBehaviorKind.None },
        });
    }

    static ensureBannerStatus(context: Pick<IZCModelServices, 'statusSystem'>, rawRate: number): string {
        const rate = Math.max(0, Math.min(1, rawRate));
        const id = `__banner:${rate.toFixed(4)}__`;
        if (!context.statusSystem.hasDef(id)) {
            context.statusSystem.register({
                id, name: id, durationSeconds: 4, refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                statMods: { critPct: rate * 100, critDamagePct: rate * 100 },
                behavior: { kind: ZCStatusBehaviorKind.None },
            });
        }
        return id;
    }

    static applyShieldAura(state: ZCSnapshot, source: ZCUnitState, ratio: number): void {
        const normalized = Math.max(0, Math.min(5, ratio));
        for (const ally of state.units) {
            if (ally.owner !== source.owner || ally.battleState === ZCUnitBattleState.Dead) continue;
            ally.shield = Math.max(ally.shield ?? 0, ally.maxHp * normalized);
        }
    }

    static applySelfShield(state: ZCSnapshot, source: ZCUnitState, ratio: number, seconds: number): void {
        const normalized = Math.max(0, Math.min(5, ratio));
        if (normalized <= 0) return;
        source.shield = Math.max(source.shield ?? 0, source.maxHp * normalized);
        if (seconds > 0) {
            const nextExpire = state.elapsedSeconds + seconds;
            source.shieldExpireAt = Math.max(source.shieldExpireAt ?? 0, nextExpire);
        }
    }

    static pushSelfShieldVisual(
        state: ZCSnapshot,
        unit: ZCUnitState,
        context: Pick<IZCModelServices, 'unitPosition'>,
        skillId: number,
        skillName: string,
    ): void {
        const position = context.unitPosition(unit);
        pushDashGuardVisualEvent(state, unit, position.x, position.y, state.elapsedSeconds, skillId, skillName);
    }

    static applyMoveSpeedAura(
        state: ZCSnapshot,
        owner: ZCOwner,
        ratio: number,
        durationSeconds: number,
        context: Pick<IZCModelServices, 'statusSystem'>,
    ): void {
        const normalized = Math.max(0, Math.min(5, ratio));
        const id = `__haste:${normalized.toFixed(4)}__`;
        this.ensureMoveSpeedStatus(context, id, normalized * 100, durationSeconds);
        for (const ally of state.units) {
            if (ally.owner !== owner || ally.battleState === ZCUnitBattleState.Dead) continue;
            context.statusSystem.apply(String(ally.id), id, { at: state.elapsedSeconds, durationSeconds });
        }
        state.statusEffects = context.statusSystem.exportSnapshot();
    }

    static applyBannerBuff(
        state: ZCSnapshot,
        owner: ZCOwner,
        rawCount: number,
        rawRate: number,
        context: Pick<IZCModelServices, 'statusSystem' | 'random'>,
    ): void {
        const id = this.ensureBannerStatus(context, rawRate);
        const candidates = state.units
            .filter((unit) => unit.owner === owner && unit.battleState !== ZCUnitBattleState.Dead)
            .sort((a, b) => a.id - b.id);
        const count = Math.min(candidates.length, Math.max(0, Math.round(rawCount)));
        for (let index = 0; index < count; index += 1) {
            const lastIdx = candidates.length - 1;
            const pick = Math.min(lastIdx, Math.floor(context.random() * candidates.length));
            const target = candidates[pick];
            candidates[pick] = candidates[lastIdx];
            candidates.pop();
            context.statusSystem.apply(String(target.id), id, { at: state.elapsedSeconds, durationSeconds: 4 });
        }
        state.statusEffects = context.statusSystem.exportSnapshot();
    }
}

function compareUnitIds(left: ZCUnitState, right: ZCUnitState): number {
    return left.id - right.id;
}
