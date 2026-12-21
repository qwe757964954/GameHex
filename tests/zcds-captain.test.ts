import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readRefRows } from './helpers/ref-kvc';
import { normalizeBattleUnit, parseBattleHeroAttrs } from '../assets/script/app/battle/BattleStartModel';
import { ZCAttackTrait, ZCCardType, ZCCombatEventType } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import protobufRoot from '../assets/script/lib/protobuf/protoCompiledStatic';
import { ZCGameModel } from '../assets/script/app/zcds/model/ZCGameModel';
import type { ZCHexState, ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { configureZCMap, parseZCMap, ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { captureZCMatchConfig, type ZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { ZCMapGeometry } from '../assets/script/app/zcds/model/ZCMapGeometry';
import { isCaptainCardRow, loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { buildZCBattleEntry } from '../assets/script/app/zcds/application/ZCBattleEntryBuilder';
import { buildZCClientCombatConfig } from '../assets/script/app/zcds/application/ZCClientCombatConfig';
import { ZC_RUNTIME_TABLE_NAMES } from '../assets/script/app/zcds/application/ZCRuntimePrecompiler';
import { ZCSnapshotCodec } from '../assets/script/app/zcds/model/ZCSnapshotCodec';
import { buildZCVisualResourcePlan } from '../assets/script/app/zcds/model/ZCVisualResourcePlan';
import { ZC_EFFECT_PATHS } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { getZCModifierCatalogs } from '../assets/script/app/zcds/model/ZCModifierRuntime';
import { ZCOutcomeSystem } from '../assets/script/app/zcds/model/systems/ZCOutcomeSystem';
import { ZCUnitRegistry } from '../assets/script/app/zcds/model/systems/ZCUnitRegistry';
import { hexGridDistance } from '../assets/script/core/hex/HexGridLayout';

const tables = Object.fromEntries(ZC_RUNTIME_TABLE_NAMES.map(name => [name, readRefRows(name)])) as unknown as ZCPvpTables;
loadPvpTables(tables);
configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')));
const base = captureZCMatchConfig();
const prepared = { baseMatchConfig: base } as Parameters<typeof buildZCBattleEntry>[0];
const match = buildZCBattleEntry(prepared).matchConfig;
const config = { ...match, rules: { ...match.rules, initialGold: 0, hqIncomeAmount: 0 } };
const home = config.map.playerHomeId;
const clockKey = `captain:${home}`;

function captainOf(state: ZCSnapshot, owner = ZCOwner.Player): ZCUnitState {
    const unit = state.units.find(unit => unit.captain && unit.hp > 0 && unit.owner === owner);
    assert.ok(unit);
    return unit;
}

function advance(game: ZCGameModel, seconds: number): void {
    while (seconds > 5) {
        game.tick(5);
        seconds -= 5;
    }
    game.tick(seconds);
}

function setup(input: ZCMatchConfig = config, snapshot?: ZCSnapshot) {
    let seed = 20261127;
    const game = new ZCGameModel(snapshot, () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 0x100000000;
    }, input);
    const harness = game as unknown as {
        readonly units: ZCUnitRegistry;
        damageUnit(target: ZCUnitState, damage: number, source: { kind: 'artifact' | 'unit' | 'building'; owner: ZCOwner; unitId?: number }): void;
        damageBuilding(source: { owner: ZCOwner; freeX: number; freeY: number }, target: ZCHexState, damage: number): void;
        spawnUnit(owner: ZCOwner, card: typeof config.playerDeck[number], tier: number, id: number): ZCUnitState;
    };
    return { game, state: game.snapshot as ZCSnapshot, harness };
}

test('主角专用行能开局、准备首屏美术，主城仍使用原有产金和建筑属性', () => {
    const captainRow = readRefRows('pvpCard').find(isCaptainCardRow);
    assert.ok(captainRow);
    const definition = config.units.find(unit => unit.captain);
    assert.ok(definition);
    assert.equal(definition.unitId, String(captainRow.unitId ?? captainRow.id));
    assert.equal(definition.attackProfile.empoweredSkillId, undefined);
    assert.equal(definition.empoweredProfile, undefined);
    assert.equal(config.captainSpawnSeconds, 30);
    assert.equal(config.rules.hqIncomeIntervalSeconds, 6);
    const hq = readRefRows('pvpCard').find(row => Number(row.type) === 5);
    assert.ok(hq);
    assert.equal(config.rules.hqMaxHp, Number(hq.baseHp) + Number(hq.cyclePerTierValue));
    assert.ok([...config.playerDeck, ...config.enemyDeck].every(card => card.unitId !== definition.unitId));
    const plan = buildZCVisualResourcePlan(config.units, getZCModifierCatalogs().adapters, []);
    assert.ok(plan.units.includes(definition));
    assert.ok(plan.effectPaths.includes(ZC_EFFECT_PATHS.fissionSpawn));
});

test('开局双方各产一只，存活时封顶，死亡或读档后等待完整复活周期', () => {
    const { game, state, harness } = setup();
    game.tick(0.05);
    const captain = captainOf(state);
    assert.equal(captain.battleState, 'born');
    assert.equal(harness.units.count(ZCOwner.Player), 0);
    assert.equal(harness.units.countAll(ZCOwner.Player), 1);
    assert.equal(ZCOutcomeSystem.scoreFor(state, ZCOwner.Player, home).totalUnitHp, 0);
    assert.equal(state.combatEvents.filter(event => event.effectPrefabPath === ZC_EFFECT_PATHS.fissionSpawn).length, 2);
    advance(game, 60);
    assert.equal(captainOf(state), captain);
    assert.equal(state.units.filter(unit => unit.captain).length, 2);
    assert.equal(state.spawnClocks[clockKey], 30);
    assert.equal(state.spawnClocks[`captain:${config.map.enemyHomeId}`], 30);
    harness.damageUnit(captain, captain.hp, { owner: ZCOwner.Enemy, kind: 'artifact' });
    assert.equal(state.spawnClocks[clockKey], 0);
    advance(game, 15);
    const saved = ZCSnapshotCodec.clone(game.snapshot);
    const restored = setup(config, saved);
    advance(restored.game, 14.9);
    assert.equal(restored.state.units.some(unit => unit.captain && unit.owner === ZCOwner.Player), false);
    advance(restored.game, 0.2);
    assert.notEqual(captainOf(restored.state).id, captain.id);
    assert.equal(restored.harness.units.count(ZCOwner.Player), 0);
});

test('关闭产出或塔防时不产主角', () => {
    for (const input of [{ ...config, captainSpawnSeconds: 0 }, { ...config, pveDefence: { cards: [], waves: [] } }]) {
        const { game, state } = setup(input);
        game.tick(1);
        assert.equal(state.units.some(unit => unit.captain), false);
        assert.equal(state.spawnClocks[clockKey], undefined);
    }
});

test('四席各自记账，失去全部建筑的主角仍可在地图内巡逻', () => {
    const map = parseZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-map-v3-4p.json', 'utf8')));
    const { game, state, harness } = setup({ ...config, map, rules: { ...config.rules, captainSearchRadius: 0 } });
    game.tick(0.25);
    assert.equal(state.units.filter(unit => unit.captain).length, 4);
    assert.equal(Object.keys(state.spawnClocks).filter(key => key.startsWith('captain:')).length, 4);
    const captain = captainOf(state, ZCOwner.Enemy);
    const enemyHome = state.hexes[map.homes[1]];
    const start = map.hexes[enemyHome.id];
    enemyHome.wallHp = 0;
    harness.damageBuilding({ owner: ZCOwner.Player, freeX: start.x, freeY: start.y }, enemyHome, enemyHome.hp);
    assert.equal(captain.captainAnchorHexId, null);
    advance(game, 10);
    assert.equal(captainOf(state, ZCOwner.Enemy), captain);
    assert.equal(captain.captainPhase, 'patrol');
    const geometry = new ZCMapGeometry(map);
    assert.notEqual(geometry.hexIdAt(captain.freeX, captain.freeY), null);
});

test('巡逻落点在三格内，主城被毁后存活主角改锚，快照拒绝非法阶段', () => {
    const { game, state, harness } = setup();
    game.tick(0.05);
    const captain = captainOf(state);
    const geometry = new ZCMapGeometry(config.map);
    const anchor = config.map.hexes[home];
    let sampled = 0;
    let idled = false;
    for (let i = 0; i < 300; i++) {
        game.tick(0.05);
        if (captain.captainPatrolWaitUntil > state.elapsedSeconds) idled = true;
        if (captain.captainPatrolX === undefined) continue;
        const id = geometry.hexIdAt(captain.captainPatrolX, captain.captainPatrolY);
        assert.notEqual(id, null);
        assert.ok(hexGridDistance(anchor, config.map.hexes[id]) <= config.rules.captainPatrolRadiusHex);
        sampled++;
    }
    assert.ok(sampled > 0 && idled);
    const replacement = state.hexes[anchor.neighbors[0]];
    replacement.owner = ZCOwner.Player;
    replacement.state = 'developed';
    replacement.building = 'mine';
    replacement.hp = replacement.maxHp = 100;
    const second = state.hexes[anchor.neighbors[1]];
    second.owner = ZCOwner.Player;
    second.state = 'developed';
    second.building = 'mine';
    second.hp = second.maxHp = 100;
    const farther = config.map.hexes[second.id];
    const closest = config.map.hexes[replacement.id];
    captain.freeX = closest.x + (closest.x - farther.x) * 0.1;
    captain.freeY = closest.y + (closest.y - farther.y) * 0.1;
    const attacker = { owner: ZCOwner.Enemy, freeX: anchor.x, freeY: anchor.y };
    state.hexes[home].wallHp = 0;
    harness.damageBuilding(attacker, state.hexes[home], state.hexes[home].hp);
    assert.equal(captain.captainAnchorHexId, replacement.id);
    assert.equal(state.spawnClocks[clockKey], undefined);
    assert.equal(captainOf(state), captain);

    const saved = ZCSnapshotCodec.clone(state);
    const oldCaptain = captainOf(saved);
    oldCaptain.captainAnchorHexId = home;
    oldCaptain.captainPhase = undefined;
    const restored = setup(config, saved);
    assert.equal(captainOf(restored.state).captainPhase, 'patrol');
    assert.equal(captainOf(restored.state).captainAnchorHexId, null);
    restored.game.tick(0.05);
    assert.equal(captainOf(restored.state).captainAnchorHexId, replacement.id);
    assert.ok(ZCSnapshotCodec.errors({ ...saved, units: [{ ...oldCaptain, captainPhase: 'spawn' }] }, config)
        .includes('units[0].captainPhase'));

    harness.damageUnit(captain, captain.hp, { owner: ZCOwner.Enemy, kind: 'artifact' });
    advance(game, 31);
    assert.equal(state.units.some(unit => unit.captain && unit.owner === ZCOwner.Player), false);
    assert.equal(state.spawnClocks[clockKey], undefined);
});

test('受击强锁可跨半径，已有锁定不被更近单位或守家求援打断', () => {
    const { game, state, harness } = setup({
        ...config,
        // 固定追击速度，使 5.1 秒的窗口足够跨过 250，排除主角数值调整的影响。
        units: config.units.map(unit => unit.captain ? { ...unit, moveSpeed: 50 } : unit),
    });
    game.tick(0.25);
    const captain = captainOf(state);
    const enemy = captainOf(state, ZCOwner.Enemy);
    const x = captain.freeX;
    const y = captain.freeY;
    enemy.freeX = x + 550;
    enemy.freeY = y;
    enemy.hp = enemy.maxHp = 1e6;
    game.tick(0.05);
    assert.equal(captain.targetUnitId, null);
    harness.damageUnit(captain, 1, { owner: ZCOwner.Enemy, kind: 'unit', unitId: enemy.id });
    game.tick(0.05);
    assert.equal(captain.targetUnitId, enemy.id);
    assert.equal(captain.captainPhase, 'combat');
    const card = config.enemyDeck.find(card => card.unitId);
    assert.ok(card);
    const closer = harness.spawnUnit(ZCOwner.Enemy, card, 1, home);
    closer.freeX = captain.freeX + 10;
    closer.freeY = captain.freeY;
    harness.damageUnit(captain, 1, { owner: ZCOwner.Enemy, kind: 'unit', unitId: closer.id });
    const before = captain.freeX;
    captain.hp = captain.maxHp = 1e6;
    advance(game, 5.1);
    assert.equal(captain.targetUnitId, enemy.id);
    assert.ok(captain.freeX > before + 250);
    assert.equal(captain.targetBuildingHexId, null);
    assert.equal(captain.targetWallHexId, null);
});

test('正式进战按席位应用主角的服务端属性，主角仍由主城产出', () => {
    const captainDef = config.units.find(unit => unit.captain);
    assert.ok(captainDef);
    const captainUnitId = captainDef.unitId;
    const heroId = Number(captainUnitId);
    const units = ['enemy', 'self'].map((roleId, index) => ({
        campId: index + 1, roleId, serverId: 1, name: roleId, power: 1,
        avatarId: '', headFrameId: '', gradeId: 1, gradeScore: 1,
        heroIds: [68001], captain: { heroId, level: 1 }, artifactId: 1, artifactLevel: 1,
        heroAttrs: parseBattleHeroAttrs([{ heroId, attrs: roleId === 'self' ? [
            { attrId: 'attack', value: '200' },
            { attrId: 'attack.addRate', value: '-25' },
            { attrId: 'maxHp', value: '500' },
            { attrId: 'levelHpRatio', value: '1.2' },
        ] : [
            { attrId: 'attack', value: '80' },
            { attrId: 'levelAttackRatio', value: '0' },
            { attrId: 'maxHp', value: '300' },
        ] }]),
    }));
    const battle = { battleId: 'captain', seed: '42', version: 'test', units };
    const { matchConfig } = buildZCBattleEntry(prepared, { battle, selfRoleId: 'self' });
    for (const deck of [matchConfig.playerDeck, matchConfig.enemyDeck]) {
        assert.equal(deck.some(card => card.id === captainUnitId || card.type === ZCCardType.Captain), false);
    }
    const { game, state } = setup(matchConfig);
    game.tick(0.05);
    assert.equal(game.effectiveDefinitionForUnit(ZCOwner.Player, captainUnitId).attack, 150);
    assert.equal(game.effectiveDefinitionForUnit(ZCOwner.Enemy, captainUnitId).attack, 0);
    assert.equal(captainOf(state).maxHp, 600);
    assert.equal(captainOf(state, ZCOwner.Enemy).maxHp, 300);

    const combined = buildZCClientCombatConfig(config, battle, 'self', undefined, {
        player: { ownedSkinIds: [1], collectionRows: [{ skinCount: 1, attackRate: 10, hpRate: 25 }] },
    }).config;
    assert.deepEqual(combined.unitRates?.player?.[captainUnitId], { attackRate: 1.1, hpRate: 1.5 });
});

test('主角皮肤收集倍率按席位注入，同一皮肤只计一次', () => {
    const captainDef = config.units.find(unit => unit.captain);
    assert.ok(captainDef);
    const captainUnitId = captainDef.unitId;
    const collectionRows = readRefRows('leadSkinCollect').map(row => ({
        skinCount: Number(row.skinCount), attackRate: Number(row.attackRate), hpRate: Number(row.hpRate),
    }));
    const [skin] = readRefRows('leadSkin');
    const result = buildZCClientCombatConfig(config, null, undefined, undefined, {
        player: { ownedSkinIds: [Number(skin.id), Number(skin.id)], collectionRows },
    });
    assert.deepEqual(result.skipped, []);
    const { game, state } = setup(result.config);
    game.tick(0.05);
    assert.ok(captainOf(state).maxHp > captainOf(state, ZCOwner.Enemy).maxHp);
    assert.equal(result.config.unitRates?.player?.[captainUnitId].attackRate, 1.03);
    assert.equal(result.config.unitRates?.enemy?.[captainUnitId], undefined);
});

test('协议未下发卡牌 1001 的席位不出主角，下发 1001 时按席位产出并完整闭环 skinId', () => {
    const schema = protobufRoot.com.xkhy.tafang.cmd.CmdBattleUnitInfo;
    const map3p = parseZCMap(JSON.parse(readFileSync('assets/resources/config/maps/tri_beginner.json', 'utf8')));
    const base3p = { ...config, map: map3p };
    const eightHeroes = [68001, 68002, 68005, 68030, 68033, 68021, 68012, 68004];
    const decodeUnit = (packet: Record<string, unknown>) =>
        normalizeBattleUnit(schema.decode(schema.encode(packet).finish()));

    // 玩家无 1001（即使带 skinId/attrs[1001] 也不产出）；两机器人把 1001 放在 8 英雄+2001+2002 之后并带不同 skinId。
    const playerUnit = decodeUnit({
        showInfo: { roleId: 10371, serverId: 1, power: 536, name: '迟安布雷', img: 70001, headFrame: 100402, gradeId: 1001, gradeScore: 0 },
        campId: 1, unitId: 1, unitType: 1, artifactId: 69001, artifactLevel: 1, wallLevel: 1,
        skinId: 80001,
        heroInfos: eightHeroes.map(heroId => ({ heroId, level: 4 })),
        attrs: [{ heroId: 1001, attrs: [{ attrId: 'attack', value: '999' }] }],
    });
    const bot1Unit = decodeUnit({
        showInfo: { roleId: 1, serverId: 0, power: 484, name: '空痕之德克', img: 70023, headFrame: 0, gradeId: 0, gradeScore: 0 },
        campId: 2, unitId: 2, unitType: 2, artifactId: 0, artifactLevel: 0, wallLevel: 1,
        skinId: 80001,
        heroInfos: [
            ...eightHeroes.map(heroId => ({ heroId, level: 3 })),
            { heroId: 2001, level: 1 }, { heroId: 2002, level: 1 }, { heroId: 1001, level: 1 },
        ],
        attrs: [{ heroId: 1001, attrs: [{ attrId: 'attack.addRate', value: '1' }, { attrId: 'maxHp.addRate', value: '1' }] }],
    });
    const bot2Unit = decodeUnit({
        showInfo: { roleId: 2, serverId: 0, power: 475, name: '夏之鵺炎', img: 70012, headFrame: 0, gradeId: 0, gradeScore: 0 },
        campId: 3, unitId: 3, unitType: 2, artifactId: 0, artifactLevel: 0, wallLevel: 1,
        skinId: 80002,
        heroInfos: [
            { heroId: 1001, level: 1 },
            ...eightHeroes.map(heroId => ({ heroId, level: 3 })),
            { heroId: 2001, level: 1 }, { heroId: 2002, level: 1 },
        ],
    });
    assert.ok(playerUnit && bot1Unit && bot2Unit);
    assert.equal(playerUnit.captain, undefined);
    assert.deepEqual(playerUnit.heroIds, eightHeroes);
    assert.deepEqual(bot1Unit.captain, { heroId: 1001, level: 1 });
    assert.deepEqual(bot1Unit.heroIds, eightHeroes, '1001 拆出后不占 8 张英雄卡名额');
    assert.deepEqual(bot2Unit.captain, { heroId: 1001, level: 1 });
    assert.deepEqual(bot2Unit.heroIds, eightHeroes, '1001 排首位也不挤掉第 8 张英雄卡');

    const battle = { battleId: 'tri-captain-gate', seed: '123', version: '1.0.1', units: [playerUnit, bot1Unit, bot2Unit] };
    const built = buildZCClientCombatConfig(base3p, battle, '10371').config;
    assert.deepEqual(built.ownerCaptains, {
        player: { enabled: false },
        enemy: { enabled: true, skinId: 80001 },
        enemy2: { enabled: true, skinId: 80002 },
    });

    const { game, state } = setup(built);
    game.tick(0.05);
    assert.equal(state.units.some(unit => unit.captain && unit.owner === ZCOwner.Player), false, '无 1001 的玩家席位不能产出主角');
    assert.equal(state.units.filter(unit => unit.captain).length, 2, '仅含 1001 的两个机器人席位产出主角');
    assert.ok(captainOf(state, ZCOwner.Enemy));
    assert.ok(captainOf(state, ZCOwner.Enemy2));
    assert.equal(game.createRenderFrame().captainRespawns?.size ?? 0, 0);

    // 皮肤战斗参数按席位生效（leadSkin: 80001 刺客守护 55/0.75，80002 重剑守护 55/1.1）
    const enemyDef = game.effectiveDefinitionForUnit(ZCOwner.Enemy, '1001');
    const enemy2Def = game.effectiveDefinitionForUnit(ZCOwner.Enemy2, '1001');
    assert.equal(enemyDef.attackRange, 55);
    assert.equal(enemyDef.attackInterval, 0.75);
    assert.equal(enemy2Def.attackRange, 55);
    assert.equal(enemy2Def.attackInterval, 1.1);
    assert.equal(game.effectiveDefinitionForUnit(ZCOwner.Player, '1001').attack, 22, '无 1001 席位不应用服务端主角属性');
});

test('主角皮肤切远程普攻时，攻击方式与战斗音效同步跟随，未知 skinId 回落默认配置', () => {
    const rangedSkill = config.attackSkills?.['30151'];
    assert.ok(rangedSkill, 'pvpSkill 应含远程普攻 30151');
    const customConfig: ZCMatchConfig = {
        ...config,
        ownerCaptains: {
            player: { enabled: true, skinId: 80099 },
            enemy: { enabled: true, skinId: 99999 },
        },
        captainSkins: {
            ...config.captainSkins,
            '80099': {
                skinId: 80099,
                name: '远程测试皮肤',
                modelPath: 'skel/主角皮肤_刺客守护/gjsw',
                attackSkillId: 30151,
                attackProfile: {
                    ...rangedSkill,
                    empoweredEvery: undefined,
                    empoweredSkillId: undefined,
                    secondarySkillId: undefined,
                    legacyEffectKeys: undefined,
                },
                attackRange: 700,
                attackInterval: 0.75,
                respawnHeadIcon: 'tx_03',
            },
        },
    };
    const { game, state } = setup(customConfig);
    game.tick(0.05);
    const playerCaptain = captainOf(state, ZCOwner.Player);
    const enemyCaptain = captainOf(state, ZCOwner.Enemy);
    const playerDef = game.effectiveDefinitionForUnit(ZCOwner.Player, '1001');
    const enemyDef = game.effectiveDefinitionForUnit(ZCOwner.Enemy, '1001');
    assert.equal(playerDef.attackRange, 700);
    assert.equal(playerDef.attackInterval, 0.75);
    assert.equal(playerDef.attackProfile.mode, ZCCombatEventType.Projectile);
    assert.equal(playerDef.attackProfile.empoweredSkillId, undefined);
    assert.deepEqual(game.attackInfoForUnit(playerCaptain.id), {
        trait: ZCAttackTrait.Archer,
        attackSkillId: 30151,
        activeSkillIds: [],
    });
    assert.equal(enemyDef.attackRange, config.units.find(unit => unit.captain)!.attackRange);
    assert.equal(game.attackInfoForUnit(enemyCaptain.id)?.trait, ZCAttackTrait.Warrior);
});
