/**
 * 防御塔点位「被某一方点亮」后的地块底色（2026-12-07）。
 *
 * 需求（用户原话）：「守卫塔地块未解锁状态进入可激活，地块颜色要归属解锁它的玩家颜色，
 * 和解锁它的玩家代表的颜色一致」。
 *
 * 拆成两段钉住：
 *  ① **模型**：塔位的「点亮方」= 时间闸过了（`unlockSeconds`）**且**那一方的领地铺到了格边 ——
 *    与 `checkTowerBuildSite` 同一套判据、**不看金币**（买不起但建得了，仍是那一方的下一步）。
 *    没人点亮 ⇒ `null`，视图继续画灰色锁面。
 *  ② **视图**：点亮后底图从 `lock_gride` 纯白换回常规地块 + 点亮方的阵营色，
 *    且取色与 `territoryTintOwner` 同源（底图 / 轮廓 / 侧面不会各画一个色）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { ZC_RUNTIME_CONFIG } from '../assets/script/app/zcds/model/ZCRuntimeConfigStore';
import { ZCGameModel } from '../assets/script/app/zcds/model/ZCGameModel';
import { configureZCMap, parseZCMap, ZCOwner, type ZCMapLayout } from '../assets/script/app/zcds/model/ZCMapConfig';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { compileZCNeutralResourceCatalog } from '../assets/script/app/zcds/model/ZCNeutralResourceGroup';
import { loadViews } from './helpers/zcds-view-fixtures';
import {
    installZCNeutralTestCatalog, ZC_TEST_NEUTRAL_RESOURCE_ROWS,
} from './helpers/zcds-neutral-catalog';
import { assetPath } from './helpers/asset-paths';

configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')) as ZCMapLayout);

/** 守卫塔（`towerDefence 69003`）的资源项 id，与正式表 `neutralResourceGroup` 一致。 */
const TOWER_ITEM_GUARD = 2000103;

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

/** 与其它 zcds 模型用例同款：把普攻 / 塔定义等表装齐，再取一张真地图的匹配配置。 */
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

/** 与其它 zcds 视图用例同款：补齐 prefab 上全部必填引用，缺一个就是空指针。 */
function stubHexView(load: (name: string) => any, cc: any, bar: () => any): any {
    const view = new (load('./ZCHexView').ZCHexView)();
    const sprite = () => ({ node: new cc.Node(), enabled: true, spriteFrame: null, color: null });
    for (const key of ['tileSprite', 'buildingSprite', 'iconSprite', 'priceIcon']) view[key] = sprite();
    view.groundGlow = { node: new cc.Node(), enabled: true, spriteFrame: null, color: new cc.Color(255, 255, 255, 255) };
    for (const key of ['tileFrame', 'mineIconFrame', 'barracksIconFrame', 'mysteryFrame',
        'mineFrame', 'ruinsFrame', 'enemyDevelopFrame',
        'goldResourceFrame', 'mineResourceFrame', 'chestResourceFrame']) view[key] = { name: key };
    view.buildingLayer = new cc.Node('BuildingLayer');
    view.iconLabel = { node: new cc.Node(), string: '', enabled: true, color: null };
    view.healthBar = bar();
    view.cooldownBar = bar();
    view.buildingLayer.setPosition(0, 15.101, 0);
    view.node.setPosition(300, 200, 0);
    return view;
}

/** 塔位格表现入参；`towerUnlockOwner` 决定「被谁点亮」，缺省 = 还没点亮。 */
function towerPresentation(towerUnlockOwner: string | null): any {
    return {
        state: {
            id: 1, owner: 'neutral', state: 'developable', building: 'none', tier: 0,
            hp: 0, maxHp: 0, wallHp: 0, wallMaxHp: 0, wallBreachedEdge: null,
            developmentCost: 25, tileType: null, developmentResolved: false,
            neutralResourceId: TOWER_ITEM_GUARD, cardId: null,
            neutralFeature: undefined,
        },
        canDevelop: false,
        canBuildTower: towerUnlockOwner !== null,
        towerUnlockOwner,
        playerGold: 999,
        cooldown: null,
        now: 0,
    };
}

test('取色口径：点亮方压过「中立」，但不改真实归属', () => {
    const { territoryTintOwner } = loadViews().load('./ZCGameViewUtil');
    // 点亮方是唯一的「中立格上色」依据来源之一，且不假定是我方（敌方塔位也要认得出）
    assert.equal(territoryTintOwner('neutral', false, 'enemy'), 'enemy');
    assert.equal(territoryTintOwner('neutral', false, 'enemy3'), 'enemy3');
    // 已归属的格子永远按真实归属，点亮的塔位不会把邻格的归属改掉
    assert.equal(territoryTintOwner('player', false, 'enemy'), 'player');
    // 老的「可开发 ⇒ 玩家色」口径不变
    assert.equal(territoryTintOwner('neutral', true, null), 'player');
    // 都没点亮 ⇒ 中立（alpha 0，这一格不铺底色）
    assert.equal(territoryTintOwner('neutral', false, null), 'neutral');
});

