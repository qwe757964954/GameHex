/**
 * 建造区「开放格」与「多格足迹」的规则回归（2026-12-08 大地图优化）。
 *
 * 需求原文：平时不显示格子，只有建造 / 移动时才露出「可放置区域」，5×5 共 25 格
 * 全量开放（显示范围与可放置范围一致）；主城按足迹居中、占 3 格。这三件事一旦算错，
 * 玩家看到的是「格子画了却放不下去」或「两座建筑叠在一格」，界面上极难一眼看出来，
 * 所以这里断言到具体格 id，而不是只断言「成功了」。
 *
 * 首次主城手动放置（`needsMainPlacement`）只在服务端基地成立（离线新号会自动
 * 落主城），相关断言放在 `bigmap-slg-presenter.test.ts`。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    BIGMAP_BASE_INIT_UNLOCKED_CELLS,
    BIGMAP_BASE_UNLOCK_PER_BUILDING,
    bigMapCanMove,
    bigMapCanPlace,
    bigMapFootprintHexIds,
    bigMapPlotFootprints,
    bigMapPlotHexId,
    bigMapPlotNeighbors,
    bigMapUnlockedPlotHexIds,
    createBigMapBaseState,
} from '../assets/script/app/bigmap/model/BigMapBase';
import { BigMapQueueState, BigMapRejectCode } from '../assets/script/app/bigmap/model/BigMapTypes';
import type { IBigMapBaseState } from '../assets/script/app/bigmap/model/BigMapTypes';
import { BigMapModel } from '../assets/script/app/bigmap/application/BigMapModel';
import { createMemoryBigMapStorage } from '../assets/script/app/bigmap/application/BigMapSaveKeys';
import { loadBigMapConfig, makeUnlockContext } from './helpers/bigmap-fixtures';

const config = loadBigMapConfig();
const NOW = 1_000_000;
const MAIN = 71001;
const GRAIN_FIELD = 71002;
const WOOD_FIELD = 71007;

/** 5×5 建造区从中心格 BFS 展开的完整顺序（25 格全开放）。 */
const BFS_ORDER = [12, 7, 17, 11, 16, 13, 18, 2, 6, 8, 22,
    21, 23, 10, 5, 15, 14, 9, 19, 1, 3, 0, 4, 20, 24];

test('建造区 25 格全部开放，不随已建建筑数量变化', () => {
    const base = createBigMapBaseState(config, NOW);
    assert.equal(BIGMAP_BASE_INIT_UNLOCKED_CELLS, 25);
    assert.equal(BIGMAP_BASE_UNLOCK_PER_BUILDING, 0);
    assert.deepEqual([...bigMapUnlockedPlotHexIds(config, base)], BFS_ORDER);

    const oneField = withBuildings(base, [[MAIN, 12], [WOOD_FIELD, 11]]);
    assert.deepEqual([...bigMapUnlockedPlotHexIds(config, oneField)], BFS_ORDER);

    const many = withBuildings(base, Array.from({ length: 30 }, (_, index): [number, number] => [
        index === 0 ? MAIN : WOOD_FIELD, index,
    ]));
    const cells = bigMapUnlockedPlotHexIds(config, many);
    assert.equal(cells.length, 25);
    assert.equal(new Set(cells).size, 25);
});

test('中心格 BFS 出来的开放区是连成一片的，不出现飞地', () => {
    // 按六边距离排序会开出只靠斜角相接的散格（实测 12,7,11,13,16,17,18,2,5），
    // 露出来的「可放置区域」会是一块飞地 —— 这里钉住连通性。
    const cells = bigMapUnlockedPlotHexIds(config, createBigMapBaseState(config, NOW));
    const reachable = new Set<number>([cells[0]]);
    const queue = [cells[0]];
    while (queue.length > 0) {
        const hexId = queue.shift()!;
        for (const neighbor of bigMapPlotNeighbors(hexId, 5, 5)) {
            if (reachable.has(neighbor) || !cells.includes(neighbor)) continue;
            reachable.add(neighbor);
            queue.push(neighbor);
        }
    }
    assert.deepEqual([...reachable].sort((a, b) => a - b), [...cells].sort((a, b) => a - b));
});

test('整片 25 格空地都可放，不再出现 `PlotLocked`', () => {
    const state = createBigMapBaseState(config, NOW);
    const unlock = makeUnlockContext({ adventureChapter: 10 });
    for (const hexId of BFS_ORDER) {
        const result = bigMapCanPlace(config, state, unlock, GRAIN_FIELD, hexId);
        assert.notEqual(result.reject?.code, BigMapRejectCode.PlotLocked,
            `格 ${hexId} 不应再被未解锁拒绝`);
    }
    // 外圈格（旧 BFS 第 10 格 8）现在直接放行。
    assert.equal(bigMapCanPlace(config, state, unlock, GRAIN_FIELD, BFS_ORDER[9]).ok, true);
    // 已被主城占住的格仍按占位拒绝，不因全量开放而叠放。
    const occupied = bigMapCanPlace(config, state, unlock, GRAIN_FIELD, 12);
    assert.equal(occupied.ok, false);
    assert.equal(occupied.reject.code, BigMapRejectCode.PlotOccupied);
});

