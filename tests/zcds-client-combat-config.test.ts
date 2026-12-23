import { ZC_RUNTIME_CONFIG } from '../assets/script/app/zcds/model/ZCRuntimeConfigStore';
import { buildZCBattleEntry } from '../assets/script/app/zcds/application/ZCBattleEntryBuilder';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import type { ZCBattleStart } from '../assets/script/app/battle/BattleStartModel';
import { ZC_BATTLE_TYPE_CHAPTER, ZC_BATTLE_TYPE_SLG_MONSTER, ZC_BATTLE_UNIT_TYPE, normalizeBattleUnit, parseBattleBuffs, parseBattleHeroAttrs } from '../assets/script/app/battle/BattleStartModel';
import type { ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { ZCCombatSystem } from '../assets/script/app/zcds/model/systems/ZCCombatSystem';
import { compileZCMatchRuntime } from '../assets/script/app/zcds/model/ZCMatchRuntimeCompiler';
import { buildZCClientCombatConfig, clientHeroIdsByOwner } from '../assets/script/app/zcds/application/ZCClientCombatConfig';
import { configureZCMap } from '../assets/script/app/zcds/model/ZCMapConfig';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { ZCGameModel } from '../assets/script/app/zcds/model/ZCGameModel';
import { ZCPvpTileType } from '../assets/script/app/zcds/model/ZCPvpTileRules';
import { assetPath } from './helpers/asset-paths';
import protobufRoot from '../assets/script/lib/protobuf/protoCompiledStatic';
import { compileZCNeutralResourceCatalog } from '../assets/script/app/zcds/model/ZCNeutralResourceGroup';
import { resolveZCMapResources, resolveZCSpawnMatchConfig, ZCSpawnSelection } from '../assets/script/app/zcds/model/ZCSpawnSelection';

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(
        source.k.map((key, index) => [key, values[index]]),
    ));
}

function prepare(playerCount: 3 | 4 = 4, includeMonsterCards = false) {
    const names = [
        'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
        'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams',
        'skillAttrModifier', 'generalStar', 'pvpAttrMap', 'pvpModifierOverride',
        'pvpUnitGrowth', 'pvpSkillBinding', 'pvpStatus', 'mineLevelUp', 'pvpWall', 'pvpWallSkillLevel', 'pvpWallType',
        'towerDefence', 'cardLevelUp',
    ];
    if (includeMonsterCards) names.push('monsterCard');
    loadPvpTables(Object.fromEntries(names.map((name) => [name, readRows(name)])) as unknown as ZCPvpTables);
    configureZCMap(JSON.parse(readFileSync(
        assetPath(`config/maps/standard_${playerCount}.json`), 'utf8',
    )));
    return captureZCMatchConfig();
}

function battle(
    playerHeroIds: readonly number[] = [68001],
    enemyHeroIds: readonly number[] = [68001],
    enemy2HeroIds: readonly number[] = [68001],
    enemy3HeroIds: readonly number[] = [68001],
): ZCBattleStart {
    const unit = (campId: number, roleId: string, heroIds: readonly number[]) => ({
        campId, roleId, serverId: 1, name: roleId, power: 1,
        avatarId: '', headFrameId: '', gradeId: 1, gradeScore: 1,
        heroIds, artifactId: 1, artifactLevel: 1,
    });
    return {
        battleId: 'battle', seed: '42', version: 'test',
        units: [
            unit(1, 'enemy-a', enemyHeroIds),
            unit(2, 'self', playerHeroIds),
            unit(3, 'enemy-b', enemy2HeroIds),
            unit(4, 'enemy-c', enemy3HeroIds),
        ],
    };
}

test('四人战斗各 AI 按回包装备独立充能并施放，玩家只手动施放', () => {
    const source = prepare();
    const start = battle();
    const artifactIds = [69001, 69001, 69002, 69003];
    const units = start.units.map((unit, index) => ({
        ...unit,
        unitType: index === 1 ? ZC_BATTLE_UNIT_TYPE.Player : ZC_BATTLE_UNIT_TYPE.Robot,
        artifactId: artifactIds[index],
    }));
    const { config } = buildZCClientCombatConfig({
        ...source, openGrideTime: 1, rules: { ...source.rules, initialGold: 10000 },
    }, { ...start, units }, 'self');
    assert.deepEqual(config.aiArtifactIds, { enemy: 69001, enemy2: 69002, enemy3: 69003 });
    const invalid = units.map((unit, index) => ({
        ...unit,
        ...(index === 0 ? { artifactId: 0 } : { artifactLevel: 0 }),
    }));
    assert.deepEqual(buildZCClientCombatConfig(source, { ...start, units: invalid }, 'self').config.aiArtifactIds, {});

    const model = new ZCGameModel(null, () => 0.5, config);
    model.tick(4);
    model.tick(3.25);
    for (const owner of ['enemy', 'enemy2', 'enemy3']) {
        const actions = model.frameEvents.filter(event => event.owner === owner);
        assert.ok(actions.some(event => event.op === 1));
        assert.equal(actions.filter(event => event.op === 2).length, 1, owner);
        assert.ok(model.snapshot.aiArtifacts?.[owner].artifactCooldown > 0);
    }
    assert.equal(model.snapshot.artifactReadyUses, 0);
    assert.equal(model.frameEvents.some(event => event.owner === 'player' && event.op === 2), false);
    // 敌方神器**不再**播全屏水浪（`aiArtifactWaterStarted` 已删）：改由 `artifactCasts` 通报
    // 「谁 使用了神器 【什么】」，一人一条、名字取 `pvpArtifact[].name`；伤害结算不受影响。
    const casts = model.createRenderFrame().artifactCasts ?? [];
    assert.deepEqual(casts.map(cast => cast.owner).sort(), ['enemy', 'enemy2', 'enemy3']);
    assert.ok(casts.every(cast => cast.artifactName.length > 0), '通报必须带神器名');
    // 通报有生命周期：过完 `ZC_ARTIFACT_CAST_SECONDS` 就摘掉，不会跨局/跨时长残留。
    model.tick(3);
    assert.equal((model.createRenderFrame().artifactCasts ?? []).length, 0);
    const restored = new ZCGameModel(model.exportSnapshot(), () => 0.5, config);
    assert.deepEqual(restored.snapshot.aiArtifacts, model.snapshot.aiArtifacts);
});

test('开战防御塔随席位冻结，旧回包不会借用本地阵容', () => {
    const localTower = { towerId: 69004, hp: 840, attack: 40 };
    const source = { ...prepare(), ownerDefenceTowers: { player: [localTower] } };
    const start = battle();
    const enemyTower = { towerId: 69001, hp: 713, attack: 102, unitSkillIds: [30691] };
    const playerTower = { towerId: 69001, hp: 821, attack: 136, unitSkillIds: [30691] };
    const units = start.units.map((unit, index) => ({
        ...unit, towers: [[enemyTower], [playerTower], [], []][index],
    }));
    const config = buildZCClientCombatConfig(source, { ...start, units }, 'self').config;
    assert.deepEqual(config.ownerDefenceTowers, {
        player: [playerTower], enemy: [enemyTower], enemy2: [], enemy3: [],
    });
    playerTower.attack = 0;
    playerTower.unitSkillIds[0] = 0;
    assert.equal(config.ownerDefenceTowers.player?.[0].attack, 136);
    assert.deepEqual(config.ownerDefenceTowers.player?.[0].unitSkillIds, [30691]);
    assert.ok(Object.isFrozen(config.ownerDefenceTowers.player?.[0]));
    assert.ok(Object.isFrozen(config.ownerDefenceTowers.player?.[0].unitSkillIds));
    assert.deepEqual(buildZCClientCombatConfig(source, start, 'self').config.ownerDefenceTowers, {
        player: [], enemy: [], enemy2: [], enemy3: [],
    });
    assert.deepEqual(buildZCClientCombatConfig(source, null).config.ownerDefenceTowers, { player: [localTower] });
});

test('开战回包的主城、金矿和城墙等级按席位进入对局，不占英雄卡名额', () => {
    const source = prepare();
    const heroIds = source.enemyDeck.filter(card => card.unitId).slice(0, 8).map(card => Number(card.unitId));
    const start = battle();
    const units = start.units.map((unit, index) => normalizeBattleUnit({
        campId: unit.campId,
        unitId: index + 1,
        showInfo: { roleId: unit.roleId },
        wallLevel: [8, 0, -1, 9][index],
        wallId: [7, 0, undefined, 9][index],
        wallSkinId: [2, 0, 1, undefined][index],
        heroInfos: [
            ...(index < 3 ? [{ heroId: 2001, level: index + 2 }, { heroId: 2002, level: index + 5 }] : []),
            ...heroIds.map(heroId => ({ heroId, level: 1 })),
        ],
        attrs: index === 0 ? [
            { heroId: 2001, attrs: [{ attrId: 'buildingHp', value: '777' }] },
            { heroId: 2002, attrs: [{ attrId: 'buildingHp', value: '2800' }] },
        ] : index === 2 ? [
            { heroId: 2001, attrs: [{ attrId: 'buildingHp', value: '-1' }] },
        ] : [],
    } as unknown as CmdBattleUnitInfo));
    const config = buildZCClientCombatConfig(source, { ...start, units }, 'self').config;

    assert.deepEqual(clientHeroIdsByOwner(source, { ...start, units }, 'self').enemy, heroIds);
    assert.deepEqual(config.enemyDeck.filter(card => card.unitId).map(card => Number(card.unitId)), heroIds);
    assert.equal(config.enemyDeck.filter(card => card.id === '2001').length, 1);
    assert.deepEqual(config.ownerBuildingLevels, {
        player: { mine: 3, hq: 6, wall: 0 },
        enemy: { mine: 2, hq: 5, wall: 8 },
        enemy2: { mine: 4, hq: 7 },
        enemy3: { wall: 9 },
    });
    assert.deepEqual(config.ownerWallIds, {
        player: { wallId: 0, wallSkinId: 0 },
        enemy: { wallId: 7, wallSkinId: 2 },
        enemy2: { wallSkinId: 1 },
        enemy3: { wallId: 9 },
    });
    assert.ok(Object.isFrozen(config.ownerWallIds.player));
    const localMine = source.enemyDeck.find(card => card.id === '2001');
    assert.equal(config.enemyDeck.find(card => card.id === '2001').baseHp, 777);
    assert.equal(config.ownerDecks.enemy2.find(card => card.id === '2001').baseHp, localMine.baseHp);
    // 产金不按席位改写卡（4 人局共用同一张卡，等级各不同），而是把等级→产金表冻结进本局配置；
    // 每席位的实际产金在 `ZCGameModel` 里按自己的 `buildingLevels.mine` 查。
    const mineCardOf = (owner: 'player' | 'enemy' | 'enemy2' | 'enemy3') =>
        config.ownerDecks[owner].find(card => card.id === '2001');
    assert.equal(mineCardOf('player').buildDigGoldNum, localMine.buildDigGoldNum, '金矿卡保持卡表值');
    assert.equal(config.mineIncomes?.['2001']?.['3'], 22, 'Lv3 每次产金 22');
    assert.equal(config.mineIncomes?.['2001']?.['50'], 304, 'Lv50 每次产金 304');
    const hqCard = ZC_RUNTIME_CONFIG.snapshot.cardCatalog.get('2002');
    const model = new ZCGameModel(null, () => 0.5, config);
    for (const [index, home] of config.map.homes.entries()) {
        const hp = index === 1 ? Math.round(2800 + hqCard.cyclePerTierValue) : source.rules.hqMaxHp;
        assert.equal(model.snapshot.hexes[home].maxHp, hp);
        assert.equal(model.snapshot.hexes[home].hp, hp);
        assert.equal(model.snapshot.hexes[home].wallLevel, [0, 8, undefined, 9][index]);
        assert.equal(model.snapshot.hexes[home].wallMaxHp, [50, 85, source.rules.wallMaxHp, 90][index]);
    }
    const mineHex = model.snapshot.hexes.find(hex => hex.owner === 'player' && hex.tileType === ZCPvpTileType.Mine);
    assert.ok(mineHex);
    assert.equal(mineHex.wallLevel, undefined);
    assert.equal(model.developHex(mineHex.id).ok, true);
    assert.equal(model.snapshot.hexes[mineHex.id].wallLevel, 0);
    assert.equal(model.snapshot.hexes[mineHex.id].wallHp, 50);
    const restored = new ZCGameModel(model.exportSnapshot(), () => 0.5, config);
    assert.equal(restored.snapshot.hexes[mineHex.id].wallLevel, 0);
    assert.equal(restored.snapshot.hexes[config.map.enemyHomeId].wallLevel, 8);
});

