import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';
import { loadTerritoryMapViewClass } from './helpers/territory-map-view-sandbox';
import { HEX_GRID_FACE_CENTER_LIFT } from '../assets/script/core/hex/HexGridLayout';

const PREFAB = assetPath('ui/territory/TerritoryHex.prefab');
const MAP_PREFAB = assetPath('ui/main/MainTerritoryMap.prefab');
const MAP_VIEW = 'assets/script/app/territory/view/TerritoryMapView.ts';
const HEX_POOL = 'assets/script/app/territory/view/TerritoryHexGridPool.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const read = (path: string): string => readFileSync(path, 'utf8');
const load = (path: string): Raw[] => JSON.parse(read(path)) as Raw[];

function nodeIndexOf(objects: Raw[], name: string): number {
    const index = objects.findIndex((o) => o?.__type__ === 'cc.Node' && o._name === name);
    assert.ok(index >= 0, `prefab 里找不到节点 ${name}`);
    return index;
}

function componentOf(objects: Raw[], nodeIndex: number, type: string): Raw {
    const refs: Array<{ __id__: number }> = objects[nodeIndex]._components ?? [];
    const found = refs.map((ref) => objects[ref.__id__]).find((o) => o?.__type__ === type);
    assert.ok(found, `${objects[nodeIndex]._name} 上没有 ${type}`);
    return found as Raw;
}

test('TerritoryHex.prefab：常驻只有地皮 + Frame，尺寸/层/尺寸模式与 createHex 约定一致', () => {
    const objects = load(PREFAB);
    const rootIndex = nodeIndexOf(objects, 'TerritoryHex');
    const root = objects[rootIndex];
    assert.equal(root._layer, 33554432, '根节点必须在 UI_2D 层');

    const transform = componentOf(objects, rootIndex, 'cc.UITransform');
    assert.equal(transform._contentSize.width, 130, '设计兜底宽');
    assert.equal(transform._contentSize.height, 119, '设计兜底高');

    const sprite = componentOf(objects, rootIndex, 'cc.Sprite');
    assert.equal(sprite._sizeMode, 0, '地皮必须 CUSTOM 尺寸（2.5D 地皮非正方形）');
    assert.equal(sprite._isTrimmedMode, false, 'trim 必须关，尺寸才按帧 originalSize 走');
    assert.equal(sprite._spriteFrame, null, '模板不绑具体地皮，运行时由 applyTileFrame 写');

    const frameIndex = nodeIndexOf(objects, 'Frame');
    const frame = objects[frameIndex];
    assert.equal(frame._parent.__id__, rootIndex, 'Frame 必须挂在格根下');
    assert.equal(frame._active, false, 'Frame 默认收起，由 applyHexFrame 开关');
    // 格面框挂**台面中心**（15.5，新地皮台面 95 高），不是建筑/气泡那档 12.5：
    // 差 3px 就是「上沿露台面、下沿压侧壁」的边缘错台（§126）。预制体值要与常量同值，
    // 否则编辑器里看到的落点与运行时（`createHex` 会再覆写一次）不一致。
    assert.equal(HEX_GRID_FACE_CENTER_LIFT, 15.5, '台面中心常量改了就要回来重算贴合规口');
    assert.equal(frame._lpos.y, HEX_GRID_FACE_CENTER_LIFT, 'Frame 与台面同轴（HEX_GRID_FACE_CENTER_LIFT）');

    const frameTransform = componentOf(objects, frameIndex, 'cc.UITransform');
    assert.equal(frameTransform._contentSize.width, 126);
    assert.equal(frameTransform._contentSize.height, 95);

    assert.equal(objects.filter((o) => o.__type__ === 'cc.Node').length, 2,
        '常驻节点只留地皮 + 框；Reveal / Recolor 由表现层按需补建');
});

