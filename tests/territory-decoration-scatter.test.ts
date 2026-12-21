/**
 * 四棵装饰树（`69010`~`69013`）的**格内散落**（2026-12-09 第 175 批，规范 §165）。
 *
 * 需求原话（附主城地图截图）：
 * > 69010 / 69011 / 69012 / 69013 4 个装饰树的生成效果改成每个地块内 随机生成 1~3 颗，
 * > 散落摆成格子内，大小改成 0.95~1.1 内随机，层级符合统一的 坐标低的在上方
 *
 * 这条链有四段，缺一段就是「没变 / 变回来 / 一片糊」：
 *
 * | 段 | 唯一真源 | 这里钉什么 |
 * | :-- | :-- | :--- |
 * | 配表 | `build.json` 的 4 行 | `buildSize` 在、`buildresource` 指向真 png（缺图 = 只有绿地块） |
 * | 模型 | `model/TerritoryDecorationScatter` | 颗数 1~3、大小 0.95~1.1、全在格面内、**按 y 降序**（y 大的先画） |
 * | 地图 | `TerritoryMapView.syncStations` | 只有这 4 个 id **且该格已开启**才给 `scatter`；`icon` 仍要传（几何尺子 / 气泡锚点） |
 * | 视图 | `TerritoryStationView.applyScatter` | `Icon` 自己那张图关掉、1~3 个子节点按数组下标排子序、落点 = 地图像素 ÷ 归一系数 |
 *
 * 🔴 两条方向性约束：
 * ① 随机必须是**确定性**的（种子 = `cellId`）：`syncStations` 每秒全量重画，`Math.random`
 *   会让树每秒换一丛位置 —— 现场读成「树在抖」。所以「两次结果逐位相同」是硬断言。
 * ②「坐标低的在上方」= 数组按 **y 降序**（y 大的先画、y 小的压上来），与 §54 的角色 / 城墙
 *   同一条式子；视图只照抄下标，不许自己再排一遍。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { assetExists } from './helpers/asset-paths';
import { loadTerritoryMapViewClass, mapInputWithProjection } from './helpers/territory-map-view-sandbox';
import {
    TERRITORY_SCATTER_JITTER_X,
    TERRITORY_SCATTER_SCALE_MAX,
    TERRITORY_SCATTER_SCALE_MIN,
    TERRITORY_SCATTER_SPREAD_X,
    TERRITORY_SCATTER_SPREAD_Y,
    TERRITORY_SCATTER_TREE_BUILD_IDS,
    TERRITORY_SCATTER_TREE_COUNT_MAX,
    TERRITORY_SCATTER_TREE_COUNT_MIN,
    territoryDecorationTrees,
    territoryUsesScatteredTree,
} from '../assets/script/app/territory/model/TerritoryDecorationScatter';

const BUILD_JSON = 'assets/remoteRef/build.json';
const STATION_SRC = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');

interface IBuildRow {
    readonly buildId: number;
    readonly buildresource?: string;
    readonly buildSize?: number;
}

function buildRows(): Map<number, IBuildRow> {
    const source = JSON.parse(readFileSync(BUILD_JSON, 'utf8')) as {
        k: string[];
        v: unknown[][];
    };
    const rows = new Map<number, IBuildRow>();
    for (const raw of source.v) {
        const row = Object.fromEntries(source.k.map((key, index) => [key, raw[index]])) as IBuildRow;
        rows.set(Number(row.buildId), row);
    }
    return rows;
}

// ============================================================
// 一、配表：4 行都在，图也都在
// ============================================================

test('★★配表：69010~69013 四行都在、有 buildSize、图指向真实 png', () => {
    const rows = buildRows();
    for (const buildId of TERRITORY_SCATTER_TREE_BUILD_IDS) {
        const row = rows.get(buildId);
        assert.ok(row, `build.json 缺 ${buildId} 这一行`);
        assert.equal(typeof row!.buildSize, 'number', `${buildId} 没有 buildSize ⇒ 大小倍率会退回 1`);
        const resource = row!.buildresource ?? '';
        assert.ok(resource.startsWith('image/'), `${buildId} 的 buildresource 不是图片路径（${resource}）`);
        assert.ok(assetExists(`${resource}.png`), `缺图：${resource}.png（现场表现是「那一格只有绿地块」）`);
    }
});

test('★★地图：chapter01 里真的有这四种树（别拿不存在的 id 做判据）', () => {
    const chapter = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8')) as {
        randomSites?: { buildingIds?: Record<string, string>; candidateCells?: number[] };
    };
    const buildingIds = chapter.randomSites?.buildingIds ?? {};
    const candidateCells = new Set(chapter.randomSites?.candidateCells ?? []);
    const seen = new Set<number>();
    for (const [cellId, raw] of Object.entries(buildingIds)) {
        const buildId = Number(raw);
        if (!territoryUsesScatteredTree(buildId)) continue;
        seen.add(buildId);
        assert.ok(candidateCells.has(Number(cellId)),
            `cell ${cellId} 配了 ${buildId} 但不在 candidateCells 里 —— 那个 id 永远不会被读到`);
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), [...TERRITORY_SCATTER_TREE_BUILD_IDS].sort((a, b) => a - b),
        '四种树必须都在这张图上出现过，否则「散落」只对一半的树生效');
});

test('★★全章节随机格不再配置 69008（已统一由 69010~69013 取代）', () => {
    for (let chapter = 1; chapter <= 7; chapter += 1) {
        const file = `assets/resources/config/territory-maps/chapter_0${chapter}.json`;
        const map = JSON.parse(readFileSync(file, 'utf8')) as {
            sites?: Array<{ buildingId?: string }>;
            randomSites?: { buildingIds?: Record<string, string> };
        };
        assert.equal(map.randomSites?.buildingIds && Object.values(map.randomSites.buildingIds).includes('69008'), false,
            `${file} 的 randomSites.buildingIds 仍残留 69008`);
        assert.equal(map.sites?.some((site) => String(site.buildingId ?? '') === '69008'), false,
            `${file} 的 sites 仍残留 69008`);
    }
});

test('★模型：白名单只有这 4 个 id（木马 / 篝火 / 帐篷 / 门都不是）', () => {
    for (const buildId of TERRITORY_SCATTER_TREE_BUILD_IDS) {
        assert.equal(territoryUsesScatteredTree(buildId), true, `${buildId} 应该走格内散落`);
    }
    for (const buildId of [69006, 69009, 69004, 69023, 69024, 69025, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.equal(territoryUsesScatteredTree(buildId), false, `${String(buildId)} 不该走格内散落`);
    }
});

// ============================================================
// 二、模型：颗数 / 大小 / 落点 / 层级
// ============================================================

const CELL_IDS = Array.from({ length: 240 }, (_unused, index) => index + 1);

test('★★模型：每格 1~3 棵，三种都要出现（不是恒 1、也不是恒 3）', () => {
    const counts = new Map<number, number>();
    for (const cellId of CELL_IDS) {
        const trees = territoryDecorationTrees(cellId);
        counts.set(trees.length, (counts.get(trees.length) ?? 0) + 1);
        assert.ok(trees.length >= TERRITORY_SCATTER_TREE_COUNT_MIN
            && trees.length <= TERRITORY_SCATTER_TREE_COUNT_MAX,
            `cell ${cellId} 长出 ${trees.length} 棵 —— 需求是 1~3 棵`);
    }
    for (let count = TERRITORY_SCATTER_TREE_COUNT_MIN; count <= TERRITORY_SCATTER_TREE_COUNT_MAX; count += 1) {
        assert.ok((counts.get(count) ?? 0) >= 10,
            `只出现了 ${counts.get(count) ?? 0} 次「${count} 棵」—— 240 格里 1/2/3 应当都有一定比例`);
    }
});

test('★★模型：同一个 cellId 两次结果逐位相同（`syncStations` 每秒重画，不许换一丛）', () => {
    for (const cellId of CELL_IDS) {
        assert.deepEqual(territoryDecorationTrees(cellId), territoryDecorationTrees(cellId),
            `cell ${cellId} 两次算出不同的树 —— 换成 Math.random 现场就是「树在抖」`);
    }
});

test('★★模型：大小落在 0.95~1.1，且同一格内有差别、跨格也有差别', () => {
    const scales = new Set<number>();
    for (const cellId of CELL_IDS) {
        const trees = territoryDecorationTrees(cellId);
        const local = new Set<number>();
        for (const tree of trees) {
            assert.ok(tree.scale >= TERRITORY_SCATTER_SCALE_MIN - 1e-9
                && tree.scale <= TERRITORY_SCATTER_SCALE_MAX + 1e-9,
                `cell ${cellId} 有 ${tree.scale} 越出 [${TERRITORY_SCATTER_SCALE_MIN}, ${TERRITORY_SCATTER_SCALE_MAX}]`);
            scales.add(tree.scale);
            local.add(tree.scale);
        }
        // 3 棵时三颗同大小的概率极低；恒等就说明大小根本没随机。
        if (trees.length === TERRITORY_SCATTER_TREE_COUNT_MAX) {
            assert.equal(local.size > 1, true, `cell ${cellId} 的三棵一样大（${[...local].join('/')}）`);
        }
    }
    assert.ok(scales.size >= 30, `240 格只出现 ${scales.size} 种大小 —— 随机性不足`);
});

test('★★模型：全部落在格面内（横向 ≤ SPREAD+JITTER、纵向 ≤ SPREAD_Y），且不许有 NaN', () => {
    const maxX = TERRITORY_SCATTER_SPREAD_X + TERRITORY_SCATTER_JITTER_X;
    for (const cellId of CELL_IDS) {
        for (const tree of territoryDecorationTrees(cellId)) {
            assert.ok(Number.isFinite(tree.x) && Number.isFinite(tree.y) && Number.isFinite(tree.scale),
                `cell ${cellId} 算出非有限值（${tree.x} / ${tree.y} / ${tree.scale}）`);
            assert.ok(Math.abs(tree.x) <= maxX + 1e-9,
                `cell ${cellId} 横向 ${tree.x} 越界 —— 树会压到邻格`);
            assert.ok(Math.abs(tree.y) <= TERRITORY_SCATTER_SPREAD_Y + 2 + 1e-9,
                `cell ${cellId} 纵向 ${tree.y} 越界 —— 基座会离开格面`);
        }
    }
    // 脏 cellId：宁可当 0，也不返回 NaN（`setPosition(NaN)` 会让整棵树从画面消失且零报错）
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        for (const tree of territoryDecorationTrees(bad)) {
            assert.ok(Number.isFinite(tree.x) && Number.isFinite(tree.y) && Number.isFinite(tree.scale),
                `cellId = ${String(bad)} 算出了非有限值`);
        }
    }
});

test('★★模型：按「y 大的先画」排好（数组下标 = 绘制顺序）', () => {
    for (const cellId of CELL_IDS) {
        const trees = territoryDecorationTrees(cellId);
        for (let index = 1; index < trees.length; index += 1) {
            assert.ok(trees[index - 1].y >= trees[index].y,
                `cell ${cellId} 第 ${index} 棵的 y 比前一棵大 —— 顺序反了就是「近的压在远的下面」`);
        }
    }
});

// ============================================================
// 三、地图：只有「已开启 + 这 4 个 id」才给 scatter
// ============================================================

const ICON_FRAME = {
    rect: { width: 130, height: 113 },
    originalSize: { width: 130, height: 113 },
    offset: { x: 0, y: 0 },
};

function renderRandomCells(buildingIds: Record<number, string>): Map<number, Record<string, unknown>> {
    const MapView = loadTerritoryMapViewClass() as new () => {
        createStation: (target: unknown) => unknown;
        syncStations: (input: unknown) => void;
    };
    const mapView = new MapView();
    const rendered = new Map<number, Record<string, unknown>>();
    mapView.createStation = (target: { cellId: number }) => ({
        setMapPosition() {},
        render(content: Record<string, unknown>) { rendered.set(target.cellId, content); },
    });
    mapView.syncStations(mapInputWithProjection({
        map: {
            startCellId: 0,
            sites: [],
            defaults: { staminaCost: 5 },
            randomSites: { candidateCells: [4, 5], triggerSilver: 399, buildingIds },
        },
        layout: { points: new Map([[4, { x: 10, y: 20 }], [5, { x: 30, y: 40 }]]) },
        randomResourceOpenableCells: [],
        revealedCells: [4, 5],
        pendingRandomResourceCells: [],
        progress: { isCellUnlocked: () => true },
        art: { buildFrames: new Map([[69010, ICON_FRAME], [69006, ICON_FRAME]]) },
    }));
    return rendered;
}

test('★★地图：装饰树格给 `scatter`，而且 `icon` 照传（几何尺子 / 气泡锚点帧）', () => {
    const rendered = renderRandomCells({ 4: '69010', 5: '69006' });
    const decorated = rendered.get(4)!;
    const trees = decorated.scatter as readonly { x: number; y: number; scale: number }[] | null;
    assert.ok(Array.isArray(trees), '69010 那一格必须带 scatter');
    assert.deepEqual(trees, territoryDecorationTrees(4), '口径必须来自模型（视图 / 页面都不许自己算）');
    assert.equal(decorated.icon, ICON_FRAME,
        '`icon` 仍要传：视图拿它算归一系数、气泡按它估高，只是它自己那张 Sprite 会被关掉');

    // 木马玩具 69006 不走散落 —— 仍是「一格一棵」。
    assert.equal(rendered.get(5)!.scatter, null, '69006（木马玩具）不许散落');
});

test('★地图：没开启的格不给 scatter（没图就没有树）', () => {
    const MapView = loadTerritoryMapViewClass() as new () => {
        createStation: (target: unknown) => unknown;
        syncStations: (input: unknown) => void;
    };
    const mapView = new MapView();
    const rendered = new Map<number, Record<string, unknown>>();
    mapView.createStation = (target: { cellId: number }) => ({
        setMapPosition() {},
        render(content: Record<string, unknown>) { rendered.set(target.cellId, content); },
    });
    mapView.syncStations(mapInputWithProjection({
        map: {
            startCellId: 0,
            sites: [],
            defaults: { staminaCost: 5 },
            randomSites: { candidateCells: [4], triggerSilver: 399, buildingIds: { 4: '69010' } },
        },
        layout: { points: new Map([[4, { x: 10, y: 20 }]]) },
        randomResourceOpenableCells: [4],
        revealedCells: [4],
        pendingRandomResourceCells: [],
        progress: { isCellUnlocked: () => false },
        art: { buildFrames: new Map([[69010, ICON_FRAME]]) },
    }));
    assert.equal(rendered.get(4)!.scatter, null, '未开启 ⇒ 没有建筑帧 ⇒ 也没有树丛');
});

// ============================================================
// 四、视图：真沙盒（cf. `tests/helpers/territory-station-fixtures`）
// ============================================================

type StationFixture = typeof import('./helpers/territory-station-fixtures');
let stationFixture: StationFixture | null = null;

async function loadStationFixture(t: TestContext): Promise<StationFixture | null> {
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

type FixtureNode = InstanceType<StationFixture['FakeNode']>;

/** 视图私有的克隆节点：用例要断言「几棵、摆在哪、子序」⇒ 直接读那份数组。 */
function scatterNodesOf(view: unknown): readonly FixtureNode[] {
    return (view as { scatterNodes: FixtureNode[] }).scatterNodes;
}

