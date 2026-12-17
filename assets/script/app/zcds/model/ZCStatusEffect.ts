import { ZC_OWNER_ORDER, ZCOwner } from './ZCMapConfig';
import { ZC_EFFECT_STATUS_PREFIX } from './ZCEffectTuning';
import {
    ZCControlKind, ZCStatusBasis, ZCStatusRefreshPolicy,
} from '../../generated/refGen/ZCConfigEnums';
import { zcNumericEnumValues } from './ZCEnumValues';

export { ZCControlKind, ZCStatusBasis, ZCStatusRefreshPolicy };

const ZC_CONTROL_KINDS: readonly ZCControlKind[] = zcNumericEnumValues<ZCControlKind>(ZCControlKind);
const ZC_STATUS_REFRESH_POLICIES: readonly ZCStatusRefreshPolicy[] =
    zcNumericEnumValues<ZCStatusRefreshPolicy>(ZCStatusRefreshPolicy);

export interface ZCStatusStatMods {

    attackFlat?: number;

    attackPct?: number;

    maxHpPct?: number;

    moveSpeedPct?: number;

    attackRangePct?: number;

    attackIntervalPct?: number;

    dodgePct?: number;

    critPct?: number;

    critDamagePct?: number;

    damageTakenPct?: number;

    damageTakenRangedPct?: number;

    damageRatePct?: number;

    lifestealRate?: number;

    attackDisabled?: number;

    bodySizePct?: number;

    healTakenRate?: number;

    reflectRate?: number;
}

export enum ZCStatusEffectKind {
    Damage = 'damage',
    Heal = 'heal',
}

export enum ZCStatusBehaviorKind {

    None = 'none',

    ExtraHit = 'extraHit',

    Periodic = 'periodic',

    OnHitAppend = 'onHitAppend',

    ConditionalOneShot = 'conditionalOneShot',

    Custom = 'custom',

    LegacyDot = 'legacyDot',

    LegacyTraction = 'legacyTraction',
}

export type ZCStatusBehaviorEvent =
    | { kind: ZCStatusBehaviorKind.None }
    | { kind: ZCStatusBehaviorKind.ExtraHit; everyNAttacks: number; extraDamagePct: number }
    | {
        kind: ZCStatusBehaviorKind.Periodic;
        intervalSeconds: number;
        effect: ZCStatusEffectKind;

        amountPct: number;

        basis: ZCStatusBasis;

        capAttackMultiplier?: number;
    }
    | { kind: ZCStatusBehaviorKind.OnHitAppend; chancePct: number; effectName: string }
    | { kind: ZCStatusBehaviorKind.ConditionalOneShot; condition: string; effectName: string }
    | { kind: ZCStatusBehaviorKind.Custom; key: string }

    | {
        kind: ZCStatusBehaviorKind.LegacyDot;
        intervalSeconds: number;

        flatDamagePerStack: number;

        targetMaxHpPctPerStack: number;
        capAttackMultiplier?: number;
        senderAttack: number;
        sourceOwner: ZCOwner;

        extraEveryTicks?: number;
        extraFlatDamage?: number;
    }

    | { kind: ZCStatusBehaviorKind.LegacyTraction; range: number; speed: number };

export interface ZCStatusEffectDef {

    id: string;
    name: string;
    description?: string;

    durationSeconds?: number;

    maxStacks?: number;

    refreshPolicy?: ZCStatusRefreshPolicy;
    statMods?: ZCStatusStatMods;
    behavior?: ZCStatusBehaviorEvent;

    control?: ZCControlKind;

    sourceType?: string;

    targetUnitHint?: string;
}

export interface ZCStatusInstance {

    uid: number;
    defId: string;
    stacks: number;

    remainingSeconds: number | null;

    appliedAt: number;

    sourceModifierId?: number;

    sourceUnitId?: string;

    lastFiredAt?: number;

    periodicCount?: number;

    stackRemainingSeconds?: number[];

    runtimeBehavior?: ZCStatusBehaviorEvent;
}

