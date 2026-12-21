import * as bundleCatalog from '../assets/script/core/asset/BundleCatalog';
import * as resourcePlan from '../assets/script/app/zcds/model/ZCGameResourcePlan';
import * as zcMapConfig from '../assets/script/app/zcds/model/ZCMapConfig';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import {
    buildTerritoryBossGuards,
    territoryBossWaveOf,
    type ITerritoryBossGuard,
} from '../assets/script/app/territory/model/TerritoryBossGuard';
import type { TerritoryCampaignStage, TerritoryCampaignWave } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import { buildTerritoryViewState } from '../assets/script/app/territory/application/TerritoryViewState';
import type { ITerritoryViewState } from '../assets/script/app/territory/application/TerritoryModel';
import { loadTsModule } from './helpers/cc-sandbox';
import * as hexLayout from '../assets/script/core/hex/HexGridLayout';
import * as mapConfigModule from '../assets/script/app/territory/model/TerritoryMapConfig';
import * as patrolModule from '../assets/script/app/territory/model/TerritoryMonsterPatrol';
import * as bossGuardModule from '../assets/script/app/territory/model/TerritoryBossGuard';
import * as viewUtilModule from '../assets/script/app/territory/view/TerritoryViewUtil';
import * as rowParseModule from '../assets/script/core/table/RowParse';

/**
 * BOSS 关「未通过前站 BOSS、通关后切回建筑」（2026-12-07）。
 *
 * 用户原话：「每个章节的 BOSS 关卡塔防模式，在未通过前都使用关卡表内对应关卡的 boss 形象，
 * 并且播放 spine 待机动画（在建筑 id 的地块上播放待机动画），等到通关后再切换回建筑样式」。
 *
 * 这一份守三件事：**选谁**（`territoryBossWaveOf` / `buildTerritoryBossGuards`）、
 * **什么时候收**（片区口径通关）、**接线有没有断**（loader 预载 / 地图建节点 / 建筑让位）。
 */

const siteOf = (cellId: number, buildingId?: string) => ({
    id: `boss_${cellId}`,
    type: 'boss',
    cellId,
    footprint: [cellId],
    ...(buildingId === undefined ? {} : { buildingId }),
    unlock: {},
});

const waveOf = (monsterId: number, isBoss: boolean, monsterSize = 1): TerritoryCampaignWave => ({
    waveId: 0, showAtSeconds: 0, monsterId, monsterSize, monsterCount: 1,
    hpRate: 1, attackRate: 1, isBoss,
});

const stageOf = (levelId: number, waves: readonly TerritoryCampaignWave[], isBoss = true): TerritoryCampaignStage =>
    ({ levelId, chapterId: 1, stage: 5, mode: isBoss ? 'defence' : 'match', isBoss, waves } as unknown as TerritoryCampaignStage);

const progressOf = (unlocked: readonly number[], passed: readonly number[] = []) => ({
    isCellUnlocked: (cellId: number) => unlocked.includes(cellId),
    isAreaPassed: (cellId: number) => passed.includes(cellId),
});

// ============================================================
// ① 选哪一只：BOSS 波优先 `isBoss`，老表按最后一波
// ============================================================

test('BOSS 波取 `isBoss` 那一波，不是「最后一波」', () => {
    const stage = stageOf(10005, [waveOf(50003, false), waveOf(50009, true, 2), waveOf(50004, false)]);
    const wave = territoryBossWaveOf(stage);
    assert.equal(wave?.monsterId, 50009, 'BOSS 关的招牌是 `monsterType === 3` 那波，不是压轴那波');
    assert.equal(wave?.monsterSize, 2, '发起码还要带体型档位（1 普通 / 2 BOSS）');
});

test('老表没标 BOSS（全 false）⇒ 退回最后一波；没有波次 ⇒ null', () => {
    const legacy = stageOf(10005, [waveOf(50003, false), waveOf(50004, false)]);
    assert.equal(territoryBossWaveOf(legacy)?.monsterId, 50004, '与 `projectDefenceWaves` 的兜底逐字相同');
    assert.equal(territoryBossWaveOf(stageOf(10005, [])), null);
});

// ============================================================
// ② 谁站上去：承载格 + 已解锁 + 未通关 + 塔防关
// ============================================================