test('开局从占城城墙表和新版修改器冻结城墙技能与上阵攻击', () => {
    const source = prepare();
    const start = battle();
    const schema = protobufRoot.com.xkhy.tafang.cmd.CmdBattleUnitInfo;
    const wallIds = [36761111, 36761211, 36761301, 36761411, 36760005];
    const arrowTowerIds = [36780501, 36780502, 36780503, 36780504, 36780505, 36780506];
    const playerModifyIds = [...wallIds, wallIds[4], 36800095];
    const units = start.units.map((unit, index) => {
        const mine = unit.roleId === 'self';
        const packet = {
            campId: unit.campId, unitId: index + 1, unitType: mine ? 1 : 2,
            showInfo: { roleId: String(index + 1), serverId: 1, power: 1, name: unit.name, img: 0, headFrame: 0, gradeId: 1, gradeScore: 1 },
            heroInfos: [{ heroId: 68001, level: 1 }], artifactId: 1, artifactLevel: 1,
            wallLevel: mine ? 182 : 1,
            ...(mine ? { wallId: 0, wallSkinId: 2 } : {}),
            modifyList: mine ? playerModifyIds : arrowTowerIds,
        };
        const decoded = normalizeBattleUnit(schema.decode(schema.encode(packet).finish()));
        assert.deepEqual(decoded?.modifyIds, mine ? playerModifyIds : arrowTowerIds);
        return decoded;
    });
    const config = buildZCClientCombatConfig(source, { ...start, units }, '2').config;
    assert.deepEqual(config.ownerWallSkills.player, {
        hpPct: 150, damageReductionPct: 25, burstDamage: 2, burstRadius: 1,
        reflectChancePct: 40, reflectDamagePct: 100,
    });
    assert.equal(config.ownerWallSkills.enemy, undefined);
    assert.deepEqual(config.ownerWallIds.player, { wallId: 0, wallSkinId: 2 });
    assert.ok(config.modifiers.player.every(loadout => loadout.appliedModifierIds.every(id => !wallIds.includes(id))));
    const ice = compileZCMatchRuntime(config);
    assert.equal(ice.unitStatPatches.player.get('68001')?.critRatePct, 3);
    const withoutWallEffects = buildZCClientCombatConfig(config, {
        ...start, units: units.map(unit => ({ ...unit, modifyIds: arrowTowerIds })),
    }, '2').config;
    assert.equal(withoutWallEffects.ownerWallSkills, undefined);
    const lavaConfig = buildZCClientCombatConfig(source, {
        ...start, units: units.map(unit => unit.roleId === '2' ? { ...unit, wallSkinId: 1, modifyIds: [36800094] } : unit),
    }, '2').config;
    const lava = compileZCMatchRuntime(lavaConfig);
    assert.equal(lava.effectiveDefinitions.player.get('68001')?.attack,
        ice.effectiveDefinitions.player.get('68001')?.attack + 30);
    const { hexes } = ZCGameModel.createInitialState(() => 0.5, config);
    assert.equal(hexes[config.map.playerHomeId].wallHp, 2388);
    assert.equal(hexes[config.map.enemyHomeId].wallHp, 50);

    const legacy = ZCGameModel.createInitialState(() => 0.5, config);
    const playerWall = legacy.hexes[config.map.playerHomeId];
    delete playerWall.wallMaxHp;
    playerWall.wallHp = 0;
    playerWall.wallBurstDone = true;
    const enemyWall = legacy.hexes[config.map.enemyHomeId];
    delete enemyWall.wallMaxHp;
    delete enemyWall.wallHp;
    const restored = new ZCGameModel(legacy, () => 0.5, config).snapshot;
    assert.equal(restored.hexes[playerWall.id].wallMaxHp, 2388);
    assert.equal(restored.hexes[playerWall.id].wallHp, 0);
    assert.equal(restored.hexes[playerWall.id].wallBurstDone, true);
    assert.equal(restored.hexes[enemyWall.id].wallHp, 50);

    for (const [wall, hp] of [[1, 50], [2, 55], [50, 295], [182, 955]]) {
        const initial = ZCGameModel.createInitialState(() => 0.5, {
            ...source, ownerBuildingLevels: { player: { wall } },
        });
        assert.equal(initial.hexes[config.map.playerHomeId].wallHp, hp);
    }
});

function serverMapBattle(source: ReturnType<typeof prepare>): ZCBattleStart {
    const start = battle();
    return { ...start,
        units: start.units.map((unit, index) => ({ ...unit, unitId: 101 + index })),
        mapInfo: { id: source.map.id, name: '后端地图', version: 3, resourcePoints: [],
            unitHomeIndexes: [2, 3, 0, 1].map((homeIndex, index) => ({ unitId: 101 + index, homeIndex })) },
    };
}

test('客户端地图补入防御塔位，普通资源保留后端快照且抽空不入快照', () => {
    let source = prepare(4);
    const neutralRows = readRows('neutralResourceGroup').filter(row => row.groupId === 20001);
    const prior = ZC_RUNTIME_CONFIG.snapshot.neutralResources;
    ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: compileZCNeutralResourceCatalog([
        ...neutralRows, { id: 99001, groupId: 99, groupName: '普通资源', resourceType: 1, weight: 1, param: 10 },
    ], new Map()) });
    try {
        const [cell, ordinary] = source.map.hexes.filter(hex => hex.playable && source.map.owners[hex.id] === 'neutral');
        source = { ...source, map: { ...source.map, resourcePoints: [{ row: cell.row, column: cell.column, groupId: 20001 }] } };
        const start = serverMapBattle(source);
        start.mapInfo.resourcePoints.push({ row: ordinary.row, column: ordinary.column, groupId: 99, resourceId: 99001 });
        const units = start.units.map(unit => ({ ...unit, towers: [{ towerId: 69001, hp: 276, attack: 27 }] }));
        const config = buildZCClientCombatConfig(source, { ...start, units }, 'self').config;
        assert.equal(config.map.clientTowerPointsPending, true);
        assert.deepEqual(config.map.resolvedResources.map(point => point.itemId), [99001]);
        let draws = 0;
        const result = resolveZCMapResources(config.map, () => { draws++; return 0.99; }, config.ownerDefenceTowers);
        assert.deepEqual(result.map(point => [point.hexId, point.itemId]), [[ordinary.id, 99001], [cell.id, 2000101]]);
        assert.equal(draws, 1);
        assert.deepEqual(resolveZCMapResources(config.map, () => 0, config.ownerDefenceTowers), config.map.resolvedResources);
        assert.deepEqual(resolveZCMapResources(config.map, () => 0.99, {}), config.map.resolvedResources);
        const frozen = { ...config.map, clientTowerPointsPending: undefined, resolvedResources: result };
        assert.deepEqual(resolveZCMapResources(frozen, () => { throw new Error('冻结点不得再抽'); }), result);
        const match = { ...config, map: frozen };
        const initial = ZCGameModel.createInitialState(() => 0.5, match);
        const neighbor = initial.hexes[cell.neighbors.find(id => initial.hexes[id].building === 'none' && id !== ordinary.id)];
        assert.ok(neighbor);
        neighbor.owner = 'player';
        neighbor.state = 'developed';
        neighbor.developmentResolved = true;
        const game = new ZCGameModel(initial, () => 0.5, match);
        game.tick(0.1);
        assert.equal(game.snapshot.hexes[cell.id].neutralResourceId, 2000101);
        assert.equal(game.snapshot.hexes[cell.id].building, 'none');
    } finally {
        ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: prior });
    }
});

test('后端最终出生点按 unitId 映射玩家视角，同步转换分区并跳过自选主城', () => {
    const source = prepare(4);
    const start = serverMapBattle(source);
    const result = buildZCClientCombatConfig({ ...source, map: { ...source.map, cityMode: 'select' } }, start, 'self', { allowUnresolvedSelect: true }).config;
    assert.equal(result.map.cityMode, 'fixed');
    assert.deepEqual(result.map.homes, [3, 2, 0, 1].map(index => source.map.homes[index]));
    assert.equal(result.map.playerHomeId, source.map.homes[3]);
    assert.deepEqual(result.map.sections, source.map.sections.map(section => [0, 3, 4, 2, 1][section]));
    assert.equal(result.map.name, '后端地图');
    assert.equal(result.map.version, 3);
    assert.deepEqual(result.map.resolvedResources, []);
    const model = new ZCGameModel(null, () => 0.5, result);
    assert.equal(model.snapshot.hexes[result.map.playerHomeId].owner, 'player');
    assert.equal(model.snapshot.hexes[result.map.enemyHomeId].owner, 'enemy');
    assert.deepEqual(resolveZCMapResources(result.map, () => { throw new Error('不应重新抽取'); }), []);
    assert.equal(source.map.cityMode, 'fixed');
});

test('自选地图的后端空出生点保留选点流程，并沿用服务端资源快照', () => {
    prepare();
    configureZCMap(JSON.parse(readFileSync(assetPath('config/maps/river_custom_new.json'), 'utf8')));
    const source = captureZCMatchConfig(undefined, { allowUnresolvedSelect: true });
    const serverStart = serverMapBattle(source);
    const start = { ...serverStart, units: serverStart.units.slice(0, 2) };
    start.mapInfo.unitHomeIndexes.length = 0;
    const options = { allowUnresolvedSelect: true };
    const result = buildZCClientCombatConfig(source, start, 'self', options).config;
    assert.equal(result.map.cityMode, 'select');
    assert.deepEqual(result.map.homes, source.map.homes);
    assert.deepEqual(result.map.sections, source.map.sections);
    assert.equal(result.map.name, '后端地图');
    assert.deepEqual(result.map.resolvedResources, []);
    const selection = new ZCSpawnSelection(result.map, () => 0.5);
    selection.tick(60);
    const selectionResult = selection.result;
    assert.ok(selectionResult);
    const resolved = resolveZCSpawnMatchConfig(result, selectionResult);
    assert.equal(resolved.map.cityMode, 'fixed');
    assert.deepEqual(resolved.map.resolvedResources, []);
    assert.throws(() => buildZCClientCombatConfig(source, start, 'self'), /自选主城/);
});

