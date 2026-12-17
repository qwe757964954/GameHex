import test from 'node:test';
import assert from 'node:assert/strict';
import { bigMapFootprintHexIds, bigMapPlotCenterHexId } from '../assets/script/app/bigmap/model/BigMapBase';
import { BigMapQueueState } from '../assets/script/app/bigmap/model/BigMapTypes';
import { normalizeBigMapSave } from '../assets/script/app/bigmap/model/BigMapSaveData';
import { projectBigMapServerBase } from '../assets/script/app/bigmap/model/BigMapServerState';
import { loadBigMapConfig } from './helpers/bigmap-fixtures';

const config = loadBigMapConfig();
const NOW = 1_000_000;
const center = bigMapPlotCenterHexId(config.queue.plotRows, config.queue.plotCols);
const main = config.buildings.get(config.mainBuildingId);
const field = Array.from(config.buildings.values()).find((item) => item.id !== config.mainBuildingId);
if (!main || !field) throw new Error('夹具缺少主城或普通建筑');
const mainFootprint = bigMapFootprintHexIds(config.queue.plotRows, config.queue.plotCols, main.occupyHex, center);
const conflictHex = mainFootprint.find((hexId) => hexId !== center);
const freeHex = Array.from({ length: config.queue.plotRows * config.queue.plotCols }, (_, index) => index)
    .find((hexId) => !mainFootprint.includes(hexId));
const secondFreeHex = Array.from({ length: config.queue.plotRows * config.queue.plotCols }, (_, index) => index)
    .find((hexId) => !mainFootprint.includes(hexId) && hexId !== freeHex);
if (conflictHex === undefined || freeHex === undefined || secondFreeHex === undefined) throw new Error('夹具缺少冲突格或空闲格');

const savedBuilding = (instanceId: number, buildingId: number, hexId: number, level = 1) => ({
    instanceId, buildingId, level, hexId, stored: 0, lastTickAt: NOW,
});
const queuedBuild = (slotIndex: number, buildingId: number, instanceId: number, anchorHexId: number, targetLevel = 1) => ({
    slotIndex, state: BigMapQueueState.Building, buildingId, instanceId,
    targetLevel, anchorHexId, startAt: NOW - 10, finishAt: NOW + 100,
});

test('离线存档：覆盖格与主城足迹重叠的建筑必须丢弃', () => {
    const raw = {
        base: {
            buildings: [
                savedBuilding(1, main.id, center),
                savedBuilding(2, field.id, conflictHex),
            ],
        },
    };
    const save = normalizeBigMapSave(raw, config, NOW);
    assert.deepEqual(save.base.buildings.map((item) => item.instanceId), [1]);
    assert.equal(save.base.buildings.some((item) => item.buildingId === field.id), false);
});

test('离线存档：主城优先级高于存档顺序，普通建筑排在前面也必须为主城让位', () => {
    const raw = {
        base: {
            buildings: [
                savedBuilding(2, field.id, conflictHex),
                savedBuilding(1, main.id, center),
            ],
        },
    };
    const save = normalizeBigMapSave(raw, config, NOW);
    assert.deepEqual(save.base.buildings.map((item) => item.buildingId), [main.id]);
    assert.equal(save.base.buildings[0].hexId, center);
});

test('离线存档：缺少主城时主城足迹保留，冲突普通建筑被丢弃并补回主城', () => {
    const raw = {
        base: {
            buildings: [savedBuilding(2, field.id, conflictHex)],
        },
    };
    const save = normalizeBigMapSave(raw, config, NOW);
    assert.equal(save.base.buildings.some((item) => item.buildingId === field.id), false);
    const restored = save.base.buildings.find((item) => item.buildingId === main.id);
    assert.ok(restored);
    assert.equal(restored.hexId, center);
});

test('离线存档：未与主城足迹重叠的普通建筑保留', () => {
    const raw = {
        base: {
            buildings: [
                savedBuilding(1, main.id, center),
                savedBuilding(2, field.id, freeHex),
            ],
        },
    };
    const save = normalizeBigMapSave(raw, config, NOW);
    assert.deepEqual(save.base.buildings.map((item) => item.instanceId), [1, 2]);
});

test('离线存档：建造队列落点与主城足迹重叠时清成空闲', () => {
    const raw = {
        base: {
            queueUnlocked: config.queue.maxBuildQueue,
            buildings: [savedBuilding(1, main.id, center)],
            queues: [queuedBuild(0, field.id, 0, conflictHex)],
        },
    };
    const save = normalizeBigMapSave(raw, config, NOW);
    assert.equal(save.base.queues[0].state, BigMapQueueState.Idle);
    assert.equal(save.base.queues[0].anchorHexId, undefined);
});