test('BOSS 只站在「配了 buildingId 的已解锁承载格」上，通关后当场消失', () => {
    const sites = [siteOf(213, '69003'), siteOf(193), siteOf(194)];
    const stageByCell = new Map<number, TerritoryCampaignStage>([
        [213, stageOf(10005, [waveOf(50009, true, 2)])],
        [193, stageOf(10005, [waveOf(50009, true, 2)])],
        [194, stageOf(10005, [waveOf(50009, true, 2)])],
    ]);
    const guards = buildTerritoryBossGuards(sites, stageByCell, progressOf([213, 193, 194]));
    assert.deepEqual(guards.map((guard) => guard.cellId), [213],
        '一关 footprint 好几格，只有建筑承载格站 BOSS（§3.28 同口径）');
    assert.equal(guards[0].monsterId, 50009);
    assert.equal(guards[0].levelId, 10005);
    assert.equal(guards[0].monsterSize, 2);

    // 未解锁也站（2026-12-08 用户：「未通过、待解锁状态都是 boss 的 idle 呼吸，只是模型放大对应的尺寸，
    // 现在用的还是建筑」）。判据只有「这一关还没打穿」，与买没买下这一格无关。
    const locked = buildTerritoryBossGuards(sites, stageByCell, progressOf([]));
    assert.equal(locked.length, 1, '未解锁的承载格也要站 BOSS（锁 / 价格照旧画在它身上）');
    assert.equal(locked[0].cellId, 213);
    // 但还压在云底下的格不站：`syncStations` 都不画那些格，BOSS 抢先露头就是「云外面站着一只怪」。
    assert.deepEqual(buildTerritoryBossGuards(sites, stageByCell, progressOf([]), [1]), [],
        '未解锁 + 没披露 ⇒ 不站');
    assert.equal(buildTerritoryBossGuards(sites, stageByCell, progressOf([213]), [1]).length, 1,
        '已解锁的格不受披露闸约束（它本来就在图上）');
    // 通关（片区口径）：`isAreaPassed` 同一个格子 ⇒ 立刻回到建筑样式。
    assert.deepEqual(buildTerritoryBossGuards(sites, stageByCell, progressOf([213], [213])), []);
    assert.deepEqual(buildTerritoryBossGuards(sites, stageByCell, progressOf([], [213])), [],
        '没解锁但已通过 ⇒ 也不站（通过口径先行）');
    // 没有 `buildingId` 的格永远不站（没有建筑可替换）。
    assert.deepEqual(buildTerritoryBossGuards([siteOf(213)], stageByCell, progressOf([213])), []);
});

test('非 BOSS 关（普通 PVP 关）不站 BOSS；没绑关卡也不站', () => {
    const sites = [siteOf(213, '69003')];
    const match = new Map<number, TerritoryCampaignStage>([
        [213, stageOf(10001, [waveOf(50003, false)], false)],
    ]);
    assert.deepEqual(buildTerritoryBossGuards(sites, match, progressOf([213])), [],
        '关掉 `isBoss` 的世界里没有「BOSS 形象」这回事');
    assert.deepEqual(buildTerritoryBossGuards(sites, new Map(), progressOf([213])), []);
});

test('BOSS 波没有 `monsterId`（0）⇒ 不站，别建一只空骨架', () => {
    const sites = [siteOf(213, '69003')];
    const stageByCell = new Map<number, TerritoryCampaignStage>([
        [213, stageOf(10005, [waveOf(0, true)])],
    ]);
    assert.deepEqual(buildTerritoryBossGuards(sites, stageByCell, progressOf([213])), []);
});

// ============================================================
// ③ 视图状态：与 stationStates 同一拍，解锁 / 通关两边一起翻
// ============================================================

test('视图状态带出 bossGuards：解锁后出现、占点通关后消失', () => {
    const map = configureTerritoryMap({ version: 1, mapKind: 'territoryChapter', id: 'boss-guard',
        name: 'test', chapterId: 1, rows: 4, columns: 4, startCellId: 0, defaults: {}, sites: [
            { id: 'boss_1', type: 'boss', cellId: 1, footprint: [1], configId: '10005', buildingId: '69003' },
        ] });
    const progress = new TerritoryProgress(map);
    const state = {
        map, progress, wallet: { silver: 0, stamina: 0 },
        siteOpenableCells: [], pendingFixedResourceCells: [],
        stageByCell: new Map<number, TerritoryCampaignStage>([[1, stageOf(10005, [waveOf(50009, true, 2)])]]),
    } as unknown as ITerritoryViewState;

    // 未解锁也站（2026-12-08 口径 ②）—— 与 `stationStates` 同一拍，两处不分裂。
    assert.equal(buildTerritoryViewState(state).bossGuards.length, 1, '未解锁也要站（只认「还没打穿」）');
    assert.equal(buildTerritoryViewState(state).bossGuards[0].cellId, 1);
    // 未披露（还在云底下）⇒ 一格不站：交给同一份 `revealedCells` 闸。
    const hidden = { ...state, revealedCells: [] } as unknown as ITerritoryViewState;
    assert.deepEqual(buildTerritoryViewState(hidden).bossGuards, [], '没披露 ⇒ 云底下不许露头');
    progress.markCellsUnlocked([1]);
    const unlocked = buildTerritoryViewState(state);
    assert.equal(unlocked.bossGuards.length, 1);
    assert.equal(unlocked.bossGuards[0].cellId, 1);
    // 同一拍里「站点状态」也必须是未通过的那一侧 —— 两处同源才不会出现半帧分裂。
    assert.equal(unlocked.stationStates.get(1)?.areaPassed, false);
    progress.markCellPassed(1);
    assert.deepEqual(buildTerritoryViewState(state).bossGuards, [], '通关那一帧就换回建筑');
});

test('老夹具不传 stageByCell ⇒ 空表兜底，不许直接崩', () => {
    const map = configureTerritoryMap({ version: 1, mapKind: 'territoryChapter', id: 'boss-guard-old',
        name: 'test', chapterId: 1, rows: 4, columns: 4, startCellId: 0, defaults: {}, sites: [
            { id: 'boss_1', type: 'boss', cellId: 1, footprint: [1], buildingId: '69003' },
        ] });
    const state = {
        map, progress: new TerritoryProgress(map), wallet: { silver: 0, stamina: 0 },
        siteOpenableCells: [], pendingFixedResourceCells: [],
    } as unknown as ITerritoryViewState;
    assert.deepEqual(buildTerritoryViewState(state).bossGuards, []);
});

