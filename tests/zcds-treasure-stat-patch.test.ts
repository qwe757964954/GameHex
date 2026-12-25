import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ZCModifierDomain, ZCStatOperation } from '../assets/script/app/generated/refGen/ZCConfigEnums';
import type { ZCDeckBonuses, ZCDeckCard, ZCUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import type { ZCDamageSource, ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import {
    compileZCCombatBuild,
    parseZCModifierCatalogs,
    resolveZCUnitCombatStats,
    type ZCUnitStatPatch,
} from '../assets/script/app/zcds/model/ZCModifierRuntime';
import {
    applyZCTypedUnitModifiers,
    assertZCUnitPatchOperation,
    ZCModifierSourceKind,
    type ZCTypedModifier,
} from '../assets/script/app/zcds/model/ZCStatSchema';
import {
    ZCAttackResolutionSystem,
    type IZCAttackResolutionContext,
} from '../assets/script/app/zcds/model/systems/ZCAttackResolutionSystem';
import {
    ZCDamageResolutionSystem,
    type IZCDamageResolutionContext,
} from '../assets/script/app/zcds/model/systems/ZCDamageResolutionSystem';

/**
 * 宝物藏品槽③（skillDamage·单技能伤害）与槽②（damageTaken·受到伤害减少）的 patch 接线。
 *
 * 口径：
 *  · `skillDamage`（属性映射 operation=2/AddRate）：patch 存百分点 `skillDamagePct`，在 `unitDamage` /
 *    连射弹道里与最终伤害乘区相乘（`× (1 + skillDamagePct/100)`），只作用于持有该补丁的单位。
 *  · `damageTaken`（属性映射 operation=1/Add）：patch 存百分点 `damageTakenPct`（负=减伤），在受击结算里
 *    与 `statusSystem.statModsOf().damageTakenPct` 相加后走同一乘区。
 */

const OWNERS = Object.values(ZCOwner) as ZCOwner[];

function perOwner<T>(factory: () => T): Record<ZCOwner, T> {
    return Object.fromEntries(OWNERS.map((owner) => [owner, factory()])) as Record<ZCOwner, T>;
}

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function catalogs() {
    return parseZCModifierCatalogs(readRows('skillAttrModifier'), readRows('generalStar'), {
        pvpAttrMap: readRows('pvpAttrMap'),
        pvpModifierOverride: readRows('pvpModifierOverride'),
        pvpUnitGrowth: readRows('pvpUnitGrowth'),
        pvpSkillBinding: readRows('pvpSkillBinding'),
        pvpStatus: readRows('pvpStatus'),
    });
}

function unitFixture(unitId = '68008', attack = 100): ZCUnitDefinition {
    return {
        unitId, name: '杰克藕', maxHp: 1000, attack, moveSpeed: 0, attackRange: 30,
        attackInterval: 1, attackDuration: 0.3, attackHitTime: 0, bodyRadius: 6, spawnSeconds: 0,
        flying: false, canAttackAir: false, hero: false, prefabPath: '', prefabSize: 1,
        attackProfile: { skillId: 30717, name: '杰克藕普攻', mode: 2 },
    };
}

function unitState(overrides: Partial<ZCUnitState> = {}): ZCUnitState {
    return {
        id: 1, unitId: '68008', owner: ZCOwner.Player, cardId: '68008', tier: 1,
        sourceHexId: 1, targetHexId: null, progress: 0, hp: 1000, maxHp: 1000,
        battleState: 'idle', stateTime: 0, targetUnitId: null, targetWallHexId: null,
        targetBuildingHexId: null, nextAttackAt: 0, waitUntil: 0, attackHitDone: false,
        hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0,
        marchAngle: null, freeX: 0, freeY: 0, completedAttackCount: 0, shield: 0,
        ...overrides,
    } as unknown as ZCUnitState;
}

function snapshotOf(target: ZCUnitState): ZCSnapshot {
    return { version: 4, elapsedSeconds: 0, nextCombatEventId: 1, units: [target], hexes: [], statusEffects: { nextUid: 1, units: [] } } as unknown as ZCSnapshot;
}

// ────────────────────────────────────────────── 一、属性映射 → 单位 patch

test('真表：36900291「疾风箭伤害」进 skillDamagePct，36900336「坦克职业受到伤害减少」进 damageTakenPct', () => {
    const catalog = catalogs();
    const unit = unitFixture('68008');

    const skill = resolveZCUnitCombatStats(unit, compileZCCombatBuild(
        { unitId: '68008', equipmentModifierIds: [36900291] }, [unit], catalog));
    assert.equal(skill.statPatch.skillDamagePct, 15, '15 点旧值 × scale 0.01 = 0.15 → 存 15 百分点');
    assert.equal(skill.statPatch.damageTakenPct, undefined);
    assert.equal(skill.definition.attack, 100, '只进 patch，不改面板攻击');

    const tank = unitFixture('68008');
    const taken = resolveZCUnitCombatStats(tank, compileZCCombatBuild(
        { unitId: '68008', equipmentModifierIds: [36900336] }, [tank], catalog));
    assert.equal(taken.statPatch.damageTakenPct, -3, '旧值 −3 直接存百分点（负=减伤）');
    assert.equal(taken.statPatch.skillDamagePct, undefined);

    const doubled = resolveZCUnitCombatStats(unit, compileZCCombatBuild(
        { unitId: '68008', equipmentModifierIds: [36900291], skillModifierIds: [36900291] }, [unit], catalog));
    assert.equal(doubled.statPatch.skillDamagePct, 30, '两处来源按 AddRate 累加');
});

test('统计口径：skillDamage 只收 AddRate、damageTaken 只收 Add，叠加后写百分点', () => {
    const base = unitFixture();
    const typed = (sourceId: number, statId: ZCTypedModifier['statId'], operation: ZCStatOperation, value: number): ZCTypedModifier => ({
        sourceId, sourceKind: ZCModifierSourceKind.Equipment, targetUnitId: base.unitId,
        domain: ZCModifierDomain.Unit, statId, operation, value, priority: 100,
    });
    const { statPatch } = applyZCTypedUnitModifiers(base, [
        typed(1, 'skillDamage', ZCStatOperation.AddRate, 0.4),
        typed(2, 'skillDamage', ZCStatOperation.AddRate, 0.35),
        typed(3, 'damageTaken', ZCStatOperation.Add, -7),
        typed(4, 'damageTaken', ZCStatOperation.Add, -8),
    ], false);
    assert.ok(Math.abs((statPatch.skillDamagePct ?? 0) - 75) < 1e-9, `skillDamagePct=${statPatch.skillDamagePct}`);
    assert.ok(Math.abs((statPatch.damageTakenPct ?? 0) + 15) < 1e-9, `damageTakenPct=${statPatch.damageTakenPct}`);

    assert.throws(() => assertZCUnitPatchOperation('skillDamage', ZCStatOperation.Add, '测试'),
        /skillDamage 不支持/);
    assert.throws(() => assertZCUnitPatchOperation('damageTaken', ZCStatOperation.AddRate, '测试'),
        /damageTaken 不支持/);
});

// ────────────────────────────────────────────── 二、unitDamage 乘区

function attackContext(patch: ZCUnitStatPatch | undefined, unit: ZCUnitState, definition: ZCUnitDefinition): IZCAttackResolutionContext {
    const statPatches = perOwner(() => new Map<string, ZCUnitStatPatch>());
    if (patch) statPatches[unit.owner].set(unit.unitId, patch);
    const card = { id: unit.cardId } as unknown as ZCDeckCard;
    const cards = perOwner(() => new Map<string, ZCDeckCard>());
    cards[ZCOwner.Player].set(card.id, card);
    cards[ZCOwner.Enemy].set(card.id, card);
    return {
        rules: { combatDistanceScale: 0.3, combatDamageMultiplier: 1, unitAttackPerTier: 0 } as unknown as IZCAttackResolutionContext['rules'],
        statusSystem: { statModsOf: () => ({}) } as unknown as IZCAttackResolutionContext['statusSystem'],
        effectiveDefinition: () => definition,
        counters: [],
        cards,
        skillRuntime: perOwner(() => new Map()),
        statPatches,
        deckBonuses: perOwner<ZCDeckBonuses>(() => ({ unitAttackMultiplier: 1 }) as unknown as ZCDeckBonuses),
        unitById: new Map(),
    } as unknown as IZCAttackResolutionContext;
}

test('技能伤害补丁：unitDamage 按 ×(1+skillDamagePct/100) 乘算，与最终伤害独立相乘', () => {
    const unit = unitState();
    const definition = unitFixture();
    const damageWith = (patch?: ZCUnitStatPatch, targetUnitId = '68008'): number =>
        ZCAttackResolutionSystem.unitDamage(
            attackContext(patch, unit, definition), unitState({ unitId: targetUnitId }), ZCOwner.Enemy, '68028');

    assert.equal(damageWith(undefined), 100, '无补丁：攻击 100 × 1');
    assert.equal(damageWith({ skillDamagePct: 50 }), 150, '单技能伤害 +50%');
    assert.equal(damageWith({ damageRatePct: 20, skillDamagePct: 50 }), 180, '最终伤害 +20% × 单技能伤害 +50%');
    assert.equal(damageWith({ skillDamagePct: 50 }, '68009'), 100,
        '补丁挂在 68008 上，68009 的伤害不受影响');
});

test('技能伤害补丁：中立援军单位走空 patch，不吃词条加成', () => {
    const definition = unitFixture();
    const unit = unitState();
    const patch: ZCUnitStatPatch = { skillDamagePct: 50 };
    const context = attackContext(patch, unit, definition);
    assert.equal(ZCAttackResolutionSystem.unitDamage(
        context, unit, ZCOwner.Enemy, '68028'), 150);
    //  中立援军的 definition/补丁都走 neutralSkillRuntime/emptyStatPatch 分支
    unit.neutralReinforcement = true;
    context.effectiveDefinition = () => definition;
    assert.equal(ZCAttackResolutionSystem.unitDamage(
        context, unit, ZCOwner.Enemy, '68028'), 100);
});

test('技能伤害补丁：连射弹道 sendBurstShot 同样乘入', () => {
    const definition = unitFixture();
    const unit = unitState({ burstDamageRate: 0.5 });
    const context = attackContext({ skillDamagePct: 50 }, unit, definition);
    const target = { kind: 'unit', id: 2, x: 100, y: 0, bodyRadius: 6, cardId: '68028' };
    const state = { projectiles: [], combatEvents: [], elapsedSeconds: 0, nextCombatEventId: 1 } as unknown as ZCSnapshot;
    (context as unknown as { currentTarget: () => unknown }).currentTarget = () => target;
    (context as unknown as { unitPosition: () => { x: number; y: number } }).unitPosition = () => ({ x: 0, y: 0 });
    //  unitDamageBase：100 × 0.5（burstDamageRate）× 1.5（skillDamagePct 50）= 75
    ZCAttackResolutionSystem.sendBurstShot(state, unit, context);
    assert.equal(state.projectiles.length, 1);
    assert.ok(Math.abs(state.projectiles[0].baseDamage - 75) < 1e-9,
        `baseDamage=${state.projectiles[0].baseDamage}`);
});

// ────────────────────────────────────────────── 三、damageTaken 受伤结算

function damageContext(statusMods: Record<string, number>, patch?: ZCUnitStatPatch): IZCDamageResolutionContext {
    const statPatches = perOwner(() => new Map<string, ZCUnitStatPatch>());
    if (patch) statPatches[ZCOwner.Player].set('68008', patch);
    return {
        statusSystem: { statModsOf: () => statusMods } as unknown as IZCDamageResolutionContext['statusSystem'],
        units: { byId: new Map() } as unknown as IZCDamageResolutionContext['units'],
        damageDealt: { [ZCOwner.Player]: 0, [ZCOwner.Enemy]: 0, neutral: 0 },
        damageTaken: { [ZCOwner.Player]: 0, [ZCOwner.Enemy]: 0, neutral: 0 },
        statPatches,
    } as unknown as IZCDamageResolutionContext;
}

test('受伤补丁：damageTakenPct 与 statusMods.damageTakenPct 同口径相加', () => {
    const source = { owner: ZCOwner.Enemy, kind: 'unit', unitId: 999 } as unknown as ZCDamageSource;
    const hit = (statusMods: Record<string, number>, patch?: ZCUnitStatPatch, overrides?: Partial<ZCUnitState>): number => {
        const target = unitState(overrides);
        const result = ZCDamageResolutionSystem.damageUnit(
            snapshotOf(target), target, 100, source, damageContext(statusMods, patch));
        return result!.applied;
    };

    assert.equal(hit({}), 100, '无补丁无状态：原样 100');
    assert.equal(hit({}, { damageTakenPct: -20 }), 80, '坦克件 −20%');
    assert.equal(hit({ damageTakenPct: -10 }, { damageTakenPct: -20 }), 70, '状态 −10% 与补丁 −20% 相加');
    assert.equal(hit({}, { damageTakenPct: -100 }), 0, '夹到 0 下限');
    assert.equal(hit({}, { damageTakenPct: -20 }, { unitId: '68009' }), 100, '补丁挂在 68008 上，68009 不受影响');
    assert.equal(hit({}, { damageTakenPct: -20 }, { neutralReinforcement: true }), 100, '中立援军不吃补丁');
});