test('移建覆盖整片 25 格：任意锚点都能落，仍禁止叠在别的建筑上', () => {
    const state = createBigMapBaseState(config, NOW);
    const main = state.buildings.find((item) => item.buildingId === MAIN)!;
    assert.equal(bigMapCanMove(config, state, main.instanceId, bigMapPlotHexId(2, 1, 5)).ok, true);
    // 角格 2 的足迹现在也在开放区内，放行。
    assert.equal(bigMapCanMove(config, state, main.instanceId, bigMapPlotHexId(0, 2, 5)).ok, true);
    for (const anchor of BFS_ORDER) {
        assert.notEqual(bigMapCanMove(config, state, main.instanceId, anchor).reject?.code,
            BigMapRejectCode.PlotLocked, `锚点 ${anchor} 不应被未解锁拒绝`);
    }
});

test('多格足迹：1 格就是锚点本身，3 格从锚点向外 BFS 且不越界', () => {
    assert.deepEqual([...bigMapFootprintHexIds(5, 5, 1, 12)], [12]);
    assert.deepEqual([...bigMapFootprintHexIds(5, 5, 3, 12)], [12, 7, 17]);
    // 角格向外扩张只能往内拐，不能产生负数 / 越界格。
    for (const anchor of [0, 4, 20, 24]) {
        const cells = bigMapFootprintHexIds(5, 5, 3, anchor);
        assert.equal(cells.length, 3, `锚点 ${anchor} 应凑满 3 格`);
        assert.equal(new Set(cells).size, 3);
        assert.ok(cells.every((cell) => cell >= 0 && cell < 25));
    }
    // 占格数写到比场子还大时，只能凑到场地边界为止，绝不返回重复格。
    const oversize = bigMapFootprintHexIds(5, 5, 99, 12);
    assert.equal(oversize.length, 25);
    assert.equal(new Set(oversize).size, 25);
});

test('主城 3 格：覆盖格与锚点格同一实例，队列只挂在锚点格', () => {
    const model = new BigMapModel({
        config, storage: createMemoryBigMapStorage(), saveKey: 'plot-area', adventureChapter: () => 10, now: () => NOW,
    });
    const cells = model.plotCells();
    const anchor = cells.find((cell) => cell.buildingId === MAIN && cell.hexId === cell.anchorHexId)!;
    assert.equal(anchor.hexId, 12);
    for (const hexId of [12, 7, 17]) {
        const cell = cells.find((item) => item.hexId === hexId)!;
        assert.equal(cell.anchorHexId, 12, `${hexId} 应指向锚点 12`);
        assert.equal(cell.instanceId, anchor.instanceId);
        assert.deepEqual([...cell.footprintHexIds], [12, 7, 17]);
        assert.equal(cell.slot, 'building');
    }
    // 主城三格的地皮都要画，但进度环只画一个（覆盖格不带队列）。
    assert.equal(cells.filter((cell) => cell.buildingId === MAIN).length, 3);
    assert.ok(cells.every((cell) => cell.remainSeconds === 0 && cell.progress === 0));

    // 在建的主城（服务端 `state = 1` 时建筑还没落地）：足迹登记 `instanceId = 0`。
    const base = createBigMapBaseState(config, NOW);
    const constructing: IBigMapBaseState = {
        ...base,
        buildings: [],
        queues: [{
            ...base.queues[0], state: BigMapQueueState.Building, buildingId: MAIN, instanceId: 0,
            targetLevel: 1, anchorHexId: 11, startAt: NOW, finishAt: NOW + 20,
        }],
    };
    const footprints = bigMapPlotFootprints(config, constructing);
    assert.deepEqual([...footprints.keys()].sort((a, b) => a - b), [6, 11, 16]);
    for (const [hexId, footprint] of footprints) {
        assert.equal(footprint.anchorHexId, 11, `${hexId} 应指向在建锚点 11`);
        assert.equal(footprint.instanceId, 0);
        assert.equal(footprint.buildingId, MAIN);
    }
    // 在建足迹同时占住三格：同一片地上不能再摆别的建筑。
    const unlock = makeUnlockContext({ adventureChapter: 10 });
    for (const hexId of [6, 11, 16]) {
        const occupied = bigMapCanPlace(config, constructing, unlock, GRAIN_FIELD, hexId);
        assert.equal(occupied.ok, false);
        assert.equal(occupied.reject.code, BigMapRejectCode.PlotOccupied, `${hexId} 应判占位`);
    }
});

/** 只改已建建筑列表：开放格只看 `buildings.length`，其余字段沿用新号状态。 */
function withBuildings(base: IBigMapBaseState, entries: [number, number][]): IBigMapBaseState {
    return {
        ...base,
        buildings: entries.map(([buildingId, hexId], index) => ({
            ...base.buildings[0], buildingId, hexId, instanceId: index + 1,
        })),
    };
}
