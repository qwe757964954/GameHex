import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ZC_RUNTIME_CONFIG } from '../assets/script/app/zcds/model/ZCRuntimeConfigStore';
import { ZCGameModel } from '../assets/script/app/zcds/model/ZCGameModel';
import { configureZCMap, parseZCMap, ZCOwner, type ZCMapLayout } from '../assets/script/app/zcds/model/ZCMapConfig';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import {
    compileZCNeutralResourceCatalog,
    drawZCNeutralResourceItem,
    previewZCNeutralResourceItem,
    ZCNeutralResourceType,
} from '../assets/script/app/zcds/model/ZCNeutralResourceGroup';
import { compilePvpTables, zcFallbackTowerDefinition } from '../assets/script/app/zcds/model/ZCPvpConfigCompiler';
import { ZCSnapshotCodec } from '../assets/script/app/zcds/model/ZCSnapshotCodec';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as hexGridLayout from '../assets/script/core/hex/HexGridLayout';
import * as shakePresentation from '../assets/script/core/hex/ShakePresentation';
import * as zcGameTypes from '../assets/script/app/zcds/model/ZCGameTypes';
import * as zcMapConfig from '../assets/script/app/zcds/model/ZCMapConfig';
import * as zcPresentationQueue from '../assets/script/app/zcds/model/ZCBattlePresentationQueue';
import { assetPath } from './helpers/asset-paths';

interface ITestModelInternal {
    spawnUnit(owner: ZCOwner, card: unknown, tier: number, hexId: number, ignoreCap: boolean): { id: number; hp: number; maxHp: number; battleState?: string; sourceHexId?: number } | null;
    setGold(owner: ZCOwner, gold: number): void;
    goldOf(owner: ZCOwner): number;
    deckBonuses: Record<ZCOwner, { towerAttackMultiplier: number }>;
}

function modelInternal(model: ZCGameModel): ITestModelInternal {
    return model as unknown as ITestModelInternal;
}

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function prepareConfig() {
    const names = [
        'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
        'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams',
        'skillAttrModifier', 'generalStar', 'pvpAttrMap', 'pvpModifierOverride',
        'pvpUnitGrowth', 'pvpSkillBinding', 'pvpSkillPlan', 'pvpStatus', 'mineLevelUp', 'towerDefence',
    ];
    loadPvpTables(Object.fromEntries(names.map((name) => [name, readRows(name)])) as unknown as ZCPvpTables);
    configureZCMap(JSON.parse(readFileSync(assetPath('config/maps/standard_4.json'), 'utf8')));
    return captureZCMatchConfig();
}

function advanceSeconds(model: ZCGameModel, seconds: number): void {
    const steps = Math.ceil(seconds / 0.1);
    for (let i = 0; i < steps; i += 1) model.tick(0.1);
}

test('仅含空签的塔位在选点阶段仍可预览，开局仍按空签处理', () => {
    const prior = ZC_RUNTIME_CONFIG.snapshot.neutralResources;
    const emptyTower = readRows('neutralResourceGroup').find(row => row.id === 2000100);
    assert.ok(emptyTower);
    ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: compileZCNeutralResourceCatalog([emptyTower], new Map()) });
    try {
        const preview = previewZCNeutralResourceItem(20001);
        assert.ok(preview);
        assert.equal(preview.resourceType, ZCNeutralResourceType.Tower);
        assert.equal(preview.towerId, undefined);
        assert.equal(drawZCNeutralResourceItem(20001, () => 0)?.id, emptyTower.id);
    } finally {
        ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: prior });
    }
});