// ============================================================
// ④ 视图模块：体型倍率 / 待机动画
// ============================================================

test('BOSS 体型倍率：1 / 缺省 / 非法按 1，超过 2 封顶', () => {
    const loaded = loadTsModule<{
        bossGuardSizeScale(value: number | null | undefined): number;
    }>('assets/script/app/territory/view/TerritoryBossGuardView.ts', {
        modules: {
            cc: { instantiate: () => null, Node: class {}, sp: { Skeleton: class {} }, UITransform: class {} },
            '/HexGridLayout': hexLayout,
            // 186f：气泡锚点常量挪进模型层（三个视图共用），漏桩会让 `unresolved` 非空。
            '/TerritoryConditionBubble': { TERRITORY_MODEL_BUBBLE_ANCHOR: 'bubbleAnchor' },
            // 2026-12-08 第 158 批：视图新增两条常量 import（压暗 / 红边 / 放大倍数走真源），
            // 漏桩会让 `unresolved` 非空 —— 这里只测纯函数，桩里给真 RGB 即可。
            '/TerritoryMonsterPatrol': patrolModule,
            '/TerritoryTheme': { TERRITORY_PATROL_COLORS: {
                dim: { r: 0x82, g: 0x82, b: 0x82, a: 255 },
                edge: { r: 251, g: 73, b: 105, a: 255 },
            } },
            '/TerritoryViewUtil': viewUtilModule,
        },
    });
    assert.deepEqual(loaded.unresolved, []);
    const { bossGuardSizeScale } = loaded.exports;
    assert.equal(bossGuardSizeScale(2), 2, 'monsterSize = 2 是 BOSS 档（与战斗内同一列）');
    assert.equal(bossGuardSizeScale(20), 2, '手滑写 20 也不许盖住半张地图');
    assert.equal(bossGuardSizeScale(1), 1);
    assert.equal(bossGuardSizeScale(0), 1);
    assert.equal(bossGuardSizeScale(undefined), 1);

    const skeletonWith = (names: string[]) => ({
        skeletonData: { getRuntimeData: () => ({ height: 100, animations: names.map((name) => ({ name })) }) },
    });
    const { resolveIdleSkeletonClip } = viewUtilModule;
    assert.equal(resolveIdleSkeletonClip(skeletonWith(['stand', 'idle']) as never), 'idle', '有 idle 就播 idle');
    assert.equal(resolveIdleSkeletonClip(skeletonWith(['stand']) as never), 'stand', '没 idle 退回第一条，别让 BOSS 僵着');
    assert.equal(resolveIdleSkeletonClip(skeletonWith([]) as never), '', '一条动画都没有 ⇒ 保持骨架默认姿势');
});

test('★可见顶端：骨架原点在脚底 / 居中两种都抬到头顶，拿不到包围盒退回半高', () => {
    const loaded = loadTsModule<{
        bossGuardVisibleTop(box: { y: number; height: number } | null, scale: number, fallback: number): number;
    }>('assets/script/app/territory/view/TerritoryBossGuardView.ts', {
        modules: {
            cc: { instantiate: () => null, Node: class {}, sp: { Skeleton: class {} }, UITransform: class {} },
            '/HexGridLayout': hexLayout,
            // 186f：气泡锚点常量挪进模型层（三个视图共用），漏桩会让 `unresolved` 非空。
            '/TerritoryConditionBubble': { TERRITORY_MODEL_BUBBLE_ANCHOR: 'bubbleAnchor' },
            // 2026-12-08 第 158 批：视图新增两条常量 import（压暗 / 红边 / 放大倍数走真源），
            // 漏桩会让 `unresolved` 非空 —— 这里只测纯函数，桩里给真 RGB 即可。
            '/TerritoryMonsterPatrol': patrolModule,
            '/TerritoryTheme': { TERRITORY_PATROL_COLORS: {
                dim: { r: 0x82, g: 0x82, b: 0x82, a: 255 },
                edge: { r: 251, g: 73, b: 105, a: 255 },
            } },
            '/TerritoryViewUtil': viewUtilModule,
        },
    });
    assert.deepEqual(loaded.unresolved, []);
    const top = loaded.exports.bossGuardVisibleTop;

    // ① 原点在脚底（`skeleton.y = 0`）：包围盒 y = 0 ⇒ 顶端 = 整个骨架高。
    assert.ok(Math.abs(top({ y: 0, height: 769 }, 0.1, 38.45) - 76.9) < 1e-6,
        '脚底对齐时顶端是【整个】骨架高，不是一半（旧口径就错在这里）');
    // ② 原点居中（`skeleton.y = -h/2`）：包围盒 y = -h/2 ⇒ 顶端 = 半高，与改前逐像素一致。
    assert.ok(Math.abs(top({ y: -384.5, height: 769 }, 0.1, 38.45) - 38.45) < 1e-6,
        '居中骨架不许因为这次改动被抬高（老资源保持原样）');
    // ③ 拿不到包围盒 / 尺寸无效 / 整体落在节点下方 ⇒ 一律退回兜底，不给负数或 0。
    assert.equal(top(null, 0.1, 38.45), 38.45);
    assert.equal(top(undefined, 0.1, 38.45), 38.45);
    assert.equal(top({ y: 0, height: 0 }, 0.1, 38.45), 38.45);
    assert.equal(top({ y: -769, height: 769 }, 0.1, 38.45), 38.45);
});

