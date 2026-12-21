import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ZCGameModel } from '../assets/script/app/zcds/model/ZCGameModel';
import { configureZCMap, ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { captureZCMatchConfig, withZCGeneralStarSelections } from '../assets/script/app/zcds/model/ZCMatchConfig';

import {
    compileZCCombatBuild, compileZCCampGemLoadouts, getZCModifierCatalogs, parseZCModifierCatalogs,
} from '../assets/script/app/zcds/model/ZCModifierRuntime';
import { compileZCMatchRuntime } from '../assets/script/app/zcds/model/ZCMatchRuntimeCompiler';
import { ZCAttackResolutionSystem, type IZCAttackResolutionContext } from '../assets/script/app/zcds/model/systems/ZCAttackResolutionSystem';
import type { ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(
        source.k.map((key, index) => [key, values[index]]),
    ));
}

function prepareMatch() {
    //  `pvpUnit` 已于 2026-09-20 并入 `pvpCard`（单位列内联、加 `unit` 前缀），表已下线。
    const names = [
        'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
        'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams',
        'skillAttrModifier', 'generalStar', 'pvpAttrMap', 'pvpModifierOverride',
        'pvpSkillBinding', 'pvpSkillPlan', 'pvpUnitGrowth', 'pvpStatus',
    ];
    const tables = Object.fromEntries(names.map((name) => [name, readRows(name)])) as unknown as ZCPvpTables;
    loadPvpTables(tables);
    configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')));

    return captureZCMatchConfig();
}

test('武将星级兼容入口经真表覆盖后按席位隔离', () => {
    const base = prepareMatch();
    const match = withZCGeneralStarSelections(base, {
        player: [{ generalId: 68001, star: 1 }],
    });
    const model = new ZCGameModel(null, () => .1, match);
    const catalogAttack = model.definitionForUnit('68001').attack;

    assert.equal(catalogAttack, 12);
    assert.equal(model.effectiveDefinitionForUnit('player', '68001').attack, 20);
    assert.equal(model.effectiveDefinitionForUnit('enemy', '68001').attack, 12);
    assert.equal(compileZCMatchRuntime(match).legacyAttributes.player.get('68001')?.攻击力, 80);
    assert.deepEqual(match.modifiers?.player[0].unsupportedAttributes, []);
});

test('真表克制与常驻伤害倍率经过对局编译影响攻击结算', () => {
    const base = prepareMatch();
    const catalogs = getZCModifierCatalogs();
    const player = [
        ...compileZCCombatBuild({ unitId: '68001', heroLevel: 5 }, base.units, catalogs),
        ...compileZCCombatBuild({ unitId: '68008', heroLevel: 2 }, base.units, catalogs),
    ];
    const compiled = compileZCMatchRuntime(captureZCMatchConfig({
        ...base,
        modifiers: { player },
        ownerDecks: { player: [], enemy: [] },
    }));
    assert.equal(compiled.unitStatPatches.player.get('68001')?.counterCamp2Pct, 9);
    assert.equal(compiled.unitStatPatches.player.get('68008')?.damageRatePct, 6);
    assert.equal(compiled.unitStatPatches.enemy.get('68001')?.counterCamp2Pct, undefined);
    assert.equal(compiled.unitStatPatches.enemy.get('68008')?.damageRatePct, undefined);

    const attackerCard = base.playerDeck.find((card) => card.unitId === '68001');
    const matching = base.playerDeck.find((card) => card.traits?.camp === 2);
    const different = base.playerDeck.find((card) => card.traits?.camp === 1);
    assert.ok(attackerCard && matching && different);
    const cards = {
        player: new Map([[attackerCard.id, attackerCard]]),
        enemy: new Map([[matching.id, matching], [different.id, different]]),
    };
    const context = {
        counters: [],
        cards,
        unitById: new Map(),
        statPatches: compiled.unitStatPatches,
        effectiveDefinition(unit: ZCUnitState) {
            return { ...compiled.effectiveDefinitions[unit.owner].get(unit.unitId), attack: 100, hero: false };
        },
        rules: { combatDamageMultiplier: 1, unitAttackPerTier: 0 },
        statusSystem: { statModsOf: () => ({}) },
        deckBonuses: compiled.deckBonuses,
    } as unknown as IZCAttackResolutionContext;
    const attacker = { id: 1, owner: ZCOwner.Player, unitId: '68001', cardId: attackerCard.id, tier: 1 } as ZCUnitState;
    assert.equal(ZCAttackResolutionSystem.counterMultiplierFor(attacker, ZCOwner.Enemy, matching.id, context), 1.09);
    assert.equal(ZCAttackResolutionSystem.counterMultiplierFor(attacker, ZCOwner.Enemy, different.id, context), 1);

    const damageUnit = { id: 2, owner: ZCOwner.Player, unitId: '68008', cardId: '68008', tier: 1 } as ZCUnitState;
    const baseline = { ...context, statPatches: { ...compiled.unitStatPatches, player: new Map() } };
    assert.equal(ZCAttackResolutionSystem.unitDamage(baseline, damageUnit, ZCOwner.Enemy, null), 100);
    assert.equal(ZCAttackResolutionSystem.unitDamage(context, damageUnit, ZCOwner.Enemy, null), 106);
});

