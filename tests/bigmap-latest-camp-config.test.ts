import { toBigMapArtPath, worldCampArtFor } from '../assets/script/app/bigmap/application/BigMapArtCatalog';
import { assetExists } from './helpers/asset-paths';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BIGMAP_TABLE, decompressBigMapRows, parseBigMapConfig } from '../assets/script/app/bigmap/model/BigMapConfig';
import { BigMapModel } from '../assets/script/app/bigmap/application/BigMapModel';
import { createMemoryBigMapStorage } from '../assets/script/app/bigmap/application/BigMapSaveKeys';
import { loadBigMapLayout } from './helpers/bigmap-fixtures';
import { buildBigMapWorld } from '../assets/script/app/bigmap/model/BigMapWorld';
import { loadBigMapConfig as loadFromService } from '../assets/script/app/bigmap/application/BigMapConfigLoader';
import { completeBigMapCampLayout } from '../assets/script/app/bigmap/model/BigMapCampWorld';
import { buildBigMapWorldFromLayout, withBigMapLayoutWorldSize } from '../assets/script/app/bigmap/model/BigMapLayout';
import { hexGridNeighborIds } from '../assets/script/core/hex/HexGridLayout';

function tables() {
    return Object.fromEntries(Object.values(BIGMAP_TABLE).map((name) => [name,
        decompressBigMapRows(JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8'))).map((r) => ({ ...r })),
    ]));
}

test('81 条城池参数完整进入配置，图片、尺寸和积分不再丢失', () => {
    const raw = tables();
    const config = parseBigMapConfig(raw);
    assert.equal(config.camps.size, 81);
    for (const row of raw[BIGMAP_TABLE.Camp]) {
        const camp = config.camps.get(Number(row.campId));
        assert.ok(camp);
        for (const field of ['chapter', 'gateNo', 'occupyType', 'campSize', 'openDay', 'dailyBattleLimit',
            'rankMinScore', 'warScoreRate', 'singleDamageScoreMax', 'maxScoreConfig', 'occupyScore',
            'minOccupyScore', 'rankResetTime', 'warScoreReset', 'buffConNum', 'buffReduceRate', 'buffInflucenRate'] as const) {
            assert.equal(camp[field], row[field], `${row.campId}.${field}`);
        }
        // 2026-10-30：单个 `firstRewardId` 改成两列掉落数组，逐条对齐（resId / number / pro 都要在）。
        assert.deepEqual(camp.firstReward, row.firstReward, `${row.campId}.firstReward`);
        assert.deepEqual(camp.occupyReward, row.occupyReward, `${row.campId}.occupyReward`);
        assert.equal(camp.rallyOpen, row.rallyOpen === 1);
        assert.equal(camp.iconPath, row.campIcon);
        // 2026-11-12：`campIcon` 已换成 `image/buildings/camp_*`（真源 xlsx 的 AC 列）。
        // 仍过 `worldCampArtFor` 是为了同时兜住服务器下发的旧快照（概念占位路径）。
        // 守卫验**真正加载的那张** —— 旧概念图已删库，直接验原值在旧数据下必假红。
        const artPath = toBigMapArtPath(worldCampArtFor(camp.iconPath, camp.campId));
        assert.ok(assetExists(`${artPath}.png`), artPath);
        assert.deepEqual(camp.adjacentCampIds, row.adjacentcampIds);
        assert.deepEqual(camp.buffGroupIds, row.buffGroupId);
        assert.deepEqual(camp.occupyBuffEffectId, row.occupyBuffEffectId);
        assert.deepEqual(camp.campDefenceEffect, row.campDefenceEffect);
    }
});

test('新城池显示改读策划表，所有城池锚点与占格沿用现有布局', () => {
    const raw = tables();
    raw[BIGMAP_TABLE.Camp][0].campName = '新营地';
    raw[BIGMAP_TABLE.Camp][0].campDesc = '新的城池说明';
    raw[BIGMAP_TABLE.Camp][0].minOccupyScore = 9876;
    const config = parseBigMapConfig(raw);
    const layout = loadBigMapLayout();
    const presenter = new BigMapModel({ config: withBigMapLayoutWorldSize(config, layout), layout, storage: createMemoryBigMapStorage(),
        saveKey: 'camp-config', adventureChapter: () => 3, now: () => 957600 });
    assert.equal(presenter.campConfigs, config.camps);
    assert.equal(presenter.cityView(101)?.name, '新营地');
    assert.equal(presenter.cityView(101)?.desc, '新的城池说明');
    assert.equal(presenter.cityView(101)?.campConfig, config.camps.get(101));
    for (const city of layout.cities) {
        assert.equal(presenter.cityView(city.cityId)?.hexId, city.anchorHexId);
        assert.deepEqual(presenter.world.cities.get(city.cityId)?.hexIds, city.hexIds);
    }
});

test('城池必填参数非法或缺失在配置边界报告对应字段', () => {
    for (const [field, value] of [['campSize', 0], ['chapter', undefined], ['occupyType', 5],
        ['warScoreRate', -1], ['buffReduceRate', Infinity], ['buffInflucenRate', -1], ['rallyOpen', 2],
        ['occupyBuffEffectId', undefined], ['campDefenceEffect', null],
        ['occupyBuffEffectId', [1]],
        ['campDefenceEffect', [{ 'attack.addRate': Infinity }]],
        ['adjacentcampIds', '[broken'], ['buffGroupId', [-1]]] as const) {
        const raw = tables();
        raw[BIGMAP_TABLE.Camp][0][field] = value;
        assert.throws(() => parseBigMapConfig(raw), new RegExp(field));
    }
});

test('据点属性效果保留负数、空数组，数值字符串按数值归一', () => {
    const raw = tables();
    Object.assign(raw[BIGMAP_TABLE.Camp][0], {
        occupyBuffEffectId: [], campDefenceEffect: [{ 'attack.addRate': -0.2 }, { 'attack.addRate': '0.05' }],
        buffEffectId: 'obsolete', buffRate: 'obsolete',
    });
    const camp = parseBigMapConfig(raw).camps.get(101);
    assert.deepEqual(camp.occupyBuffEffectId, []);
    assert.deepEqual(camp.campDefenceEffect, [{ 'attack.addRate': -0.2 }, { 'attack.addRate': 0.05 }]);
});

test('未提供布局时仍用原种子摆放算法，城池占格大小取策划表', () => {
    const raw = tables();
    raw[BIGMAP_TABLE.Camp][0].campSize = 6;
    const config = parseBigMapConfig(raw);
    const first = buildBigMapWorld(config, 123);
    const second = buildBigMapWorld(config, 123);
    assert.equal(first.cities.get(101)?.hexIds.length, 6);
    assert.deepEqual([...first.cities.values()], [...second.cities.values()]);
    const occupied = [...first.cities.values()].flatMap((city) => [...city.hexIds]);
    assert.equal(new Set(occupied).size, occupied.length);
});

test('正式加载链路以81座城池为准，旧布局保留有效位置并补齐新增城池', async () => {
    const raw = tables();
    const config = await loadFromService({ getTable: async (name: string) => raw[name] ?? [] });
    assert.deepEqual([...config.cities.keys()], [...config.camps.keys()]);
    assert.equal(config.cities.size, 81);
    assert.equal(config.cities.has(200), false);
    assert.equal(buildBigMapWorld(config, 123).cities.size, 81);
    const old = loadBigMapLayout();
    const sized = withBigMapLayoutWorldSize(config, old);
    const layout = completeBigMapCampLayout(sized, old);
    assert.equal(layout.cities.length, 81);
    assert.deepEqual(layout.monsters, old.monsters);
    assert.deepEqual(layout.bases, old.bases);
    for (const city of old.cities.filter((c) => config.camps.has(c.cityId))) {
        assert.equal(layout.cities.find((c) => c.cityId === city.cityId)?.anchorHexId, city.anchorHexId);
    }
    assert.deepEqual(layout, completeBigMapCampLayout(sized, old));
    const world = buildBigMapWorldFromLayout(sized, layout);
    assert.equal(world.cities.size, 81);
    const occupied = [...layout.cities.flatMap((c) => [...c.hexIds]),
        ...layout.monsters.flatMap((m) => [...m.hexIds]), ...layout.bases.map((b) => b.hexId), ...layout.blocked,
        ...layout.points.flatMap((p) => [...p.hexIds])];
    assert.equal(new Set(occupied).size, occupied.length);
    const ranges = layout.cities.flatMap((c) => [...c.rangeHex]);
    assert.equal(new Set(ranges).size, ranges.length);
    assert.equal(ranges.length, layout.rows * layout.columns);
    for (const city of layout.cities) {
        const region = new Set(city.rangeHex);
        const seen = new Set([city.anchorHexId]);
        const queue = [city.anchorHexId];
        for (let i = 0; i < queue.length; i++) for (const next of hexGridNeighborIds(queue[i], layout.rows, layout.columns)) {
            if (!region.has(next) || seen.has(next)) continue;
            seen.add(next); queue.push(next);
        }
        assert.equal(seen.size, region.size, `城池 ${city.cityId} 范围必须连通`);
        for (const other of city.adjacentCityIds) {
            assert.ok(layout.cities.find((c) => c.cityId === other)?.adjacentCityIds.includes(city.cityId));
        }
    }
});
