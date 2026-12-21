import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTerritoryMapLayout } from '../assets/script/app/territory/model/TerritoryMapLayout';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

// 2026-09-30 领地页拆分后，这组契约的**真源换了位置**（原来是 TerritoryPage 一个类在做）：
//   地图渲染 → view/TerritoryMapView.ts        布局换算 → model/TerritoryMapLayout.ts
//   HUD      → view/TerritoryHeaderView.ts      资源     → application/TerritoryPageAssets.ts
//   滚动容器 → prefab 上的 cc.ScrollView         站点条目 → TerritoryStation.prefab
// 断言跟着真源走，别再去 TerritoryPage.ts 里找 —— 那里的职责只剩流程编排。
const page = read('../assets/script/app/main/MainTerritoryMap.ts');
const presenter = read('../assets/script/app/territory/application/TerritoryModel.ts');
const mapView = read('../assets/script/app/territory/view/TerritoryMapView.ts');
const hexGridPool = read('../assets/script/app/territory/view/TerritoryHexGridPool.ts');
const assets = read('../assets/script/app/territory/application/TerritoryPageAssets.ts');
const texts = read('../assets/script/app/territory/model/TerritoryTexts.ts');
const prefab = JSON.parse(read('../assets/resources/ui/main/MainTerritoryMap.prefab')) as Array<Record<string, unknown>>;
const stationPrefab = JSON.parse(read('../assets/resources/ui/territory/TerritoryStation.prefab')) as Array<Record<string, unknown>>;

function prefabNode(objects: Array<Record<string, unknown>>, name: string): Record<string, unknown> {
    const node = objects.find((entry) => entry.__type__ === 'cc.Node' && entry._name === name);
    assert.ok(node, `missing prefab node: ${name}`);
    return node;
}

function componentOf(objects: Array<Record<string, unknown>>, node: Record<string, unknown>, type: string): Record<string, unknown> {
    const refs = node._components as Array<{ __id__: number }>;
    const component = refs.map((ref) => objects[ref.__id__]).find((entry) => entry.__type__ === type);
    assert.ok(component, `${String(node._name)} missing ${type}`);
    return component;
}

test('territory page renders every site from the current map JSON, not only bound PVE stations', () => {
    // 每个 site 都要出节点 —— 与有没有绑定关卡无关（绑定只影响文案与颜色）。
    assert.match(mapView, /for \(const site of input\.map\.sites\)/);
    assert.match(readFileSync('assets/script/app/territory/view/TerritoryStationPresentation.ts', 'utf8'), /const stage = input\.stageByCell\?\.get\(site\.cellId\) \?\? null;/);
    // 未绑定站点同样保留命中区，但地图不再显示类型名或「待配置」角标。
    assert.doesNotMatch(mapView, /TERRITORY_UNBOUND_TYPE_NAMES|TERRITORY_TEXTS\.pendingConfig/);
    // 站点详情面板已移除（2026-10-27）⇒ 未绑定站点不再弹任何面板，信息只留在左侧 info 区。
    assert.equal(/TERRITORY_TEXTS\.unboundStatus/.test(presenter), false, 'unboundStatus 随详情面板一起移除');
    assert.equal(/仅展示地图站点，不扣资源、不进入战斗/.test(texts), false, '死文案要一起删');
});