test('防御塔资源点解析 gold 与 unlockSeconds，并按解锁时间、邻接与金币扣费建塔与攻击', () => {
    const base = prepareConfig();
    const rows = readRows('neutralResourceGroup').filter(row => row.groupId === 20001);
    assert.equal(rows.length, 5);
    const prior = ZC_RUNTIME_CONFIG.snapshot.neutralResources;
    ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: compileZCNeutralResourceCatalog(rows, new Map()) });
    try {
        const item = ZC_RUNTIME_CONFIG.snapshot.neutralResources!.items.get(2000101)!;
        assert.equal(item.resourceType, ZCNeutralResourceType.Tower);
        assert.equal(item.towerId, 69001);
        assert.equal(item.towerCost, 200);
        assert.equal(item.unlockSeconds, 35);

        const playerHomeHex = base.map.hexes[base.map.playerHomeId];
        const towerHexId = playerHomeHex.neighbors[0];
        const farHexId = base.map.hexes.find(h => h.playable
            && h.id !== base.map.playerHomeId
            && h.id !== base.map.enemyHomeId
            && !playerHomeHex.neighbors.includes(h.id)
            && h.id !== towerHexId)!.id;

        const config = {
            ...base,
            map: {
                ...base.map,
                resolvedResources: [
                    { hexId: towerHexId, section: 1 as const, itemId: 2000101 },
                    { hexId: farHexId, section: 0 as const, itemId: 2000101 },
                ],
            },
            ownerDefenceTowers: {
                [ZCOwner.Player]: [{ towerId: 69001, hp: 620, attack: 35 }],
            },
        };
        const model = new ZCGameModel(null, () => 0.5, config);
        model.addDebugGold(500);

        // 1. 未到 35s 解锁时间
        assert.equal(model.canPlayerBuildTower(towerHexId), false);
        const locked = model.buildTowerHex(towerHexId);
        assert.equal(locked.ok, false);
        assert.match(locked.message ?? '', /解锁/);

        // 2. 推进到 35s 后，未邻接己方已开发地块的塔位仍不可建
        advanceSeconds(model, 35);
        assert.equal(model.canPlayerBuildTower(farHexId), false);
        assert.equal(model.canPlayerBuildTower(towerHexId), true);

        // 3. 金币不足时扣费失败且不建塔
        const poorModel = new ZCGameModel(null, () => 0.5, { ...config, rules: { ...config.rules, initialGold: 100 } });
        advanceSeconds(poorModel, 35);
        modelInternal(poorModel).setGold(ZCOwner.Player, 100);
        const poor = poorModel.buildTowerHex(towerHexId);
        assert.equal(poor.ok, false);
        assert.equal(poor.reason, 'insufficientGold');
        assert.equal(poorModel.snapshot.hexes[towerHexId].building, 'none');

        // 4. 金币充足：扣费 200、建塔并写入 towerId / hp / maxHp，快照可往返校验
        const goldBefore = model.snapshot.goldByOwner![ZCOwner.Player];
        const built = model.buildTowerHex(towerHexId);
        assert.equal(built.ok, true);
        assert.equal(model.snapshot.goldByOwner![ZCOwner.Player], goldBefore - 200);
        const builtHex = model.snapshot.hexes[towerHexId];
        assert.equal(builtHex.building, 'tower');
        assert.equal(builtHex.owner, ZCOwner.Player);
        assert.equal(builtHex.towerId, 69001);
        assert.equal(builtHex.hp, 620);
        assert.equal(builtHex.maxHp, 620);
        assert.equal(builtHex.neutralResourceId, null);
        assert.ok(model.hexActivations.some(activation => activation.hexId === towerHexId),
            '点击塔位建塔后必须进入地块翻开表现');

        const decoded = ZCSnapshotCodec.decode(model.snapshot, config);
        assert.equal(decoded.ok, true);

        // 5. 建成后按 towerDefence.intervalSeconds (1.8s) 发射普攻弹道并命中敌方单位；服务端 unitSkillIds 优先于本地兜底
        const towerRows = readRows('towerDefence');
        const row69002 = towerRows.find(r => r.id === 69002)!;
        assert.equal(config.towerDefinitions?.['69001']?.intervalSeconds, 1.8);
        assert.equal(config.towerDefinitions?.['69001']?.attackSkill?.skillId, 30691);
        assert.equal(config.towerDefinitions?.['69002']?.hpBase, row69002.hpBase);
        assert.equal(config.towerDefinitions?.['69002']?.attackSkillId, row69002.unitSkillId);
        const enemyCard = config.enemyDeck.find(card => card.unitId);
        assert.ok(enemyCard);
        const enemyUnit = modelInternal(model).spawnUnit(ZCOwner.Enemy, enemyCard, 1, towerHexId, true);
        assert.ok(enemyUnit);
        const hpBefore = enemyUnit.hp;
        // 0.9s > pvpGlobal.towerAttackInterval(0.8s)，但 < 1.8s，不应开火
        advanceSeconds(model, 0.9);
        assert.equal(enemyUnit.hp, hpBefore);
        assert.equal(model.snapshot.projectiles.some(p => p.skillId === 30691 && p.sourceUnitId === 0), false);
        // 累计到 1.8s 那一拍刚发射出 30691 弹道（下拍才开始飞行命中）
        advanceSeconds(model, 0.9);
        const towerProj = model.snapshot.projectiles.find(p => p.skillId === 30691 && p.sourceUnitId === 0);
        assert.ok(towerProj);
        // 飞行命中后目标扣血（或已阵亡）
        advanceSeconds(model, 0.6);
        assert.ok(enemyUnit.hp < hpBefore);

        // 6. 服务端下发 unitSkillIds 时优先使用服务端普攻技能 ID（例：69001 下发 [30694]）
        const overrideState = ZCGameModel.createInitialState(() => 0.5, {
            ...config,
            ownerDefenceTowers: {
                [ZCOwner.Player]: [{ towerId: 69001, hp: 620, attack: 35, unitSkillIds: [30694] }],
            },
        });
        overrideState.elapsedSeconds = 35;
        const overrideModel = new ZCGameModel(overrideState, () => 0.5, {
            ...config,
            ownerDefenceTowers: {
                [ZCOwner.Player]: [{ towerId: 69001, hp: 620, attack: 35, unitSkillIds: [30694] }],
            },
        });
        overrideModel.addDebugGold(500);
        assert.equal(overrideModel.buildTowerHex(towerHexId).ok, true);
        const overrideEnemy = modelInternal(overrideModel).spawnUnit(ZCOwner.Enemy, enemyCard, 1, towerHexId, true);
        assert.ok(overrideEnemy);
        advanceSeconds(overrideModel, 1.8);
        assert.equal(
            overrideModel.snapshot.projectiles.some(p => p.skillId === 30694 && p.sourceUnitId === 0),
            true,
            `projs=${JSON.stringify(overrideModel.snapshot.projectiles)}, clock=${overrideModel.snapshot.spawnClocks['tower:' + towerHexId]}, enemy=${JSON.stringify({ hp: overrideEnemy.hp, state: overrideEnemy.battleState, hex: overrideEnemy.sourceHexId })}, tower=${JSON.stringify(overrideModel.snapshot.hexes[towerHexId])}`,
        );
    } finally {
        ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: prior });
    }
});