type ZCRuntimeStatusDefinition = Pick<ZCStatusEffectDef,
    'id' | 'name' | 'durationSeconds' | 'maxStacks' | 'refreshPolicy' | 'statMods' | 'control'>
    & { behavior?: { kind: ZCStatusBehaviorKind.None } };

export interface ZCStatusSystemSnapshot {
    runtimeDefinitions?: readonly ZCRuntimeStatusDefinition[];
    nextUid: number;
    units: Array<{ unitId: string; instances: ZCStatusInstance[] }>;
}

const DEFAULT_MAX_STACKS = 1;

export interface ZCStatusApplyOptions {
    stacks?: number;

    maxStacks?: number;
    sourceModifierId?: number;

    sourceUnitId?: string;

    at?: number;

    durationSeconds?: number;

    runtimeBehavior?: ZCStatusBehaviorEvent;

    independentStackDuration?: boolean;
}

export interface ZCStatusApplyResult {
    applied: boolean;
    reason?: 'unknown-def' | 'max-stacks';
}

export interface ZCPeriodicEvent {
    targetId: string;
    defId: string;
    sourceUnitId?: string;
    stacks: number;
    effect: ZCStatusEffectKind;
    amountPct: number;
    basis: ZCStatusBasis;
    capAttackMultiplier?: number;

    flatDamagePerStack?: number;
    senderAttack?: number;

    extraFlatDamage?: number;
    sourceOwner?: ZCOwner;
}

const EMPTY_STATUS_INSTANCES: readonly ZCStatusInstance[] = Object.freeze([]);

export class ZCStatusSystem {
    private readonly defs = new Map<string, ZCStatusEffectDef>();
    private runtimeDefinitions: readonly ZCRuntimeStatusDefinition[] = [];

    private readonly instances = new Map<string, ZCStatusInstance[]>();
    private nextUid = 1;

    private dirty = false;

    private readonly revisions = new Map<string, number>();
    private readonly statModsCache = new Map<string, { revision: number; mods: ZCStatusStatMods; count: number }>();

    register(def: ZCStatusEffectDef): this {
        if (this.defs.has(def.id)) {
            throw new Error(`[ZCStatusSystem] 状态定义重复注册：${def.id}`);
        }
        this.defs.set(def.id, { ...def, behavior: def.behavior ?? { kind: ZCStatusBehaviorKind.None } });
        return this;
    }

    registerRuntime(def: ZCRuntimeStatusDefinition): void {
        const frozen = Object.freeze({
            ...def,
            statMods: def.statMods && Object.freeze({ ...def.statMods }),
            behavior: def.behavior && Object.freeze({ ...def.behavior }),
        });
        this.register(frozen);
        const existingIndex = this.runtimeDefinitions.findIndex(item => item.id === frozen.id);
        this.runtimeDefinitions = Object.freeze(existingIndex >= 0
            ? this.runtimeDefinitions.map((item, index) => index === existingIndex ? frozen : item)
            : [...this.runtimeDefinitions, frozen]);
    }

    hasDef(defId: string): boolean {
        return this.defs.has(defId);
    }

    getDef(defId: string): ZCStatusEffectDef | undefined {
        return this.defs.get(defId);
    }

    allDefs(): readonly ZCStatusEffectDef[] {
        return Array.from(this.defs.values());
    }

    private bump(unitId: string): void {
        this.revisions.set(unitId, this.revisionOf(unitId) + 1);
        this.statModsCache.delete(unitId);
    }

    private forget(unitId: string): void {
        this.revisions.delete(unitId);
        this.statModsCache.delete(unitId);
    }

