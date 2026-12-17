import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBigMapConfig, loadBigMapLayout } from './helpers/bigmap-fixtures';
import { withBigMapCampCities, completeBigMapCampLayout } from '../assets/script/app/bigmap/model/BigMapCampWorld';
import { checkLayoutCatalog, findMapTarget, resolveCampId } from '../tools/map-editor/formats/bigmap-catalog';
import { extendStroke, rangeStroke, terrainStroke } from '../tools/map-editor/formats/bigmap-brush';

const config = withBigMapCampCities(loadBigMapConfig());
const layout = loadBigMapLayout('bigMap');
const camps = new Map([...config.camps].map(([id, camp]) => [id, { cityName: camp.name }]));
const ids = new Set(camps.keys());
const monsters = new Set(config.monsters.keys());

test('大地图编辑器与客户端对 81 座城的正式编号及锚点映射一致', () => {
    const actual = completeBigMapCampLayout(config, layout);
    assert.equal(layout.rows, config.world.rows);
    assert.equal(layout.columns, config.world.cols);
    assert.equal(actual.cities.length, 81);
    assert.deepEqual(checkLayoutCatalog(layout, ids, monsters), { issues: [], warnings: [] });
    for (const city of layout.cities) {
        const runtime = actual.cities.find(item => item.anchorHexId === city.anchorHexId);
        assert.equal(resolveCampId(city, camps), runtime?.cityId);
    }
});

test('正式 ID 优先，重复、无效标签和无效野怪阻止发布，遗漏城池给出提示', () => {
    const first = layout.cities[0];
    const duplicate = { ...layout.cities[1], label: first.label };
    const invalid = { ...layout.cities[2], label: '无效' };
    const draft = { cities: [first, duplicate, invalid], monsters: [{ monsterId: -1 }] };
    const result = checkLayoutCatalog(draft, ids, monsters);
    assert.match(result.issues.join('|'), /重复使用.*不是有效.*野怪/);
    assert.match(result.warnings[0], /未放置 80 座/);
    assert.equal(resolveCampId({ cityId: 101, label: '801' }, camps), 101);
    assert.ok(checkLayoutCatalog(layout, null, monsters).issues.length);
});

test('大地图按编辑器 ID、正式编号、城名、格号和零基行列定位，不接受越界坐标', () => {
    for (const query of ['2001', '801', '太阳神座']) {
        assert.deepEqual(findMapTarget(query, layout, camps), { kind: 'city', id: 2001 });
    }
    for (const query of ['#801', '8,1', '8， 1']) {
        assert.deepEqual(findMapTarget(query, layout, camps), { kind: 'hex', id: 801 });
    }
    for (const query of ['', '#10000', '0,100', '100,0', '-1']) assert.equal(findMapTarget(query, layout, camps), null);
});

test('连续笔画补齐快速拖动路径，扩大刷头后自动去重和裁边', () => {
    const cells = new Set<number>();
    const from = { x: 0, y: 0 };
    const to = { x: 10, y: 0 };
    extendStroke(cells, from, to, 0.5, Math.round, 0, 100, 100);
    assert.deepEqual([...cells], Array.from({ length: 11 }, (_, i) => i));
    extendStroke(cells, to, from, 0.5, Math.round, 0, 100, 100);
    assert.equal(cells.size, 11);
    cells.clear();
    extendStroke(cells, from, from, 1, () => 5050, 2, 100, 100);
    assert.equal(cells.size, 19);
    cells.clear();
    extendStroke(cells, from, from, 1, () => 0, 2, 100, 100);
    assert.ok(cells.size > 1 && cells.size < 19);
    assert.ok([...cells].every(id => id >= 0 && id < 10000));
});

test('地形只保存与种子不同的覆盖，范围增减无变化时不产生新快照', () => {
    const original = [{ hexId: 1, terrain: 'rock' }];
    const cells = new Set([1, 2]);
    const seed = (id: number) => id === 1 ? 'water' : 'plain';
    const next = terrainStroke(original, cells, 'water', seed);
    assert.deepEqual(next, [{ hexId: 2, terrain: 'water' }]);
    assert.equal(terrainStroke(next, cells, 'water', seed), next);
    assert.deepEqual(terrainStroke(next, cells, null, seed), []);
    assert.equal(original[0].terrain, 'rock');
    const range = [1, 2, 3];
    assert.equal(rangeStroke(range, cells, false), range);
    assert.deepEqual(rangeStroke(range, cells, true), [3]);
    assert.deepEqual(rangeStroke(range, new Set([3, 4]), false), [1, 2, 3, 4]);
});