test('后端资源编号直接进入对局，校验坐标和组合归属，不重新抽签', () => {
    let source = prepare(4);
    ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: compileZCNeutralResourceCatalog([
        { id: 99001, groupId: 99, groupName: '测试', resourceType: 1, weight: 0, param: 10 },
    ], new Map()) });
    try {
        const start = serverMapBattle(source);
        const cell = source.map.hexes.find(hex => hex.playable && !source.map.homes.includes(hex.id));
        const patrolCells = [cell.id, cell.neighbors.find(id => !source.map.homes.includes(id))];
        source = { ...source, map: { ...source.map, resourcePoints: [{ row: cell.row, column: cell.column, groupId: 99, patrolCells }] } };
        start.mapInfo.resourcePoints.push({ row: cell.row, column: cell.column, groupId: 99, resourceId: 99001 });
        const result = buildZCClientCombatConfig(source, start, 'self').config;
        assert.deepEqual(result.map.resourcePoints[0].patrolCells, patrolCells, '正式开局保留点位巡逻元数据');
        assert.equal(result.map.resolvedResources[0].hexId, cell.id);
        assert.equal(result.map.resolvedResources[0].itemId, 99001);
        assert.deepEqual(resolveZCMapResources(result.map, () => { throw new Error('不应重新抽取'); }), result.map.resolvedResources);
        const selectStart = { ...start, mapInfo: { ...start.mapInfo, unitHomeIndexes: [] } };
        const selectResult = buildZCClientCombatConfig(
            { ...source, map: { ...source.map, cityMode: 'select' } }, selectStart, 'self', { allowUnresolvedSelect: true },
        ).config;
        assert.equal(selectResult.map.cityMode, 'select');
        assert.equal(selectResult.map.resolvedResources[0].itemId, 99001);
        assert.deepEqual(resolveZCMapResources(selectResult.map, () => { throw new Error('不应重新抽取'); }), selectResult.map.resolvedResources);
        source = { ...source, map: { ...source.map, resourcePoints: [{ row: cell.row, column: cell.column, groupId: 98, patrolCells }] } };
        assert.equal(buildZCClientCombatConfig(source, start, 'self').config.map.resourcePoints[0].patrolCells, undefined,
            '后端点位组合发生变化时不沿用旧范围');
        start.mapInfo.resourcePoints[0].groupId = 98;
        assert.throws(() => buildZCClientCombatConfig(source, start, 'self'), /资源点配置不匹配/);
        start.mapInfo.resourcePoints[0].column = source.map.columns;
        assert.throws(() => buildZCClientCombatConfig(source, start, 'self'), /资源点位置无效/);
    } finally { ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: undefined }); }
});

test('后端出生点缺失、重复、越界和未知 unitId 均拒绝开局', () => {
    const source = prepare(4);
    for (const mutate of [
        (info: CmdPvpMapInfo) => { info.unitHomeIndexes.length = 0; },
        (info: CmdPvpMapInfo) => info.unitHomeIndexes.pop(),
        (info: CmdPvpMapInfo) => { info.unitHomeIndexes[0].homeIndex = info.unitHomeIndexes[1].homeIndex; },
        (info: CmdPvpMapInfo) => { info.unitHomeIndexes[0].homeIndex = 4; },
        (info: CmdPvpMapInfo) => { info.unitHomeIndexes[0].unitId = 999; },
    ]) {
        const start = serverMapBattle(source);
        mutate(start.mapInfo);
        assert.throws(() => buildZCClientCombatConfig(source, start, 'self'), /后端出生点/);
    }
});

test('四方服务端阵容按本机 roleId 与 campId 映射到 client owner', () => {
    const config = prepare(4);
    const roster = clientHeroIdsByOwner(config, battle(), 'self');
    assert.deepEqual(roster, {
        player: [68001], enemy: [68001], enemy2: [68001], enemy3: [68001],
    });
});

test('正式客户端构筑为四个 owner 分别编译并冻结修改器', () => {
    const result = buildZCClientCombatConfig(prepare(4), battle(), 'self');
    assert.deepEqual(result.skipped, []);
    for (const owner of ['player', 'enemy', 'enemy2', 'enemy3'] as const) {
        const loadouts = result.config.modifiers?.[owner] ?? [];
        //  星级表 2026-11-10 弃用后，一名武将只编「等级成长 + 技能计划」两条，**不再有 generalStar 那条**。
        //  归属原来靠 generalStar 的 `generalId` 反查，现在改看 `targetUnitId`。
        const growth = loadouts.filter((loadout) => loadout.sourceKind === 'growth');
        assert.equal(growth.length, 1, owner);
        assert.equal(growth[0].targetUnitId, '68001');
        //  星级那条要彻底消失：谁把它加回构筑，这里立刻红。
        assert.equal(loadouts.filter((loadout) => loadout.sourceKind === 'generalStar').length, 0, owner);
        //  「全量重算·去掉补偿」后 1 级 attackFlat=0，过滤器 value !== 0 ⇒ 无 attackFlat 补丁；
        //  品质固定 45 是已废弃的旧口径，别被顺手加回来。
        assert.equal(growth[0].typedModifiers.some((modifier) => modifier.statId === 'attack'), false, owner);
    }
    assert.equal(Object.isFrozen(result.config), true);
});

test('正式客户端卡池只采用后端每方最多八张英雄卡，并独立保留系统卡', () => {
    const source = prepare(4);
    const heroIds = source.playerDeck
        .filter((card) => card.unitId !== undefined)
        .map((card) => Number(card.unitId));
    assert.ok(heroIds.length >= 10, '真表需要至少十张英雄卡覆盖八卡截断与敌方独立阵容');
    const playerHeroIds = heroIds.slice(0, 9);
    const enemyHeroIds = heroIds.slice(9, 11);
    const enemy2HeroIds = heroIds.slice(11, 13);
    const enemy3HeroIds = heroIds.slice(13, 15);

    const result = buildZCClientCombatConfig(
        source,
        battle(playerHeroIds, enemyHeroIds, enemy2HeroIds, enemy3HeroIds),
        'self',
    );
    const systemCardIds = source.playerDeck
        .filter((card) => card.unitId === undefined)
        .map((card) => card.id);

    assert.deepEqual(
        result.config.playerDeck.filter((card) => card.unitId === undefined).map((card) => card.id),
        systemCardIds,
    );
    assert.deepEqual(
        result.config.playerDeck.filter((card) => card.unitId !== undefined).map((card) => Number(card.unitId)),
        playerHeroIds.slice(0, 8),
    );
    assert.deepEqual(
        result.config.modifiers?.player?.filter((loadout) => loadout.sourceKind === 'growth')
            .map((loadout) => Number(loadout.targetUnitId)),
        playerHeroIds.slice(0, 8),
    );
    assert.deepEqual(
        result.config.enemyDeck.filter((card) => card.unitId !== undefined).map((card) => Number(card.unitId)),
        enemyHeroIds,
    );
    assert.deepEqual(
        result.config.ownerDecks?.enemy2?.filter((card) => card.unitId !== undefined)
            .map((card) => Number(card.unitId)),
        enemy2HeroIds,
    );
    assert.deepEqual(
        result.config.ownerDecks?.enemy3?.filter((card) => card.unitId !== undefined)
            .map((card) => Number(card.unitId)),
        enemy3HeroIds,
    );
    assert.deepEqual(
        result.config.playerDeck.slice(-systemCardIds.length).map((card) => card.id),
        systemCardIds,
    );
});

test('三人本地模式没有服务端阵容时使用客户端默认卡组且全部构筑可编译', () => {
    const source = prepare(3);
    const result = buildZCClientCombatConfig(source, null);
    assert.deepEqual(result.config.playerDeck, source.playerDeck);
    assert.deepEqual(result.config.enemyDeck, source.enemyDeck);
    assert.ok((result.config.modifiers?.player?.length ?? 0) >= 1);
    assert.ok(result.config.modifiers?.enemy);
    assert.ok(result.config.modifiers?.enemy2);
    assert.equal(result.config.modifiers?.enemy3, undefined);
    assert.deepEqual(result.skipped, []);
    //  星级表弃用后没有 generalStar 那条了，改按成长行的 `targetUnitId` 找。
    const spear = result.config.modifiers?.player?.find(
        (loadout) => loadout.sourceKind === 'growth' && loadout.targetUnitId === '68002',
    );
    assert.ok(spear);
    //  同上：1 级为曲线起点 0，不再补品质固定 45。
    assert.equal(spear.typedModifiers.some((modifier) => modifier.statId === 'attack'), false);
});

test('local PVE keeps distinct configured enemy decks for each AI seat', () => {
    const source = prepare(4);
    const heroes = source.enemyDeck.filter((card) => card.unitId !== undefined);
    assert.ok(heroes.length >= 3);
    const ownerDecks = {
        enemy: [heroes[0]],
        enemy2: [heroes[1]],
        enemy3: [heroes[2]],
    };
    const result = buildZCClientCombatConfig({ ...source, ownerDecks }, null);
    for (const owner of ['enemy', 'enemy2', 'enemy3'] as const) {
        assert.deepEqual(result.config.ownerDecks?.[owner]?.map((card) => card.id), ownerDecks[owner].map((card) => card.id));
    }
});

test('章节敌方各席位直接使用后端阵容并保留系统卡', () => {
    const source = prepare(4);
    const remote = battle([68001], [68002], [68003], [68004]);
    const entry = buildZCBattleEntry({ baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0], {
        battle: remote, selfRoleId: 'self',
        pve: {
            mode: 'match', chapterId: 1, levelId: 1, territoryCellId: 327, stage: 1,
            enemyName: '', territorySaveOwner: null, playerCount: 4,
            enemyCardIds: [68001], enemyTeamCardIds: [[68001], [68001], [68001]],
            waves: [], hpRate: 1, attackRate: 1,
        },
    });
    const system = source.enemyDeck.filter(card => card.unitId === undefined).map(card => card.id);
    for (const [index, owner] of (['enemy', 'enemy2', 'enemy3'] as const).entries()) {
        const deck = entry.matchConfig.ownerDecks[owner];
        assert.deepEqual(deck.filter(card => card.unitId !== undefined).map(card => Number(card.unitId)), [68002 + index]);
        assert.deepEqual(deck.filter(card => card.unitId === undefined).map(card => card.id), system);
    }
});