    apply(unitId: string, defId: string, options: ZCStatusApplyOptions = {}): ZCStatusApplyResult {
        const def = this.defs.get(defId);
        if (!def) return { applied: false, reason: 'unknown-def' };

        const at = options.at ?? 0;
        const addStacks = Math.max(1, options.stacks ?? 1);
        const current = this.instances.get(unitId) ?? [];
        const existing = current.find((inst) => inst.defId === defId);

        if (existing) {
            const maxStacks = options.maxStacks ?? def.maxStacks ?? DEFAULT_MAX_STACKS;
            const nextStacks = Math.min(maxStacks, existing.stacks + addStacks);
            if (nextStacks <= 0) return { applied: false, reason: 'max-stacks' };
            const previousStacks = existing.stacks;
            existing.stacks = nextStacks;
            const refreshPolicy = def.refreshPolicy ?? ZCStatusRefreshPolicy.Refresh;
            const durationSeconds = options.durationSeconds ?? def.durationSeconds;
            if (durationSeconds && refreshPolicy === ZCStatusRefreshPolicy.Refresh) {
                existing.remainingSeconds = durationSeconds;
            } else if (durationSeconds && refreshPolicy === ZCStatusRefreshPolicy.Extend) {
                existing.remainingSeconds = (existing.remainingSeconds ?? 0) + durationSeconds;
            }
            if (options.sourceUnitId) existing.sourceUnitId = options.sourceUnitId;
            if (options.runtimeBehavior) existing.runtimeBehavior = cloneRuntimeBehavior(options.runtimeBehavior);
            if (options.independentStackDuration && durationSeconds && durationSeconds > 0) {
                const timers = existing.stackRemainingSeconds ?? Array(existing.stacks - 1).fill(existing.remainingSeconds ?? durationSeconds);
                const append = Math.max(0, nextStacks - timers.length);
                for (let index = 0; index < append; index += 1) timers.push(durationSeconds);
                existing.stackRemainingSeconds = timers;
                existing.remainingSeconds = Math.max(...timers);
            }
            existing.appliedAt = at;
            this.dirty = true;
            if (existing.stacks !== previousStacks) this.bump(unitId);
            return { applied: true };
        }

        const initialStacks = Math.min(options.maxStacks ?? def.maxStacks ?? DEFAULT_MAX_STACKS, addStacks);
        current.push({
            uid: this.nextUid++,
            defId,
            stacks: initialStacks,
            remainingSeconds: (options.durationSeconds ?? def.durationSeconds) || null,
            appliedAt: at,
            sourceModifierId: options.sourceModifierId,
            sourceUnitId: options.sourceUnitId,
            runtimeBehavior: options.runtimeBehavior ? cloneRuntimeBehavior(options.runtimeBehavior) : undefined,
            stackRemainingSeconds: options.independentStackDuration && (options.durationSeconds ?? def.durationSeconds)
                ? Array(initialStacks).fill(options.durationSeconds ?? def.durationSeconds)
                : undefined,
        });
        this.instances.set(unitId, current);
        this.bump(unitId);
        this.dirty = true;
        return { applied: true };
    }

    remove(unitId: string, defId: string): boolean {
        const current = this.instances.get(unitId);
        if (!current) return false;
        const next = current.filter((inst) => inst.defId !== defId);
        if (next.length === current.length) return false;
        if (next.length) this.instances.set(unitId, next);
        else this.instances.delete(unitId);
        this.bump(unitId);
        this.dirty = true;
        return true;
    }

    removeAll(unitId: string): boolean {
        if (!this.instances.has(unitId)) return false;
        this.instances.delete(unitId);
        this.forget(unitId);
        this.dirty = true;
        return true;
    }

    tick(unitIds: readonly string[], dt: number): void {
        let changed = false;
        for (const unitId of unitIds) {
            const current = this.instances.get(unitId);
            if (!current) continue;
            let statsChanged = false;

            let write = 0;
            for (let read = 0; read < current.length; read++) {
                const inst = current[read];
                const timers = inst.stackRemainingSeconds;
                if (timers && timers.length) {
                    let timerWrite = 0;
                    let maxRemaining = 0;
                    for (let index = 0; index < timers.length; index++) {
                        const remaining = timers[index] - dt;
                        if (remaining <= 0) continue;
                        timers[timerWrite++] = remaining;
                        if (remaining > maxRemaining) maxRemaining = remaining;
                    }
                    timers.length = timerWrite;
                    if (inst.stacks !== timerWrite) statsChanged = true;
                    inst.stacks = timerWrite;
                    changed = true;
                    if (timerWrite === 0) continue;
                    inst.remainingSeconds = maxRemaining;
                } else if (inst.remainingSeconds != null) {
                    inst.remainingSeconds -= dt;
                    changed = true;
                    if (inst.remainingSeconds <= 0) continue;
                }
                current[write++] = inst;
            }
            if (write !== current.length) {
                changed = true;
                statsChanged = true;
            }
            current.length = write;
            if (write === 0) {
                this.instances.delete(unitId);
                changed = true;
                statsChanged = true;
            }
            if (statsChanged) this.bump(unitId);
        }
        if (changed) this.dirty = true;
    }