test('TerritoryMapView 与 TerritoryHexGridPool：createHex 从池里取，淘汰回池不再 destroy', () => {
    const code = read(MAP_VIEW);
    const poolCode = read(HEX_POOL);
    assert.match(code, /hexPrefab: Prefab = null;/, '必须暴露 hexPrefab 供 Inspector 绑定');
    assert.match(poolCode, /readonly pool: TerritoryHexItem\[\] = \[\];/, '必须有对象池');
    assert.match(poolCode, /const TERRITORY_HEX_POOL_MAX = 400;/, '池上限按 20×20 章节');

    const createAt = poolCode.indexOf('createHex(');
    assert.ok(createAt > 0, '找不到 createHex');
    const createBody = poolCode.slice(createAt, poolCode.indexOf('\n    applyTileFrame(', createAt + 10));
    assert.match(createBody, /this\.acquireHexItem\(/, 'createHex 必须走池借节点');
    assert.doesNotMatch(createBody, /new Node\(/, 'createHex 不许再手搓节点');
    assert.doesNotMatch(poolCode, /private resetNode\(/, '单格复位必须收口到 TerritoryHexItem，不留在对象池');

    assert.match(poolCode, /const node = instantiate\(hexPrefab\);/, '池没命中时按 prefab 实例化');

    const syncAt = code.indexOf('private syncGrid(');
    assert.ok(syncAt > 0, '找不到 syncGrid');
    const syncBody = code.slice(syncAt, code.indexOf('\n    private ', syncAt + 10));
    assert.match(syncBody, /this\.hexGrid\.syncLayout\(/, 'syncGrid 必须委托给 TerritoryHexGridPool');

    const layoutAt = poolCode.indexOf('syncLayout(');
    assert.ok(layoutAt > 0, '找不到 syncLayout');
    const layoutBody = poolCode.slice(layoutAt, poolCode.indexOf('\n    createHex(', layoutAt + 10));
    assert.match(layoutBody, /this\.releaseHexNode\(node,/, '换章淘汰必须回池');
    const hexRemoval = layoutBody.slice(
        layoutBody.indexOf('for (const [cellId, node] of this.nodes)'),
        layoutBody.indexOf('for (const [cellId, point] of points)'),
    );
    assert.ok(hexRemoval.length > 0, '找不到格子淘汰段');
    assert.doesNotMatch(hexRemoval, /node\.destroy\(\)/, '格子淘汰不许直接销毁');
});

test('MainTerritoryMap.prefab：hexPrefab 已绑定 TerritoryHex.prefab', () => {
    const objects = load(MAP_PREFAB);
    const script = objects.find((o) => o?.gridLayer && o?.hexPrefab);
    assert.ok(script, '地图脚本上找不到 hexPrefab 绑定');
    const meta = JSON.parse(read(`${PREFAB}.meta`)) as { uuid: string };
    assert.equal(script.hexPrefab.__uuid__, meta.uuid, 'hexPrefab 必须指向 TerritoryHex.prefab');
    assert.equal(script.hexPrefab.__expectedType__, 'cc.Prefab');
});

test('换章淘汰的格子节点会回池并复用（不新建、不销毁）', () => {
    const View = loadTerritoryMapViewClass();
    const view: any = new View();
    view.gridLayer = new (class {
        name = 'GridLayer';
        layer = 33554432;
        children: any[] = [];
    })();
    view.hexFlip = { isPlaying: () => false, reset: () => undefined };
    view.hexRecolor = { stop: () => undefined };
    view.hexSpawn = { stop: () => undefined };
    view.hexPrefab = null;
    // 这里只验「建格 / 淘汰 / 回池」这段，paint 的逐帧状态由 territory-hex-* 用例覆盖。
    view.paintHexes = () => undefined;

    const first = { width: 400, height: 400, points: new Map([[1, { x: 8, y: 16 }]]), paintOrder: [1] };
    view.syncGrid({ layout: first });
    const node = view.hexNodes.get(1);
    assert.ok(node, '第一格必须建出来');
    assert.equal(node.name, 'Hex_1');

    const second = { width: 400, height: 400, points: new Map([[2, { x: 24, y: 32 }]]), paintOrder: [2] };
    view.syncGrid({ layout: second });

    assert.equal(view.hexNodes.has(1), false, '旧格必须摘掉');
    assert.equal(view.hexNodes.get(2), node, '新格必须复用池里的同一个节点');
    assert.equal(node.name, 'Hex_2', '复用节点要改成新格名字');
    assert.equal(node.destroyed, 0, '回池路径不许销毁节点');
    assert.equal(node.parent, view.gridLayer, '节点必须挂回 GridLayer');
    assert.equal(view.hexPool.length, 0, '池里没有多余节点');
});
