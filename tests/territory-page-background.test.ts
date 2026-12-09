/**
 * 页面级地形底图（`model/TerritoryMapBackground.ts` + `TerritoryMapView` 的镜像层）。
 *
 * 守三件事：
 * ① 底图必须**盖满整页**（少一条就是裸底图，正是这轮要修的东西）；
 * ② 逐行**错缝**（用户口径「底图重复铺贴的接缝要有层次」）—— 不能所有行都对齐；
 * ③ 底部补云带**彻底拆掉**了（不许有人把它加回来，那会和视口里的云田横着撞出一道硬边）。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadTerritoryMapViewClass } from './helpers/territory-map-view-sandbox';
import {
    TERRITORY_PAGE_BACKGROUND_MAX_TILES,
    TERRITORY_PAGE_BACKGROUND_STAGGER_MAX,
    TERRITORY_PAGE_BACKGROUND_STAGGER_MIN,
    territoryPageBackgroundStagger,
    territoryPageBackgroundTiles,
} from '../assets/script/app/territory/model/TerritoryMapBackground';

const VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
const CLOUD_SRC = readFileSync('assets/script/app/territory/view/TerritoryCloudView.ts', 'utf8');
const CLOUD_MODEL_SRC = readFileSync('assets/script/app/territory/view/TerritoryCloud.ts', 'utf8');

/** 一块底图的包围盒（锚点 0.5）。 */
function boxOf(tile: { x: number; y: number }, width: number, height: number) {
    return { left: tile.x - width / 2, right: tile.x + width / 2, bottom: tile.y - height / 2, top: tile.y + height / 2 };
}

test('A1 盖满整页：横向、纵向都不许留缝', () => {
    const cases: [number, number, number, number][] = [
        [750, 1624, 1160, 2040],   // 常见竖屏页 vs 一章的 cover 底图
        [1080, 1920, 900, 1200],   // 底图比页面小 ⇒ 必须靠重复铺
        [750, 1624, 3000, 4000],   // 底图比页面大 ⇒ 一块就够，但也得保证四边压出去
        [640, 1136, 640, 1136],    // 恰好一样大
    ];
    for (const [pageW, pageH, tileW, tileH] of cases) {
        const tiles = territoryPageBackgroundTiles(pageW, pageH, tileW, tileH);
        assert.ok(tiles.length > 0, `${pageW}×${pageH} 应该铺得出来`);
        const boxes = tiles.map((tile) => boxOf(tile, tileW, tileH));
        const left = Math.min(...boxes.map((box) => box.left));
        const right = Math.max(...boxes.map((box) => box.right));
        const bottom = Math.min(...boxes.map((box) => box.bottom));
        const top = Math.max(...boxes.map((box) => box.top));
        assert.ok(left <= -pageW / 2, `左边界差 ${(-pageW / 2 - left).toFixed(1)}px`);
        assert.ok(right >= pageW / 2, `右边界差 ${(pageW / 2 - right).toFixed(1)}px`);
        assert.ok(bottom <= -pageH / 2, `下边界差 ${(-pageH / 2 - bottom).toFixed(1)}px`);
        assert.ok(top >= pageH / 2, `上边界差 ${(pageH / 2 - top).toFixed(1)}px`);
    }
});

test('A2 逐行错缝：相邻行不许对齐，错开量落在区间内且确定', () => {
    const tileWidth = 1000;
    const offsets = [0, 1, 2, 3].map((row) => territoryPageBackgroundStagger(row, tileWidth));
    assert.equal(offsets[0], 0, '第 0 行对齐底图原位（否则整层会整体偏一段）');
    for (let row = 1; row < offsets.length; row += 1) {
        assert.ok(offsets[row] > 0, `第 ${row} 行要错开`);
        assert.ok(Math.abs(offsets[row] - offsets[row - 1]) > 1e-6, `第 ${row} 行与上一行错开量撞了`);
    }
    for (let row = 1; row < offsets.length; row += 1) {
        assert.ok(offsets[row] >= TERRITORY_PAGE_BACKGROUND_STAGGER_MIN * tileWidth - 1e-9);
        assert.ok(offsets[row] <= TERRITORY_PAGE_BACKGROUND_STAGGER_MAX * tileWidth + 1e-9);
    }
    // 确定性：同一行每帧同值（滚动时不能跳）。
    assert.equal(territoryPageBackgroundStagger(7, tileWidth), territoryPageBackgroundStagger(7, tileWidth));
});

test('A3 错开之后每一行自己仍然盖满（错开一侧要多吃一列）', () => {
    const pageW = 750;
    const pageH = 1624;
    const tileW = 520;
    const tileH = 700;
    const tiles = territoryPageBackgroundTiles(pageW, pageH, tileW, tileH);
    const rows = new Map<number, { left: number; right: number }>();
    for (const tile of tiles) {
        const box = boxOf(tile, tileW, tileH);
        const row = rows.get(tile.y) ?? { left: Number.POSITIVE_INFINITY, right: Number.NEGATIVE_INFINITY };
        row.left = Math.min(row.left, box.left);
        row.right = Math.max(row.right, box.right);
        rows.set(tile.y, row);
    }
    for (const [y, row] of rows) {
        assert.ok(row.left <= -pageW / 2, `y=${y} 那一行左边漏了 ${(-pageW / 2 - row.left).toFixed(1)}px`);
        assert.ok(row.right >= pageW / 2, `y=${y} 那一行右边漏了 ${(pageW / 2 - row.right).toFixed(1)}px`);
    }
});