    collectPeriodicEvents(now: number, events: ZCPeriodicEvent[] = []): ZCPeriodicEvent[] {
        events.length = 0;
        let changed = false;
        for (const [unitId, instances] of this.instances) {
            for (const inst of instances) {
                const def = this.defs.get(inst.defId);
                const runtime = inst.runtimeBehavior;
                const behavior = runtime && (runtime.kind === ZCStatusBehaviorKind.Periodic
                    || runtime.kind === ZCStatusBehaviorKind.LegacyDot)
                    ? runtime : (def ? def.behavior : undefined);
                if (!behavior) continue;
                if (behavior.kind !== ZCStatusBehaviorKind.Periodic
                    && behavior.kind !== ZCStatusBehaviorKind.LegacyDot) continue;
                const intervalSeconds = behavior.intervalSeconds;
                if (!(intervalSeconds > 0)) continue;
                let nextAt = (inst.lastFiredAt ?? inst.appliedAt) + intervalSeconds;
                while (nextAt <= now) {
                    inst.periodicCount = (inst.periodicCount ?? 0) + 1;
                    if (behavior.kind === ZCStatusBehaviorKind.LegacyDot) {
                        const extra = behavior.extraEveryTicks && inst.periodicCount % behavior.extraEveryTicks === 0
                            ? behavior.extraFlatDamage : undefined;
                        events.push({
                            targetId: unitId, defId: inst.defId, sourceUnitId: inst.sourceUnitId,
                            stacks: inst.stacks, effect: ZCStatusEffectKind.Damage,
                            amountPct: behavior.targetMaxHpPctPerStack, basis: ZCStatusBasis.TargetMaxHp,
                            capAttackMultiplier: behavior.capAttackMultiplier,
                            flatDamagePerStack: behavior.flatDamagePerStack,
                            senderAttack: behavior.senderAttack,
                            extraFlatDamage: extra,
                            sourceOwner: behavior.sourceOwner,
                        });
                    } else {
                        events.push({
                            targetId: unitId,
                            defId: inst.defId,
                            sourceUnitId: inst.sourceUnitId,
                            stacks: inst.stacks,
                            effect: behavior.effect,
                            amountPct: behavior.amountPct,
                            basis: behavior.basis,
                            capAttackMultiplier: behavior.capAttackMultiplier,
                        });
                    }
                    inst.lastFiredAt = nextAt;
                    changed = true;
                    nextAt += intervalSeconds;
                }
            }
        }
        if (changed) this.dirty = true;
        return events;
    }

    instancesOf(unitId: string): readonly ZCStatusInstance[] {
        return this.instances.get(unitId) ?? EMPTY_STATUS_INSTANCES;
    }

    cloneUnitStatuses(sourceId: string, targetId: string): void {
        const source = this.instances.get(sourceId);
        if (!source) return;
        this.instances.set(targetId, source.map(instance => ({
            ...cloneStatusInstance(instance),
            uid: this.nextUid++,
            sourceUnitId: instance.sourceUnitId === sourceId ? targetId : instance.sourceUnitId,
        })));
        this.bump(targetId);
        this.dirty = true;
    }

    stacksOf(unitId: string, defId: string): number {
        const inst = this.instancesOf(unitId).find((item) => item.defId === defId);
        return inst ? inst.stacks : 0;
    }