test('AI 在防御塔点位解锁、邻接且金币充足时自动扣费建塔', () => {
    const base = prepareConfig();
    const rows = readRows('neutralResourceGroup').filter(row => row.groupId === 20001);
    const prior = ZC_RUNTIME_CONFIG.snapshot.neutralResources;
    ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: compileZCNeutralResourceCatalog(rows, new Map()) });
    try {
        const enemyHomeHex = base.map.hexes[base.map.enemyHomeId];
        const enemyTowerHexId = enemyHomeHex.neighbors.find(id => base.map.hexes[id].playable && !base.map.homes?.includes(id))!;
        const config = {
            ...base,
            map: {
                ...base.map,
                resolvedResources: [{ hexId: enemyTowerHexId, section: 2 as const, itemId: 2000102 }],
            },
            ownerDefenceTowers: {
                [ZCOwner.Enemy]: [{ towerId: 69002, hp: 1080, attack: 43 }],
            },
        };
        const model = new ZCGameModel(null, () => 0.5, config);
        // 35s 前未解锁：即使金币充足，AI 也不会建塔
        modelInternal(model).setGold(ZCOwner.Enemy, 500);
        advanceSeconds(model, 20);
        assert.equal(model.snapshot.hexes[enemyTowerHexId].building, 'none');

        // 前 35 秒普通开发也会扣金币，在解锁点再补足，隔离普通地块开销。
        advanceSeconds(model, 15);
        assert.equal(model.snapshot.hexes[enemyTowerHexId].building, 'none');
        modelInternal(model).setGold(ZCOwner.Enemy, 500);
        const internal = modelInternal(model);
        const writeGold = internal.setGold.bind(internal);
        const charges: number[] = [];
        internal.setGold = (owner, gold) => {
            const delta = internal.goldOf(owner) - gold;
            if (owner === ZCOwner.Enemy && delta > 0) charges.push(delta);
            writeGold(owner, gold);
        };
        advanceSeconds(model, 1.5);
        assert.deepEqual(charges, [200], '建塔只扣一次，产金与其他正向收入不抵消造价');
        const builtHex = model.snapshot.hexes[enemyTowerHexId];
        assert.equal(builtHex.building, 'tower');
        assert.equal(builtHex.owner, ZCOwner.Enemy);
        assert.equal(builtHex.towerId, 69002);
        assert.equal(builtHex.hp, 1080);
        assert.equal(builtHex.neutralResourceId, null);
    } finally {
        ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: prior });
    }
});