test('territory map keeps battle-scale cells and supports two-axis drag within its viewport', () => {
    // 格子尺寸 = 战斗同款 128（站点条目 prefab 的根尺寸）。
    const stationRoot = prefabNode(stationPrefab, 'TerritoryStation');
    const transform = componentOf(stationPrefab, stationRoot, 'cc.UITransform');
    assert.deepEqual(transform._contentSize, { __type__: 'cc.Size', width: 128, height: 128 });
    // 🔴 2026-10-12 换成 2.5D 立体地块：地块图是 **130×119（非正方形）**，
    // 必须按宽高分别 setContentSize —— 用同一个 `SIZE` 会把图非等比拉伸。
    const hexItem = read('../assets/script/app/territory/view/TerritoryHexItem.ts');
    assert.match(hexItem, /groundTransform\.setContentSize\(HEX_GRID_IMAGE_WIDTH, HEX_GRID_IMAGE_HEIGHT\)/);
    // 视口内双向拖拽：交给 `cc.ScrollView`（原来是手写 TOUCH_MOVE + 累加 delta）。
    const viewport = prefabNode(prefab, 'MapViewport');
    const scroll = componentOf(prefab, viewport, 'cc.ScrollView');
    assert.equal(scroll.horizontal, true);
    assert.equal(scroll.vertical, true);
    assert.equal(scroll._content.__id__, prefab.indexOf(prefabNode(prefab, 'MapLayer')));
    // 内容层尺寸 = 地图包围盒 + 上下留白（可滚范围由它和视口尺寸推出）。
    // ⚠️ 2026-10-21 起**不再**是裸包围盒：留白就是「相机多出来的可滚余量」，没它的话贴到
    // 地图下边缘的目标格永远抬不到【快速寻敌】之上（用户口径「整体一起上移」）。
    // ⚠️ 2026-10-27 起两份留白都是**运行时值**（页面按 HUD 底边反算后注入），不再恒 300 / 0
    // ⇒ 尺寸口径由 `territoryMapContentSize` 统一出口，但必须带上视图里的两个字段。
    assert.match(mapView,
        /territoryMapContentSize\(\s*layout,\s*this\.contentPaddingBottom,\s*this\.contentPaddingTop\s*,?\s*\)/);
    // 🔴 2026-12-07（第 126 批）起尺寸还要乘相机倍率：`contentBaseSize` 存**未缩放**的那一份
    // （存缩放后的值第二次缩放就还原不回去），再由 `writeZoomTransform` 写 `setContentSize(base × 倍率)`。
    // 尺寸必须按宽高分开写、且必须真的写进 `UITransform` —— `cc.ScrollView` 的可滚区间只认它，不认节点 scale。
    assert.match(mapView, /this\.contentBaseSize = \{ width: content\.width, height: content\.height \}/);
    assert.match(mapView, /transform\.setContentSize\(base\.width \* this\.mapZoom, base\.height \* this\.mapZoom\)/);
});

test('territory stations use dedicated 128px transparent building cuts instead of oversized concept slices', () => {
    // 站点切片（关卡营地 / 首领）：仍走 `image/territory/buildings/`。
    for (const art of ['territory_outpost_v1', 'territory_boss_v1']) {
        assert.match(assets, new RegExp(`spriteFramePath\\(TERRITORY_BUILDING_ART_ROOT, '${art}'\\)`));
    }
    // 起始格（初始基地）2026-12-14 第 205 批起用**主城美术** `image/buildings/base_main`
    // （用户：「初始建筑icon使用这个图标base_main代替」）—— 换的是目录，不是口径：
    // 它同样是 212×212 正方形透明底、`trimType=auto`、允许动态合图。
    // 图名走常量（`TERRITORY_START_FALLBACK_ART`）：表里 69001 才是生效值，这里是兜底。
    assert.match(assets, /spriteFramePath\(BUILDING_ART_ROOT, TERRITORY_START_FALLBACK_ART\)/,
        '起始格兜底帧必须从 image/buildings/ 取 base_main（与 build 表 69001 / 大地图主城 71001 同一张）');
    // 概念稿切片（2.0 倍宽的大图）绝不能回流。
    for (const source of [assets, mapView, page]) assert.doesNotMatch(source, /territory-ui-v1\/slices/);
    // 三张切图都是**正方形透明底**的专用切图。画布尺寸**不是**唯一口径：
    // 2026-10 重出过一批 212×212（`territory-cell-center-align` 里明写「有 128 与 212 两种规格」），
    // 站点图标节点固定 128 + `sizeMode=CUSTOM` 等比缩放 ⇒ 画布多大都不影响落位。
    // ⚠️ meta 的 `subMetas.f9941.userData` 里 `width/height` 是 **trim 后**的可见尺寸，
    // 原图尺寸看 `rawWidth/rawHeight`。
    // ⚠️ 2026-12-14 第 218 批：关卡图标换成**细高的危险警示牌**（可见区 63×95）——
    // 可见区可以非正方形，但**画布必须仍是正方形**（这条正是「非等比画布会被 CUSTOM 拉伸」
    // 要拦的东西）：美术给的 63×95 是贴在 128×128 透明画布中央交付的。
    for (const [dir, art] of [
        ['territory/buildings', 'territory_outpost_v1'],
        ['territory/buildings', 'territory_boss_v1'],
        ['buildings', 'base_main'],
    ] as const) {
        const meta = JSON.parse(read(`../assets/resources/image/${dir}/${art}.png.meta`)) as {
            subMetas?: Record<string, {
                userData?: { rawWidth?: number; rawHeight?: number; trimType?: string; packable?: boolean };
            }>;
        };
        const size = meta.subMetas?.f9941?.userData;
        assert.equal(size?.rawWidth, size?.rawHeight, `${art} 画布必须是正方形（非等比画布会被 CUSTOM 拉伸）`);
        assert.ok([128, 212].includes(size!.rawWidth!),
            `${art} 画布 ${size?.rawWidth} 不在已知规格 128 / 212 之内（2.0 倍概念稿切片不许回流）`);
        assert.equal(size?.trimType, 'auto', `${art} 应保留自动裁剪（切图是透明底的）`);
        assert.equal(size?.packable, true, `${art} 必须允许进入动态合图`);
    }
    const icon = prefabNode(stationPrefab, 'Icon');
    assert.deepEqual(componentOf(stationPrefab, icon, 'cc.UITransform')._contentSize,
        { __type__: 'cc.Size', width: 128, height: 128 });
});