test('正式回包明确给空英雄阵容时只保留系统卡，不补本地英雄', () => {
    const source = prepare(4);
    const result = buildZCClientCombatConfig(source, battle([], []), 'self');
    assert.deepEqual(result.config.playerDeck, source.playerDeck.filter((card) => card.unitId === undefined));
    assert.deepEqual(result.config.enemyDeck, source.enemyDeck.filter((card) => card.unitId === undefined));
    assert.deepEqual(result.config.modifiers?.player, []);
    assert.deepEqual(result.config.modifiers?.enemy, []);
    assert.deepEqual(clientHeroIdsByOwner(source, battle([], []), 'self').player, []);
});

test('heroInfos 归一化后的 heroes 优先于旧 heroIds，包括空数组', () => {
    const source = prepare(4);
    const original = battle([68001], [68001]);
    const remote = { ...original, units: original.units.map((unit) => ({
        ...unit, heroes: unit.roleId === 'self' ? [] : [{ heroId: 68002, level: 3 }],
    })) };
    const result = buildZCClientCombatConfig(source, remote, 'self');
    assert.deepEqual(result.config.playerDeck.filter((card) => card.unitId !== undefined), []);
    assert.deepEqual(result.config.enemyDeck.filter((card) => card.unitId !== undefined).map((card) => Number(card.unitId)), [68002]);
    assert.deepEqual(clientHeroIdsByOwner(source, remote, 'self').enemy, [68002]);
});

test('服务端未提供的额外席位不补本地英雄阵容', () => {
    const source = prepare(4);
    const original = battle();
    const remote = { ...original, units: original.units.slice(0, 2) };
    const result = buildZCClientCombatConfig(source, remote, 'self');
    for (const owner of ['enemy2', 'enemy3'] as const) {
        assert.deepEqual(result.config.ownerDecks?.[owner]?.filter((card) => card.unitId !== undefined), []);
        assert.deepEqual(result.config.modifiers?.[owner], []);
        assert.deepEqual(clientHeroIdsByOwner(source, remote, 'self')[owner], []);
    }
});

test('SLG 守军八张卡按实际回包 id 和顺序构筑，不使用默认英雄', () => {
    const source = prepare(4);
    const ids = [68019, 68012, 68002, 68030, 68003, 68022, 68023, 68033];
    const original = battle([68001], ids);
    const remote = { ...original, units: original.units.map((unit) => unit.campId !== 1 ? unit : {
        ...unit, roleId: '0', name: '', heroes: ids.map((heroId) => ({ heroId, level: heroId === 68023 ? 1 : 3 })),
    }) };
    const result = buildZCClientCombatConfig(source, remote, 'self');
    assert.deepEqual(result.config.enemyDeck.filter((card) => card.unitId !== undefined).map((card) => Number(card.unitId)), ids);
});

test('服务端章节战斗阵容不再受本地关卡敌方卡牌名单裁剪', () => {
    const source = prepare(4);
    const pve = {
        mode: 'match', chapterId: 1, levelId: 1, territoryCellId: 327, hpRate: 0.2, attackRate: 0.3,
        enemyCardIds: [68001], enemyTeamCardIds: [[68001], [68001], [68001]], waves: [], playerCount: 4,
    };
    const initialized = buildZCBattleEntry({ baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0], { battle: battle([68001], [68002]), selfRoleId: 'self', pve: { ...pve, playerCount: 2, stage: 1, enemyName: '', territorySaveOwner: null, mode: 'match' } });
    assert.ok(initialized);
    assert.deepEqual((initialized as { matchConfig: typeof source }).matchConfig.enemyDeck
        .filter((card) => card.unitId !== undefined).map((card) => Number(card.unitId)), [68002]);
    const actual = (initialized as { matchConfig: typeof source }).matchConfig;
    const expected = buildZCClientCombatConfig(source, battle([68001], [68002]), 'self').config;
    assert.deepEqual(actual.modifiers, expected.modifiers, '本地关卡倍率不得追加到修改器');
    const start = battle([68001], [68002]);
    const server = { ...start, units: start.units.map((unit) => ({
        ...unit, buffs: parseBattleBuffs([{ source: 1, buffs: ['levelAttackRatio', '0.8', 'levelHpRatio', '0.8'] }]),
    })) };

    const combined = buildZCBattleEntry({ baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0], { battle: server, selfRoleId: 'self', pve: { ...pve, playerCount: 2, stage: 1, enemyName: '', territorySaveOwner: null, mode: 'match' } }).matchConfig;
    //  PVE 局入口会补一条 `npcOwners`（伤害飘字口径：非玩家互打不出数字），与倍率无关。
    assert.deepEqual(combined, {
        ...buildZCClientCombatConfig(source, server, 'self').config,
        npcOwners: ['enemy'],
    }, '服务端倍率与本地关卡参数同时存在时，也只采用服务端');

    const local = buildZCBattleEntry({ baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0], { selfRoleId: 'self', pve: { ...pve, playerCount: 2, stage: 1, enemyName: '', territorySaveOwner: null, mode: 'match' } }).matchConfig;
    assert.deepEqual(local.ownerRates, {}, '没有服务端数据时不补本地倍率');
    assert.ok(Object.values(local.modifiers ?? {}).flat().every((loadout) => !loadout.sourceKey.startsWith('territory:')));
});

test('服务端倍率独立作用于成长后的属性，保留英雄技能参数且不串阵营', () => {
    const source = prepare(4);
    const plain = buildZCClientCombatConfig(source, battle(), 'self').config;
    const start = battle();
    const buffed = { ...start, units: start.units.map((unit) => unit.roleId === 'self' ? {
        ...unit, buffs: parseBattleBuffs([{ source: 1, buffs: ['levelAttackRatio', '0.8', 'levelHpRatio', '0.5'] }]),
    } : unit) };
    const config = buildZCClientCombatConfig(source, buffed, 'self').config;
    assert.deepEqual(config.modifiers, plain.modifiers, '倍率不能占用英雄修改器和 rawAttributes');
    const before = compileZCMatchRuntime(plain);
    const after = compileZCMatchRuntime(config);
    for (const unit of source.units) {
        assert.equal(after.effectiveDefinitions.player.get(unit.unitId)?.attack,
            before.effectiveDefinitions.player.get(unit.unitId)!.attack * 0.8);
        assert.equal(after.effectiveDefinitions.player.get(unit.unitId)?.maxHp,
            before.effectiveDefinitions.player.get(unit.unitId)!.maxHp * 0.5);
    }
    assert.deepEqual(after.legacyAttributes, before.legacyAttributes);
    assert.deepEqual(after.effectiveDefinitions.enemy, before.effectiveDefinitions.enemy);
});

test('服务端只下发增量属性时按比例生效，不再被当成无效键整条丢弃', () => {
    const source = prepare(4);
    const plain = compileZCMatchRuntime(buildZCClientCombatConfig(source, battle(), 'self').config);
    const start = battle();
    const crafted = { ...start, units: start.units.map((unit) => unit.roleId === 'self' ? {
        ...unit,
        heroAttrs: parseBattleHeroAttrs([
            { heroId: 68001, attrs: [
                { attrId: 'attack.addRate', value: '-20' },
                { attrId: 'maxHp.addRate', value: '-20' },
            ] },
        ]),
    } : unit) };
    const after = compileZCMatchRuntime(buildZCClientCombatConfig(source, crafted, 'self').config);
    const selfDef = (runtime: typeof plain) => runtime.effectiveDefinitions.player.get('68001')!;
    assert.equal(selfDef(after).attack, selfDef(plain).attack * 0.8, 'attack.addRate 必须按基础值打折');
    assert.equal(selfDef(after).maxHp, selfDef(plain).maxHp * 0.8, 'maxHp.addRate 必须按基础值打折');
    //  只给 self 下发 ⇒ 敌方同 id 英雄不能被连带打折。
    assert.deepEqual(after.effectiveDefinitions.enemy, plain.effectiveDefinitions.enemy);
});

test('自选主城配置可在显式预备模式下完成客户端构筑', () => {
    prepare(4);
    const fixed = captureZCMatchConfig();
    const unresolved = {
        ...fixed,
        map: {
            ...fixed.map,
            cityMode: 'select' as const,
            playerHomeId: -1,
            enemyHomeId: -1,
            homes: [],
        },
    };

    assert.throws(() => buildZCClientCombatConfig(unresolved, battle(), 'self'), /自选主城/);

    const result = buildZCClientCombatConfig(unresolved, battle(), 'self', {
        allowUnresolvedSelect: true,
    });
    assert.equal(result.config.map.cityMode, 'select');
    assert.equal(result.config.map.playerHomeId, -1);
    assert.equal(
        result.config.modifiers?.player?.filter((loadout) => loadout.sourceKind === 'growth').length,
        1,
    );
    assert.equal(Object.isFrozen(result.config), true);
});

test('阵营宝石 ID 查表后独立叠加，缺失与未适配词条不丢英雄构筑', (t) => {
    const warnings = t.mock.method(console, 'warn', () => {});
    const source = prepare(4);
    const start = battle([68001, 68002], [68001]);
    const plain = compileZCMatchRuntime(buildZCClientCombatConfig(source, start, 'self').config);
    const towerSkillIds = [36780501, 36780502, 36780503, 36780504, 36780505, 36780506];
    const remote = { ...start, units: start.units.map((unit) => unit.roleId === 'self'
        ? { ...unit, modifyIds: [36800122, 99999999, 36800460, 36800122, ...towerSkillIds, 36790101] }
        : unit) };
    const result = buildZCClientCombatConfig(source, remote, 'self');
    const runtime = compileZCMatchRuntime(result.config);

    assert.deepEqual(result.skipped, []);
    for (const unitId of ['68001', '68002']) {
        assert.equal(runtime.effectiveDefinitions.player.get(unitId)?.attack,
            Number(plain.effectiveDefinitions.player.get(unitId)?.attack) + 20);
    }
    assert.equal(runtime.effectiveDefinitions.enemy.get('68001')?.attack,
        plain.effectiveDefinitions.enemy.get('68001')?.attack);
    const warningsText = JSON.stringify(warnings.mock.calls.map((call) => call.arguments));
    assert.match(warningsText, /99999999/);
    assert.match(warningsText, /36800460/);
    //  塔防旧技能与主公技不是宝石：按来源排除，不能落进「未适配宝石词条」告警。
    assert.doesNotMatch(warningsText, /3678050/);
    assert.doesNotMatch(warningsText, /36790101/);
});

test('pvpBond 修改器混入 modifyIds 时不按阵营宝石重复生效也不告警', (t) => {
    const warnings = t.mock.method(console, 'warn', () => {});
    const source = prepare(4);
    const zombieHeroes = [68028, 68029, 68030];
    const start = battle(zombieHeroes, [68001]);
    const plain = compileZCMatchRuntime(buildZCClientCombatConfig(source, start, 'self').config);
    // 27000401=僵尸狂潮·速生（主城招募冷却缩减），27000301=盆栽堡垒·强攻（攻击/移速，Unit 域）：
    // 两条都来自 pvpBond，只能走 calculateDeckBonuses，不能被阵营宝石管线二次编译。
    const remote = { ...start, units: start.units.map(unit => unit.roleId === 'self'
        ? { ...unit, modifyIds: [27000401, 27000301] }
        : unit) };
    const result = buildZCClientCombatConfig(source, remote, 'self');
    const runtime = compileZCMatchRuntime(result.config);
    for (const unitId of zombieHeroes.map(String)) {
        assert.equal(runtime.effectiveDefinitions.player.get(unitId)?.attack,
            plain.effectiveDefinitions.player.get(unitId)?.attack);
    }
    assert.equal(Number(runtime.deckBonuses.player.spawnIntervalMultiplier.toFixed(2)), 0.86);
    const warningsText = JSON.stringify(warnings.mock.calls.map(call => call.arguments));
    assert.doesNotMatch(warningsText, /27000401/);
    assert.doesNotMatch(warningsText, /27000301/);
});

