import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    buildHexGridLayout,
    HEX_GRID_IMAGE_HEIGHT,
    HEX_GRID_IMAGE_WIDTH,
    HEX_GRID_VIEW_COLUMN_PHASE,
    HEX_GRID_VIEW_COLUMN_SPACING,
    HEX_GRID_VIEW_ROW_SPACING,
} from '../assets/script/core/hex/HexGridLayout';
import {
    buildTerritoryMapLayout,
    TERRITORY_MAP_CONTENT_PADDING,
    TERRITORY_MAP_CONTENT_PADDING_TOP,
    TERRITORY_MAP_VIEW_LIFT,
    territoryMapContentShiftY,
    territoryMapContentSize,
    territoryMapOffsetForCell,
    territoryMapOffsetForPoint,
} from '../assets/script/app/territory/model/TerritoryMapLayout';
import { configureTerritoryMap, territoryCellCoords } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { assetPath } from './helpers/asset-paths';

const MAP_PATH = assetPath('config/territory-maps/chapter_01.json');

const readMap = () => configureTerritoryMap(JSON.parse(readFileSync(MAP_PATH, 'utf8')));

test('领地布局完整复用共享格心、包围盒与绘制顺序', () => {
    const map = readMap();
    const shared = buildHexGridLayout(map.rows, map.columns);
    const territory = buildTerritoryMapLayout(map);
    assert.deepEqual(territory.points, shared.points);
    assert.equal(territory.width, shared.width);
    assert.equal(territory.height, shared.height);
    assert.deepEqual(territory.paintOrder, shared.paintOrder);
});

/**
 * 领地地图布局换算（从 `TerritoryPage.layoutPoints()` 抽出来的纯函数）。
 *
 *  抽出来的直接动机：这套换算是「页面」与「地图渲染」之间唯一的数据契约，
 *  以前它埋在 1001 行的页面里、只能靠跑真引擎才能验；现在零 `cc` 依赖，可以直接算给断言看。
 */
test('布局换算：格子数与行×列一致，坐标以包围盒中心为原点', () => {
    const map = readMap();
    assert.ok(map.rows > 0 && map.columns > 0, `地图行列非法：${map.rows}×${map.columns}`);
    const layout = buildTerritoryMapLayout(map);

    assert.equal(layout.points.size, map.rows * map.columns, '每个格子都要有一个坐标');
    assert.ok(layout.width > 0 && layout.height > 0);

    // 包围盒 = 点集范围 + 一格图，所以最外侧格心到边缘恒为半格。
    // ⚠️ 2.5D 地块图**非正方形**（130×119），宽高半值不同 —— 用一个 `half` 会算错纵向。
    const xs = [...layout.points.values()].map((point) => point.x);
    const ys = [...layout.points.values()].map((point) => point.y);
    const halfW = HEX_GRID_IMAGE_WIDTH / 2;
    const halfH = HEX_GRID_IMAGE_HEIGHT / 2;
    assert.equal(Math.min(...xs), -layout.width / 2 + halfW);
    assert.equal(Math.max(...xs), layout.width / 2 - halfW);
    assert.equal(Math.min(...ys), -layout.height / 2 + halfH);
    assert.equal(Math.max(...ys), layout.height / 2 - halfH);

    // 平移后仍然对称（中心在 0）：旧实现是「减点集中心」，两者必须一致。
    assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2) < 1e-9, 'x 没有居中');
    assert.ok(Math.abs((Math.min(...ys) + Math.max(...ys)) / 2) < 1e-9, 'y 没有居中');
});

test('布局换算：列距 92.25 / 行距 90（2.5D 地块），蜂窝错位在 y 上（奇偶列 ±22.5）', () => {
    const map = readMap();
    const layout = buildTerritoryMapLayout(map);
    const pointOf = (row: number, column: number) => {
        const { row: r, column: c } = territoryCellCoords(row * map.columns + column, map.columns);
        assert.equal(r, row);
        assert.equal(c, column);
        return layout.points.get(row * map.columns + column)!;
    };
    // 同行相邻列：x 步长恒为列距。
    assert.equal(pointOf(0, 1).x - pointOf(0, 0).x, HEX_GRID_VIEW_COLUMN_SPACING);
    // 同列相邻行：y 步长恒为 -行距。
    assert.equal(pointOf(1, 0).y - pointOf(0, 0).y, -HEX_GRID_VIEW_ROW_SPACING);
    // 蜂窝错位在 **y** 上（`hexGridViewPoint` 里 `column % 2` 决定 ±PHASE），
    // 一行内的两个相邻列差 2×PHASE —— 写反成"错在 x 上"会得到 0。
    assert.equal(
        pointOf(0, 1).y - pointOf(0, 0).y,
        2 * HEX_GRID_VIEW_COLUMN_PHASE,
        '相邻列的 y 必须错开半个相位',
    );
    assert.equal(pointOf(0, 1).y - pointOf(0, 0).y, HEX_GRID_VIEW_ROW_SPACING / 2);
    assert.ok(HEX_GRID_VIEW_COLUMN_PHASE > 0);
});