function loadZCGameViewUtil(): {
    zcBuildingArt: (art: unknown, cardId: string | null, building: string, towerId?: number) => unknown;
} {
    const code = ts.transpileModule(readFileSync('assets/script/app/zcds/view/ZCGameViewUtil.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const moduleExports: Record<string, unknown> = {};
    runInNewContext(code, {
        exports: moduleExports,
        require: (name: string) => {
            if (name === 'cc') {
                return {
                    easing: {
                        smooth: (t: number) => t,
                        cubicOut: (t: number) => t,
                        quadInOut: (t: number) => t,
                        quadOut: (t: number) => t,
                        quadIn: (t: number) => t,
                    },
                    ProgressBar: class {},
                    SpriteFrame: class {},
                };
            }
            if (name === '../../../core/hex/HexGridLayout') return hexGridLayout;
            if (name === '../../../core/hex/ShakePresentation') return shakePresentation;
            if (name === '../model/ZCGameTypes') return zcGameTypes;
            if (name === '../model/ZCMapConfig') return zcMapConfig;
            if (name === '../model/ZCBattlePresentationQueue') return zcPresentationQueue;
            throw new Error(`未预期依赖 ${name}`);
        },
    });
    return moduleExports as {
        zcBuildingArt: (art: unknown, cardId: string | null, building: string, towerId?: number) => unknown;
    };
}

test('zcBuildingArt 按 towerId 返回对应防御塔贴图', () => {
    const { zcBuildingArt } = loadZCGameViewUtil();
    const fakeFrame = { name: 'tower-69002' } as never;
    const art = {
        buildingFramesByCardId: new Map(),
        buildingFrames: new Map([['tower-69002', fakeFrame]]),
    } as never;
    assert.equal(zcBuildingArt(art, null, 'tower', 69002), fakeFrame);
    assert.equal(zcBuildingArt(art, null, 'tower', 69003), null);
});

test('塔位配置拒绝未知字段、非法 empty 标志以及不在 towerDefence 表内的塔 ID', () => {
    const baseRow = { groupId: 20001, id: 2000101, groupName: '箭塔', resourceType: 12, weight: 1000 };
    assert.throws(
        () => compileZCNeutralResourceCatalog([{ ...baseRow, param: { towerId: '69001', cost: 200 } }], new Map()),
        /未知字段：cost/,
    );
    assert.throws(
        () => compileZCNeutralResourceCatalog([{ ...baseRow, param: { towerId: '69001', unlockTime: 35 } }], new Map()),
        /未知字段：unlockTime/,
    );
    assert.throws(
        () => compileZCNeutralResourceCatalog([{ ...baseRow, param: { towerId: '69001', empty: false } }], new Map()),
        /empty 无效/,
    );
    assert.throws(
        () => compileZCNeutralResourceCatalog(
            [{ ...baseRow, param: { towerId: '69999' } }],
            new Map(),
            [],
            new Set([69001]),
        ),
        /不存在的防御塔：69999/,
    );
    const names = [
        'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
        'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams', 'towerDefence',
    ];
    const baseTables = Object.fromEntries(names.map((name) => [name, readRows(name)])) as unknown as ZCPvpTables;
    assert.throws(
        () => compilePvpTables({ ...baseTables, neutralResourceGroup: [{ ...baseRow, param: { towerId: '69999' } }] }),
        /不存在的防御塔：69999/,
    );
    assert.throws(
        () => compilePvpTables({
            ...baseTables,
            towerDefence: [{ id: 70001, atkBase: 30, hpBase: 400, atkRange: 200, intervalSeconds: 1.5 }],
        }),
        /towerDefence\[0\]\.unitSkillId 缺失/,
    );
    assert.deepEqual(zcFallbackTowerDefinition(69002), {
        towerId: 69002,
        name: '69002',
        atkBase: 27,
        hpBase: 530,
        atkRange: 230,
        intervalSeconds: 1.8,
        attackSkillId: 30692,
    });
    assert.equal(zcFallbackTowerDefinition(1).attackSkillId, 30691);
});

test('parseZCMap 支持注入塔组判定，未安装全局中立目录时仍可通过相邻塔位校验', () => {
    const rawLayout = JSON.parse(readFileSync(assetPath('config/maps/standard_4.json'), 'utf8')) as ZCMapLayout;
    const baseMap = parseZCMap({ ...rawLayout, resourcePoints: [] });
    const first = baseMap.hexes.find(hex => hex.playable && baseMap.owners[hex.id] === 'neutral')!;
    const secondId = first.neighbors.find(id => baseMap.hexes[id].playable && baseMap.owners[id] === 'neutral')!;
    const second = baseMap.hexes[secondId];
    const layoutWithAdjacentTowers: ZCMapLayout = {
        ...rawLayout,
        resourceMinDistance: 3,
        resourcePoints: [
            { row: first.row, column: first.column, groupId: 20001 },
            { row: second.row, column: second.column, groupId: 20001 },
        ],
    };
    const prior = ZC_RUNTIME_CONFIG.snapshot.neutralResources;
    ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: { groups: new Map(), items: new Map() } });
    try {
        assert.throws(
            () => parseZCMap(layoutWithAdjacentTowers),
            /资源点位间距必须不小于 3 格/,
        );
        const parsed = parseZCMap(layoutWithAdjacentTowers, groupId => groupId === 20001);
        assert.equal(parsed.resourcePoints?.length, 2);
        assert.throws(
            () => parseZCMap(layoutWithAdjacentTowers, () => false),
            /资源点位间距必须不小于 3 格/,
        );
    } finally {
        ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: prior });
    }
});