test('塔位点亮方：时间闸过了且哪一方的领地铺到格边，就归哪一方', () => {
    const base = prepareConfig();
    const rows = readRows('neutralResourceGroup').filter(row => row.groupId === 20001);
    const prior = ZC_RUNTIME_CONFIG.snapshot.neutralResources;
    ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: compileZCNeutralResourceCatalog(rows, new Map()) });
    try {
        const playerHomeHex = base.map.hexes[base.map.playerHomeId];
        const enemyHomeHex = base.map.hexes[base.map.enemyHomeId];
        const isHq = (id: number) => base.map.homes?.includes(id) === true;
        const playerTowerHexId = playerHomeHex.neighbors.find(id => base.map.hexes[id].playable && !isHq(id))!;
        // 只贴着敌方主城、且不贴着玩家主城（否则两方都能建，按 activeOwners 顺序恒归我方）
        const enemyTowerHexId = enemyHomeHex.neighbors.find(id => base.map.hexes[id].playable
            && !isHq(id) && id !== playerTowerHexId && !playerHomeHex.neighbors.includes(id))!;
        assert.ok(playerTowerHexId !== undefined && enemyTowerHexId !== undefined, '地图上得有两个可用的塔位');

        const config = {
            ...base,
            map: {
                ...base.map,
                resolvedResources: [
                    { hexId: playerTowerHexId, section: 1 as const, itemId: TOWER_ITEM_GUARD },
                    { hexId: enemyTowerHexId, section: 2 as const, itemId: TOWER_ITEM_GUARD },
                ],
            },
        };
        const model = new ZCGameModel(null, () => 0.5, config);

        // 1. 开局（还没到 `unlockSeconds`）：两个塔位都还锁着 ⇒ 继续画灰色锁面
        let frame = model.createRenderFrame();
        assert.equal(frame.hexesById.get(playerTowerHexId)?.towerUnlockOwner, null, '时间闸未到，不算点亮');
        assert.equal(frame.hexesById.get(enemyTowerHexId)?.towerUnlockOwner, null);

        // 2. 35s 后：各方的领地都铺到了自己的塔位边 ⇒ 各归各的席位（不是一律玩家色）
        advanceSeconds(model, 36);
        frame = model.createRenderFrame();
        assert.equal(frame.hexesById.get(playerTowerHexId)?.towerUnlockOwner, ZCOwner.Player);
        assert.equal(frame.hexesById.get(enemyTowerHexId)?.towerUnlockOwner, ZCOwner.Enemy);
        // 与「能不能建」同源：判据只看时间闸 + 邻接，不看金币
        assert.equal(model.canBuildTowerFor(ZCOwner.Player, playerTowerHexId), true);
        assert.equal(model.canBuildTowerFor(ZCOwner.Player, enemyTowerHexId), false);

        // 3. 建塔之后这一格已经是本方的地（`neutralResourceId` 清空）⇒ 不再算「待激活的塔位」
        model.addDebugGold(500);
        assert.equal(model.buildTowerHex(playerTowerHexId).ok, true);
        frame = model.createRenderFrame();
        assert.equal(frame.hexesById.get(playerTowerHexId)?.towerUnlockOwner, null,
            '建完塔就不该再按「中立塔位」上色');
    } finally {
        ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: prior });
    }
});

test('塔位底色：没点亮铺灰色锁面，点亮后换回常规地块 + 点亮方阵营色', () => {
    installZCNeutralTestCatalog([
        ...ZC_TEST_NEUTRAL_RESOURCE_ROWS.filter(row => row.id !== 2000101),
        {
            groupId: 20001, id: TOWER_ITEM_GUARD, groupName: '防御塔点位', resourceType: 12,
            weight: 10000, param: { gold: 200, towerId: '69003', unlockSeconds: 35 }, icon: null,
        },
    ]);
    try {
        const { load, cc, bar } = loadViews();
        const view = stubHexView(load, cc, bar);
        const art = new Map<string, { name: string }>([
            ['lock_gride', { name: 'lock_gride' }],
            ['tower', { name: 'tower' }],
        ]);
        view.setNeutralResourceFrames(art);

        // 前提：未解锁的塔位本来铺的是灰色锁面（纯白，否则中立 alpha 0 会把 Sprite 直接停用）
        view.render(towerPresentation(null));
        assert.equal(view.tileSprite.spriteFrame, art.get('lock_gride'));
        assert.equal(view.tileSprite.enabled, true);

        // 我方点亮 ⇒ 常规地块 + 我方阵营色（`ZC_CLIENT_COLORS.player` #7e82ff，60% 填充）
        view.render(towerPresentation('player'));
        assert.equal(view.tileSprite.spriteFrame, view.tileFrame, '点亮后不再铺锁面');
        assert.deepEqual(
            [view.tileSprite.color.r, view.tileSprite.color.g, view.tileSprite.color.b, view.tileSprite.color.a],
            [126, 130, 255, 150],
            '底色必须是我方代表色（不是中性灰，也不是纯白）',
        );

        // 敌方点亮 ⇒ 同一格换成敌方阵营色（需求：「和点亮它的玩家代表的颜色一致」）
        view.render(towerPresentation('enemy'));
        assert.deepEqual(
            [view.tileSprite.color.r, view.tileSprite.color.g, view.tileSprite.color.b],
            [251, 73, 105],
        );

        // 4 号席位同理（多席位地图上塔位不止两种颜色）
        view.render(towerPresentation('enemy3'));
        assert.deepEqual(
            [view.tileSprite.color.r, view.tileSprite.color.g, view.tileSprite.color.b],
            [189, 73, 251],
        );

        // 回了「未点亮」（换局 / 时间闸被重置）⇒ 底色必须跟着回到锁面，不能停在上一帧的阵营色
        view.render(towerPresentation(null));
        assert.equal(view.tileSprite.spriteFrame, art.get('lock_gride'));
        assert.equal(view.tileSprite.color.r, 255);
    } finally {
        ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: undefined });
    }
});