test('布局换算：空地图返回空布局，绝不产生 NaN', () => {
    const map = readMap();
    // ⚠️ 旧实现只判了「有没有地图」，没判「有没有格子」：`Math.min(...[])` 得到 Infinity，
    // 一路算下去 width = NaN —— 写进 `UITransform.setContentSize` 后布局整个失效且**不报错**。
    for (const rows of [0, -1]) {
        const layout = buildTerritoryMapLayout({ ...map, rows, columns: 0 });
        assert.equal(layout.points.size, 0);
        assert.equal(layout.width, 0);
        assert.equal(layout.height, 0);
        assert.ok(Number.isFinite(layout.width) && Number.isFinite(layout.height), '不能是 NaN');
    }
});

test('布局换算是纯函数：同一份地图算两次结果完全一致（可缓存、可复现）', () => {
    const map = readMap();
    const a = buildTerritoryMapLayout(map);
    const b = buildTerritoryMapLayout(readMap());
    assert.equal(a.width, b.width);
    assert.equal(a.height, b.height);
    for (const [cellId, point] of a.points) {
        const other = b.points.get(cellId);
        assert.ok(other, `第二次少了格子 ${cellId}`);
        assert.equal(point.x, other.x);
        assert.equal(point.y, other.y);
    }
});

test('首次滚动到随机点时，第一章起始格附近目标落在视口内', () => {
    const layout = buildTerritoryMapLayout(readMap());
    const viewport = { width: 720, height: 1280 };
    const content = territoryMapContentSize(layout);
    const cellId = 366;
    const target = layout.points.get(cellId)!;
    const offset = territoryMapOffsetForCell(layout, cellId, viewport);
    assert.ok(offset.x > 0 && offset.y > 0, '不能继续停在地图左上角');
    assert.ok(offset.x <= layout.width - viewport.width);
    assert.ok(offset.y <= content.height - viewport.height);
    const centerX = -layout.width / 2 + viewport.width / 2 + offset.x;
    // 地图不居中（顶部留白 0 / 底部 300）⇒ 格心相对内容层要减掉 shift（见 territoryMapContentShiftY）。
    const centerY = content.height / 2 - territoryMapContentShiftY() - viewport.height / 2 - offset.y;
    assert.ok(Math.abs(target.x - centerX) <= viewport.width / 2);
    assert.ok(Math.abs(target.y - centerY) <= viewport.height / 2);
    assert.deepEqual(territoryMapOffsetForCell(layout, -1, viewport), { x: 0, y: 0 });
});

/**
 * 「整体一起上移」的回归 —— 用户 2026-10-21 截图：第一章起始格（第 18 行）附近的地块
 * 被主城页底部的【快速寻敌】按钮压住了。
 *
 * 根因不是抬升量不够，是 `cc.ScrollView` 的**滚动范围被内容层尺寸钳死**：
 * 内容层原来 ≡ 地图包围盒，贴到下边缘的目标格根本没有可滚的余量
 * （理想偏移 1312.5 / 上限 940，差 372.5）。所以断言的不是「偏移量是多少」，
 * 而是**地图底边到视口底部的净空**必须 ≥ 内容层留白 —— 这才是"没被按钮遮挡"的可测形式。
 */
test('滚到地图最底部时，底边仍在视口底部之上留白那么多（不会被快速寻敌压住）', () => {
    const layout = buildTerritoryMapLayout(readMap());
    const content = territoryMapContentSize(layout);
    // 主城页真实视口：`MainTerritoryMap.prefab` 的 MapViewport = 720×934。
    const viewport = { width: 720, height: 934 };
    assert.equal(content.width, layout.width, '横向不留白');
    assert.equal(content.height,
        layout.height + TERRITORY_MAP_CONTENT_PADDING + TERRITORY_MAP_CONTENT_PADDING_TOP);

    const bottomCellId = bottomMostCellId(layout);
    const offset = territoryMapOffsetForCell(layout, bottomCellId, viewport);
    // 屏幕坐标（相对视口中心）：格心 → 视口；地图底边 = 包围盒下沿。
    const mapBottomOnScreen = -viewport.height / 2
        + (content.height / 2 - territoryMapContentShiftY() + layout.height / 2) - offset.y;
    const clearance = viewport.height / 2 - mapBottomOnScreen;
    assert.ok(
        clearance >= TERRITORY_MAP_CONTENT_PADDING - 1e-6,
        `地图底边离视口底部只有 ${clearance.toFixed(1)}px，需要 ≥ ${TERRITORY_MAP_CONTENT_PADDING}`,
    );
    // 遮挡物（快速寻敌 + 任务挂件）实测约 150~200px，留白必须比它大。
    assert.ok(clearance > 200, '净空要盖过底部按钮高度');
    // 相机确实滚到了底（否则「净空」是假的，只是没滚下去）。
    assert.equal(offset.y, content.height - viewport.height);
});