    statModsOf(unitId: string): ZCStatusStatMods {
        const revision = this.revisionOf(unitId);
        const cached = this.statModsCache.get(unitId);
        if (cached && cached.revision === revision) return cached.mods;
        const result: ZCStatusStatMods = {};
        let count = 0;
        for (const inst of this.instancesOf(unitId)) {
            const def = this.defs.get(inst.defId);
            if (!def || !def.statMods) continue;
            const mods = def.statMods;
            for (const key of Object.keys(mods) as (keyof ZCStatusStatMods)[]) {
                const value = mods[key];
                if (value == null || value === 0) continue;
                const scaled = value * inst.stacks;
                result[key] = (result[key] ?? 0) + scaled;
                count += 1;
            }
        }
        Object.freeze(result);
        this.statModsCache.set(unitId, { revision, mods: result, count });
        return result;
    }

    statModsCountOf(unitId: string): number {
        this.statModsOf(unitId);
        const cached = this.statModsCache.get(unitId);
        return cached ? cached.count : 0;
    }

    controlOf(unitId: string): { kind: ZCControlKind; defId: string } | null {
        let best: { kind: ZCControlKind; defId: string; remaining: number } | null = null;
        for (const inst of this.instancesOf(unitId)) {
            const def = this.defs.get(inst.defId);
            if (!def || !def.control) continue;
            const remaining = inst.remainingSeconds ?? Number.POSITIVE_INFINITY;
            if (!best || remaining > best.remaining) {
                best = { kind: def.control, defId: inst.defId, remaining };
            }
        }
        return best ? { kind: best.kind, defId: best.defId } : null;
    }

    attackBlockedOf(unitId: string): boolean {
        return (this.statModsOf(unitId).attackDisabled ?? 0) > 0;
    }

    isMoveSlowed(unitId: string): boolean {
        return (this.statModsOf(unitId).moveSpeedPct ?? 0) < 0;
    }

    behaviorsOf(unitId: string): readonly (ZCStatusBehaviorEvent & { defId: string; stacks: number })[] {
        const result: (ZCStatusBehaviorEvent & { defId: string; stacks: number })[] = [];
        for (const inst of this.instancesOf(unitId)) {
            const def = this.defs.get(inst.defId);
            if (!def || !def.behavior || def.behavior.kind === ZCStatusBehaviorKind.None) continue;
            result.push({ ...def.behavior, defId: inst.defId, stacks: inst.stacks });
        }
        return result;
    }

    hasAny(unitId: string): boolean {
        const list = this.instances.get(unitId);
        return list !== undefined && list.length > 0;
    }

    unitIdsWithStatuses(out: string[] = []): readonly string[] {
        out.length = 0;
        for (const unitId of this.instances.keys()) out.push(unitId);
        return out;
    }

    isDirty(): boolean {
        return this.dirty;
    }

    revisionOf(unitId: string): number {
        return this.revisions.get(unitId) ?? 0;
    }

    exportSnapshot(): ZCStatusSystemSnapshot {
        const rows = Array.from(this.instances.entries());
        rows.sort((left, right) => {
            const a = Number(left[0]);
            const b = Number(right[0]);
            return Number.isFinite(a) && Number.isFinite(b)
                ? a - b
                : left[0].localeCompare(right[0], undefined, { numeric: true });
        });
        const units: Array<{ unitId: string; instances: ZCStatusInstance[] }> = [];
        for (const [unitId, instances] of rows) {
            const cloned: ZCStatusInstance[] = [];
            for (const instance of instances) cloned.push(cloneStatusInstance(instance));
            units.push({ unitId, instances: cloned });
        }
        this.dirty = false;
        return this.runtimeDefinitions.length
            ? { nextUid: this.nextUid, units, runtimeDefinitions: this.runtimeDefinitions }
            : { nextUid: this.nextUid, units };
    }

