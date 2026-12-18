import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';

const UI = assetPath('ui/main');
const PATHS = {
    page: `${UI}/MainTerritoryMap.prefab`,
    station: assetPath('ui/territory/TerritoryStation.prefab'),
    pageScript: 'assets/script/app/main/MainTerritoryMap.ts',
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** `.ts.meta` 的 uuid → 编辑器用的 23 位组件 cid。 */
function cidOf(tsPath: string): string {
    const uuid = (JSON.parse(readFileSync(`${tsPath}.meta`, 'utf8')) as { uuid: string }).uuid.replace(/-/g, '');
    return uuid.slice(0, 5) + Array.from({ length: 9 }, (_, i) => {
        const value = parseInt(uuid.slice(5 + i * 3, 8 + i * 3), 16);
        return ALPHABET[value >> 6] + ALPHABET[value & 0x3f];
    }).join('');
}

const load = (path: string): Raw[] => JSON.parse(readFileSync(path, 'utf8')) as Raw[];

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

function scriptOf(objects: Raw[], cid: string): Raw {
    const found = objects.find((o) => o?.__type__ === cid);
    assert.ok(found, `prefab 里没有脚本组件 ${cid}`);
    return found as Raw;
}

/** 断言某个 `@property` 指向「名为 name 的节点上的类型为 type 的组件」。 */
function expectRef(objects: Raw[], script: Raw, prop: string, nodeName: string, type: string): void {
    const ref = script[prop] as { __id__: number } | undefined;
    assert.ok(ref && typeof ref.__id__ === 'number', `${prop} 没绑`);
    const target = objects[ref.__id__];
    assert.equal(target.__type__, type, `${prop} 应是 ${type}，实际 ${target.__type__}`);
    // ⚠️ 引用有两种形态（规则 105）：`cc.Node` 的目标就是节点本身；组件要走 `.node` 反查宿主。
    const owner = target.__type__ === 'cc.Node' ? target : objects[target.node.__id__];
    assert.equal(owner._name, nodeName, `${prop} 指向了 ${owner._name}`);
}

function assertUiLayers(objects: Raw[], label: string): void {
    const nodes = objects.filter((o) => o?.__type__ === 'cc.Node');
    assert.ok(nodes.length > 0, `${label} 没有节点`);
    for (const node of nodes) {
        assert.equal(node._layer, 33554432, `${label}/${node._name} 的 layer 不是 UI_2D`);
    }
}

/** 读位掩码：TOP1 MID2 BOT4 LEFT8 CENTER16 RIGHT32。 */
const flagsOf = (objects: Raw[], nodeIndex: number): number =>
    componentOf(objects, nodeIndex, 'cc.Widget')._alignFlags;

// ── 页面骨架 ─────────────────────────────────────────────────────────────
test('MainTerritoryMap.prefab：主城只嵌地图视图，HUD 已移除，弹窗走独立 prefab', () => {
    const objects = load(PATHS.page);
    const script = scriptOf(objects, cidOf(PATHS.pageScript));

    // 旧字段必须彻底消失（脚本里已删，prefab 里留着就是孤儿）。
    for (const stale of ['mapViewport', 'mapLayer', 'hudLayer']) {
        assert.equal(stale in script, false, `根脚本仍残留旧字段 ${stale}`);
    }

    // ① 滚动容器：`cc.ScrollView` 挂在有 Mask 的 MapViewport 上，content 是 MapLayer。
    const scroll = script.mapScrollView as { __id__: number };
    const viewport = nodeIndexOf(objects, 'MapViewport');
    assert.equal(objects[scroll.__id__].__type__, 'cc.ScrollView');
    assert.equal(objects[scroll.__id__].node.__id__, viewport, 'ScrollView 应挂在 MapViewport 上');
    const scrollView = objects[scroll.__id__];
    assert.equal(
        objects[scrollView._content.__id__]._name, 'MapLayer',
        'content 必须是 MapLayer（引擎的 view 取 content.parent ⇒ MapViewport）',
    );
    // 地图是二维拖拽，两个方向都要开。
    assert.equal(scrollView.horizontal, true);
    assert.equal(scrollView.vertical, true);
    // ⚠️ 这一条替代了旧实现手写的 `mapDragMoved` 点击抑制：拖动超阈值时引擎给子节点补发 TOUCH_CANCEL。
    assert.equal(scrollView.cancelInnerEvents, true, '必须让引擎抑制拖动中的子节点点击');
    assert.ok(componentOf(objects, viewport, 'cc.Mask'), 'MapViewport 需要 Mask 裁剪');

    // ② 地图渲染层挂在内容节点上，三个引用齐全。
    const mapView = scriptOf(objects, cidOf('assets/script/app/territory/view/TerritoryMapView.ts'));
    const mapLayer = nodeIndexOf(objects, 'MapLayer');
    assert.equal(objects[mapView.node.__id__]._name, 'MapLayer');
    assert.equal(mapView.node.__id__, mapLayer);
    expectRef(objects, mapView, 'gridLayer', 'GridLayer', 'cc.Node');
    expectRef(objects, mapView, 'stationIconLayer', 'StationIconLayer', 'cc.Node');
    expectRef(objects, mapView, 'stationCaptionLayer', 'StationCaptionLayer', 'cc.Node');
    expectRef(objects, mapView, 'stationTextLayer', 'StationTextLayer', 'cc.Node');
    expectRef(objects, mapView, 'stationBadgeLayer', 'StationBadgeLayer', 'cc.Node');
    expectRef(objects, mapView, 'stationHitLayer', 'StationHitLayer', 'cc.Node');
    // 云层静态根 / 云洞层保留在 prefab；云块改由 TerritoryCloudItemView 代码工厂创建，过场云改由 Root.scene 全局转场层承载。
    expectRef(objects, mapView, 'cloudRoot', 'TerritoryCloudRoot', 'cc.Node');
    expectRef(objects, mapView, 'cloudPocketRoot', 'TerritoryCloudPocket', 'cc.Node');
    assert.equal('cloudItemPrefab' in mapView, false, 'MainTerritoryMap.prefab 不应再绑定空壳 cloudItemPrefab');
    assert.equal('battleCoverPrefab' in mapView, false, 'MainTerritoryMap.prefab 不应再绑定空壳 battleCoverPrefab');
    // 底图引用（2026-10-10）：必须绑到 `MapLayer/MapBackground` 上的那个 `cc.Sprite`。
    expectRef(objects, mapView, 'mapBackground', 'MapBackground', 'cc.Sprite');
    assert.ok((mapView.stationPrefab as Raw).__uuid__, 'stationPrefab 没绑');
    // 站点解锁连线已下线（2026-10-01）：节点、组件引用、脚本字段三处都不该留。
    // 查看职责改由编辑器 `tools/map-editor/territory.html` 的「依赖连线」开关承担。
    assert.equal(objects.some((item) => item.__type__ === 'cc.Node' && item._name === 'RouteLayer'), false,
        'RouteLayer 节点应从 prefab 摘掉');
    assert.equal('routeGraphics' in mapView, false, 'TerritoryMapView 不该再有 routeGraphics');
    // MapLayer 的子节点顺序 = 渲染顺序（后建的画在上面）。
    // `MapBackground` 必须排**第一位**：它是底图，格子要压在上面（2026-10-10 随底图一起滑动的改造）。
    // ⚠️ 「同类材质连续才能合批」这条约束依然成立 —— 底图是另一种材质，
    //    单独放在最前面反而**更**利于合批（同材质的那 6 层仍保持连续）。
    // `GainLayer`（资源飘字层）排在**最后**：它要画在站点之上，且不属于站点那组同材质层，
    // 加在末尾不会打断它们的连续性 ⇒ 合批不受影响（2026-10-15 随「7/9 飘字」加）。
    assert.deepEqual(
        (objects[mapLayer]._children as Array<{ __id__: number }>).map((ref) => objects[ref.__id__]._name),
        ['MapBackground', 'GridLayer', 'StationIconLayer', 'StationGhostLayer', 'TerritoryCloudRoot', 'StationCaptionLayer', 'StationTextLayer', 'HexLockLayer', 'StationBadgeLayer', 'StationHitLayer', 'GainLayer'],
        'MapBackground must stay first，虚影层位于云根之前、锁标层位于气泡层之下，其余同类渲染层保持连续以合批',
    );

    // ③ 主城地图页只负责地图；章节 HUD 由 ArenaRoot 的主城顶栏负责。
    assert.equal(objects.some((item) => item.__type__ === 'cc.Node' && item._name === 'HudLayer'), false,
        'MainTerritoryMap 不应保留重复的 HudLayer');
    assert.equal(objects
        .filter((item) => item.__type__ === 'cc.Node')
        .some((node) => (node._components as Array<{ __id__: number }> ?? [])
            .some((ref) => objects[ref.__id__]?.__type__ === '80381uIvhxMLIEYihfDKHSK')),
    false, 'MainTerritoryMap 不应有节点挂载 TerritoryHeaderView');
    assert.equal('hudView' in script, false, 'MainTerritoryMap 不应保留 HUD 引用');

    // ④ 弹窗全部改走 PopupManager 按需加载，主城地图不再强引用废弃弹窗 prefab。
    assert.equal('playerStagePrefab' in script, false, 'playerStagePrefab 已废弃，不应再挂在 MainTerritoryMap.prefab 上');
    assert.equal('detailPrefab' in script, false, '站点详情面板已移除，不应再绑 detailPrefab');

    assertUiLayers(objects, 'MainTerritoryMap');
});

// ── 站点条目 ─────────────────────────────────────────────────────────────
test('TerritoryStation.prefab：128 站点 + 名称条 + 角标 + 气泡子树，整块可点，引用形态正确', () => {
    const objects = load(PATHS.station);
    const view = scriptOf(objects, cidOf('assets/script/app/territory/view/TerritoryStationView.ts'));
    const root = nodeIndexOf(objects, 'TerritoryStation');
    assert.equal(view.node.__id__, root);

    const transform = componentOf(objects, root, 'cc.UITransform');
    assert.equal(transform._contentSize.width, 128, '站点尺寸必须与六边格一致');
    assert.equal(transform._contentSize.height, 128);
    // 整块可点（旧实现 `node.addComponent(Button)`），过渡用 SCALE。
    const button = componentOf(objects, root, 'cc.Button');
    assert.equal(button._transition, 3, 'Button 过渡应是 SCALE');
    assert.equal(button._interactable, true);

    expectRef(objects, view, 'button', 'TerritoryStation', 'cc.Button');
    expectRef(objects, view, 'iconSprite', 'Icon', 'cc.Sprite');
    expectRef(objects, view, 'captionSprite', 'CaptionBg', 'cc.Sprite');
    expectRef(objects, view, 'captionLabel', 'CaptionLabel', 'cc.Label');
    expectRef(objects, view, 'badgeLabel', 'BadgeLabel', 'cc.Label');

    const captionBg = nodeIndexOf(objects, 'CaptionBg');
    assert.equal(
        (objects[captionBg]._components as Array<{ __id__: number }>)
            .some((ref) => objects[ref.__id__].__type__ === 'cc.Graphics'),
        false,
        'CaptionBg must not use one Graphics component per station',
    );
    assert.equal(
        componentOf(objects, captionBg, 'cc.Sprite')._spriteFrame,
        null,
        'CaptionBg must not have a default background; its Sprite is reserved for the runtime currency icon',
    );
    assert.equal(componentOf(objects, nodeIndexOf(objects, 'CaptionLabel'), 'cc.Label')._cacheMode, 2);
    assert.equal(componentOf(objects, nodeIndexOf(objects, 'BadgeLabel'), 'cc.Label')._cacheMode, 2);

    // 气泡子树（2026-11-23）：几何 / 字号归 prefab，视图只绑引用、换帧、切显隐。
    expectRef(objects, view, 'levelBubbleNode', 'LevelBubble', 'cc.Node');
    expectRef(objects, view, 'levelBubbleTransform', 'LevelBubble', 'cc.UITransform');
    expectRef(objects, view, 'levelBubbleSprite', 'LevelBubble', 'cc.Sprite');
    expectRef(objects, view, 'levelBubbleButton', 'LevelBubble', 'cc.Button');
    expectRef(objects, view, 'levelBubbleAvatarFrameSprite', 'LevelBubbleAvatarFrame', 'cc.Sprite');
    expectRef(objects, view, 'levelBubbleIconSprite', 'LevelBubbleIcon', 'cc.Sprite');
    expectRef(objects, view, 'levelBubbleIconTransform', 'LevelBubbleIcon', 'cc.UITransform');
    expectRef(objects, view, 'levelBubbleLevelBadgeSprite', 'LevelBubbleLevelBadge', 'cc.Sprite');
    expectRef(objects, view, 'levelBubbleLevelLabel', 'LevelBubbleLevelLabel', 'cc.Label');

    // 宝箱气泡是**独立的第二棵**（2026-11-27），与 LevelBubble 互斥：几何 / 文字样式同样归 prefab。
    expectRef(objects, view, 'chestBubbleNode', 'ChestBubble', 'cc.Node');
    expectRef(objects, view, 'chestBubbleTransform', 'ChestBubble', 'cc.UITransform');
    expectRef(objects, view, 'chestBubbleSprite', 'ChestBubble', 'cc.Sprite');
    expectRef(objects, view, 'chestBubbleButton', 'ChestBubble', 'cc.Button');
    expectRef(objects, view, 'chestBubbleIconSprite', 'ChestBubbleIcon', 'cc.Sprite');
    expectRef(objects, view, 'chestBubbleLabel', 'ChestBubbleLabel', 'cc.Label');

    const chestBubble = nodeIndexOf(objects, 'ChestBubble');
    assert.equal(componentOf(objects, chestBubble, 'cc.UITransform')._contentSize.width, 77);
    assert.equal(componentOf(objects, chestBubble, 'cc.UITransform')._contentSize.height, 87,
        '竖向水滴：与 94×45 胶囊是两套形状，尺寸不许再跟着编号气泡跑');
    assert.equal(objects[chestBubble]._active, false, '默认收起，与 LevelBubble 互斥');
    assert.equal(componentOf(objects, chestBubble, 'cc.Sprite')._type, 0, '成品图无九宫格切边 ⇒ SIMPLE');
    assert.equal(componentOf(objects, chestBubble, 'cc.Button')._transition, 0, '气泡按钮不做缩放过渡');
    const chestIcon = nodeIndexOf(objects, 'ChestBubbleIcon');
    assert.equal(componentOf(objects, chestIcon, 'cc.UITransform')._contentSize.width, 36);
    assert.deepEqual(objects[chestIcon]._lpos, { __type__: 'cc.Vec3', x: 0, y: 17, z: 0 },
        'icon 落在水滴最宽那一段（x 居中、上抬 17）');
    const chestLabel = nodeIndexOf(objects, 'ChestBubbleLabel');
    assert.deepEqual(objects[chestLabel]._lpos, { __type__: 'cc.Vec3', x: 0, y: -17, z: 0 },
        '数字在水滴下半部分（x 居中、下移 17）');
    const chestLabelComp = componentOf(objects, chestLabel, 'cc.Label');
    assert.equal(chestLabelComp._fontSize, 24);
    assert.equal(chestLabelComp._lineHeight, 27);
    assert.equal(chestLabelComp._isBold, true);
    assert.equal(chestLabelComp._outlineWidth, 1);
    assert.equal(chestLabelComp._color.r, 0x5a, '数字是深棕（奶白底上白字不可读）');
    assert.equal(chestLabelComp._color.g, 0x3a);
    assert.equal(chestLabelComp._color.b, 0x1e);
    assert.equal(chestLabelComp._outlineColor.r, 0x3a, '描边是同色系更深的一档，不是黑');
    assert.equal(chestLabelComp._cacheMode, 2);

    // 兄弟顺序 = 渲染顺序：宝箱气泡排在 LevelBubble 之后（两棵互斥，但别再让后加的节点压住它）；
    // ConditionChest 是固定宝箱格价格行小图标（运行时改挂 Caption 层），prefab 里排在其后。
    const rootChildren = (objects[nodeIndexOf(objects, 'TerritoryStation')]._children as Array<{ __id__: number }>)
        .map((ref) => objects[ref.__id__]._name);
    assert.ok(rootChildren.indexOf('ChestBubble') > rootChildren.indexOf('LevelBubble'), 'ChestBubble 必须在 LevelBubble 之后');
    assert.ok(rootChildren.indexOf('ConditionChest') === -1 || rootChildren.indexOf('ConditionChest') > rootChildren.indexOf('ChestBubble'),
        'ConditionChest 排在气泡之后');

    const levelBubble = nodeIndexOf(objects, 'LevelBubble');
    const bubbleTransform = componentOf(objects, levelBubble, 'cc.UITransform');
    assert.equal(bubbleTransform._contentSize.width, 94);
    assert.equal(bubbleTransform._contentSize.height, 45, '胶囊默认高度；PVP 尺寸由视图按底图刷新');
    assert.equal(objects[levelBubble]._active, false, '气泡根默认收起');
    const bubbleButton = componentOf(objects, levelBubble, 'cc.Button');
    assert.equal(bubbleButton._transition, 0, '气泡按钮不做缩放过渡');
    const avatarFrame = nodeIndexOf(objects, 'LevelBubbleAvatarFrame');
    // 75 = 红 `frame_02` 可见主体宽 94 − 左右各 9.5px；主体高 95（103 − 8px 尾巴）⇒ 上下各 10。
    assert.equal(componentOf(objects, avatarFrame, 'cc.UITransform')._contentSize.width, 75,
        '头像框与红底框之间留 9.5px 红边');
    assert.deepEqual(objects[avatarFrame]._lpos, { __type__: 'cc.Vec3', x: 0, y: 4, z: 0 },
        '头像框对准红气泡主体中心（1 条 8px 小尾巴 ⇒ +4）');
    const levelIcon = nodeIndexOf(objects, 'LevelBubbleIcon');
    // 头像在框内留 3px 一圈：69 = 75 − 2×3。
    assert.equal(componentOf(objects, levelIcon, 'cc.UITransform')._contentSize.width, 69);
    const levelBadge = nodeIndexOf(objects, 'LevelBubbleLevelBadge');
    // 角标随框等比缩放：19 / 字号 11 × 75/64 ⇒ 22 / 13。
    assert.equal(componentOf(objects, levelBadge, 'cc.UITransform')._contentSize.width, 22);
    // 🔴 角标圆心钉在**头像框左下角**，不是固定坐标：框尺寸一变，角标必须跟着挪（0.5 以内舍入误差）。
    //    75 框 ⇒ (-37.5,-33.5)，落点 (-37,-33)。半径 11 > 框到红边的 9.5 ⇒ 会探出红框 1px，几何必然，接受。
    const frameWidth = componentOf(objects, avatarFrame, 'cc.UITransform')._contentSize.width;
    const framePos = objects[avatarFrame]._lpos as { y: number };
    const badgePos = objects[levelBadge]._lpos as { x: number; y: number };
    assert.ok(Math.abs(badgePos.x - (-frameWidth / 2)) <= 0.5,
        `等级角标要挂在头像框左下角：x 应约 ${-frameWidth / 2}，实为 ${badgePos.x}`);
    assert.ok(Math.abs(badgePos.y - (framePos.y - frameWidth / 2)) <= 0.5,
        `等级角标要挂在头像框左下角：y 应约 ${framePos.y - frameWidth / 2}，实为 ${badgePos.y}`);
    const levelLabel = componentOf(objects, nodeIndexOf(objects, 'LevelBubbleLevelLabel'), 'cc.Label');
    assert.equal(levelLabel._fontSize, 13);
    assert.equal(levelLabel._outlineWidth, 1);
    assert.equal(levelLabel._cacheMode, 2);

    // 名称条在站点上方（旧实现 `box(node,'CaptionBg',0,52,94,26,…)`）。
    assert.deepEqual(objects[nodeIndexOf(objects, 'CaptionBg')]._lpos, { __type__: 'cc.Vec3', x: 0, y: 52, z: 0 });
    assertUiLayers(objects, 'TerritoryStation');
});
// 站点详情弹窗已移除（2026-10-27 山猫：不需要了），对应 prefab 与组件一并删除。

// ── 源码守卫：这一轮要消灭的写法不许回流 ─────────────────────────────────
test('MainTerritoryMap.ts 不再自己搭 UI、不再直调 resources.load、不再手写拖拽', () => {
    const source = readFileSync(PATHS.pageScript, 'utf8');
    // 先剥注释再断言（规则 104：反向断言必须先剥注释，否则注释里的说明会误报）。
    const code = source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');

    for (const banned of ['new Node(', 'addComponent(', 'destroyAllChildren', 'resources.load(']) {
        assert.equal(code.includes(banned), false, `源码里仍有 ${banned}（应交给 prefab / AssetService）`);
    }
    // 手写拖拽与点击抑制整块删掉了（换成 cc.ScrollView + cancelInnerEvents）。
    for (const banned of ['bindMapDrag', 'mapDragMoved', 'onMapTouchMove', 'applyMapOffset']) {
        assert.equal(code.includes(banned), false, `源码里仍有手写拖拽痕迹 ${banned}`);
    }
    // 但注入点与视图接线必须在。
    assert.ok(code.includes('this.mapView.renderMap('), '页面应驱动地图渲染层');
    assert.equal(code.includes('this.hudView'), false, '主城地图页面不应保留 HUD 接线');
    assert.ok(code.includes('LevelInfoPanel'), '关卡 / 首领应走关卡界面弹窗');
    assert.equal(code.includes('detailPanel'), false, '站点详情面板已移除');
});

// ── 源码守卫：Presenter 重构后，业务编排不许留在 Page ─────────────────────
test('MainTerritoryMap.ts 不再做配置/战役/存档/进度编排，只接线与渲染', () => {
    const code = readFileSync(PATHS.pageScript, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');

    for (const banned of [
        'configureTerritoryMap',
        'loadTerritoryCampaign',
        'TerritorySaveStore.',
        'new TerritoryProgress',
        'settleIdleRewards',
        '.beginBattle(',
    ]) {
        assert.equal(code.includes(banned), false,
            `源码里仍有 ${banned}（业务已迁到 TerritoryModel）`);
    }
    // 主城页面仍驱动地图和详情视图（Passive View 的渲染入口）。
    assert.ok(code.includes('this.mapView.renderMap('), '页面应驱动地图渲染层');
    assert.equal(code.includes('this.hudView'), false, 'HUD 已由主城页面顶栏承载');
    assert.ok(code.includes('LevelInfoPanel'), '关卡 / 首领应走关卡界面弹窗');
    assert.equal(code.includes('detailPanel'), false, '站点详情面板已移除');
});

// ── Presenter 纯度守卫：纯 TS 编排器，整条 import 链不许碰 cc / 边界 ───────
const MODEL_SCRIPT = 'assets/script/app/territory/application/TerritoryModel.ts';

test('TerritoryModel.ts 是纯 TS：不 import cc / framework / 边界模块', () => {
    const source = readFileSync(MODEL_SCRIPT, 'utf8');
    // 剥注释（反向断言先剥注释），再剥 import type（type-only 编译期擦除，允许引用边界类型）。
    const code = source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/import\s+type\s+[\s\S]*?;\s*$/gm, '');

    assert.equal(code.includes("from 'cc'"), false, 'Presenter 不能 import cc');
    // 唯一例外：`framework/event/EventMgr`（纯 TS 事件中控，零依赖、可直接 require —— zcds 同款）。
    const frameworkImports = code.split('\n')
        .filter((line) => /framework/.test(line) && !line.includes('framework/event/EventMgr'));
    assert.equal(frameworkImports.length, 0, 'Presenter 除纯 TS 的 EventMgr 外不能依赖 framework');
    for (const boundary of [
        'TerritoryPageAssets',
        'TerritoryCellRepository',
        'TerritoryCampaignRepository',
        'TerritorySaveStore',
    ]) {
        assert.equal(code.includes(boundary), false,
            `Presenter 不能依赖边界模块 ${boundary}（走端口）`);
    }
});

// ── 2026-12-17：气泡整体缩到 0.85，角标反向补偿 ───────────────────────────
test('PVP 红气泡整体缩放 0.85；等级角标反向补偿，视觉大小与相对位置都不变', () => {
    const objects = load(PATHS.station);
    const bubble = objects[nodeIndexOf(objects, 'LevelBubble')];
    // 九宫格切边按 1:1 渲染 ⇒ 改 WIDTH/HEIGHT 只会「变窄变矮」，整体缩小只能走节点缩放。
    assert.equal((bubble._lscale as Raw).x, 0.85, '气泡整体缩到 0.85（2026-12-17）');
    assert.equal((bubble._lscale as Raw).y, 0.85);
    // 角标（含等级数字，它是 `LevelBubbleLevelBadge` 的子节点）反向放大 1/0.85 ⇒ 视觉回到 1。
    const badge = objects[nodeIndexOf(objects, 'LevelBubbleLevelBadge')];
    assert.ok(Math.abs((badge._lscale as Raw).x * 0.85 - 1) < 0.001,
        `角标要反向补偿到视觉 1.0，实际 ${(badge._lscale as Raw).x} × 0.85`);
    // 位置不动：角标仍钉在（未缩放的）头像框左下角，随父缩放自动落到缩放后的框角。
    const frameWidth = componentOf(objects, nodeIndexOf(objects, 'LevelBubbleAvatarFrame'),
        'cc.UITransform')._contentSize.width as number;
    const frameY = objects[nodeIndexOf(objects, 'LevelBubbleAvatarFrame')]._lpos.y as number;
    const badgePos = badge._lpos as Raw;
    assert.ok(Math.abs(badgePos.x - (-frameWidth / 2)) <= 0.5, '角标 x 仍是框左下角');
    assert.ok(Math.abs(badgePos.y - (frameY - frameWidth / 2)) <= 0.5, '角标 y 仍是框左下角');

    // 视图侧：抖动系数是相对值，实际缩放要乘 0.85；气泡落点也要按可见高（contentSize × 缩放）算。
    const view = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
    assert.ok(view.includes('next * TERRITORY_PVP_BUBBLE_SCALE'),
        'setGuideBubbleScale 必须乘 0.9，否则引导结束传 1 会把气泡冲回原大');
    assert.ok(view.includes('node.scale.y'), 'placeBubble 要按节点缩放后的可见高算间距');
});