test('服务端英雄属性覆盖本地成长后参与战斗，建筑血量与阵营隔离且构筑幂等', () => {
    const source = prepare(4);
    const original = JSON.stringify(source);
    const start = battle();
    const plain = compileZCMatchRuntime(buildZCClientCombatConfig(source, start, 'self').config);
    const remote = { ...start, units: start.units.map((unit) => ({
        ...unit,
        heroes: [{ heroId: 68001, level: 10 }],
        modifyIds: unit.roleId === 'self' ? [36800122] : [],
        heroAttrs: parseBattleHeroAttrs(unit.roleId === 'self' ? [
            { heroId: 68001, attrs: [
                { attrId: 'attack', value: '123' }, { attrId: 'maxHp', value: '789' },
                { attrId: 'buildingHp', value: '654' },
            ] },
            { heroId: 68002, attrs: [{ attrId: 'attack', value: '99999' }, { attrId: 'buildingHp', value: '99999' }] },
        ] : unit.campId === 1 ? [{ heroId: 68001, attrs: [{ attrId: 'attack', value: '0' }] }] : []),
        buffs: unit.roleId === 'self'
            ? parseBattleBuffs([{ source: 1, buffs: ['levelAttackRatio', '2', 'levelHpRatio', '0.5'] }]) : [],
    })) };
    const result = buildZCClientCombatConfig(source, remote, 'self');
    assert.deepEqual(result.skipped, []);
    const runtime = compileZCMatchRuntime(result.config);
    const player = runtime.effectiveDefinitions.player.get('68001');
    assert.equal(player?.attack, 123);
    assert.equal(player?.maxHp, 789);
    assert.ok(player);
    const game = new ZCGameModel(null, () => .1, result.config);
    const spawned: ZCUnitState | null = Reflect.get(game, 'spawnUnit').call(game, 'player',
        result.config.playerDeck.find((card) => card.unitId === '68001'), 1, result.config.map.playerHomeId);
    assert.ok(spawned);
    assert.equal(spawned.maxHp, 789);
    assert.equal(ZCCombatSystem.unitDamage(spawned, player, runtime.deckBonuses.player, 1,
        { ...result.config.rules, combatDamageMultiplier: 1 }), 123);
    assert.equal(runtime.effectiveDefinitions.enemy.get('68001')?.attack, 0);
    const withoutAttrs = compileZCMatchRuntime(buildZCClientCombatConfig(source, {
        ...remote, units: remote.units.map((unit) => ({ ...unit, heroAttrs: [], buffs: [] })),
    }, 'self').config);
    assert.equal(runtime.effectiveDefinitions.enemy.get('68001')?.maxHp,
        withoutAttrs.effectiveDefinitions.enemy.get('68001')?.maxHp);
    assert.deepEqual(runtime.skillRuntime.player, withoutAttrs.skillRuntime.player);
    assert.equal(result.config.playerDeck.find((card) => card.unitId === '68001')?.baseHp, 654);
    assert.equal(result.config.enemyDeck.find((card) => card.unitId === '68001')?.baseHp,
        source.enemyDeck.find((card) => card.unitId === '68001')?.baseHp);
    assert.deepEqual(runtime.effectiveDefinitions.enemy2, withoutAttrs.effectiveDefinitions.enemy2);
    assert.deepEqual(buildZCClientCombatConfig(result.config, remote, 'self').config, result.config);
    assert.equal(JSON.stringify(source), original);
    assert.equal(Object.isFrozen(result.config.modifiers?.player), true);
    assert.notDeepEqual(runtime.effectiveDefinitions.player, plain.effectiveDefinitions.player);
});

test('battle entry copies PVE navigation data without callbacks and normalizes defence wave order', () => {
    const source = prepare(4);
    const prepared = { baseMatchConfig: source, chapterBossHpShow: 20000 } as Parameters<typeof buildZCBattleEntry>[0];
    const pve: NonNullable<Parameters<typeof buildZCBattleEntry>[1]>['pve'] = {
        mode: 'defence', chapterId: 2, levelId: 3, territoryCellId: 4, stage: 1,
        territorySaveOwner: null, enemyName: '', enemyCardIds: [], enemyTeamCardIds: [],
        playerCount: 2, hpRate: 1, attackRate: 1,
        waves: [
            { waveId: 2, showAtSeconds: 3, pvpCardId: 68001, monsterCount: 2, hpRate: 1, attackRate: 1 },
            { waveId: 1, showAtSeconds: 0, pvpCardId: 68001, monsterCount: 1, hpRate: 1, attackRate: 1 },
            { waveId: 3, showAtSeconds: -1, pvpCardId: 68001, monsterCount: 1, hpRate: 1, attackRate: 1 },
        ],
    };
    const original = JSON.stringify(source), waves = JSON.stringify(pve.waves);
    const entry = buildZCBattleEntry(prepared, { pve });
    assert.deepEqual(entry.pveContext, { chapterId: 2, territoryCellId: 4, levelId: 3 });
    assert.deepEqual(entry.matchConfig.pveDefence?.waves.map(wave => wave.waveId), [1, 2]);
    assert.equal(entry.matchConfig.pveDefence?.bossHpShow, 20000, '章节 chapterBossHpShow 随塔防配置带给首领条');
    const noConfig = buildZCBattleEntry({ baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0], { pve });
    assert.equal(noConfig.matchConfig.pveDefence?.bossHpShow, undefined, '未带章节配置不凭空写值（面板回退缺省）');
    assert.equal(JSON.stringify(source), original);
    assert.equal(JSON.stringify(pve.waves), waves);
    assert.equal(entry.battleSeed, null);
});

test('匹配入口的 battleType 一路带进对局：宝箱战斗（1002）才不会静默丢结算奖励', () => {
    const prepared = { baseMatchConfig: prepare(4) } as Parameters<typeof buildZCBattleEntry>[0];
    // 宝箱栏「开始战斗」的真实形状：battleType 1002 + 子类型 2，没有 pve、没有 slgBattleType。
    // 漏了这一个字段 ⇒ 结算不调 waitResult ⇒ result 恒 null ⇒ 奖励区全空且零报错。
    const treasure = buildZCBattleEntry(prepared, { battleType: ZC_BATTLE_TYPE_CHAPTER });
    assert.equal(treasure.battleType, ZC_BATTLE_TYPE_CHAPTER);
    assert.equal(treasure.pveContext, null);
    // 老形状（只有 slgBattleType 的 SLG 入口）继续收敛成同一个字段
    assert.equal(buildZCBattleEntry(prepared, { slgBattleType: ZC_BATTLE_TYPE_SLG_MONSTER }).battleType, ZC_BATTLE_TYPE_SLG_MONSTER);
    // 两个都没有 ⇒ null：领地 PVE 由运行时按 pveContext 兜底，这里不替它猜 1002
    assert.equal(buildZCBattleEntry(prepared, { selfRoleId: 'self' }).battleType, null);
});

test('关卡 openGrideTime 与 BOSS 波标记随 PVE 参数进入对局配置', () => {
    const source = prepare(4);
    const prepared = { baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0];
    const pveBase = {
        mode: 'defence' as const, chapterId: 1, levelId: 10005, territoryCellId: 4, stage: 5,
        territorySaveOwner: null, enemyName: '', enemyCardIds: [], enemyTeamCardIds: [],
        playerCount: 2 as const, hpRate: 1, attackRate: 1,
        waves: [
            { waveId: 1, showAtSeconds: 3, pvpCardId: 68001, monsterCount: 5, hpRate: 1, attackRate: 1, monsterSize: 1, restMonsterNum: 3 },
            { waveId: 2, showAtSeconds: 95, pvpCardId: 68002, monsterCount: 1, hpRate: 1, attackRate: 1, isBoss: true, monsterSize: 2 },
        ],
    };
    const entry = buildZCBattleEntry(prepared, { pve: { ...pveBase, openGrideTime: 18 } });
    assert.equal(entry.matchConfig.openGrideTime, 18, 'NPC 翻地块限速要带进对局');
    assert.deepEqual(entry.matchConfig.pveDefence?.waves.map((wave) => [wave.waveId, wave.isBoss === true]),
        [[1, false], [2, true]], 'BOSS 波标记必须原样投影（HUD 大血条与胜负都靠它）');
    // 怪物体型只在 >1 时写：1 是普通体型，写进去只是让对局多做一次无效乘算。
    assert.deepEqual(entry.matchConfig.pveDefence?.waves.map((wave) => wave.monsterSize),
        [undefined, 2], 'BOSS 那行要带上 monsterSize=2（模型放大）');
    assert.deepEqual(entry.matchConfig.pveDefence?.waves.map((wave) => wave.restMonsterNum),
        [3, undefined], '场景剩余提前出怪阈值随 PVE 参数进入对局，未配不写键');

    // 0 = 「够钱就翻」⇒ 不写进配置，避免把「不限速」当成 0 秒限速。
    const uncapped = buildZCBattleEntry(prepared, { pve: { ...pveBase, openGrideTime: 0 } });
    assert.equal(uncapped.matchConfig.openGrideTime, undefined);
    const missing = buildZCBattleEntry(prepared, { pve: pveBase });
    assert.equal(missing.matchConfig.openGrideTime, undefined);
});

test('塔防 BOSS 波引用精英/领主克隆怪行（monsterCard）时从卡表目录补入波次卡池', () => {
    prepare(4, true);
    const source = captureZCMatchConfig();
    assert.equal(source.enemyDeck.some((card) => card.id === '50047'), false,
        '克隆怪行不在 pvpCard 敌方卡组里，必须靠卡表目录兜底');
    const entry = buildZCBattleEntry({ baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0], {
        pve: {
            mode: 'defence', chapterId: 1, levelId: 10005, territoryCellId: 4, stage: 5,
            territorySaveOwner: null, enemyName: '', enemyCardIds: [68001], enemyTeamCardIds: [[68001]],
            playerCount: 2, hpRate: 1, attackRate: 1,
            waves: [{ waveId: 1, showAtSeconds: 0, monsterId: 50047, pvpCardId: 50047, monsterCount: 1, hpRate: 1, attackRate: 1, isBoss: true }],
        },
    });
    const defenceCard = entry.matchConfig.pveDefence?.cards.find((card) => card.id === '50047');
    assert.ok(defenceCard, 'pveDefence.cards 必须补入克隆怪卡，否则出怪查不到卡直接跳过整波');
    assert.equal(defenceCard.unitId, '50047');
    const runtime = compileZCMatchRuntime(entry.matchConfig);
    assert.equal(runtime.cards.has('50047'), true);
    const definition = runtime.effectiveDefinitions.enemy.get('50047');
    assert.equal(definition?.maxHp, 2000, '基础生命 ×2');
    assert.equal(definition?.attack, 260, '攻击力 ×2');
    assert.equal(definition?.moveSpeed, 25.6, '移动速度 ×0.8');
});