test('★★视图：散落模式下 `Icon` 自己那张图关掉，改由 1~3 个子节点落位', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    const trees = territoryDecorationTrees(4);
    handle.view.render({
        site: null,
        icon: ICON_FRAME,
        iconScale: 0.8,
        bottomAnchor: true,
        caption: '',
        tint: handle.iconSprite.color,
        badge: '',
        interactive: false,
        scatter: trees,
    });

    assert.equal(handle.iconSprite.enabled, false,
        '`Icon` 自己的 Sprite 必须关掉：它只当几何尺子，不关就会多出一棵「正好压在格心」的树');
    const nodes = scatterNodesOf(handle.view);
    assert.equal(nodes.length, trees.length, `应建 ${trees.length} 个子节点（实得 ${nodes.length}）`);

    // 归一系数：画布 = trim 区（130×113）⇒ 可见宽 128 ⇒ 84/128 × buildSize(0.8)。
    const baseScale = fixture.STATION_ICON_BASE_SCALE * 0.8;
    for (let index = 0; index < trees.length; index += 1) {
        const node = nodes[index];
        assert.equal(node.parent, handle.icon, `第 ${index} 棵要挂在 Icon 之下（继承位置 / 缩放 / 淡入 / 抖动）`);
        assert.equal(node.active, true);
        assert.equal(node.siblingIndex, index, `第 ${index} 棵的子序 = 数组下标（模型已按 y 大→小排好）`);
        assert.ok(Math.abs(node.position.x - trees[index].x / baseScale) < 1e-6,
            `第 ${index} 棵的局部 x 错了：局部 = 地图像素 ÷ 归一系数`);
        assert.ok(Math.abs(node.position.y - trees[index].y / baseScale) < 1e-6,
            `第 ${index} 棵的局部 y 错了：局部 = 地图像素 ÷ 归一系数`);
        assert.ok(Math.abs(node.scale.x - trees[index].scale) < 1e-6 && Math.abs(node.scale.y - trees[index].scale) < 1e-6,
            `第 ${index} 棵的大小错了（应乘 0.95~1.1 的随机倍率）`);
        const sprite = node.getComponent(fixture.FakeSprite) as InstanceType<StationFixture['FakeSprite']> | null;
        assert.ok(sprite, `第 ${index} 棵要有 Sprite`);
        assert.equal(sprite!.spriteFrame, ICON_FRAME, '每棵都用这一格那张帧');
    }
});