test('main territory map prefab contains no duplicate chapter HUD', () => {
    for (const name of ['HudLayer', 'HeaderPanel', 'ChapterLabel', 'WalletLabel', 'PrevChapter', 'NextChapter', 'HintPanel']) {
        assert.equal(prefab.some((node) => node.__type__ === 'cc.Node' && node._name === name), false,
            `map-only prefab should not contain ${name}`);
    }
    assert.match(page, /@ccclass\('MainTerritoryMap'\)/);
    assert.doesNotMatch(page, /TerritoryHeaderView|hudView|setHudVisible/);
});

test('main territory map viewport reaches the page top behind the HUD and keeps the bottom navigation inset', () => {
    const root = prefabNode(prefab, 'MainTerritoryMap');
    const viewport = prefabNode(prefab, 'MapViewport');
    const widget = componentOf(prefab, root, 'cc.Widget');
    assert.equal(widget._alignFlags, 45);
    assert.equal(widget._top, 0);
    assert.equal(widget._bottom, 0);
    assert.equal(widget._left, 0);
    assert.equal(widget._right, 0);

    // 云和地块延伸到顶部，HUD 由 ArenaRoot 的上层节点绘制与接收点击。
    const viewportWidget = componentOf(prefab, viewport, 'cc.Widget');
    assert.equal(viewportWidget._alignFlags, 45, 'MapViewport must stretch on all four edges');
    assert.equal(viewportWidget._left, 0);
    assert.equal(viewportWidget._right, 0);
    assert.equal(viewportWidget._top, 0);
    assert.equal(viewportWidget._bottom, 168);
    const rootSize = componentOf(prefab, root, 'cc.UITransform')._contentSize as { height: number };
    const viewportSize = componentOf(prefab, viewport, 'cc.UITransform')._contentSize as { height: number };
    const viewportPosition = viewport._lpos as { y: number };
    assert.equal(viewportPosition.y + viewportSize.height / 2, rootSize.height / 2,
        'serialized viewport must also reach the page top before Widget alignment');
    assert.equal(viewportPosition.y - viewportSize.height / 2, -rootSize.height / 2 + 168);
    const arena = JSON.parse(read('../assets/resources/ui/main/ArenaRoot.prefab')) as Array<Record<string, unknown>>;
    const arenaRoot = prefabNode(arena, 'ArenaRoot');
    const children = (arenaRoot._children as Array<{ __id__: number }>).map((ref) => arena[ref.__id__]._name);
    assert.ok(children.indexOf('MapRoot') >= 0);
    for (const hud of ['TopHud', 'BottomHud']) {
        assert.ok(children.indexOf(hud) > children.indexOf('MapRoot'), `${hud} must stay above the map`);
    }
    const controller = (root._components as Array<{ __id__: number }>).map((ref) => prefab[ref.__id__]);
    assert.ok(controller.some((entry) => entry.__type__ === 'db11eTDMkRLYYWMYrCVH0E9'),
        'MainTerritoryMap script must remain attached to the root');
});

test('layout consumes every current JSON site', () => {
    // 布局层要遍历**整张地图的格子**（不只是有站点的那些），否则六边格铺不满。
    const map = configureTerritoryMap(JSON.parse(read('../assets/resources/config/territory-maps/chapter_01.json')));
    const grid = buildTerritoryMapLayout(map);
    assert.equal(grid.points.size, map.rows * map.columns);
    for (const site of map.sites) assert.ok(grid.points.has(site.cellId), `站点 ${site.cellId} 没有格心`);
});