    restore(snapshot?: ZCStatusSystemSnapshot | null): void {
        const errors = snapshot ? ZCStatusSystem.snapshotErrors(snapshot) : [];
        if (errors.length) throw new Error(`[ZCStatusSystem] 无效状态快照：${errors.join(', ')}`);
        const previousRuntimeIds = new Set(this.runtimeDefinitions.map(def => def.id));
        const restoredDefs = new Map((snapshot?.runtimeDefinitions ?? []).map(def => [def.id, def]));
        for (const id of restoredDefs.keys()) {
            if (this.defs.has(id) && !previousRuntimeIds.has(id)) {
                throw new Error(`[ZCStatusSystem] 状态定义重复注册：${id}`);
            }
        }
        for (const row of snapshot?.units ?? []) {
            for (const { defId } of row.instances) {
                if (restoredDefs.has(defId) || (this.defs.has(defId) && !previousRuntimeIds.has(defId))) continue;
                const legacy = legacyRuntimeDefinition(defId);
                if (!legacy) throw new Error(`[ZCStatusSystem] 状态快照引用未知定义：${defId}`);
                restoredDefs.set(defId, legacy);
            }
        }
        for (const id of previousRuntimeIds) this.defs.delete(id);
        this.runtimeDefinitions = [];
        for (const def of restoredDefs.values()) this.registerRuntime(def);

        this.instances.clear();
        this.revisions.clear();
        this.statModsCache.clear();
        this.dirty = true;
        for (const row of snapshot?.units ?? []) {
            this.instances.set(row.unitId, row.instances.map(cloneStatusInstance));
        }
        this.nextUid = snapshot?.nextUid ?? 1;
    }

    static snapshotErrors(value: unknown): string[] {
        const errors: string[] = [];
        const record = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item);
        if (!record(value)) return ['statusEffects'];
        if (!Number.isSafeInteger(value.nextUid) || Number(value.nextUid) < 1) errors.push('statusEffects.nextUid');
        if (!Array.isArray(value.units)) return [...errors, 'statusEffects.units'];
        if (value.runtimeDefinitions !== undefined) {
            const ids = new Set<string>();
            if (!Array.isArray(value.runtimeDefinitions)) errors.push('statusEffects.runtimeDefinitions');
            else for (const [index, def] of value.runtimeDefinitions.entries()) {
                if (!validRuntimeDefinition(def) || ids.has(def.id)) {
                    errors.push(`statusEffects.runtimeDefinitions[${index}]`);
                } else {
                    ids.add(def.id);
                }
            }
        }
        const uids = new Set<number>();
        for (const [rowIndex, rawRow] of value.units.entries()) {
            const path = `statusEffects.units[${rowIndex}]`;
            if (!record(rawRow) || typeof rawRow.unitId !== 'string' || !Array.isArray(rawRow.instances)) {
                errors.push(path);
                continue;
            }
            for (const [index, rawInstance] of rawRow.instances.entries()) {
                const itemPath = `${path}.instances[${index}]`;
                if (!record(rawInstance)) { errors.push(itemPath); continue; }
                const uid = Number(rawInstance.uid);
                if (!Number.isSafeInteger(uid) || uid < 1 || uids.has(uid)) errors.push(`${itemPath}.uid`);
                uids.add(uid);
                if (typeof rawInstance.defId !== 'string' || !rawInstance.defId) errors.push(`${itemPath}.defId`);
                if (!Number.isSafeInteger(rawInstance.stacks) || Number(rawInstance.stacks) < 1) errors.push(`${itemPath}.stacks`);
                if (rawInstance.remainingSeconds !== null
                    && (typeof rawInstance.remainingSeconds !== 'number' || !Number.isFinite(rawInstance.remainingSeconds) || rawInstance.remainingSeconds < 0)) {
                    errors.push(`${itemPath}.remainingSeconds`);
                }
                if (typeof rawInstance.appliedAt !== 'number' || !Number.isFinite(rawInstance.appliedAt) || rawInstance.appliedAt < 0) {
                    errors.push(`${itemPath}.appliedAt`);
                }
                if (rawInstance.periodicCount != null
                    && (!Number.isSafeInteger(rawInstance.periodicCount) || Number(rawInstance.periodicCount) < 0)) {
                    errors.push(`${itemPath}.periodicCount`);
                }
                if (rawInstance.stackRemainingSeconds != null
                    && (!Array.isArray(rawInstance.stackRemainingSeconds)
                        || rawInstance.stackRemainingSeconds.length !== Number(rawInstance.stacks)
                        || rawInstance.stackRemainingSeconds.some((seconds: unknown) => (
                            typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0
                        )))) {
                    errors.push(`${itemPath}.stackRemainingSeconds`);
                }
                if (rawInstance.runtimeBehavior != null && !validRuntimeBehavior(rawInstance.runtimeBehavior)) {
                    errors.push(`${itemPath}.runtimeBehavior`);
                }
            }
        }
        for (const uid of uids) if (Number(value.nextUid) <= uid) errors.push('statusEffects.nextUid');
        return errors;
    }
}