test('★★视图：退回「一格一棵」时，`Icon` 恢复显示、多余的树收起', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    const many = territoryDecorationTrees(2);
    const render = (scatter: readonly { x: number; y: number; scale: number }[] | null): void => {
        handle.view.render({
            site: null,
            icon: ICON_FRAME,
            iconScale: 0.8,
            bottomAnchor: true,
            caption: '',
            tint: handle.iconSprite.color,
            badge: '',
            interactive: false,
            scatter,
        });
    };

    render(many);
    const nodes = scatterNodesOf(handle.view);
    const built = nodes.length;
    assert.ok(built >= 1);

    // 同一颗视图被别的格借走（池化复用）⇒ 必须收干净，别留上一丛。
    render(null);
    assert.equal(handle.iconSprite.enabled, true, '非散落格要恢复 `Icon` 自己那张图');
    for (const node of nodes) {
        assert.equal(node.active, false, '非散落格不许留任何一棵散落树');
    }

    // 再换回 1 棵：只亮 1 个，剩下的继续收着（不重建节点）。
    render([{ x: 0, y: 0, scale: 1 }]);
    assert.equal(handle.iconSprite.enabled, false);
    assert.equal(nodes[0].active, true);
    assert.equal(nodes[0].siblingIndex, 0);
    for (const node of nodes.slice(1)) {
        assert.equal(node.active, false, '多余的那几棵要收起（不是留着上一次的大小 / 位置）');
    }
});