// ============================================================
// ⑤ 气泡：建筑让位后编号气泡仍要挂在 BOSS 头顶
// ============================================================

type StationFixture = typeof import('./helpers/territory-station-fixtures');
let stationFixture: StationFixture | null = null;

async function fixtureOf(t: TestContext): Promise<StationFixture | null> {
    if (stationFixture) return stationFixture;
    try {
        stationFixture = await import('./helpers/territory-station-fixtures');
    } catch (error) {
        const reason = (error instanceof Error ? error.message : String(error)).split('\n')[0];
        t.skip(`站点夹具在 Node 里加载不了（${reason}）⇒ 本条跳过`);
        return null;
    }
    return stationFixture;
}

/** 气泡底图：视图只判 `frame !== null`，尺寸在 prefab（夹具里 94×45）。 */
const BUBBLE_FRAME = { name: 'frame_02' };

test('★★视图：建筑让位后「1-5」气泡照挂，并按实测骨架高抬到 BOSS 头顶', async (t) => {
    const fixture = await fixtureOf(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();

    // 没有 anchorHeight 时：`icon: null` ⇒ 气泡不挂（这就是「BOSS 顶上没字」的旧行为）。
    handle.view.render({
        site: { kind: 'stage', cellId: 213 } as never,
        icon: null, caption: '', tint: handle.iconSprite.color, badge: '', interactive: true,
        levelBubble: '1-5', levelBubbleFrame: BUBBLE_FRAME,
    });
    assert.equal(handle.view.levelBubbleNode.active, false, '没给锚点高就不该挂（老口径保持）');

    handle.view.render({
        site: { kind: 'stage', cellId: 213 } as never,
        icon: null, caption: '', tint: handle.iconSprite.color, badge: '', interactive: true,
        levelBubble: '1-5', levelBubbleFrame: BUBBLE_FRAME,
        levelBubbleAnchorHeight: 144,
    });
    assert.equal(handle.view.levelBubbleNode.active, true, 'BOSS 站在这里时编号气泡必须还在（它是这一关的招牌）');
    // 落点 = 格心 + **可见顶端** 144 + 气泡半高 + 2（`TERRITORY_BOSS_BUBBLE_GAP_PX`）。
    // 🔴 不是 144/2：字段已经是「可见顶端到格心的距离」（骨架 artboard 对齐时 = 顶端）。
    // 🔴 只加一道空隙：`mapMarkerBadgeY` 的默认 3px 在 BOSS 档被 2px 替掉（需求「2~3px」）。
    const bubbleHeight = handle.view.levelBubbleTransform.contentSize.height;
    const expected = 144 + bubbleHeight / 2 + 2;
    assert.ok(Math.abs(handle.view.levelBubbleNode.position.y - expected) < 0.001,
        `气泡要抬到 BOSS 头顶之上（实测 ${handle.view.levelBubbleNode.position.y}，应为 ${expected}）`);
});

// ============================================================
// ⑥ 接线：loader 预载 / 地图建节点 / 建筑让位
// ============================================================

const source = (path: string): string => readFileSync(path, 'utf8');

test('章节加载把 BOSS 波的怪物和图腾一起预载（与巡逻怪同一条 monsterCard 路径）', () => {
    const loader = source('assets/script/app/territory/application/TerritoryChapterLoader.ts');
    assert.ok(loader.includes('territoryBossWaveOf(stage)'), 'loader 没读 BOSS 波 ⇒ 视图拿不到 prefab');
    assert.ok(loader.includes('if (!stage.isBoss) continue;'), '预载必须只认塔防关');
    // 预载与巡逻怪同一张表、同一个加载口：不许另开一条 `assets.load` 路径。
    assert.ok(loader.includes("getRefAllAsync('monsterCard')"));
    assert.ok(loader.includes('unitPrefabPath'));
});

test('地图：建筑按同一份 bossGuards 让位，BOSS 建在建筑同一条落点上', () => {
    const presentation = source('assets/script/app/territory/view/TerritoryStationPresentation.ts');
    assert.ok(presentation.includes('bossGuardOf(input, site.cellId) ? null : stationIconOf(site, stage, input.art, claimed)'),
        '建筑让位判据必须和 BOSS 建节点用同一份 `bossGuards`（末尾 `claimed` = 关卡营地的两态外观）');
    assert.ok(presentation.includes('input.art.monsterPrefabs?.get(guard.monsterId)'),
        'prefab 缺失时要保留建筑（否则这一格是空的）');

    const mapView = source('assets/script/app/territory/view/TerritoryMapView.ts');
    assert.ok(mapView.includes('new TerritoryBossGuardView(this.stationIconLayer)'),
        'BOSS 与建筑同层（StationIconLayer），不然会被价格 / 气泡层压住');
    assert.ok(mapView.includes('this.bossGuardView?.clear()'), '切章 / 销毁必须收节点');
    assert.ok(mapView.includes('readonly bossGuards?: readonly ITerritoryBossGuard[];'), '渲染输入漏了 bossGuards');

    const page = source('assets/script/app/main/MainTerritoryMap.ts');
    assert.ok(page.includes('bossGuards: state.bossGuards'), '页面没把状态里的 bossGuards 交给地图');

    const view = source('assets/script/app/territory/view/TerritoryBossGuardView.ts');
    assert.ok(view.includes('setAnimation(0, clip, true)'), 'BOSS 必须播动画（待机），不是一帧静图');
    assert.ok(!view.includes("'move'"), 'BOSS 只有待机，没有巡逻路线');
    assert.ok(view.includes('HEX_GRID_CONTENT_LIFT'), '落点要和建筑同源（格心 + 内容抬升）');
});

test('地图：预告虚影也给 BOSS 让位（否则未解锁关卡格上是「半透明建筑壳 + 一只怪」）', () => {
    const mapView = source('assets/script/app/territory/view/TerritoryMapView.ts');
    assert.ok(mapView.includes('if (bossGuardOf(input, site.cellId)) return false;'),
        '`renderGhost` 必须先让位：未解锁的关卡格现在也会站 BOSS');
    const presentation = source('assets/script/app/territory/view/TerritoryStationPresentation.ts');
    assert.ok(presentation.includes('export function bossGuardOf('),
        '让位判据只能有一份（由视图层导出给 MapView 用，别各写一遍）');
});

test('loader 真把 BOSS 波那只怪物预载进来（与巡逻怪同一个 prefab / prefabSize 出口）', async () => {
    const loaded = loadTsModule<{ TerritoryChapterLoader: new (assets: unknown) => {
        load(chapter: number): Promise<{ art: {
            monsterPrefabs: Map<number, unknown>;
            monsterPrefabSizes: Map<number, number>;
        } }>;
    } }>('assets/script/app/territory/application/TerritoryChapterLoader.ts', { modules: {
        '/BundleCatalog': bundleCatalog,
        '/ResourceLoadQueue': { isResourceLoadCancelled: () => false, ResourceLoadCancelledError: class extends Error {} },
        '/ZCGameResourcePlan': resourcePlan,
        '/ZCMapConfig': zcMapConfig,
        cc: { Prefab: class {}, EffectAsset: class {}, Material: class { initialize() {} } },
        '/TerritoryPageAssets': {
            // 本章只留一格普通站点：BOSS 的 prefab 必须靠 `campaign.stages` 那条路进来。
            loadTerritoryMapJson: async () => ({ version: 1, mapKind: 'territoryChapter', id: 'boss-load',
                name: 'test', chapterId: 1, rows: 4, columns: 4, startCellId: 0, defaults: {}, sites: [
                    { id: 'boss_1', type: 'boss', cellId: 1, footprint: [1], buildingId: '69003' },
                ] }),
            loadTerritoryBattleArt: async () => ({}),
        },
        '/TerritoryCampaignRepository': { loadTerritoryCampaign: async () => ({
            stages: [stageOf(10005, [waveOf(50009, true, 2)])],
            playerCardCount: 0, idleRewardMaxHours: 1, levelAutoStart: false,
            patrolLevelIdByBattleId: new Map(), monsterBoxGroups: new Map(),
            monsterGroupByLevelId: new Map(), itemBoxItemCounts: new Map(), previewRules: [],
        }) },
        '/TerritoryMapConfig': mapConfigModule,
        '/TerritoryMonsterPatrol': patrolModule,
        '/TerritoryBossGuard': bossGuardModule,
        '/RowParse': rowParseModule,
        '/TableNames': { PVP_CARD_TABLE: 'pvpCard' },
        '/RefUtil': { RefUtil: { instance: { getRefAllAsync: async () => [
            { id: 50009, unitPrefabPath: 'skel/boss', prefabSize: 1.5 },
        ] } } },
    } });
    assert.deepEqual(loaded.unresolved, []);
    const prefab = {};
    const loads: string[] = [];
    const loader = new loaded.exports.TerritoryChapterLoader({ load: async (path: string) => {
        if (path === patrolModule.TERRITORY_PATROL_OUTLINE_EFFECT_PATH) return null;
        loads.push(path);
        return prefab;
    } });
    const bundle = await loader.load(1);
    assert.equal(bundle.art.monsterPrefabs.get(50009), prefab, 'BOSS 模型没预载 ⇒ 地图上只能留住建筑');
    assert.equal(bundle.art.monsterPrefabSizes.get(50009), 1.5, '体型系数必须与 prefab 一起取（同巡逻怪口径）');
    assert.deepEqual(loads, ['skel/boss']);
});

// ============================================================
// ⑥ 真表：每章 BOSS 关的波里有 BOSS、且那只有模型
// ============================================================

function refRows(name: string): Record<string, unknown>[] {
    const raw = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as { k: string[]; v: unknown[][] };
    return raw.v.map((row) => Object.fromEntries(raw.k.map((key, index) => [key, row[index]])));
}

test('真表：每章 BOSS 关（1-5 / 1-10）都有 BOSS 波，且怪物在 monsterCard 里有模型', () => {
    const levels = refRows('levelInfo');
    const waves = refRows('defenceModWave');
    const monsters = new Map(refRows('monsterCard').map((row) => [Number(row.id), row]));
    const bossLevels = levels.filter((row) => row.levelMod === 2
        // 只认**主线章节关**（10001~10070）：60001+ 是大地图城池据点，用的不是这套章节地图。
        && Number(row.levelChapter) > 0 && Number(row.levelId) < 60000);
    assert.ok(bossLevels.length > 0, '关卡表里没有 BOSS 关 ⇒ 这个功能没有素材可用');
    for (const level of bossLevels) {
        const startId = Number(level.levelModValue);
        const bossWaves = waves.filter((wave) => Number(wave.startId) === startId && Number(wave.monsterType) === 3);
        assert.equal(bossWaves.length, 1, `关卡 ${String(level.levelId)}（startId=${startId}）必须恰好一波 BOSS`);
        const row = monsters.get(Number(bossWaves[0].monsterId));
        assert.ok(row, `关卡 ${String(level.levelId)} 的 BOSS ${String(bossWaves[0].monsterId)} 不在 monsterCard 里`);
        assert.ok(typeof row!.unitPrefabPath === 'string' && row!.unitPrefabPath.length > 0,
            `BOSS ${String(bossWaves[0].monsterId)} 缺 unitPrefabPath ⇒ 地图上没有 spine 可播`);
    }
});

test('真表：每章 BOSS 关只有一个建筑承载格，其余 footprint 格没建筑', () => {
    for (let chapter = 1; chapter <= 7; chapter += 1) {
        const path = `assets/resources/config/territory-maps/chapter_${String(chapter).padStart(2, '0')}.json`;
        let map: { sites?: Array<Record<string, unknown>> };
        try {
            map = JSON.parse(readFileSync(path, 'utf8')) as { sites?: Array<Record<string, unknown>> };
        } catch {
            continue;
        }
        const levels = refRows('levelInfo');
        const bossIds = new Set(levels
            .filter((row) => row.levelMod === 2 && Number(row.levelChapter) === chapter)
            .map((row) => String(row.levelId)));
        for (const levelId of bossIds) {
            const sites = (map.sites ?? []).filter((site) => String(site.configId ?? '') === levelId);
            if (sites.length === 0) continue;
            const carriers = sites.filter((site) => !!site.buildingId);
            assert.equal(carriers.length, 1,
                `第 ${chapter} 章关卡 ${levelId} 有 ${carriers.length} 个建筑承载格（应为 1）`);
        }
    }
});

// ============================================================
// ⑦ 形象外观：未打穿的 BOSS 与「没挑战成功的巡逻怪」同一形式（压暗 + 红色放大副本）
// ============================================================

class FakeColor {
    static WHITE = new FakeColor(255, 255, 255, 255);
    constructor(public r = 0, public g = 0, public b = 0, public a = 255) {}
}

class FakeSkeleton {
    static create(node: FakeNode) {
        const skeleton = new FakeSkeleton();
        skeleton.node = node;
        return skeleton;
    }
    node: FakeNode | null = null;
    /**
     * 骨架 artboard（与真 `spine.SkeletonData` 同字段）：`y` 是画框下边、`y + height` 是上边。
     * 🔴 气泡锚高只许读它，不许读 prefab 序列化的 `UITransform`（那份大量是复制来的旧值）。
     */
    skeletonData = {
        getRuntimeData: () => ({
            x: -50, y: -50, width: 100, height: 100,
            animations: [{ name: 'idle' }, { name: 'move' }],
        }),
    };
    color: FakeColor | null = null;
    customMaterial: unknown = null;
    premultipliedAlpha = false;
    clip = '';
    setAnimation(_track: number, clip: string) { this.clip = clip; return null; }
    getCurrent(_track: number) { return null; }
}

class FakeNode {
    name = 'Boss';
    layer = 0;
    active = true;
    isValid = true;
    siblingIndex = -1;
    parent: FakeNode | null = null;
    children: FakeNode[] = [];
    skeleton = FakeSkeleton.create(this);
    position = { x: 0, y: 0, z: 0 };
    scale = { x: 1, y: 1, z: 1 };
    destroyed = 0;
    getComponent() { return {}; }
    getComponentInChildren() { return this.skeleton; }
    addComponent() { return {}; }
    setParent(parent: FakeNode) { this.parent = parent; parent.children.push(this); }
    setSiblingIndex(index: number) { this.siblingIndex = index; }
    setPosition(x: number, y: number, z: number) { this.position = { x, y, z }; }
    setScale(x: number, y: number, z: number) { this.scale = { x, y, z }; }
    getChildByName(name: string): FakeNode | null {
        return this.children.find((child) => child.name === name) ?? null;
    }
    destroy() { this.destroyed += 1; this.isValid = false; }
}

const BOSS_VIEW_PATH = 'assets/script/app/territory/view/TerritoryBossGuardView.ts';
const BOSS_EDGE = { r: 251, g: 73, b: 105, a: 255 };
const BOSS_DIM = { r: 0x82, g: 0x82, b: 0x82, a: 255 };
const BOSS_MATERIAL = { name: 'unit-outline-copy-material' };

/**
 * @param anchorY 非 `null` ⇒ 每份 prefab 实例里预置一个 `bubbleAnchor` 子节点（逐模型锚点）。
 */
function loadBossView(anchorY: number | null = null) {
    const nodes: FakeNode[] = [];
    const loaded = loadTsModule<{ TerritoryBossGuardView: new (parent: FakeNode) => {
        sync(...args: unknown[]): void; clear(): void;
        heightOf(cellId: number): number; topOf(cellId: number): number;
        modelTopAnchor(cellId: number): { readonly x: number; readonly y: number } | null;
    } }>(BOSS_VIEW_PATH, { modules: {
        cc: {
            Color: FakeColor,
            Node: FakeNode,
            sp: { Skeleton: FakeSkeleton },
            UITransform: class {},
            instantiate: () => {
                const node = new FakeNode();
                if (anchorY !== null) {
                    const anchor = new FakeNode();
                    anchor.name = 'bubbleAnchor';
                    anchor.position = { x: 0, y: anchorY, z: 0 };
                    node.children.push(anchor);
                    anchor.parent = node;
                }
                nodes.push(node);
                return node;
            },
        },
        '/HexGridLayout': hexLayout,
        // 186f：气泡锚点常量挪进模型层（三个视图共用），漏桩会让 `unresolved` 非空。
        '/TerritoryConditionBubble': { TERRITORY_MODEL_BUBBLE_ANCHOR: 'bubbleAnchor' },
        '/TerritoryMonsterPatrol': patrolModule,
        '/TerritoryTheme': { TERRITORY_PATROL_COLORS: {
            dim: new FakeColor(BOSS_DIM.r, BOSS_DIM.g, BOSS_DIM.b, 255),
            edge: new FakeColor(BOSS_EDGE.r, BOSS_EDGE.g, BOSS_EDGE.b, 255),
        } },
        '/TerritoryViewUtil': viewUtilModule,
    } });
    assert.deepEqual(loaded.unresolved, []);
    return { view: new loaded.exports.TerritoryBossGuardView(new FakeNode()), nodes };
}

const BOSS_LAYOUT = { points: new Map<number, { x: number; y: number }>([[213, { x: 100, y: 50 }]]) };
const BOSS_GUARDS = [{ cellId: 213, levelId: 10005, monsterId: 50009, monsterSize: 2 }];
const BOSS_PREFABS = new Map<number, unknown>([[50009, {}]]);

const rgbOf = (color: FakeColor | null): number[] => (color ? [color.r, color.g, color.b] : []);

test('★★★ BOSS 未打穿：主骨架压暗 #828282 + 放大 1.08 的红色描边副本（与巡逻怪同形）', () => {
    const { view, nodes } = loadBossView();
    view.sync(BOSS_LAYOUT, BOSS_GUARDS, BOSS_PREFABS, new Map([[50009, 1.5]]), BOSS_MATERIAL);
    assert.equal(nodes.length, 2, '本体 + 描边副本各一份 prefab 实例');
    const main = nodes[0];
    const copy = nodes[1];
    assert.deepEqual(rgbOf(main.skeleton.color), [0x82, 0x82, 0x82], '站在图上的 BOSS 一定还没打穿 ⇒ 恒压暗');
    assert.equal(copy.parent, main, '副本挂在本体下面 ⇒ 体型倍率 / 落点 / 待机自动跟随');
    assert.equal(copy.siblingIndex, 0, '副本排在本体骨架之前（先画副本才有「边」）');
    assert.equal(copy.scale.x, 1.08, '整只角色放大 1.08（`TERRITORY_PATROL_OUTLINE_SCALE`）');
    assert.equal(copy.skeleton.customMaterial, BOSS_MATERIAL, '副本挂 unit-outline-copy 材质');
    assert.equal(copy.skeleton.premultipliedAlpha, true, 'shader 按预乘口径输出，必须钉死');
    assert.deepEqual(rgbOf(copy.skeleton.color), [251, 73, 105], '描边染敌方红');
    assert.equal(copy.skeleton.clip, main.skeleton.clip, '副本与本体同一段待机动画');
    assert.equal(copy.active, true);
    assert.equal(main.skeleton.clip, 'idle', '本体仍是待机呼吸（不是静图）');
});

test('★★ shader 缺失 ⇒ 不建放大副本，但仍压暗（绝不退化成一只放大的红 BOSS）', () => {
    const { view, nodes } = loadBossView();
    view.sync(BOSS_LAYOUT, BOSS_GUARDS, BOSS_PREFABS, undefined, null);
    assert.equal(nodes.length, 1);
    assert.deepEqual(rgbOf(nodes[0].skeleton.color), [0x82, 0x82, 0x82]);
    assert.equal(nodes[0].active, true);
});

test('★★ 材质比模型晚到 ⇒ 补挂副本，不重建本体（待机不重新起播）', () => {
    const { view, nodes } = loadBossView();
    view.sync(BOSS_LAYOUT, BOSS_GUARDS, BOSS_PREFABS, undefined, null);
    assert.equal(nodes.length, 1, '第一拍没有材质 ⇒ 只有本体');
    view.sync(BOSS_LAYOUT, BOSS_GUARDS, BOSS_PREFABS, undefined, BOSS_MATERIAL);
    assert.equal(nodes.length, 2, '材质到了当拍就把副本补上');
    assert.equal(nodes[0].destroyed, 0, '本体不许为了补副本而重建');
    view.sync(BOSS_LAYOUT, BOSS_GUARDS, BOSS_PREFABS, undefined, BOSS_MATERIAL);
    assert.equal(nodes.length, 2, '已经挂上就不再重复建（每拍 sync 是幂等的）');
});

test('★ clear 只 destroy 本体一次（副本是子节点，不许重复销毁）', () => {
    const { view, nodes } = loadBossView();
    view.sync(BOSS_LAYOUT, BOSS_GUARDS, BOSS_PREFABS, undefined, BOSS_MATERIAL);
    view.clear();
    assert.equal(nodes[0].destroyed, 1);
    assert.equal(nodes[1].destroyed, 0, '副本随本体销毁，不单独 destroy');
});

test('★★★ 气泡锚高读骨架 artboard（不是 prefab 里那份旧 UITransform），并让开 1.08 描边', () => {
    const { view } = loadBossView();
    view.sync(BOSS_LAYOUT, BOSS_GUARDS, BOSS_PREFABS, new Map([[50009, 1.5]]), null);
    // 缩放 = 90 × 0.8 × prefabSize 1.5 × 体型 2 ÷ 骨架高 100 = 2.16
    assert.ok(Math.abs(view.heightOf(213) - 216) < 1e-9, `骨架渲染高（实得 ${view.heightOf(213)}）`);
    // artboard 上边 = y(-50) + height(100) = 50 ⇒ 顶端 = 50 × 2.16 × 1.08（描边副本整只放大）
    const expected = 50 * 2.16 * 1.08;
    assert.ok(Math.abs(view.topOf(213) - expected) < 1e-9,
        `气泡锚高应为 ${expected}（实得 ${view.topOf(213)}）`);
    // 🔴 兜底位（半高 108）就是用户在 12-08 截图里看到「气泡压在 BOSS 身上」的那一档。
    assert.ok(view.topOf(213) > view.heightOf(213) / 2 + 0.5, '锚高不许再落回半高');
});

test('★★ 模型 prefab 里的 `bubbleAnchor` 说了算（逐模型微调不必改代码）', () => {
    const { view } = loadBossView(80);
    view.sync(BOSS_LAYOUT, BOSS_GUARDS, BOSS_PREFABS, new Map([[50009, 1.5]]), null);
    // 锚点是「气泡底边该在的位置」⇒ 只乘缩放，不再乘描边倍率（否则人工微调会被再放大 8%）。
    assert.ok(Math.abs(view.topOf(213) - 80 * 2.16) < 1e-9,
        `锚点 y × 缩放（实得 ${view.topOf(213)}）`);
});

test('★ 点击模型锚点：modelTopAnchor = 模型节点位置 + 可见顶端；没 BOSS / clear 后为 null', () => {
    const { view, nodes } = loadBossView();
    view.sync(BOSS_LAYOUT, BOSS_GUARDS, BOSS_PREFABS, new Map([[50009, 1.5]]), null);
    const anchor = view.modelTopAnchor(213);
    assert.ok(anchor !== null, '这一格有 BOSS ⇒ 有锚点');
    assert.equal(anchor!.x, nodes[0].position.x, 'x 跟模型节点（落在格心 + 抬升）');
    assert.equal(anchor!.y, nodes[0].position.y + view.topOf(213), 'y = 节点位置 + 可见顶端');
    assert.ok(anchor!.y > nodes[0].position.y + view.heightOf(213) / 2, '锚点在模型半高之上，不压胸腹');
    assert.equal(view.modelTopAnchor(999), null, '没 BOSS 的格不给锚点（点击不播表情）');
    view.clear();
    assert.equal(view.modelTopAnchor(213), null, 'clear 后不再给锚点');
});

test('★★ 外观口径走真源：暗色 / 红边 / 倍率都是常量引用，不许在视图里写魔数', () => {
    const view = source(BOSS_VIEW_PATH);
    assert.ok(view.includes('skeleton.color = TERRITORY_PATROL_COLORS.dim'), '压暗必须读主题色真源');
    assert.ok(view.includes('skeleton.color = TERRITORY_PATROL_COLORS.edge'), '描边必须读主题色真源');
    assert.ok(view.includes('copy.setScale(TERRITORY_PATROL_OUTLINE_SCALE'), '放大倍数必须读巡逻怪常量');
    assert.ok(view.includes('if (!material) return null'), '材质缺失必须整支不建');
    assert.ok(view.includes('copy.setSiblingIndex(0)'), '副本必须先画');
    assert.ok(view.includes('skeleton.premultipliedAlpha = true'), '预乘口径必须钉死');
    assert.ok(!view.includes('0x828282') && !/setScale\(1\.08/.test(view), '不许出现裸数值（改一处要两边一起走）');
    // 🔴 锚高不许读 prefab 序列化的 UITransform：那份框大量是复制来的旧值（942×769），
    //    按它算只到半身 —— 12-08 截图「气泡压在身上」的真因。
    const code = view.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.ok(!code.includes('getBoundingBox'), '锚高必须读骨架 artboard（`getRuntimeData`），不是 UITransform');
    assert.ok(view.includes('bossGuardVisibleTop(runtime'), '锚高必须喂 `getRuntimeData()` 的 y / height');

    // 地图侧必须把同一份描边材质喂给 BOSS 视图（与巡逻野怪同一个 `art` 字段）。
    const mapView = source('assets/script/app/territory/view/TerritoryMapView.ts');
    assert.match(mapView, /this\.bossGuardView\.sync\(input\.layout, input\.bossGuards,\s*\n?\s*input\.art\.monsterPrefabs, input\.art\.monsterPrefabSizes,\s*\n?\s*input\.art\.monsterOutlineMaterial \?\? null\);/,
        'BOSS 视图没拿到描边材质 ⇒ 只有压暗、没有红边');
});
