import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { visibleInterval, zoomScrollOffset } from '../tools/map-editor/formats/bigmap-viewport.js';

test('大地图缩放保持指针下的地图位置，逆向缩放还原滚动位置', () => {
    const scroll = zoomScrollOffset(160, 840, 800, 4000, 4600);
    assert.equal(scroll, 990);
    assert.equal(zoomScrollOffset(160, scroll, 800, 4600, 4000), 840);
    assert.equal(zoomScrollOffset(400, 800, 800, 4000, 2000), 200);
});

test('大地图缩放扣除居中留白，滚动范围受画布边缘限制', () => {
    assert.equal(zoomScrollOffset(400, 0, 800, 600, 1200), 200);
    assert.equal(zoomScrollOffset(80, 0, 800, 600, 1200), 0);
    assert.equal(zoomScrollOffset(750, 0, 800, 600, 1200), 400);
    assert.equal(zoomScrollOffset(400, 200, 800, 1200, 600), 0);
});

test('全图导航的视口框使用逻辑坐标，窗口大于地图时覆盖全图', () => {
    assert.deepEqual(visibleInterval(600, 800, 2000, 4000), { start: 1200, size: 1600 });
    assert.deepEqual(visibleInterval(0, 800, 600, 4000), { start: 0, size: 4000 });
});