test('首领塔防关拿到服务端开战回包也要按 npcCard 收紧敌方卡组（不能整池上阵）', () => {
    prepare(4);
    const source = captureZCMatchConfig();
    const entry = buildZCBattleEntry({ baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0], {
        battle: battle([68001], [68001]), selfRoleId: 'self',
        pve: {
            mode: 'defence', chapterId: 1, levelId: 10005, territoryCellId: 4, stage: 5,
            territorySaveOwner: null, enemyName: '', enemyCardIds: [68001, 68002, 68003],
            enemyTeamCardIds: [[68001, 68002, 68003]], playerCount: 2, hpRate: 1, attackRate: 1,
            openGrideTime: 18,
            waves: [
                { waveId: 1, showAtSeconds: 3, pvpCardId: 68002, monsterCount: 5, hpRate: 1, attackRate: 1 },
                { waveId: 2, showAtSeconds: 95, pvpCardId: 68003, monsterCount: 1, hpRate: 1, attackRate: 1, isBoss: true },
            ],
        },
    });
    const allowed = new Set(['68001', '68002', '68003']);
    // 整份敌方卡池有 30+ 张，塔防关只认「npcCard + 出怪卡」这一份配置。
    assert.ok(source.enemyDeck.length > 10);
    assert.equal(entry.matchConfig.enemyDeck.length < source.enemyDeck.length, true, '敌方卡组必须被收紧');
    assert.equal(entry.matchConfig.enemyDeck.every((card) => allowed.has(card.id)), true,
        `敌方卡组混进了 npcCard 与出怪卡之外的卡：${entry.matchConfig.enemyDeck.map((card) => card.id).join(',')}`);
    // 出怪卡即使没进敌方卡组也要能查表出怪（`pveDefence.cards` 兜底）。
    const runtime = compileZCMatchRuntime(entry.matchConfig);
    assert.equal(runtime.cards.has('68002'), true);
    assert.equal(runtime.cards.has('68003'), true);
});

test('塔防关 NPC 席位从本地卡牌组抽卡：服务端花名册为空也不许削成只剩系统卡', () => {
    prepare(4);
    const source = captureZCMatchConfig();
    //  卡牌组 = `npcTeam.npcCard` 的投影；2001 是系统卡（金矿），跟着卡组一起上阵。
    const pve = {
        mode: 'defence' as const, chapterId: 1, levelId: 10005, territoryCellId: 4, stage: 5,
        territorySaveOwner: null, enemyName: '', territoryTutorial: null,
        enemyCardIds: [68001, 68002, 2001], enemyTeamCardIds: [[68001, 68002, 2001]],
        playerCount: 2, hpRate: 1, attackRate: 1, openGrideTime: 18, waves: [],
    };
    //  服务端回包里只有玩家那侧有 heroIds —— 塔防的敌方阵容本来就不来自回包。
    const entry = buildZCBattleEntry({ baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0], {
        battle: battle([68001], [], [], []), selfRoleId: 'self', pve,
    });
    assert.equal(entry.matchConfig.npcDeckFromTeam, true, '塔防关必须打上「别按花名册重建」的标记');
    assert.deepEqual(entry.matchConfig.enemyDeck.map((card) => card.id).sort(), ['2001', '68001', '68002'],
        '抽卡池 = 卡牌组，不是整份 30+ 张');

    const npcOwners = Object.keys(entry.matchConfig.ownerDecks ?? {}).filter((owner) => owner !== 'player');
    assert.ok(npcOwners.length > 0, '塔防关至少要有一个 NPC 席位');
    for (const owner of npcOwners) {
        assert.deepEqual((entry.matchConfig.ownerDecks?.[owner] ?? []).map((card) => card.id).sort(),
            ['2001', '68001', '68002'], `${owner} 席位必须保留卡牌组`);
    }

    //  对照组：把标记摘掉就是旧行为 —— 空花名册把英雄卡全滤掉，只留 `unitId` 为空的金矿，
    //  于是 NPC 半场永远翻不出兵种（2026-11-23 用户报的现场）。
    const legacy = buildZCClientCombatConfig(
        { ...entry.matchConfig, npcDeckFromTeam: false }, battle([68001], [], [], []), 'self').config;
    assert.deepEqual(legacy.ownerDecks?.enemy?.map((card) => card.id), ['2001']);
});