test('滚到地图最顶端时，第一排格子贴住视口顶（不再露出没有格子的空底图）', () => {
    const layout = buildTerritoryMapLayout(readMap());
    const content = territoryMapContentSize(layout);
    const viewport = { width: 720, height: 934 };
    let topY = Number.NEGATIVE_INFINITY;
    for (const point of layout.points.values()) if (point.y > topY) topY = point.y;

    // 滚到最顶 = 偏移 0。格心距视口顶的向下距离 = 内容层顶到该格心的距离。
    const distanceFromContentTop = content.height / 2 - (topY + territoryMapContentShiftY());
    // 判据：格心必须在「半格高」之内 ⇒ 格子顶边贴住或越过视口顶，中间没有空带。
    const halfCell = HEX_GRID_IMAGE_HEIGHT / 2;
    assert.ok(distanceFromContentTop <= halfCell + 1e-6,
        `第一排格心距视口顶 ${distanceFromContentTop.toFixed(1)}px，超过半格高 ${halfCell}px `
        + '⇒ 滚到顶会露出一条没有格子的空底图（2026-10-23 用户截图）');
    // 反过来也不能"过头"：格心不该跑到视口顶之上（那会把第一排裁掉一半以上）。
    assert.ok(distanceFromContentTop >= 0,
        `第一排格心在视口顶之上 ${(-distanceFromContentTop).toFixed(1)}px ⇒ 顶部那排被裁掉了`);
});

test('内容层留白不会把地图坐标带偏：格心仍是共享布局那一套', () => {
    const layout = buildTerritoryMapLayout(readMap());
    const content = territoryMapContentSize(layout);
    // 🔴 2026-10-23 改口径：地图**不再**居中，而是顶部贴内容层顶部（底部留白全在下面）。
    // 判据 = 「内容层顶到地图顶的距离 == 顶部留白」。
    assert.equal(content.height / 2 - layout.height / 2 - territoryMapContentShiftY(),
        TERRITORY_MAP_CONTENT_PADDING_TOP);
    assert.equal(TERRITORY_MAP_CONTENT_PADDING_TOP, 0, '顶部留白必须是 0，否则滚到顶会露出没有格子的空底图');
    // 目标格只要不在边缘，仍然被停在「视口中心偏上 lift」。
    const cellId = 366;
    const viewport = { width: 720, height: 480 };
    const point = layout.points.get(cellId)!;
    const offset = territoryMapOffsetForCell(layout, cellId, viewport);
    assert.ok(offset.y < content.height - viewport.height, '这一档不能撞到滚动上限，否则测的是钳制不是定心');
    // 屏幕坐标向上为负 ⇒ 「停在视口中心上方 lift」= 屏幕 y 等于 -lift。
    const screenY = -viewport.height / 2
        + (content.height / 2 - territoryMapContentShiftY() - point.y) - offset.y;
    assert.ok(
        Math.abs(screenY + TERRITORY_MAP_VIEW_LIFT) < 1e-6,
        `目标格应停在视口中心上方 ${TERRITORY_MAP_VIEW_LIFT}px，实际 ${screenY.toFixed(2)}`,
    );
});

/** 包围盒里 y 最小的格心（地图最下面那一行）。 */
function bottomMostCellId(layout: ReturnType<typeof buildTerritoryMapLayout>): number {
    let best = -1;
    let bestY = Number.POSITIVE_INFINITY;
    for (const [cellId, point] of layout.points) {
        if (point.y < bestY) {
            bestY = point.y;
            best = cellId;
        }
    }
    assert.ok(best >= 0, '布局里没有任何格子');
    return best;
}

/**
 * 「任意内容层坐标」的落点必须与格心落点**同源**（关卡预告拿两格连线的中点当落点）。
 *
 * 复制一份公式的后果不是报错，是慢慢对不上：可滚上限、留白、倍率任何一处改了，
 * 只改一边就会「停在半路」，而表现上看不出是谁算的。
 */
test('任意点落点：与格心落点是同一个公式（含留白 / 倍率 / 夹取）', () => {
    const layout = buildTerritoryMapLayout(readMap());
    const viewport = { width: 720, height: 934 };
    const options = { paddingBottom: 350, paddingTop: 220, zoom: 0.887 };
    for (const cellId of [366, 213, 328]) {
        const point = layout.points.get(cellId)!;
        assert.deepEqual(
            territoryMapOffsetForPoint(layout, point, viewport, options),
            territoryMapOffsetForCell(layout, cellId, viewport, options),
        );
    }
    // 中点：不是任何格心，也必须算得出来（预告的取景框就是它）。
    const a = layout.points.get(367)!;
    const b = layout.points.get(213)!;
    const mid = territoryMapOffsetForPoint(layout, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, viewport, options);
    assert.ok(Number.isFinite(mid.x) && Number.isFinite(mid.y));
    assert.deepEqual(territoryMapOffsetForPoint(layout, null, viewport), { x: 0, y: 0 }, '缺坐标按原点，不抛');
});