test('阵营宝石高血增伤映射为条件增伤并在目标血量高于 70% 时与伤害加成同乘区叠加', (t) => {
    const warnings = t.mock.method(console, 'warn', () => {});
    const base = prepareMatch();
    const catalogs = getZCModifierCatalogs();
    const player = compileZCCombatBuild({ unitId: '68001', gemModifierIds: [90000904] }, base.units, catalogs);
    const compiled = compileZCMatchRuntime(captureZCMatchConfig({
        ...base,
        modifiers: { player },
        ownerDecks: { player: [], enemy: [] },
    }));
    assert.equal(compiled.unitStatPatches.player.get('68001')?.highHpDamageRatePct, 15);
    assert.equal(compiled.unitStatPatches.enemy.get('68001')?.highHpDamageRatePct, undefined);
    const campLoadouts = compileZCCampGemLoadouts([90000904], new Set(['68001']), base.units, catalogs);
    assert.equal(campLoadouts.length, 1);
    assert.equal(campLoadouts[0].targetUnitId, '68001');
    assert.equal(campLoadouts[0].typedModifiers[0].statId, 'highHpDamageRate');
    assert.deepEqual(campLoadouts[0].unsupportedAttributes, []);
    const warningsText = JSON.stringify(warnings.mock.calls.map((call) => call.arguments));
    assert.doesNotMatch(warningsText, /90000904/);
    assert.doesNotMatch(warningsText, /对血量高于的怪物造成伤害百分比/);
    assert.doesNotMatch(warningsText, /阵营宝石存在缺失/);

    const attackerCard = base.playerDeck.find((card) => card.unitId === '68001');
    assert.ok(attackerCard);
    const highHp = { id: 2, owner: ZCOwner.Enemy, unitId: '68008', cardId: '68008', tier: 1, hp: 71, maxHp: 100 } as ZCUnitState;
    const edgeHp = { ...highHp, id: 3, hp: 70 };
    const lowHp = { ...highHp, id: 4, hp: 30 };
    const context = {
        counters: [],
        cards: { player: new Map([[attackerCard.id, attackerCard]]), enemy: new Map() },
        unitById: new Map([[highHp.id, highHp], [edgeHp.id, edgeHp], [lowHp.id, lowHp]]),
        statPatches: compiled.unitStatPatches,
        effectiveDefinition(unit: ZCUnitState) {
            return { ...compiled.effectiveDefinitions[unit.owner].get(unit.unitId), attack: 100, hero: false };
        },
        rules: { combatDamageMultiplier: 1, unitAttackPerTier: 0 },
        statusSystem: { statModsOf: () => ({}) },
        deckBonuses: compiled.deckBonuses,
    } as unknown as IZCAttackResolutionContext;
    const attacker = { id: 1, owner: ZCOwner.Player, unitId: '68001', cardId: attackerCard.id, tier: 1 } as ZCUnitState;
    assert.equal(ZCAttackResolutionSystem.unitDamage(context, attacker, ZCOwner.Enemy, '68008', 1, highHp.id), 115);
    assert.equal(ZCAttackResolutionSystem.unitDamage(context, attacker, ZCOwner.Enemy, '68008', 1, edgeHp.id), 100);
    assert.equal(ZCAttackResolutionSystem.unitDamage(context, attacker, ZCOwner.Enemy, '68008', 1, lowHp.id), 100);

    const combined = {
        ...context,
        statPatches: { player: new Map([['68001', { damageRatePct: 10, highHpDamageRatePct: 15 }]]) },
    } as unknown as IZCAttackResolutionContext;
    assert.equal(ZCAttackResolutionSystem.unitDamage(combined, attacker, ZCOwner.Enemy, '68008', 1, highHp.id), 125);
    assert.equal(ZCAttackResolutionSystem.unitDamage(combined, attacker, ZCOwner.Enemy, '68008', 1, edgeHp.id), 110);
});

test('对局公式属性跨来源按加法和替换顺序折叠且按席位隔离', () => {
    const base = prepareMatch();
    const catalogs = parseZCModifierCatalogs([
        { id: 1, modify: [{ type: '修改属性', data: { 攻击力: 10, 移动速度: 6 } }] },
        { id: 2, modify: [{ type: '替换属性', data: { 攻击力: 20 } }] },
        { id: 3, modify: [{ type: '修改属性', data: { 攻击力: 3, 移动速度: 4 } }] },
    ], [], { pvpAttrMap: readRows('pvpAttrMap') });
    const player = compileZCCombatBuild({
        unitId: '68001', equipmentModifierIds: [1], gemModifierIds: [2], skillModifierIds: [3],
    }, base.units, catalogs);
    const compiled = compileZCMatchRuntime(captureZCMatchConfig({ ...base, modifiers: { player } }));
    assert.deepEqual(compiled.legacyAttributes.player.get('68001'), { 攻击力: 23, 移动速度: 10 });
    assert.equal(compiled.legacyAttributes.enemy.get('68001'), undefined);
});