test('领地首领波次卡不在服务端阵容中仍出怪，清空末波后才判胜', () => {
    prepare(4);
    configureZCMap(JSON.parse(readFileSync(assetPath('config/maps/normal.json'), 'utf8')));
    const source = captureZCMatchConfig();
    //  末波换成 68005 椰蛋战士（花果·战士），与玩家 68001 豌豆游侠（花果·射手）构成**现存**克制对：
    //  2026-11-17 克制链统一到设计案（坦克→射手→战士→法师→坦克），射手不再克法师，
    //  原来用 68003 火焰树妖（法师）拿到的 1.3 倍已经不存在；本用例的语义是「缺席阵容的
    //  波次卡也要按真实卡表吃克制」，所以换成一对仍然相克的卡，而不是把期望改成 10。
    const entry = buildZCBattleEntry({ baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0], {
        battle: battle([68001], [68001]), selfRoleId: 'self',
        pve: {
            mode: 'defence', chapterId: 1, levelId: 50001, territoryCellId: 4, stage: 4,
            territorySaveOwner: null, enemyName: '', enemyCardIds: [68002, 68005], enemyTeamCardIds: [],
            playerCount: 2, hpRate: 1, attackRate: 1,
            waves: [
                { waveId: 1, showAtSeconds: .1, pvpCardId: 68002, monsterCount: 2, hpRate: 1, attackRate: 1 },
                { waveId: 2, showAtSeconds: 20, pvpCardId: 68005, monsterCount: 1, hpRate: 1, attackRate: 1 },
            ],
        },
    });
    const runtime = compileZCMatchRuntime(entry.matchConfig);
    assert.equal(runtime.cards.has('68002'), true, '波次卡必须进入战斗查表');
    assert.equal(runtime.cards.has('68005'), true);
    for (const deck of Object.values(entry.matchConfig.ownerDecks ?? {})) {
        assert.equal(deck.some(card => card.id === '68002' || card.id === '68005'), false,
            '波次卡不能进入服务端抽卡卡池');
    }
    const model = new ZCGameModel(null, () => .25, entry.matchConfig);
    model.tick(.1);
    assert.equal(model.snapshot.status, 'playing', '首波缺席服务端阵容不能直接判胜');
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 1);
    // 同一波逐只出怪（2026-12-16 起 0.15s + 0.15s = 0.3s 间隔）⇒ 触发那一拍只出第一只。
    assert.deepEqual(model.snapshot.units.map(unit => unit.cardId), ['68002']);
    for (let index = 0; index < 6; index += 1) model.tick(.05);
    assert.deepEqual(model.snapshot.units.map(unit => unit.cardId), ['68002', '68002'], '间隔到点补出第二只');
    for (const unit of model.snapshot.units) Object.assign(unit, { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    model.tick(.05);
    assert.equal(model.snapshot.status, 'playing', '第二波必须实际生成并等待击败');
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 2);
    const boss = model.snapshot.units.find(unit => unit.battleState !== 'dead');
    assert.equal(boss?.cardId, '68005');
    assert.ok(boss);
    const snapshot = model.exportSnapshot();
    snapshot.projectiles.push({
        id: snapshot.nextCombatEventId++, type: 2, owner: 'player', sourceUnitId: snapshot.nextUnitId++,
        targetUnitId: boss.id, targetKind: 'unit', targetId: boss.id, sourceCardId: '68001',
        skillId: 1, skillName: 'test', effectKey: null, projectileKey: null,
        fromX: boss.freeX - 10, fromY: boss.freeY, toX: boss.freeX, toY: boss.freeY,
        x: boss.freeX - 10, y: boss.freeY, previousX: boss.freeX - 10, previousY: boss.freeY,
        velocityX: 2000, velocityY: 0, radius: 0, collisionRadius: 1,
        baseDamage: 10, damage: 10, canHitAir: true, empowered: false,
        startedAt: snapshot.elapsedSeconds, durationSeconds: .05,
    });
    const restored = new ZCGameModel(snapshot, () => .25, entry.matchConfig);
    restored.tick(.05);
    assert.equal(restored.snapshot.units.find(unit => unit.id === boss.id)?.hp, boss.hp - 13,
        '缺席阵容的波次卡仍按真实卡表结算 1.3 倍克制伤害');    assert.equal(restored.damageStats.player.dealt, 13);
    for (const unit of model.snapshot.units) Object.assign(unit, { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    model.tick(.05);
    assert.equal(model.snapshot.status, 'victory');
});

test('服务端逐怪倍率通过波次怪物 ID 生效，保持逐怪、逐属性和席位隔离', () => {
    const source = prepare(3);
    const start = battle([68019], [68019]);
    const remote = { ...start, units: start.units.map(unit => unit.roleId === 'self' ? unit : {
        ...unit,
        heroAttrs: parseBattleHeroAttrs([
            { heroId: 50021, attrs: [
                { attrId: 'levelAttackRatio', value: '1.03' },
                { attrId: 'levelHpRatio', value: '1.03' },
            ] },
            { heroId: 50023, attrs: [{ attrId: 'levelHpRatio', value: '0.8' }] },
        ]),
        buffs: parseBattleBuffs([{ source: 1, buffs: ['levelAttackRatio', '2', 'levelHpRatio', '2'] }]),
    }) };
    const entry = buildZCBattleEntry({ baseMatchConfig: source } as Parameters<typeof buildZCBattleEntry>[0], {
        battle: { ...remote, units: remote.units.slice(0, 2) }, selfRoleId: 'self',
        pve: {
            mode: 'defence', chapterId: 1, levelId: 50001, territoryCellId: 4, stage: 4,
            territorySaveOwner: null, enemyName: '', enemyCardIds: [], enemyTeamCardIds: [],
            playerCount: 2, hpRate: 1, attackRate: 1,
            waves: [
                { waveId: 1, showAtSeconds: 0, monsterId: 50021, pvpCardId: 68019, monsterCount: 1, hpRate: 1, attackRate: 1 },
                { waveId: 2, showAtSeconds: 10, monsterId: 50023, pvpCardId: 68021, monsterCount: 1, hpRate: 1, attackRate: 1 },
            ],
        },
    });
    const runtime = compileZCMatchRuntime(entry.matchConfig);
    assert.equal(runtime.effectiveDefinitions.enemy.get('68019')?.attack, 13.39);
    assert.equal(runtime.effectiveDefinitions.enemy.get('68019')?.maxHp, 103);
    assert.equal(runtime.effectiveDefinitions.enemy.get('68021')?.attack, 104);
    assert.equal(runtime.effectiveDefinitions.enemy.get('68021')?.maxHp, 320);
    assert.equal(runtime.effectiveDefinitions.player.get('68019')?.maxHp, 100);
    const model = new ZCGameModel(null, () => .25, entry.matchConfig);
    model.tick(.1);
    assert.equal(model.snapshot.units.find(unit => unit.cardId === '68019')?.maxHp, 103);
    assert.equal(model.defenceWaveProgress?.currentWaveHpRate, 1.03);
});

test('非塔防怪物阵容可按回包原始 ID 出战，并对服务端定值应用逐怪倍率', () => {
    const source = prepare(3, true);
    const start = battle([68028], [50030]);
    const remote = { ...start, units: start.units.map(unit => unit.roleId === 'self' ? unit : {
        ...unit,
        heroAttrs: parseBattleHeroAttrs([{ heroId: 50030, attrs: [
            { attrId: 'maxHp', value: '200' },
            { attrId: 'levelHpRatio', value: '1.03' },
            { attrId: 'levelAttackRatio', value: '0' },
            { attrId: 'levelAttackRatio', value: '-0.2' },
            { attrId: 'levelHpRatio', value: '0' },
        ] }]),
    }) };
    const { config } = buildZCClientCombatConfig(source, remote, 'self');
    assert.ok(config.enemyDeck.some(card => card.unitId === '50030'));
    assert.ok(!config.playerDeck.some(card => card.unitId === '50030'));
    const runtime = compileZCMatchRuntime(config);
    assert.equal(runtime.effectiveDefinitions.enemy.get('50030')?.maxHp, 206);
    assert.equal(runtime.effectiveDefinitions.enemy.get('50030')?.attack, 0);
});

/**
 * 星级表 2026-11-10 弃用：构筑侧不再传 `generalStar`。
 * 2026-11-10 二次口径（patch_growth_from_card_level_up.js）：「全量重算·去掉补偿」——
 * `pvpUnitGrowth` 按 `cardLevelUp` 反推 1~50 级，品质固定补偿 45/55/65/75 被曲线吸收，
 * 第 1 级为 0（`ZCModifierRuntime` 过滤 value !== 0 ⇒ 不产生 attackFlat 补丁）。
 * 这条用例钉的是**曲线形状与完整性**：漏级、被改回恒定档位、曲线非单调，都要当场红。
 */
test('成长表按 cardLevelUp 全量重算：14 张老卡 1~50 级齐备且 attackFlat 单调递增', () => {
    const cards = new Map(readRows('pvpCard').map((row) => [String(row.id), row]));
    const growth = readRows('pvpUnitGrowth');
    const stars = new Set(readRows('generalStar').map((row) => `${row.id}:${row.star}`));

    const oldCards = ['68001', '68002', '68003', '68004', '68005', '68006', '68007',
        '68008', '68009', '68010', '68011', '68012', '68013', '68014'];

    for (const unitId of oldCards) {
        assert.ok(cards.has(unitId), `${unitId} 必须仍在卡表`);
        const rows = growth.filter((row) => String(row.unitId) === unitId);
        assert.equal(rows.length, 50, `${unitId} 成长行必须是 1~50 级`);
        const levels = rows.map((row) => Number(row.level)).sort((a, b) => a - b);
        assert.deepEqual(levels, Array.from({ length: 50 }, (_, i) => i + 1), `${unitId} 等级要连续`);
        const byLevel = new Map(rows.map((row) => [Number(row.level), Number(row.attackFlat)]));
        assert.equal(byLevel.get(1), 0, `${unitId} 1 级是曲线起点（去掉品质固定补偿）`);
        for (let level = 2; level <= 50; level += 1) {
            assert.ok((byLevel.get(level) ?? 0) > (byLevel.get(level - 1) ?? 0),
                `${unitId} 第 ${level} 级 attackFlat 必须严格递增（改回恒定档位会在这里红）`);
        }
        for (const row of rows) {
            assert.equal(Number(row.enabled), 1, `${unitId} 第 ${row.level} 级必须启用`);
        }
    }

    //  反向守卫：这批卡的星级 1 行如果还在表里，说明「摘星级」只摘了代码没摘数据，
    //  下一个人接回构筑就会重复吃加成 —— 两头只留一头。
    for (const unitId of oldCards) {
        assert.equal(stars.has(`${unitId}:1`), true,
            `${unitId} 的 1 星行被删了？本次口径是「代码不再用」，表本身允许留着不补，删了要同步改这条`);
    }
});

// `pvpBaseTeamWeight` 已于 2026-11-10 并入 `pvpTile` 并下线（见 ZCGameRuntimeConfig 注释、
// ZCPvpTileRules）。守住两件事：权重三列确实由 pvpTile 承载、下线表没被重新导入 ——
// 否则「表悄悄回来了 / 权重列被删了」会变成静默回归，而不是一组 ENOENT。
test('下线的 pvpBaseTeamWeight 不再入库，权重三列由 pvpTile 承载', () => {
    const tile = JSON.parse(readFileSync('assets/remoteRef/pvpTile.json', 'utf8')) as
        | { k: string[]; v: unknown[][] }
        | Array<Record<string, unknown>>;
    const columns = Array.isArray(tile) ? Object.keys(tile[0] ?? {}) : tile.k;
    for (const column of ['weight', 'initialCountLimit', 'setCountLimit']) {
        assert.ok(columns.includes(column), `pvpTile 必须承载 ${column}`);
    }
    assert.equal(existsSync('assets/remoteRef/pvpBaseTeamWeight.json'), false,
        'pvpBaseTeamWeight 已并入 pvpTile 下线，不应被重新导入');
});

/**
 * 服务端 `attrs.buildingHp` 的消费边界（2026-11-18）。
 *
 * 协议层对负值 / 0 原样保留（`battle-start-protocol` 已锁定那是「原始快照」），
 * 但**消费端不能直接信**：`ZCDevelopmentSystem` 用 `baseHp + 品级加成` 算 `hex.maxHp`、
 * 没有下限保护 ⇒ 负耐久会让建筑开局即破、血条倒挂。这里钉三件事：
 *   ① 负数回落到本地卡表；
 *   ② 0 在解析层就被丢（与 `maxHp = 0` 同口径），同样走本地；
 *   ③ 只有 `buildingHp`、没有 `attack` / `maxHp` 时不产 server loadout（战斗编译器不认它）。
 */
test('服务端建筑血量的异常边界：非正回落到本地卡表，且不进战斗编译器', () => {
    const source = prepare(4);
    const localPlayerHp = source.playerDeck.find((card) => card.unitId === '68001')?.baseHp;
    const localEnemyHp = source.enemyDeck.find((card) => card.unitId === '68001')?.baseHp;
    const start = battle();
    const remote: ZCBattleStart = { ...start, units: start.units.map((unit) => ({
        ...unit,
        heroes: [{ heroId: 68001, level: 1 }],
        heroAttrs: parseBattleHeroAttrs(unit.roleId === 'self'
            ? [{ heroId: 68001, attrs: [{ attrId: 'buildingHp', value: '-500' }] }]
            : unit.campId === 1
                ? [{ heroId: 68001, attrs: [{ attrId: 'buildingHp', value: '0' }] }]
                : [
                    { heroId: 68001, attrs: [{ attrId: 'buildingHp', value: '777' }] },
                    { heroId: 99999, attrs: [{ attrId: 'attack', value: '1' }] },
                ]),
        buffs: [],
    })) };

    const result = buildZCClientCombatConfig(source, remote, 'self');
    assert.equal(result.config.playerDeck.find((card) => card.unitId === '68001')?.baseHp, localPlayerHp,
        '负耐久必须回落本地，不能直接进 hex.maxHp');
    assert.equal(result.config.enemyDeck.find((card) => card.unitId === '68001')?.baseHp, localEnemyHp,
        '0 在解析层已丢弃，同样回落本地');
    assert.equal(result.config.ownerDecks?.enemy2?.find((card) => card.unitId === '68001')?.baseHp, 777,
        '合法的正耐久照常覆盖');
    for (const owner of ['player', 'enemy', 'enemy2', 'enemy3'] as const) {
        const server = (result.config.modifiers?.[owner] ?? []).filter((loadout) => loadout.sourceKind === 'server');
        assert.deepEqual(server, [], `${owner} 只有 buildingHp 时不能产出 server loadout`);
    }
    //  阵容外英雄（99999）的属性只忽略、不污染构筑，也不记成 skipped。
    assert.deepEqual(result.skipped, []);
});

/**
 * 服务端「绝对值 + 关卡减益」的合成口径（2026-11-18 山猫拍板 A 方案）。
 *
 * 实测回包（11:54 / 12:08 两局）里，敌方席位每个英雄都下发
 * `attributes {attack, maxHp}` + `attack.addRate = -0.2` / `maxHp.addRate = -0.2`，
 * 自己席位只发绝对值。原实现 `override ?? 累加` 把这一层整段吃掉 ⇒ 敌方强度高 25%。
 * 这条用例钉的是**端到端**：减益必须出现在 `effectiveDefinitions` 里，而不是停在编译层。
 */
test('服务端绝对值与关卡减益同时下发：减益在定值之后叠乘并进入对局最终属性', () => {
    const source = prepare(4);
    const start = battle();
    const remote: ZCBattleStart = { ...start, units: start.units.map((unit) => ({
        ...unit,
        heroes: [{ heroId: 68001, level: 1 }, { heroId: 68015, level: 1 }],
        heroAttrs: parseBattleHeroAttrs([
            { heroId: 68001, attrs: [
                { attrId: 'attack', value: '12' },
                { attrId: 'maxHp', value: '40' },
                { attrId: 'attack.addRate', value: '-20' },
                { attrId: 'maxHp.addRate', value: '-20' },
            ] },
            { heroId: 68015, attrs: [
                { attrId: 'attack', value: '130' },
                { attrId: 'maxHp', value: '1000' },
                { attrId: 'buildingHp', value: '2000' },
                { attrId: 'attack.addRate', value: '-20' },
                { attrId: 'maxHp.addRate', value: '-20' },
            ] },
        ]),
        buffs: [],
    })) };

    const result = buildZCClientCombatConfig(source, remote, 'self');
    const enemy = compileZCMatchRuntime(result.config).effectiveDefinitions.enemy;
    //  严格相等：叠乘后必须收敛 IEEE 尾数（`9.600000000000001` 会带进伤害与飘字）。
    assert.equal(enemy.get('68001')?.attack, 9.6, '12 × 0.8 = 9.6');
    assert.equal(enemy.get('68001')?.maxHp, 32, '40 × 0.8 = 32');
    assert.equal(enemy.get('68015')?.attack, 104);
    assert.equal(enemy.get('68015')?.maxHp, 800);
    const card = result.config.enemyDeck.find((entry) => entry.unitId === '68015');
    assert.equal(card?.baseHp, 2000);
    assert.equal(card?.cyclePerTierValue, 8);
    //  `buildingHp` 没有对应增量：服务端没给就回落本地卡表，不能被减益带偏。
    assert.equal(result.config.enemyDeck.find((card) => card.unitId === '68001')?.baseHp,
        source.enemyDeck.find((card) => card.unitId === '68001')?.baseHp);
});

test('开战回包百分比增量应用到最终血量和攻击', () => {
    const start = battle();
    const remote: ZCBattleStart = { ...start, units: start.units.map((unit) => ({
        ...unit,
        heroes: [{ heroId: 68001, level: 9 }],
        heroAttrs: parseBattleHeroAttrs([{ heroId: 68001, attrs: [
            { attrId: 'buildingHp', value: unit.roleId === 'self' ? '224' : '120' },
            { attrId: 'maxHp', value: unit.roleId === 'self' ? '75' : '40' },
            { attrId: 'attack', value: unit.roleId === 'self' ? '102' : '12' },
            { attrId: 'maxHp.addRate', value: unit.roleId === 'self' ? '80' : '1' },
            { attrId: 'attack.addRate', value: unit.roleId === 'self' ? '0' : '26' },
        ] }]),
        buffs: [],
    })) };

    const result = buildZCClientCombatConfig(prepare(4), remote, 'self');
    const { player, enemy } = compileZCMatchRuntime(result.config).effectiveDefinitions;
    assert.equal(player.get('68001')?.maxHp, 135);
    assert.equal(player.get('68001')?.attack, 102);
    assert.equal(enemy.get('68001')?.maxHp, 40.4);
    assert.equal(enemy.get('68001')?.attack, 15.12);
    assert.equal(result.config.playerDeck.find((card) => card.unitId === '68001')?.baseHp, 224);
});

/**
 * 本方神器与敌方神器是两条通道：敌方进 `aiArtifactIds`（模型自动充能施放），
 * 本方只落 `playerArtifactId` 供战斗建屏判 HUD 显隐（`ZCGame.isPlayerArtifactUsable`）。
 * 解锁条件由后端处理，客户端只看服务端本方席位是否有 `artifactId > 0`；
 * 三态（`0` / `>0` / `undefined`）含义不同，混成一个布尔值会在单机局把神器按钮关掉。
 */
test('本方神器按服务端席位 artifactId 判定：0 = 没带，>0 = 带了，undefined = 没有服务端数据', () => {
    const source = prepare();
    const carried = battle().units.map((unit) => ({
        ...unit, ...(unit.roleId === 'self' ? { artifactId: 69001 } : {}),
    }));
    const ok = buildZCClientCombatConfig(source, { ...battle(), units: carried }, 'self').config;
    assert.equal(ok.playerArtifactId, 69001);
    assert.deepEqual(ok.aiArtifactIds, {}, '本方神器不混进 AI 自动施放队列');

    const zeroId = carried.map((unit) => (unit.roleId === 'self' ? { ...unit, artifactId: 0 } : unit));
    assert.equal(buildZCClientCombatConfig(source, { ...battle(), units: zeroId }, 'self').config.playerArtifactId,
        0, '服务端未下发 artifactId（0）⇒ 0');

    // 客户端不再以 artifactLevel 拦截本方神器：只要后端下发 artifactId > 0 就放行
    const zeroLevel = carried.map((unit) => (unit.roleId === 'self' ? { ...unit, artifactLevel: 0 } : unit));
    assert.equal(buildZCClientCombatConfig(source, { ...battle(), units: zeroLevel }, 'self').config.playerArtifactId,
        69001, '后端已下发 artifactId 时，不因 artifactLevel=0 被客户端隐藏');

    // 单机 / 自选地图局没有服务端席位数据 ⇒ 保持 undefined（不参与判定），不能写 0
    assert.equal(buildZCClientCombatConfig(source, null, 'self').config.playerArtifactId, undefined);
});

test('集结按实际席位识别怪物，保留真人、托管和 BOSS 各自牌库，普通 SLG 不合并阵营', () => {
    const prepared = { baseMatchConfig: prepare() } as Parameters<typeof buildZCBattleEntry>[0];
    const start = battle([68001], [68002], [68003], [68004]);
    const units = start.units.map((unit, index) => ({
        ...unit, avatarId: String(index),
        unitType: [ZC_BATTLE_UNIT_TYPE.PlayerCopy, ZC_BATTLE_UNIT_TYPE.Player,
            ZC_BATTLE_UNIT_TYPE.Monster, ZC_BATTLE_UNIT_TYPE.Player][index],
    }));
    const params = { battle: { ...start, units }, selfRoleId: 'self', slgBattleType: ZC_BATTLE_TYPE_SLG_MONSTER };
    const entry = buildZCBattleEntry(prepared, {
        ...params, rallyBattle: true, rallyAutoJoin: { roleIds: ['enemy-a'], developInterval: 0 },
    });
    assert.equal(entry.matchConfig.map.rallyBossOwner, 'enemy2');
    assert.equal(entry.playerAvatars?.enemy, '2');
    assert.deepEqual(entry.matchConfig.map.rallyAutoJoin?.owners, ['enemy']);
    const profiles = new Map(entry.seatProfiles);
    assert.equal(profiles.get('enemy')?.name, '[托管]enemy-a');
    assert.equal(profiles.get('enemy2')?.name, '[BOSS]enemy-b');
    assert.equal(profiles.get('enemy3')?.name, '[友军]enemy-c');
    const model = new ZCGameModel(null, () => 0.5, {
        ...entry.matchConfig, openGrideTime: 1, rules: { ...entry.matchConfig.rules, initialGold: 10000 },
    });
    assert.equal(model.remainingSeconds, null);
    model.tick(0.3);
    assert.ok(model.frameEvents.filter(event => event.owner === 'enemy' && event.op === 1).length > 1);
    assert.equal(model.frameEvents.filter(event => event.owner === 'enemy3' && event.op === 1).length, 1);
    assert.equal(model.snapshot.playerGold, 10000);
    const normal = buildZCBattleEntry(prepared, params);
    assert.equal(normal.matchConfig.map.rallyBossOwner, undefined);
    assert.deepEqual(entry.matchConfig.ownerDecks, normal.matchConfig.ownerDecks);
    assert.throws(() => buildZCBattleEntry(prepared, { ...params, battle: start, rallyBattle: true }), /集结开战名单/);
    assert.throws(() => buildZCBattleEntry(prepared, { ...params, selfRoleId: 'other', rallyBattle: true }), /集结开战名单/);
});

test('集结同 ID 玩家副本排在本人之前，头像、等级、战报单元和队友席位仍对应本人及副本', () => {
    const prepared = { baseMatchConfig: prepare(3) } as Parameters<typeof buildZCBattleEntry>[0];
    const start = battle();
    const units = start.units.slice(0, 3).map((unit, index) => ({
        ...unit, roleId: index === 2 ? 'boss' : 'self', unitId: index + 11,
        avatarId: String(index), heroes: [{ heroId: 68001, level: index + 1 }],
        unitType: [ZC_BATTLE_UNIT_TYPE.PlayerCopy, ZC_BATTLE_UNIT_TYPE.Player, ZC_BATTLE_UNIT_TYPE.Monster][index],
    }));
    const entry = buildZCBattleEntry(prepared, {
        battle: { ...start, units }, selfRoleId: 'self', slgBattleType: ZC_BATTLE_TYPE_SLG_MONSTER, rallyBattle: true,
    });
    assert.deepEqual(entry.playerAvatars, { player: '1', enemy: '2' });
    assert.equal(new Map(entry.seatUnitIds).get('player'), 12);
    assert.equal(new Map(entry.seatUnitIds).get('enemy'), 11);
    assert.equal(new Map(entry.heroLevels).get('player')?.['68001'], 2);
    assert.equal(new Map(entry.seatProfiles).get('enemy')?.name, '[托管]enemy-a');
    assert.equal(entry.matchConfig.map.rallyBossOwner, 'enemy2');
    assert.deepEqual(entry.matchConfig.map.rallyAutoJoin, { owners: ['enemy'], developInterval: 0 });
});

test('集结玩家副本复用机器人决策，以副本自己的服务端阵容、等级和神器参战', () => {
    const source = prepare(4);
    const start = battle([68001], [68002], [68003], [68004]);
    const units = start.units.map((unit, index) => ({
        ...unit, unitId: index + 10, artifactId: 69001, artifactLevel: 1,
        unitType: [ZC_BATTLE_UNIT_TYPE.PlayerCopy, ZC_BATTLE_UNIT_TYPE.Player,
            ZC_BATTLE_UNIT_TYPE.Monster, ZC_BATTLE_UNIT_TYPE.Player][index],
        heroes: [{ heroId: unit.heroIds[0], level: index === 0 ? 3 : 1 }],
    }));
    const { config } = buildZCClientCombatConfig({
        ...source, ownerDecks: { enemy: source.enemyDeck.filter(card => card.unitId === '68004') },
        rules: { ...source.rules, initialGold: 10000 },
    }, { ...start, units }, 'self', {
        rallyBattle: true, rallyAutoJoin: { roleIds: ['enemy-c'], developInterval: 1 },
    });
    assert.deepEqual(config.map.rallyAutoJoin, { owners: ['enemy'], developInterval: 1 });
    assert.deepEqual(config.ownerDecks?.enemy?.filter(card => card.unitId).map(card => card.unitId), ['68002']);
    assert.deepEqual(config.playerDeck.filter(card => card.unitId).map(card => card.unitId), ['68001']);
    assert.deepEqual(config.aiArtifactIds, { enemy: 69001 });
    const game = new ZCGameModel(null, () => 0.5, config);
    game.tick(0.3);
    assert.equal(game.frameEvents.filter(event => event.owner === 'enemy' && event.op === 1).length, 1);
    for (let i = 0; i < 7; i++) game.tick(1);
    assert.ok(game.frameEvents.some(event => event.owner === 'enemy' && event.op === 2));
    assert.equal(game.frameEvents.some(event => event.owner === 'player' && event.op === 2), false);
    assert.ok(game.snapshot.playerGold >= 10000, '托管翻地不扣本人的金币');
});

test('集结显式类型优先，旧服缺类型才使用队伍标记，副本不能冒充主控玩家', () => {
    const source = prepare(4);
    const start = battle([68001], [68002]);
    const units = start.units.map((unit, index) => ({
        ...unit, unitId: index + 1, artifactId: 69001,
        unitType: [undefined, ZC_BATTLE_UNIT_TYPE.Player, ZC_BATTLE_UNIT_TYPE.Monster, ZC_BATTLE_UNIT_TYPE.Robot][index],
    }));
    const options = { rallyBattle: true, rallyAutoJoin: { roleIds: ['enemy-a', 'enemy-c'], developInterval: 0 } };
    const { config } = buildZCClientCombatConfig({
        ...source, npcDeckFromTeam: true, enemyDeck: source.enemyDeck.filter(card => card.unitId === '68004'),
    }, { ...start, units }, 'self', options);
    assert.deepEqual(config.map.rallyAutoJoin?.owners, ['enemy']);
    assert.deepEqual(config.enemyDeck.filter(card => card.unitId).map(card => card.unitId), ['68002']);
    assert.deepEqual(config.aiArtifactIds, { enemy: 69001, enemy3: 69001 });
    units[0].unitType = ZC_BATTLE_UNIT_TYPE.PlayerCopy;
    assert.throws(() => buildZCClientCombatConfig(source, { ...start, units }, 'enemy-a', options), /集结开战名单/);
});