test('离线存档：多个建造队列落点重叠时只保留先到槽位', () => {
    const raw = {
        base: {
            queueUnlocked: config.queue.maxBuildQueue,
            buildings: [savedBuilding(1, main.id, center)],
            queues: [
                queuedBuild(0, field.id, 0, freeHex),
                queuedBuild(1, field.id, 0, freeHex),
            ],
        },
    };
    const save = normalizeBigMapSave(raw, config, NOW);
    assert.equal(save.base.queues[0].state, BigMapQueueState.Building);
    assert.equal(save.base.queues[1].state, BigMapQueueState.Idle);
});

test('离线存档：锁定队列槽位里的建造进度必须清成空闲', () => {
    const raw = {
        base: {
            queueUnlocked: config.queue.initBuildQueue,
            buildings: [savedBuilding(1, main.id, center)],
            queues: [
                queuedBuild(0, field.id, 0, freeHex),
                queuedBuild(1, field.id, 0, secondFreeHex),
            ],
        },
    };
    const save = normalizeBigMapSave(raw, config, NOW);
    assert.equal(save.base.queueUnlocked, config.queue.initBuildQueue);
    assert.equal(save.base.queues[0].state, BigMapQueueState.Building);
    assert.equal(save.base.queues[1].state, BigMapQueueState.Idle, '未解锁槽位不能保留建造进度');
});

test('离线存档：升级队列指向已有建筑时保留，不把自身足迹判成冲突', () => {
    const raw = {
        base: {
            queueUnlocked: config.queue.maxBuildQueue,
            buildings: [
                savedBuilding(1, main.id, center),
                savedBuilding(2, field.id, freeHex),
            ],
            queues: [queuedBuild(0, field.id, 2, freeHex, 2)],
        },
    };
    const save = normalizeBigMapSave(raw, config, NOW);
    assert.equal(save.base.queues[0].state, BigMapQueueState.Building);
    assert.equal(save.base.queues[0].instanceId, 2);
    assert.equal(save.base.queues[0].anchorHexId, freeHex);
});

test('离线存档：同一建筑只能有一条升级队列', () => {
    const raw = {
        base: {
            queueUnlocked: config.queue.maxBuildQueue,
            buildings: [
                savedBuilding(1, main.id, center),
                savedBuilding(2, field.id, freeHex),
            ],
            queues: [
                queuedBuild(0, field.id, 2, freeHex, 2),
                queuedBuild(1, field.id, 2, freeHex, 3),
            ],
        },
    };
    const save = normalizeBigMapSave(raw, config, NOW);
    assert.equal(save.base.queues[0].state, BigMapQueueState.Building);
    assert.equal(save.base.queues[0].targetLevel, 2);
    assert.equal(save.base.queues[1].state, BigMapQueueState.Idle, '重复升级目标不能同时排队');
});

test('离线存档：升级目标等级不高于建筑当前等级时清成空闲', () => {
    for (const targetLevel of [1, 2]) {
        const raw = {
            base: {
                queueUnlocked: config.queue.maxBuildQueue,
                buildings: [
                    savedBuilding(1, main.id, center),
                    savedBuilding(2, field.id, freeHex, 2),
                ],
                queues: [queuedBuild(0, field.id, 2, freeHex, targetLevel)],
            },
        };
        const save = normalizeBigMapSave(raw, config, NOW);
        assert.equal(save.base.queues[0].state, BigMapQueueState.Idle, `targetLevel=${targetLevel}`);
    }
});

test('服务端基地快照：覆盖格重叠整包拒绝，未重叠可正常投影', () => {
    const serverBuilding = (instanceId: number, buildingId: number, position: number) => ({
        instanceId, buildingId, position, level: 1, state: 0, finishAt: 0,
    });
    const buildInfo = (buildings: readonly ReturnType<typeof serverBuilding>[]) => ({
        builds: buildings, queues: [], unlockQueue: 1,
    });
    assert.equal(projectBigMapServerBase(
        buildInfo([serverBuilding(1, main.id, center), serverBuilding(2, field.id, conflictHex)]),
        config, NOW,
    ), null, '与主城覆盖格重叠的快照必须整包拒绝');
    const base = projectBigMapServerBase(
        buildInfo([serverBuilding(1, main.id, center), serverBuilding(2, field.id, freeHex)]),
        config, NOW,
    );
    assert.ok(base);
    assert.equal(base.buildings.length, 2);
});