test('防御塔被动技能链 6900101～6900401 按 unitSkillIds 与塔等级生效，且纯被动列表不破坏普攻弹道', () => {
    const base = prepareConfig();
    const rows = readRows('neutralResourceGroup').filter(row => row.groupId === 20001);
    const prior = ZC_RUNTIME_CONFIG.snapshot.neutralResources;
    ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: compileZCNeutralResourceCatalog(rows, new Map()) });
    try {
        const playerHomeHex = base.map.hexes[base.map.playerHomeId];
        const towerHexId = playerHomeHex.neighbors[0];
        const enemyCard = base.enemyDeck.find(card => card.unitId)!;
        const testFire = (
            towerId: number,
            itemId: number,
            entry: { towerId: number; hp: number; attack: number; unitSkillIds?: number[]; level?: number },
        ) => {
            const config = {
                ...base,
                map: {
                    ...base.map,
                    resolvedResources: [{ hexId: towerHexId, section: 1 as const, itemId }],
                },
                ownerDefenceTowers: { [ZCOwner.Player]: [entry] },
            };
            const state = ZCGameModel.createInitialState(() => 0.5, config);
            state.elapsedSeconds = 35;
            const model = new ZCGameModel(state, () => 0.5, config);
            // 当前 pvpBond 不提供塔伤加成，显式给队伍注入 20% 验证乘区与被动叠乘。
            modelInternal(model).deckBonuses[ZCOwner.Player].towerAttackMultiplier = 1.2;
            model.addDebugGold(500);
            assert.equal(model.buildTowerHex(towerHexId).ok, true);
            const builtHex = model.snapshot.hexes[towerHexId];
            const target = modelInternal(model).spawnUnit(ZCOwner.Enemy, enemyCard, 1, towerHexId, true)!;
            target.hp = target.maxHp = 1000;
            advanceSeconds(model, 1.8);
            const projectile = model.snapshot.projectiles.find(p => p.sourceUnitId === 0);
            const combatEvent = model.snapshot.combatEvents.find(e => e.sourceUnitId === 0);
            const towerAttackMultiplier = modelInternal(model).deckBonuses[ZCOwner.Player].towerAttackMultiplier;
            return {
                builtHex,
                hpAfterHit: target.hp,
                projectile,
                combatEvent,
                towerAttackMultiplier,
                combatDamageMultiplier: config.rules.combatDamageMultiplier,
            };
        };

        // 69001（6900101 replace）：下发多档 modifierId 时取最高档（+20%），不重复累加
        const t69001ByIds = testFire(69001, 2000101, {
            towerId: 69001, hp: 500, attack: 27, unitSkillIds: [30691, 98001011, 98001013],
        });
        assert.equal(t69001ByIds.builtHex.maxHp, 600);
        // 等级模式：9 级无被动，30 级 +14%
        const t69001Lv9 = testFire(69001, 2000101, { towerId: 69001, hp: 500, attack: 27, level: 9 });
        const t69001Lv30 = testFire(69001, 2000101, { towerId: 69001, hp: 500, attack: 27, level: 30 });
        assert.equal(t69001Lv9.builtHex.maxHp, 500);
        assert.equal(t69001Lv30.builtHex.maxHp, 570);

        // 69002（6900201 accumulate）：两档累计 +5%（重复 ID 去重），70 级累计 +10%
        const t69002ByIds = testFire(69002, 2000102, {
            towerId: 69002, hp: 564, attack: 100, unitSkillIds: [30692, 98002011, 98002012, 98002012],
        });
        const expected69002 = Math.round(100 * 1.05 * t69002ByIds.towerAttackMultiplier * t69002ByIds.combatDamageMultiplier);
        assert.equal(t69002ByIds.combatEvent?.skillId, 30692);
        assert.equal(t69002ByIds.combatEvent?.damage, expected69002);
        assert.equal(t69002ByIds.hpAfterHit, 1000 - expected69002);
        const t69002Lv70 = testFire(69002, 2000102, { towerId: 69002, hp: 564, attack: 100, level: 70 });
        const expected69002Lv70 = Math.round(100 * 1.1 * t69002Lv70.towerAttackMultiplier * t69002Lv70.combatDamageMultiplier);
        assert.equal(t69002Lv70.combatEvent?.damage, expected69002Lv70);
        assert.equal(t69002Lv70.hpAfterHit, 1000 - expected69002Lv70);

        // 69003（6900301 replace）：仅下发被动 modifierId [98003013] 不含 30693 时，仍走 30693 导弹弹道且攻击 +18%
        const t69003PassiveOnly = testFire(69003, 2000103, {
            towerId: 69003, hp: 940, attack: 100, unitSkillIds: [98003013],
        });
        assert.equal(t69003PassiveOnly.projectile?.skillId, 30693);
        const expected69003 = 118 * t69003PassiveOnly.towerAttackMultiplier * t69003PassiveOnly.combatDamageMultiplier;
        assert.ok(Math.abs((t69003PassiveOnly.projectile?.baseDamage ?? 0) - expected69003) < 1e-9);

        // 69004（6900401 replace）：damageRate +12% 乘在「自身攻击 × 队伍塔伤加成」之后，且保留 30694 与法师受击标记
        const t69004 = testFire(69004, 2000104, {
            towerId: 69004, hp: 860, attack: 100, unitSkillIds: [98004013],
        });
        assert.ok(t69004.towerAttackMultiplier > 1);
        assert.equal(t69004.projectile?.skillId, 30694);
        assert.equal(t69004.projectile?.attackerTrait, 3);
        const expected69004 = 100 * t69004.towerAttackMultiplier * t69004.combatDamageMultiplier * 1.12;
        assert.ok(Math.abs((t69004.projectile?.baseDamage ?? 0) - expected69004) < 1e-9);
    } finally {
        ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: prior });
    }
});