const STATUS_STAT_MOD_KEYS = new Set<keyof ZCStatusStatMods>([
    'attackFlat', 'attackPct', 'maxHpPct', 'moveSpeedPct', 'attackRangePct', 'attackIntervalPct',
    'dodgePct', 'critPct', 'critDamagePct', 'damageTakenPct', 'damageTakenRangedPct', 'damageRatePct',
    'lifestealRate', 'attackDisabled', 'bodySizePct', 'healTakenRate', 'reflectRate',
]);

const LEGACY_STATUS_STAT_MODS = new Map<string, readonly [keyof ZCStatusStatMods, number]>([
    ['__lowhp', ['damageTakenPct', -1]],
    ['__rayvuln', ['damageTakenPct', 1]],
    ['__roar', ['attackPct', 1]],
    ['__retaliate', ['attackIntervalPct', -1]],
    [ZC_EFFECT_STATUS_PREFIX.burstGuard, ['damageTakenPct', -1]],
    [ZC_EFFECT_STATUS_PREFIX.dashGuard, ['damageTakenPct', -1]],
    [ZC_EFFECT_STATUS_PREFIX.dashVulnerable, ['damageTakenPct', 1]],
    [ZC_EFFECT_STATUS_PREFIX.fanSlow, ['moveSpeedPct', -1]],
    [ZC_EFFECT_STATUS_PREFIX.splashSlow, ['moveSpeedPct', -1]],
    [ZC_EFFECT_STATUS_PREFIX.singleStrikeHaste, ['attackIntervalPct', 1]],
]);

function legacyRuntimeDefinition(id: string): ZCRuntimeStatusDefinition | undefined {
    const base = { id, name: id, refreshPolicy: ZCStatusRefreshPolicy.Refresh };
    const signature = /^__(selfcast|aura):([a-zA-Z0-9=.,-]+)(?:@(\d+\.\d{2}))?__$/.exec(id);
    if (signature) {
        const [, kind, fields, duration] = signature;
        if ((kind === 'selfcast') !== (duration !== undefined)) return undefined;
        const statMods: ZCStatusStatMods = {};
        for (const field of fields.split(',')) {
            const pair = /^([a-zA-Z]+)=(-?\d+\.\d{4})$/.exec(field);
            const key = pair?.[1] as keyof ZCStatusStatMods;
            if (!pair || !STATUS_STAT_MOD_KEYS.has(key) || !Number.isFinite(Number(pair[2]))) return undefined;
            statMods[key] = Number(pair[2]);
        }
        const def = { ...base, statMods, durationSeconds: duration === undefined ? undefined : Number(duration) };
        return validRuntimeDefinition(def) ? def : undefined;
    }
    const numeric = /^(__[a-z]+):(-?\d+\.\d+)(?::(\d+\.\d{2}))?__$/.exec(id);
    if (!numeric) return undefined;
    const [, prefix, value, duration] = numeric;
    if (prefix === ZC_EFFECT_STATUS_PREFIX.singleStrikeStun && duration === undefined) {
        const def = { ...base, control: ZCControlKind.Stun, durationSeconds: Number(value) };
        return validRuntimeDefinition(def) ? def : undefined;
    }
    const property = LEGACY_STATUS_STAT_MODS.get(prefix);
    if (!property || (duration === undefined && prefix !== '__retaliate')) return undefined;
    const [key, sign] = property;
    const def = { ...base, statMods: { [key]: Number(value) * sign },
        durationSeconds: duration === undefined ? undefined : Number(duration) };
    return validRuntimeDefinition(def) ? def : undefined;
}