test('★视图：源码守卫 —— 散落口径不许在视图里另算一份', () => {
    assert.match(STATION_SRC, /private applyScatter\(content: ITerritoryStationRender\): void \{/,
        '视图要有 `applyScatter` 这一个入口');
    assert.match(STATION_SRC, /this\.applyScatter\(content\);/,
        '`render` 里要接上（排在 `applyIconPlacement` 之后，局部落点要读刚算好的归一系数）');
    // 🔴 判据读的是**当前 SpriteFrame**（不是 `content.icon`）：银币宝箱退场时
    // `content.icon` 已是 null，而帧是那一拍的快照 —— 读 content.icon 会掐掉退场动画。
    assert.match(STATION_SRC,
        /const wantEnabled = this\.iconSprite\.spriteFrame !== null && this\.seriesNode === null && !scattered;/,
        '散落模式要把 `Icon` 的 Sprite 关掉，且非散落格逐字维持 `setIcon` 的结论');
    assert.match(STATION_SRC, /node\.setSiblingIndex\(index\);/,
        '子序要照抄模型给的数组下标（y 大的先画）');
    assert.ok(!/territoryDecorationTrees|Math\.random/.test(STATION_SRC),
        '视图不许自己算树丛（也不许 `Math.random`）：口径只在 `model/TerritoryDecorationScatter`');

    // 地图侧：只有这 4 个 id + 已开启才给 scatter，且 `icon` 照传。
    assert.match(MAP_VIEW_SRC, /territoryUsesScatteredTree\(buildingId\)/,
        '`syncStations` 要用模型的白名单判定，别在这里抄 id');
    assert.match(MAP_VIEW_SRC, /const scatter = openedFrame && Number\.isFinite\(buildingId\) && territoryUsesScatteredTree\(buildingId\)/,
        '未开启（没有帧）不许给 scatter');
    assert.match(MAP_VIEW_SRC, /icon: openedFrame,\s*\n\s*scatter,/,
        '`icon` 必须与 `scatter` 一起传：视图要拿它算归一系数、气泡要拿它估高');
});