test('presenter exposes missing random-pool state safely', () => {
    // 站点解锁连线已下线（2026-10-01）：渲染层不再消费 `requiredCells` 画线，
    // 查看改由编辑器 `tools/map-editor/territory.html` 的「依赖连线」开关承担。
    // 反例断言先剥注释（规则 104）—— 类注释里提到旧实现是合法的。
    const mapViewCode = mapView.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(mapViewCode, /drawRoutes|routeGraphics|RouteLayer/);
    // 随机名额池还没发布时，HUD 要把「有几个候选格」如实说出来（Presenter 侧）。
    const projection = read('../assets/script/app/territory/application/TerritoryProjection.ts');
    assert.match(presenter, /return buildTerritoryHud\(\{/);
    assert.match(projection, /random\?\.candidateCells\.length/);
    assert.match(projection, /TERRITORY_TEXTS\.randomCostHint/);
});

test('★★地图底图随格子一起滑动，且格子画在背景上', () => {
    // 背景必须挂在 `MapLayer`（= cc.ScrollView 的 content）里。
    // 🔴 反例：挂在页面根或 `MapViewport` 上时它们都在 content **之外** ⇒ 滑动时格子走、背景不动，
    //    画面就是「格子飘在一张静止的底图上」——不报任何错（2026-10-10 修的就是这个）。
    const mapViewport = prefabNode(prefab, 'MapViewport');
    const mapLayer = prefabNode(prefab, 'MapLayer');
    const background = prefabNode(prefab, 'MapBackground');

    const parentOf = (objects: Array<Record<string, unknown>>, name: string): string => {
        const node = prefabNode(objects, name);
        const parent = objects[(node._parent as { __id__: number }).__id__] as Record<string, unknown>;
        return String(parent._name);
    };
    assert.equal(parentOf(prefab, 'MapBackground'), 'MapLayer',
        '★底图必须在 MapLayer（ScrollView 的 content）里，否则不跟着滑');
    assert.notEqual(parentOf(prefab, 'MapBackground'), 'TerritoryPage');

    // 渲染序：`_children` 顺序 = 绘制顺序（后建的在上）⇒ 底图必须是 MapLayer 的**第一个**子节点。
    const children = (mapLayer._children as Array<{ __id__: number }>)
        .map((ref) => prefab[ref.__id__]._name);
    assert.equal(children[0], 'MapBackground', '★底图须是 MapLayer 第一个子节点（格子才画在它上面）');
    // 末尾多出的 `GainLayer` 是资源飘字层（2026-10-15 加）：画在站点之上，不参与站点合批，
    // 加在最后不打断既有层的连续性。
    assert.deepEqual(children.slice(1),
        ['GridLayer', 'StationIconLayer', 'StationGhostLayer', 'TerritoryCloudRoot', 'StationCaptionLayer', 'StationTextLayer', 'HexLockLayer', 'StationBadgeLayer', 'StationHitLayer', 'GainLayer'],
        '★既有图层顺序不得被打乱');

    // 底图节点本身：UI_2D + Sprite 且 sizeMode=CUSTOM。
    // ⚠️ `_layer` 落DEFAULT(1073741824) 的话 UI 相机整棵子树不渲染，且**不报错**（规则 5）。
    assert.equal(background._layer, 33554432, '★底图必须 UI_2D');
    const bgSprite = componentOf(prefab, background, 'cc.Sprite');
    assert.equal(bgSprite._sizeMode, 0, '★sizeMode 必须是 CUSTOM(0)，否则赋帧时尺寸会被贴图覆写');
    assert.ok((bgSprite._spriteFrame as { __uuid__?: string } | null)?.__uuid__,
        '底图应在 prefab 上默认挂好一张图（运行时可再换）');

    // 视图脚本：真的消费了 background（此前 `art.background` 加载了却没有任何消费方 —— 纯浪费）。
    assert.match(readFileSync('assets/script/app/territory/view/TerritoryMapArt.ts', 'utf8'), /readonly background: SpriteFrame \| null/);
    assert.match(mapView, /syncBackground\(input\)/, '★renderMap 必须同步底图');
    // 等比 cover：不能按包围盒非等比拉伸（会把美术纹理压扁），也不能只按视口尺寸（滑到边缘露白）。
    assert.match(mapView, /Math\.max\(width \/ artWidth, height \/ artHeight\)/,
        '★底图必须等比 cover 铺满包围盒');
    assert.match(mapView, /if \(!\(artWidth > 0\) \|\| !\(artHeight > 0\)\) return;/,
        '★图尺寸未就绪时不要把节点写成 0×0（整块底图会消失且不报错）');
});
