/**
 * 主线连接路（2026-12-15）：初始生成点 + 已通过主线关卡（战斗 id 10001 起顺延）
 * 用橙色地皮 `img_land_04` 连成一条路。
 *
 * 用户口径：
 * - 路只连「初始生成点 + 已通过的主线关卡」，路宽**恒为 1 格**、长度不限；
 * - 普通关卡只有主建筑格染橙，boss 关卡整个 footprint 染橙；
 * - 相邻关卡用双方主建筑格判距离：距离最近优先，同距离优先大 id 格子；
 *   关卡主建筑格（/ Boss 染色格）已相邻就不补路格；路延伸到未通过红格处停止；
 * - 未通过的下一关提前展示连接路格：连接路铺到它主建筑格门口，该关卡地块本身仍保持红台面；
 * - 只动主线关卡：巡逻宝箱、PVP 异步据点不改色、不作路格；固定资源格可作路格；
 * - 未通过关卡的地块颜色规则保持不变（仍红台面）。
 *
 * 本文件验模型：`territoryMainRoadCells` 的终端集合 / 可通行格 / 主建筑格距离 /
 * 大 id 优先 / 阻断边界，以及 `buildTerritoryViewState` 同拍发布 `mainRoadCells`。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    configureTerritoryMap,
    TERRITORY_SITE_TYPE,
    type TerritorySite,
} from '../assets/script/app/territory/model/TerritoryMapConfig';
import {
    TERRITORY_MAIN_ROAD_TILE_ART,
    territoryMainRoadCells,
} from '../assets/script/app/territory/model/TerritoryMainRoad';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import { buildTerritoryViewState } from '../assets/script/app/territory/application/TerritoryViewState';
import type { ITerritoryViewState } from '../assets/script/app/territory/application/TerritoryModel';
import type { TerritoryCampaignStage } from '../assets/script/app/territory/model/TerritoryCampaignConfig';

interface IMapSpec {
    rows?: number;
    columns?: number;
    startCellId?: number;
    sites: Partial<TerritorySite>[];
}

function makeMap(spec: IMapSpec) {
    return configureTerritoryMap({
        version: 1,
        mapKind: 'territoryChapter',
        id: 'road-test',
        name: '连接路测试',
        chapterId: 1,
        rows: spec.rows ?? 4,
        columns: spec.columns ?? 4,
        startCellId: spec.startCellId ?? 0,
        sites: spec.sites,
    });
}

function progressOf(options: {
    unlocked?: number[];
    owned?: number[];
    passed?: number[];
} = {}) {
    const unlocked = new Set(options.unlocked ?? []);
    const owned = new Set(options.owned ?? []);
    const passed = new Set(options.passed ?? []);
    return {
        isCellUnlocked: (id: number) => unlocked.has(id),
        isOwned: (id: number) => owned.has(id),
        isAreaPassed: (id: number) => passed.has(id),
    };
}

function stagesOf(entries: Array<[number, number]>): Map<number, TerritoryCampaignStage> {
    return new Map(entries.map(([cellId, levelId]) => [cellId, { levelId } as TerritoryCampaignStage]));
}

const sorted = (set: ReadonlySet<number>) => Array.from(set).sort((a, b) => a - b);

test('★素材名：橙色连接路地皮美术是 img_land_04（保留 img_land_02 给未通过红台面）', () => {
    assert.equal(TERRITORY_MAIN_ROAD_TILE_ART, 'img_land_04');
});

test('★没有已通过的主线关卡 ⇒ 只有初始生成点（不凭空铺路）', () => {
    const map = makeMap({ sites: [] });
    const road = territoryMainRoadCells(map, new Map(), progressOf({ unlocked: [0, 1, 4, 5] }));
    assert.deepEqual(sorted(road), [0], '初始生成点是唯一终端');
});

test('★progress 缺省 / map 缺 sites ⇒ 空集合（不抛错）', () => {
    const map = makeMap({ sites: [] });
    assert.equal(territoryMainRoadCells(map, new Map(), null).size, 0);
    assert.equal(territoryMainRoadCells(map, new Map(), undefined).size, 0);
    assert.equal(territoryMainRoadCells({ rows: 4, columns: 4, startCellId: 0, sites: undefined as never },
        new Map(), progressOf()).size, 0);
});

test('★★已通过主线关卡（10001 起）接入路网：路上只走已解锁/已占领/已通过的非站点格', () => {
    // 4×4 格：0=起点，12=已通过主线关卡（10001）；4、8 是已解锁连接格 ⇒ 0-4-8-12。
    const map = makeMap({
        sites: [{ id: 'stage_12', type: 'stage', cellId: 12, configId: '10001', footprint: [12] }],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[12, 10001]]),
        progressOf({ unlocked: [0, 4, 8, 12], passed: [12] }),
    );
    assert.deepEqual(sorted(road), [0, 4, 8, 12], '起点 + 连接格 + 已通过关卡；路宽 1 格');
});

test('★★路延伸到未通过格就停：连接格没解锁 ⇒ 不硬铺穿红格，未通过关卡仍是红台面', () => {
    const map = makeMap({
        sites: [
            { id: 'stage_12', type: 'stage', cellId: 12, configId: '10001', footprint: [12] },
        ],
    });
    // 只解锁起点与关卡本身；中间 4、8 未解锁（红台面）⇒ 路走不到，只保留两端终端。
    const road = territoryMainRoadCells(
        map,
        stagesOf([[12, 10001]]),
        progressOf({ unlocked: [0, 12], passed: [12] }),
    );
    assert.deepEqual(sorted(road), [0, 12],
        '被红格隔断时只保留已通过关卡自身（橙色），中间红格绝不入集合');
    assert.equal(road.has(4), false);
    assert.equal(road.has(8), false);
});

test('★★未通过的主线关卡（即使已解锁）不铺路、也不作为连接路穿过', () => {
    // 4 是已解锁但未通过的主线关卡（10002），12 是已通过关卡（10001）。
    // 最短路 0-4-8-12 会穿过未通过的 4 ⇒ 必须绕开，改走 0-5-9-8-12。
    const map = makeMap({
        sites: [
            { id: 'stage_4', type: 'stage', cellId: 4, configId: '10002', footprint: [4] },
            { id: 'stage_12', type: 'stage', cellId: 12, configId: '10001', footprint: [12] },
        ],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[4, 10002], [12, 10001]]),
        progressOf({ unlocked: [0, 4, 5, 8, 9, 12], owned: [12], passed: [12] }),
    );
    assert.deepEqual(sorted(road), [0, 5, 8, 9, 12],
        '未通过关卡 4 不染橙、也不给路穿过；绕行 5/9/8');
    assert.equal(road.has(4), false, '未通过关卡保持红台面');
});

test('★★巡逻宝箱与 PVP 异步据点不改色、也不当连接路穿过', () => {
    const map = makeMap({
        sites: [
            { id: 'stage_12', type: 'stage', cellId: 12, configId: '10001', footprint: [12] },
            { id: 'patrol_4', type: 'patrolChest', cellId: 4, battleId: 60001, footprint: [4] },
            { id: 'pvp_8', type: 'asyncPvp', cellId: 8, configId: '20001', footprint: [8] },
        ],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[12, 10001], [4, 1001], [8, 20001]]),
        progressOf({
            unlocked: [0, 4, 5, 8, 9, 12, 13],
            owned: [4, 8, 12],
            passed: [4, 8, 12],
        }),
    );
    assert.deepEqual(sorted(road), [0, 5, 9, 12, 13],
        '巡逻宝箱 4 与异步据点 8 即使已占领/已通过也不染橙，路绕行 5/9/13');
    assert.equal(road.has(4), false, '巡逻宝箱不改色');
    assert.equal(road.has(8), false, 'PVP 异步据点不改色');
});

test('★★同长度多条候选路：优先大 cellId 的格子（字典序大者）', () => {
    // 起点 0 → 已通过关卡 2 有两条等长路：0-1-2 与 0-5-2 ⇒ 取 5（大 id）。
    const map = makeMap({
        sites: [{ id: 'stage_2', type: 'stage', cellId: 2, configId: '10001', footprint: [2] }],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[2, 10001]]),
        progressOf({ unlocked: [0, 1, 5, 2], passed: [2] }),
    );
    assert.deepEqual(sorted(road), [0, 2, 5], '等长选大 id（5 而不是 1）');
});

test('★★号段口径：非 10001 起的 stage（1001 / 20001+）不算主线连接路终端', () => {
    const map = makeMap({
        sites: [
            { id: 'old_2', type: 'stage', cellId: 2, configId: '1001', footprint: [2] },
            { id: 'pvp_8', type: 'stage', cellId: 8, configId: '20001', footprint: [8] },
        ],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[2, 1001], [8, 20001]]),
        progressOf({ unlocked: [0, 1, 2, 5, 8, 9], passed: [2, 8] }),
    );
    assert.deepEqual(sorted(road), [0], '两张都不是 10001..19999 号段 ⇒ 只有起点');
});

test('★★可通行格排除 lockBlockedCells（被前置卡住的灰格不铺橙色路）', () => {
    const map = makeMap({
        sites: [{ id: 'stage_12', type: 'stage', cellId: 12, configId: '10001', footprint: [12] }],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[12, 10001]]),
        progressOf({ unlocked: [0, 4, 5, 8, 9, 12], passed: [12] }),
        new Set([4]),
    );
    assert.deepEqual(sorted(road), [0, 5, 8, 9, 12], '4 被卡住 ⇒ 绕行 5/9/8；卡住格不铺路');
});

test('★★★真实 chapter_01：1-1 + 1-2 通过 ⇒ 主建筑格 328/309 染橙，连接格 329/348', () => {
    const raw = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8'));
    const map = configureTerritoryMap(raw);
    // 关卡绑定：1-1 的 327/328/347 = 10001；1-2 的 288/309/310 = 10002；其余给非主线号段。
    const stageByCell = new Map<number, TerritoryCampaignStage>();
    for (const site of map.sites) {
        const levelId = site.configId === '10001' ? 10001
            : site.configId === '10002' ? 10002
                : site.type === TERRITORY_SITE_TYPE.AsyncPvp ? 20001 : 10003;
        for (const cell of [site.cellId, ...(site.footprint ?? [])]) {
            stageByCell.set(cell, { levelId } as TerritoryCampaignStage);
        }
    }
    // 1-1 / 1-2 全部格子 + 起始格 367 + 固定资源格 329/348 已解锁；只有 1-1/1-2 已通过。
    const passed = new Set([327, 328, 347, 288, 309, 310]);
    const unlocked = new Set([367, 347, 327, 328, 308, 329, 348, 288, 309, 310]);
    const road = territoryMainRoadCells(map, stageByCell, {
        isCellUnlocked: (id) => unlocked.has(id),
        isOwned: (id) => passed.has(id),
        isAreaPassed: (id) => passed.has(id),
    }, new Set());
    assert.deepEqual(sorted(road), [309, 328, 329, 348, 367],
        '普通关卡只染主建筑格 328/309；起点 367→348→328 补连接格 348，1-1→1-2 补连接格 329');
    assert.equal(road.has(347), false, '1-1 兄弟格 347 不变色（等距选大 id 走 348）');
    assert.equal(road.has(308), false, '1-1→1-2 等距候选 308/329 选大 id 329');
    assert.equal(road.has(288), false, '1-2 兄弟格 288 不变色');
    assert.equal(road.has(310), false, '1-2 兄弟格 310 不变色');
    // 未通过的 1-3（10003）不染橙。
    assert.equal(road.has(269), false, '未通过的 1-3 仍是红台面');
    // 巡逻宝箱 / PVP 异步据点一律不染橙。
    for (const site of map.sites) {
        if (site.type !== 'patrolChest' && site.type !== 'asyncPvp') continue;
        for (const cell of [site.cellId, ...(site.footprint ?? [])]) {
            assert.equal(road.has(cell), false, `${site.type} 格 ${cell} 不该铺橙色连接路`);
        }
    }
});

test('★★★buildTerritoryViewState 同拍发布 mainRoadCells：通关那一拍路网延长', () => {
    const map = makeMap({
        sites: [{ id: 'stage_12', type: 'stage', cellId: 12, configId: '10001', footprint: [12] }],
    });
    const progress = new TerritoryProgress(map);
    progress.markCellsUnlocked([0, 4, 8, 12]);
    const stageByCell = stagesOf([[12, 10001]]);
    const source = {
        map, progress, wallet: { silver: 0, stamina: 0 },
        stageByCell,
        siteOpenableCells: [], pendingFixedResourceCells: [], revealedCells: [0, 4, 8, 12],
        lockBlockedCells: [],
    } as unknown as ITerritoryViewState;
    const before = buildTerritoryViewState(source);
    assert.deepEqual(sorted(before.mainRoadCells ?? new Set()), [0],
        '未通关时只有起点是橙色');
    progress.markCellPassed(12);
    const after = buildTerritoryViewState(source);
    assert.deepEqual(sorted(after.mainRoadCells ?? new Set()), [0, 4, 8, 12],
        '通关后同一拍路网延伸到关卡（0-4-8-12）');
    assert.deepEqual(sorted(before.mainRoadCells ?? new Set()), [0],
        '已发布旧帧冻结不变');
});

// ── 2026-12-16：路宽恒 1 格；关卡本身相连不补路；相邻关卡用主建筑格判距离 ──────

test('★★路径优先最近距离，同距选大 id', () => {
    // 起点 0 → 已通过关卡 10：两条等长短路 0-5-6-10 与 0-5-9-10（都 3 步）；
    // 等距按大 id ⇒ 选 9（不是 6）；比 0-1-2-6-10 更近的短路优先。
    const map = makeMap({
        sites: [{ id: 'stage_10', type: 'stage', cellId: 10, configId: '10001', footprint: [10] }],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[10, 10001]]),
        progressOf({ unlocked: [0, 1, 2, 5, 6, 9, 10], passed: [10] }),
    );
    assert.deepEqual(sorted(road), [0, 5, 9, 10], '距离最近优先，等距选大 id 9');
});

test('★★★多站点普通关卡只染主建筑格：1 格宽连接路不补肩格，兄弟格不变色', () => {
    // 1-1 式节点：同 configId=10001 的 3 个单格站点 8 / 12 / 13 ⇒ 普通关卡，主建筑格取组内最小 8。
    const map = makeMap({
        sites: [
            { id: 'stage_8', type: 'stage', cellId: 8, configId: '10001', footprint: [8], buildingId: '69004' },
            { id: 'stage_12', type: 'stage', cellId: 12, configId: '10001', footprint: [12] },
            { id: 'stage_13', type: 'stage', cellId: 13, configId: '10001', footprint: [13] },
        ],
    });
    // 即使肩格 5 / 9 已解锁，连接路仍是 1 格宽（0-4-8），不把 5 / 9 铺进路里。
    const road = territoryMainRoadCells(
        map,
        stagesOf([[8, 10001], [12, 10001], [13, 10001]]),
        progressOf({ unlocked: [0, 4, 5, 8, 9, 12, 13], passed: [8, 12, 13] }),
    );
    assert.deepEqual(sorted(road), [0, 4, 8],
        '普通关卡只染主建筑格 8 + 1 格宽连接路 0-4-8；兄弟格 12 / 13 不变色');
    assert.equal(road.has(12), false, '普通关卡兄弟格 12 不变色');
    assert.equal(road.has(13), false, '普通关卡兄弟格 13 不变色');
    assert.equal(road.has(5), false, '不补肩格 5');
    assert.equal(road.has(9), false, '不补肩格 9');
});

test('★★★boss 关卡（同 configId 多站点 / 单站点 footprint）整块地块染橙', () => {
    // 1-5 式 boss：同 configId=10005 的 3 个站点 8 / 12 / 13 整块染橙。
    const map = makeMap({
        sites: [
            { id: 'boss_8', type: 'boss', cellId: 8, configId: '10005', footprint: [8], buildingId: '69003' },
            { id: 'boss_12', type: 'boss', cellId: 12, configId: '10005', footprint: [12] },
            { id: 'boss_13', type: 'boss', cellId: 13, configId: '10005', footprint: [13] },
        ],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[8, 10005], [12, 10005], [13, 10005]]),
        progressOf({ unlocked: [0, 4, 5, 8, 9, 12, 13], passed: [8, 12, 13] }),
    );
    assert.deepEqual(sorted(road), [0, 4, 8, 12, 13],
        'boss 整块地块 8 / 12 / 13 全染橙 + 1 格宽连接路 0-4-8');
    assert.equal(road.has(5), false, '不补肩格 5');
    assert.equal(road.has(9), false, '不补肩格 9');
});

test('★★小据点（1 格）⇒ 连接路 1 格宽：旁边格已解锁也不染橙', () => {
    const map = makeMap({
        sites: [{ id: 'stage_12', type: 'stage', cellId: 12, configId: '10001', footprint: [12] }],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[12, 10001]]),
        progressOf({ unlocked: [0, 4, 5, 8, 9, 12], passed: [12] }),
    );
    assert.deepEqual(sorted(road), [0, 4, 8, 12], '小据点路宽 1 格，不补肩格');
});

test('★★★单站点 footprint 多格（boss）也只铺 1 格宽连接路', () => {
    const map = makeMap({
        sites: [{ id: 'boss_12', type: 'boss', cellId: 12, footprint: [12, 13, 14] }],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[12, 10005]]),
        progressOf({ unlocked: [0, 4, 5, 8, 9, 12, 13, 14], passed: [12, 13, 14] }),
    );
    assert.deepEqual(sorted(road), [0, 4, 8, 12, 13, 14],
        '1 格宽连接路 0-4-8 + 据点地块 12 / 13 / 14');
    assert.equal(road.has(5), false, '不补肩格 5');
    assert.equal(road.has(9), false, '不补肩格 9');
});

test('★★★相邻关卡按双方主建筑格判距离：连主建筑格，不就近连兄弟格', () => {
    // 关卡节点：主建筑格 3（buildingId=69004）+ 兄弟格 7（无 buildingId），两格相邻。
    // 起点 0 → 主建筑格 3 最短路 0-5-2-3（补 5 / 2）；若就近连兄弟格 7 会走 0-5-6-7（补 5 / 6）。
    const map = makeMap({
        sites: [
            { id: 'stage_3', type: 'stage', cellId: 3, configId: '10001', footprint: [3], buildingId: '69004' },
            { id: 'stage_7', type: 'stage', cellId: 7, configId: '10001', footprint: [7], buildingId: '' },
        ],
    });
    const unlocked = Array.from({ length: 16 }, (_, i) => i);
    const road = territoryMainRoadCells(
        map,
        stagesOf([[3, 10001], [7, 10001]]),
        progressOf({ unlocked, passed: [3, 7] }),
    );
    assert.deepEqual(sorted(road), [0, 2, 3, 5],
        '按主建筑格 3 判距离：路面补 5 / 2；兄弟格 7 是普通关卡非主建筑格，不变色');
    assert.equal(road.has(7), false, '普通关卡兄弟格 7 不变色');
    assert.equal(road.has(6), false, '不按兄弟格 7 的距离走 0-5-6-7');
});

test('★★★关卡地块本身已相邻 ⇒ 不补路格（只铺关卡自身地块）', () => {
    const map = makeMap({
        sites: [
            { id: 'stage_4', type: 'stage', cellId: 4, configId: '10001', footprint: [4], buildingId: '69004' },
            { id: 'stage_8', type: 'stage', cellId: 8, configId: '10002', footprint: [8], buildingId: '69004' },
        ],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[4, 10001], [8, 10002]]),
        progressOf({ unlocked: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], passed: [4, 8] }),
    );
    assert.deepEqual(sorted(road), [0, 4, 8],
        '起点 0 与 4 相邻、4 与 8 相邻 ⇒ 不补任何连接路格');
    assert.equal(road.has(5), false);
    assert.equal(road.has(9), false);
});

test('★★固定资源格允许作为 1 格连接路（其地块铺橙）', () => {
    const map = makeMap({
        sites: [
            { id: 'stage_12', type: 'stage', cellId: 12, configId: '10001', footprint: [12] },
            { id: 'fixed_8', type: 'fixedResource', cellId: 8, footprint: [8], rewardId: 1016 },
        ],
    });
    const road = territoryMainRoadCells(
        map,
        stagesOf([[12, 10001]]),
        progressOf({ unlocked: [0, 4, 8, 12], passed: [12] }),
    );
    assert.deepEqual(sorted(road), [0, 4, 8, 12], '固定资源格 8 作为连接路格铺橙');
});

test('★★★真实 chapter_01：1-3 主建筑格 270 与 1-4 主建筑格 252 之间补 1 格路 271', () => {
    const raw = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8'));
    const map = configureTerritoryMap(raw);
    const stageByCell = new Map<number, TerritoryCampaignStage>();
    for (const site of map.sites) {
        const levelId = site.configId === '10001' ? 10001
            : site.configId === '10002' ? 10002
                : site.configId === '10003' ? 10003
                    : site.configId === '10004' ? 10004
                        : site.type === TERRITORY_SITE_TYPE.AsyncPvp ? 20001 : 10099;
        for (const cell of [site.cellId, ...(site.footprint ?? [])]) {
            stageByCell.set(cell, { levelId } as TerritoryCampaignStage);
        }
    }
    // 1-1 ~ 1-4 全部通过；解锁起点、各关地块、固定资源连接格 348/329/290/271，以及多余可通行格 289/272/307。
    const passed = new Set([327, 328, 347, 288, 309, 310, 269, 270, 291, 252]);
    const unlocked = new Set([367, 348, 329, 308, 289, 290, 271, 272, 307, ...passed]);
    const road = territoryMainRoadCells(map, stageByCell, {
        isCellUnlocked: (id) => unlocked.has(id),
        isOwned: (id) => passed.has(id),
        isAreaPassed: (id) => passed.has(id),
    }, new Set());
    // 起点→1-1：367→348→328；1-1→1-2：328→329→309；1-2→1-3：309→290→270（等距 289/290 取大 id 290）；
    // 1-3→1-4：270→271→252（固定资源格 271，1 格宽）。
    assert.equal(road.has(348), true, '起点 367 与 1-1 主建筑格 328 之间补连接格 348');
    assert.equal(road.has(271), true, '1-3 与 1-4 之间由 271 这一格连上');
    assert.equal(road.has(272), false, '不额外多铺 272');
    assert.equal(road.has(289), false, '1-2→1-3 等距选大 id 290 而不是 289');
    assert.equal(road.has(307), false, '大据点不再补 2 格宽肩格（307 不染橙）');
    assert.equal(road.has(347), false, '1-1 兄弟格 347 不变色（等距选大 id 走 348）');
    assert.deepEqual(sorted(road), [252, 270, 271, 290, 309, 328, 329, 348, 367],
        '整张路网：起点 367 + 四关主建筑格 328/309/270/252 + 1 格宽连接格 348 / 329 / 290 / 271；普通关兄弟格不变色');
});

// ── 2026-12-16：初始格与第一关之间必须有连接路格；未通过关卡提前展示连接路格 ──────

test('★★★初始格与第一关之间必须有连接路格（真实 chapter_01：367→348→328）', () => {
    const raw = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8'));
    const map = configureTerritoryMap(raw);
    const stageByCell = new Map<number, TerritoryCampaignStage>([
        [327, { levelId: 10001 } as TerritoryCampaignStage],
        [328, { levelId: 10001 } as TerritoryCampaignStage],
        [347, { levelId: 10001 } as TerritoryCampaignStage],
    ]);
    const passed = new Set([327, 328, 347]);
    const base = {
        isOwned: (id: number) => passed.has(id),
        isAreaPassed: (id: number) => passed.has(id),
    };
    // 348 与 347 都可通行：等距选大 id ⇒ 348 作为连接格。
    const unlockedBoth = new Set([367, 347, 348, 327, 328]);
    const road = territoryMainRoadCells(map, stageByCell, {
        ...base,
        isCellUnlocked: (id: number) => unlockedBoth.has(id),
    }, new Set());
    assert.deepEqual(sorted(road), [328, 348, 367],
        '1-1 兄弟格 347 贴着起点不算连通：起点 367 经 348 接到 1-1 主建筑格 328');
    // 348 未解锁时退回已通过关卡的兄弟格 347 作连接格。
    const onlySibling = new Set([367, 347, 327, 328]);
    const fallback = territoryMainRoadCells(map, stageByCell, {
        ...base,
        isCellUnlocked: (id: number) => onlySibling.has(id),
    }, new Set());
    assert.deepEqual(sorted(fallback), [328, 347, 367], '347 可通行时同样补出 1 格连接路');
});

test('★★★未通过关卡提前展示连接路格：1-1~1-5 通过后向未通过 1-6 铺 195/175，1-6 地块保持红台面', () => {
    const raw = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8'));
    const map = configureTerritoryMap(raw);
    const stageByCell = new Map<number, TerritoryCampaignStage>();
    for (const site of map.sites) {
        if (site.type !== TERRITORY_SITE_TYPE.Stage && site.type !== TERRITORY_SITE_TYPE.Boss) continue;
        const levelId = Number(site.configId);
        if (!Number.isInteger(levelId)) continue;
        for (const cell of [site.cellId, ...(site.footprint ?? [])]) {
            stageByCell.set(cell, { levelId } as TerritoryCampaignStage);
        }
    }
    const passedGroups = new Set(['10001', '10002', '10003', '10004', '10005']);
    const passed = new Set<number>();
    for (const site of map.sites) {
        if (site.configId && passedGroups.has(site.configId)) passed.add(site.cellId);
    }
    const allCells = Array.from({ length: map.rows * map.columns }, (_, i) => i);
    const unlocked = new Set(allCells);
    const road = territoryMainRoadCells(map, stageByCell, {
        isCellUnlocked: (id: number) => unlocked.has(id),
        isOwned: (id: number) => passed.has(id),
        isAreaPassed: (id: number) => passed.has(id),
    }, new Set());
    assert.deepEqual(sorted(road), [
        175, 192, 193, 194, 195, 212, 213, 214, 233,
        252, 253, 270, 271, 290, 309, 328, 329, 348, 367,
    ], '已通过路网 + 向未通过的 1-6 主建筑格 155 方向提前铺出的连接格 195/175');
    assert.equal(road.has(155), false, '未通过的 1-6 主建筑格 155 保持红台面，不提前染橙');
    for (const cell of [156, 136, 135, 134]) {
        assert.equal(road.has(cell), false, `未通过的 1-6 兄弟格 ${cell} 不染橙`);
    }
});

test('★★★1-6 通过后继续向未解锁的 1-7 提前展示连接路格，1-7 主建筑格保持红台面', () => {
    const raw = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8'));
    const map = configureTerritoryMap(raw);
    const stageByCell = new Map<number, TerritoryCampaignStage>();
    for (const site of map.sites) {
        if (site.type !== TERRITORY_SITE_TYPE.Stage && site.type !== TERRITORY_SITE_TYPE.Boss) continue;
        const levelId = Number(site.configId);
        if (!Number.isInteger(levelId)) continue;
        for (const cell of [site.cellId, ...(site.footprint ?? [])]) {
            stageByCell.set(cell, { levelId } as TerritoryCampaignStage);
        }
    }
    const passedGroups = new Set(['10001', '10002', '10003', '10004', '10005', '10006']);
    const passed = new Set<number>();
    for (const site of map.sites) {
        if (site.configId && passedGroups.has(site.configId)) passed.add(site.cellId);
    }
    const allCells = Array.from({ length: map.rows * map.columns }, (_, i) => i);
    const unlocked = new Set(allCells);
    const road = territoryMainRoadCells(map, stageByCell, {
        isCellUnlocked: (id: number) => unlocked.has(id),
        isOwned: (id: number) => passed.has(id),
        isAreaPassed: (id: number) => passed.has(id),
    }, new Set());
    // 1-7（10007）主建筑格 = 93；连接路在它门口停下，93 本身不染橙。
    assert.equal(road.has(93), false, '未解锁的 1-7 主建筑格 93 保持红台面');
    assert.equal(road.has(136), true, '连接路从 1-6 主建筑格 155 往 1-7 方向铺出（首格 136）');
    assert.equal(road.has(73), true, '连接路铺到 1-7 主建筑格 93 的相邻格 73');
    assert.equal(road.has(155), true, '已通过的 1-6 主建筑格 155 染橙');
    assert.ok(road.size > 19, '1-6 通过后路网比 1-5 通过时多出通往 1-7 的预览连接格');
});

test('★★★下一关（1-5 boss）整块 footprint 挡住主建筑格时：已通过的连接路格 253 仍铺橙', () => {
    const raw = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8'));
    const map = configureTerritoryMap(raw);
    const stageByCell = new Map<number, TerritoryCampaignStage>();
    for (const site of map.sites) {
        if (site.type !== TERRITORY_SITE_TYPE.Stage && site.type !== TERRITORY_SITE_TYPE.Boss) continue;
        const levelId = Number(site.configId);
        if (!Number.isInteger(levelId)) continue;
        for (const cell of [site.cellId, ...(site.footprint ?? [])]) {
            stageByCell.set(cell, { levelId } as TerritoryCampaignStage);
        }
    }
    const passed = new Set<number>();
    for (const site of map.sites) {
        if (site.configId && ['10001', '10002', '10003', '10004'].includes(site.configId)) {
            passed.add(site.cellId);
        }
    }
    const run = (ownedExtra: number[], unlockedExtra: number[]) => territoryMainRoadCells(map, stageByCell, {
        isCellUnlocked: (id) => passed.has(id) || unlockedExtra.includes(id),
        isOwned: (id) => passed.has(id) || ownedExtra.includes(id),
        isAreaPassed: (id) => passed.has(id),
    }, new Set());

    // 1-1~1-4 已通过、1-5 未解锁；253（1-4 与 1-5 之间的固定资源连接格）已通过 ⇒ 铺橙。
    const via253 = run([253], []);
    assert.equal(via253.has(253), true,
        '1-5 主建筑格 213 被自家 boss footprint 包住时，已通过的连接格 253 仍按连接路铺橙');
    assert.equal(via253.has(252), true, '已通过的 1-4 主建筑格 252 染橙');
    for (const cell of [213, 233, 212, 214, 192, 193, 194]) {
        assert.equal(via253.has(cell), false, `未通过的 1-5 地块 ${cell} 保持红台面，不染橙`);
    }

    // 253 未通过、232 已通过 ⇒ 走另一格 232（同距大 id 但 253 不可通行则回退 232）。
    const via232 = run([232], []);
    assert.equal(via232.has(232), true, '253 不可通行时改由已通过的连接格 232 铺橙');
    assert.equal(via232.has(253), false, '未通过 / 未解锁的 253 不染橙');
    for (const cell of [213, 233, 212]) {
        assert.equal(via232.has(cell), false, `未通过的 1-5 地块 ${cell} 不染橙`);
    }

    // 253 / 232 都没通过 ⇒ 没有可铺的连接路格，1-5 门前不凭空染橙。
    const neither = run([], []);
    assert.equal(neither.has(253), false, '未通过的连接格 253 不铺橙');
    assert.equal(neither.has(232), false, '未通过的连接格 232 不铺橙');
    assert.equal(neither.has(233), false, '1-5 兄弟格 233 不铺橙');
});