function validRuntimeDefinition(value: unknown): value is ZCRuntimeStatusDefinition {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const def = value as Record<string, unknown>;
    return typeof def.id === 'string' && def.id.startsWith('__') && typeof def.name === 'string'
        && (def.durationSeconds === undefined || (typeof def.durationSeconds === 'number'
            && Number.isFinite(def.durationSeconds) && def.durationSeconds >= 0))
        && (def.maxStacks === undefined || (Number.isSafeInteger(def.maxStacks) && Number(def.maxStacks) > 0))
        && (def.refreshPolicy === undefined || ZC_STATUS_REFRESH_POLICIES.some(policy => policy === def.refreshPolicy))
        && (def.control === undefined || ZC_CONTROL_KINDS.some(control => control === def.control))
        && (def.behavior === undefined || (!!def.behavior && typeof def.behavior === 'object'
            && 'kind' in def.behavior && def.behavior.kind === ZCStatusBehaviorKind.None))
        && (def.statMods === undefined || (!!def.statMods && typeof def.statMods === 'object'
            && !Array.isArray(def.statMods) && Object.entries(def.statMods).every(([key, amount]) =>
                STATUS_STAT_MOD_KEYS.has(key as keyof ZCStatusStatMods) && Number.isFinite(amount))));
}

function cloneRuntimeBehavior(value: ZCStatusBehaviorEvent): ZCStatusBehaviorEvent {
    return { ...value };
}

function cloneStatusInstance(instance: ZCStatusInstance): ZCStatusInstance {
    return {
        ...instance,
        stackRemainingSeconds: instance.stackRemainingSeconds ? [...instance.stackRemainingSeconds] : undefined,
        runtimeBehavior: instance.runtimeBehavior ? cloneRuntimeBehavior(instance.runtimeBehavior) : undefined,
    };
}

function validRuntimeBehavior(value: unknown): value is ZCStatusBehaviorEvent {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    const finiteNonNegative = (child: unknown) => typeof child === 'number' && Number.isFinite(child) && child >= 0;
    const finitePositive = (child: unknown) => typeof child === 'number' && Number.isFinite(child) && child > 0;
    switch (record.kind) {
        case ZCStatusBehaviorKind.None:
            return true;
        case ZCStatusBehaviorKind.ExtraHit:
            return Number.isSafeInteger(record.everyNAttacks) && Number(record.everyNAttacks) > 0
                && finiteNonNegative(record.extraDamagePct);
        case ZCStatusBehaviorKind.Periodic:
            return finitePositive(record.intervalSeconds)
                && (record.effect === ZCStatusEffectKind.Damage || record.effect === ZCStatusEffectKind.Heal)
                && finiteNonNegative(record.amountPct)
                && (record.basis === ZCStatusBasis.TargetMaxHp || record.basis === ZCStatusBasis.SenderAttack)
                && (record.capAttackMultiplier == null || finiteNonNegative(record.capAttackMultiplier));
        case ZCStatusBehaviorKind.OnHitAppend:
            return finiteNonNegative(record.chancePct) && typeof record.effectName === 'string';
        case ZCStatusBehaviorKind.ConditionalOneShot:
            return typeof record.condition === 'string' && typeof record.effectName === 'string';
        case ZCStatusBehaviorKind.Custom:
            return typeof record.key === 'string';
        case ZCStatusBehaviorKind.LegacyTraction:
            return finiteNonNegative(record.range) && finiteNonNegative(record.speed);
        case ZCStatusBehaviorKind.LegacyDot:
            return finitePositive(record.intervalSeconds)
                && finiteNonNegative(record.flatDamagePerStack)
                && finiteNonNegative(record.targetMaxHpPctPerStack)
                && finiteNonNegative(record.senderAttack)
                && ZC_OWNER_ORDER.some((owner) => owner === record.sourceOwner)
                && (record.capAttackMultiplier == null || finiteNonNegative(record.capAttackMultiplier))
                && (record.extraEveryTicks == null
                    || (Number.isSafeInteger(record.extraEveryTicks) && Number(record.extraEveryTicks) >= 1))
                && (record.extraFlatDamage == null || finiteNonNegative(record.extraFlatDamage));
        default:
            return false;
    }
}