test('A4 入参不合法 / 块数超上限 ⇒ 空数组（宁可不铺，也不铺错）', () => {
    assert.deepEqual(territoryPageBackgroundTiles(0, 1624, 1000, 1000), []);
    assert.deepEqual(territoryPageBackgroundTiles(750, Number.NaN, 1000, 1000), []);
    assert.deepEqual(territoryPageBackgroundTiles(750, 1624, 0, 1000), []);
    assert.deepEqual(territoryPageBackgroundTiles(750, 1624, 1000, -1), []);
    // 页面巨大 + 底图极小 ⇒ 块数爆掉，直接放弃
    assert.deepEqual(territoryPageBackgroundTiles(100000, 100000, 10, 10), []);
    assert.equal(territoryPageBackgroundStagger(Number.NaN, 1000), 0);
    assert.equal(territoryPageBackgroundStagger(3, 0), 0);
    assert.ok(TERRITORY_PAGE_BACKGROUND_MAX_TILES > 0);
});

test('B1 地图视图：页面底图层挂**页面根第 0 个孩子**，且每帧镜像世界变换', () => {
    assert.match(VIEW_SRC, /const TERRITORY_PAGE_BACKGROUND_NODE = 'PageBackground'/);
    assert.match(VIEW_SRC, /page\.insertChild\(layer, 0\)/, '必须插在页面第 0 位（否则被 MapViewport 盖住）');
    assert.match(VIEW_SRC, /layer\.setWorldPosition\(position\.x, position\.y, position\.z\)/);
    assert.match(VIEW_SRC, /layer\.setWorldScale\(scale\.x, scale\.y, scale\.z\)/);
    assert.match(VIEW_SRC, /territoryPageBackgroundTiles\(pageWidth, pageHeight, tileWidth, tileHeight\)/);
    // `update` 里每帧都要同步它：镜头 / 滚动每帧都在动，晚一帧就露出错位的半张地面。
    // **但不许排在第一句** —— `hexFlip.step(dt)` 的位置被既有守卫钉着（翻格起播的帧序判据：
    // 「同一帧里谁先写缩放」），挤它一下那片用例会整条红。所以判据是「紧跟在 hexFlip 之后」。
    const updateAt = VIEW_SRC.indexOf('update(dt: number): void {');
    assert.ok(updateAt > 0, '找不到 update');
    const updateBody = VIEW_SRC.slice(updateAt, updateAt + 500);
    assert.match(updateBody, /this\.stepPageBackground\(\);/, 'update 里必须同步页面底图');
    assert.ok(updateBody.indexOf('this.hexFlip.step(dt);') < updateBody.indexOf('this.stepPageBackground();'),
        '要排在 hexFlip.step 之后（让位既有帧序判据），但仍要在所有早退之前');
});

test('B2 底部补云带已彻底拆掉（云视图 / 云模型 / 页面都不许再提）', () => {
    for (const [name, src] of [['TerritoryCloudView', CLOUD_SRC], ['TerritoryCloud', CLOUD_MODEL_SRC]] as const) {
        assert.doesNotMatch(src, /CloudBottomStrip/, `${name} 里还有补云带的节点名`);
        assert.doesNotMatch(src, /BottomStrip/, `${name} 里还有补云带的成员`);
    }
    assert.doesNotMatch(CLOUD_MODEL_SRC, /territoryCloudBottomStripPoints/, '底部补云带格点函数应已删除');
    assert.doesNotMatch(VIEW_SRC, /setBottomCloudFillVisible/, '地图视图不再转发"底栏收起"开关');
});

test('B3 rebuildPageBackground 瓦片回池后再次扩容必须重新激活并复用 Sprite/UITransform', () => {
    const View = loadTerritoryMapViewClass();
    const view: any = new View();
    const pageNode: any = {
        layer: 33554432,
        children: [],
        insertChild(child: any, index: number) {
            child.parent = this;
            this.children.splice(index, 0, child);
        },
    };
    const pageSize = { width: 1200, height: 2200 };
    view.pageTransform = { isValid: true, node: pageNode, contentSize: pageSize };
    view.mapBackground = {
        node: {
            isValid: true,
            worldPosition: { x: 0, y: 0, z: 0 },
            worldScale: { x: 1, y: 1, z: 1 },
        },
    };
    const frame = { uuid: 'bg-frame-1' };

    view.rebuildPageBackground(frame, 600, 800);
    const expandedCount = view.pageBackgroundSprites.length;
    assert.ok(expandedCount > 1, '首次大页面应创建多块底图瓦片');
    const lastTile = view.pageBackgroundSprites.at(-1);
    assert.equal(lastTile.sprite.node.active, true);

    pageSize.width = 100;
    pageSize.height = 100;
    view.rebuildPageBackground(frame, 600, 800);
    assert.equal(view.pageBackgroundSprites.length, expandedCount, '缩小后多余瓦片保留在池中');
    assert.equal(lastTile.sprite.node.active, false, '多余瓦片必须收起');

    pageSize.width = 1200;
    pageSize.height = 2200;
    view.rebuildPageBackground(frame, 600, 800);
    assert.equal(view.pageBackgroundSprites.length, expandedCount, '再次扩容直接复用池内瓦片，不重复新建');
    assert.equal(view.pageBackgroundSprites.at(-1), lastTile);
    assert.equal(lastTile.sprite.node.active, true, '复用的池瓦片必须重新激活');
});
