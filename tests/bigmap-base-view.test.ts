import { bigMapViewStateFixture } from './helpers/bigmap-view-state-fixture';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import * as mvcEvents from '../assets/script/app/bigmap/application/BigMapEvents';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { bigMapPrefabFixture } from './helpers/bigmap-prefab-fixture';
import { loadTsModule } from './helpers/cc-sandbox';
import * as geometry from '../assets/script/app/bigmap/view/BigMapBasePresentation';
import * as presentationText from '../assets/script/app/bigmap/view/BigMapPresentationText';
import { bigMapFootprintHexIds } from '../assets/script/app/bigmap/model/BigMapBase';
import { bigMapPlotFootprintHexIds } from '../assets/script/app/bigmap/application/BigMapViewState';

class Vec { constructor(public x = 0, public y = 0, public z = 0) {} }
class MockNode {
    static EventType = { TOUCH_START: 'start', TOUCH_MOVE: 'move', TOUCH_END: 'end', TOUCH_CANCEL: 'cancel', MOUSE_WHEEL: 'wheel' };
    active = true;
    position = new Vec();
    scale = new Vec(1, 1, 1);
    children: MockNode[] = [];
    parent: MockNode | null = null;
    components = new Map<unknown, object>();
    constructor(public name = '') {}
    addComponent<T extends { node: MockNode }>(Ctor: new () => T): T { const c = new Ctor(); c.node = this; this.components.set(Ctor, c); return c; }
    getComponent<T>(Ctor: new () => T): T | null { return this.components.get(Ctor) as T ?? null; }
    setParent(parent: MockNode) { this.parent = parent; parent.children.push(this); }
    destroy() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); }
    setPosition(x: number, y: number, z = 0) { this.position = new Vec(x, y, z); }
    setScale(x: number, y: number, z = 1) { this.scale = new Vec(x, y, z); }
    setSiblingIndex(_index: number) {}
    destroyAllChildren() { this.children = []; }
    on() { this.onCount += 1; }
    onCount = 0;
    targetOff() { this.targetOffCount += 1; }
    targetOffCount = 0;
}
class Transform {
    node!: MockNode;
    width = 0; height = 0;
    anchorX = 0.5; anchorY = 0.5;
    setContentSize(w: number, h: number) { this.width = w; this.height = h; }
    convertToNodeSpaceAR(p: Vec): Vec {
        const local = this.node.parent?.getComponent(Transform)?.convertToNodeSpaceAR(p) ?? p;
        return new Vec((local.x - this.node.position.x) / this.node.scale.x, (local.y - this.node.position.y) / this.node.scale.y);
    }
}
class Sprite { static SizeMode = { RAW: 1, CUSTOM: 0 }; static Type = { SLICED: 1 }; node!: MockNode; spriteFrame: unknown = null; }
class Graphics {
    node!: MockNode; enabled = true; strokes = 0; clears = 0;
    strokeColor: unknown = null; lineWidth = 0;
    strokeCalls: Array<{ color: unknown; lineWidth: number }> = [];
    clear() { this.clears++; this.strokes = 0; this.strokeCalls = []; }
    fill() {}
    stroke() { this.strokes++; this.strokeCalls.push({ color: this.strokeColor, lineWidth: this.lineWidth }); }
    rect() {} ellipse() {} moveTo() {} lineTo() {} close() {}
}
class Label { static HorizontalAlign = { CENTER: 0 }; static Overflow = { SHRINK: 0 }; node!: MockNode; }
class Mask { static Type = { GRAPHICS_RECT: 0 }; node!: MockNode; }
class Color { static WHITE = {}; constructor(..._args: number[]) {} }
const createNode = (name: string, parent: MockNode, w = 0, h = 0) => {
    const n = new MockNode(name); n.parent = parent; parent.children.push(n); n.addComponent(Transform).setContentSize(w, h); return n;
};
interface IView {
    node: MockNode;
    content: MockNode;
    plotViews: Map<number, {
        node: MockNode;
        icon: Sprite;
        resource: Sprite;
        glow: Sprite;
        nameLabel: Label;
        selection: Graphics;
    }>;
    layout: geometry.IBigMapBaseLayout;
    camera: geometry.IBigMapBaseCamera;
    onTap: (id: number) => void;
    onHarvest: (id: number) => void;
    build(p: unknown, w: number, h: number): void;
    setArt(art: unknown): void;
    zoomBy(factor: number): void;
    focusOn(id: number): void;
    refresh(): void;
    render(data: unknown): void;
    onTouchStart(e: unknown): void; onTouchMove(e: unknown): void; onTouchEnd(e: unknown): void; onTouchCancel(): void;
    onLoad(): void;
    onDisable(): void;
}
function harness(options: {
    buildingConfigs?: ReadonlyMap<number, { canMove: boolean; visualScale?: number }>;
    moveableHexIds?: readonly number[];
} = {}) {
    let instantiate: (template: object) => object;
    const exports: { BigMapBaseView?: new () => IView } = {};
    const skinColors = {
        text: {}, muted: {}, gold: {}, dark: {}, cyan: {},
        placeOk: {}, placeGlowOuter: {}, placeGlowInner: {}, placeBad: {},
        glowFill: {}, ringUnder: {}, ringDone: {}, ringUrgent: {},
        plotArea: {}, plotFootprint: {}, plotLocked: {}, placeLocked: {},
    };
    const skinModule = loadTsModule<{
        BIGMAP_SKIN_COLORS: typeof skinColors;
        requireBigMapTransform: (n: MockNode) => Transform;
        fitBigMapSprite: (...args: unknown[]) => void;
        fitBigMapPlotIcon: (...args: unknown[]) => number;
    }>(
        'assets/script/app/bigmap/view/BigMapSkin.ts',
        { modules: {
            cc: { Node: MockNode, Sprite, SpriteFrame: class {}, UITransform: Transform },
            '/BigMapTheme': { BIGMAP_DOCK_COLORS: {}, BIGMAP_HUD_COLORS: {}, BIGMAP_SKIN_COLORS: skinColors },
        } },
    );
    assert.deepEqual(skinModule.unresolved, []);
    const skin = {
        ...skinModule.exports,
        createBigMapSprite: (name: string, parent: MockNode) => createNode(name, parent, 80, 80).addComponent(Sprite),
    };
    const presentationStub = {
        ...presentationText,
        BIGMAP_PRESENTATION_TEXT: { ...presentationText.BIGMAP_PRESENTATION_TEXT, emptyPlot: '空地' },
    };
    const plotModule = loadTsModule<{ BigMapBasePlot: new () => object }>(
        'assets/script/app/bigmap/view/BigMapBasePlot.ts',
        { modules: {
            cc: { _decorator: { ccclass: () => (c: unknown) => c, property: () => () => {} },
                Component: class {}, Label, Sprite, UITransform: Transform },
            '/BigMapSkin': skin,
            '/BigMapPresentationText': presentationStub,
        } },
    );
    assert.deepEqual(plotModule.unresolved, []);
    const Plot = plotModule.exports.BigMapBasePlot;
    const code = ts.transpileModule(readFileSync('assets/script/app/bigmap/view/BigMapBaseView.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    runInNewContext(code, { exports, require: (id: string) => {
        if (id.endsWith('/EventMgr')) return { EventMgr };
        if (id.endsWith('/BigMapEvents')) return mvcEvents;
        if (id === 'cc') return { _decorator: { ccclass: () => (c: unknown) => c, property: () => () => {} }, instantiate: (template: object) => instantiate(template), Color, Component: class {}, EventTouch: class {}, EventMouse: class {},
            Graphics, Label, Mask, Node: MockNode, Sprite, UITransform: Transform, Vec2: Vec, Vec3: Vec };
        if (id.endsWith('/BigMapBasePlot')) return { BigMapBasePlot: Plot };
        // 足迹展开是零引擎依赖的纯函数：用真实实现，别在桩里再抄一份。
        if (id.endsWith('/model/BigMapBase')) return { bigMapFootprintHexIds };
        if (id.endsWith('/BigMapViewState')) return { bigMapPlotFootprintHexIds };
        if (id.endsWith('/BigMapBasePresentation')) return geometry;
        if (id.endsWith('/BigMapSkin')) return skin;
        if (id.endsWith('/BigMapTheme')) return { BIGMAP_COLORS: {}, createUiNode: createNode,
            createLabel: (p: MockNode) => createNode('Label', p).addComponent(Label) };
        if (id.endsWith('/BigMapPresentationText')) return presentationStub;
        return {};
    } });
    const view = new exports.BigMapBaseView!();
    const fixture = bigMapPrefabFixture({ 'cc.Node': MockNode, 'cc.UITransform': Transform,
        'cc.Sprite': Sprite, 'cc.Graphics': Graphics, 'cc.Label': Label, BigMapBasePlot: Plot });
    instantiate = fixture.instantiate;
    view.node = fixture.findNode('BaseView');
    view.node.setPosition(0, 0);
    const serialized = [...view.node.components.values()].find((item) => 'plotTemplate' in item)!;
    Object.assign(view, serialized);
    view.onLoad();
    const cells = Array.from({ length: 400 }, (_, hexId) => ({ hexId, row: Math.floor(hexId / 20), column: hexId % 20,
        slot: hexId === 210 ? 'building' : 'empty', buildingId: hexId === 210 ? 1 : 0, instanceId: 7, level: 1,
        name: '主城', stored: hexId === 210 ? 12 : 0, resType: 'coin', remainSeconds: 0 }));
    view.build(bigMapViewStateFixture({ plots: cells, mainBuildingId: 1,
        buildingConfigs: options.buildingConfigs ?? new Map(),
        moveableHexIds: options.moveableHexIds ?? [] }), 720, 900);
    const frame = { rect: { width: 100, height: 100 }, originalSize: { width: 2048, height: 2048 }, offset: { x: 0, y: 0 } };
    view.setArt({ baseBackground: frame, baseTileGrass: frame, buildings: new Map([[1, frame]]),
        resources: new Map([['coin', frame]]), ui: new Map([['badge', frame]]) });
    const taps: number[] = []; const harvests: number[] = []; const moveBegins: number[] = [];
    EventMgr.instance.on(mvcEvents.BigMapUiEvent.Intent, (event: mvcEvents.IBigMapIntentEvent) => {
        if (event.intent.kind === 'plotTap') taps.push(event.intent.hexId);
        if (event.intent.kind === 'harvest') harvests.push(event.intent.instanceId);
        if (event.intent.kind === 'moveBegin') moveBegins.push(event.intent.instanceId);
    }, view);
    const render = (fields: Record<string, unknown> = {}): void => {
        view.render(bigMapViewStateFixture({ plots: cells, mainBuildingId: 1,
            buildingConfigs: options.buildingConfigs ?? new Map(),
            moveableHexIds: options.moveableHexIds ?? [], ...fields }));
    };
    return { view, cells, render, taps, harvests, moveBegins, skinColors };
}
const touch = (x: number, y: number, count = 1) => ({ getUILocation: () => new Vec(x, y),
    getAllTouches: () => Array.from({ length: count }, (_, i) => ({ getUILocation: () => new Vec(x + i * 100, y) })) });

test('400格基地使用同一背景内容层，空格平时隐藏，屏外建筑裁剪', () => {
    const { view } = harness();
    assert.ok(view.content.children.some((n) => n.name === 'BaseGround'));
    const hasFoundation = (n: MockNode): boolean => n.name === 'Foundation' || n.children.some(hasFoundation);
    assert.equal(hasFoundation(view.node), false);
    assert.equal(view.plotViews.get(210)!.node.active, true);
    assert.equal(view.plotViews.get(0)!.node.active, false);
    assert.equal(view.plotViews.get(209)!.nameLabel.node.active, false);
});

test('平时整片格子隐藏：只有建造 / 搬移态才点亮可放置区域，退出后恢复干净场景', () => {
    const { view, render } = harness();
    const empty = view.plotViews.get(209)!;
    const selectionLayerOf = () => (view as unknown as {
        selectionLayer: Graphics | null;
    }).selectionLayer;
    const terrainOf = (hexId: number) => (view as unknown as {
        terrainByHex: Map<number, { node: { active: boolean } }>;
    }).terrainByHex.get(hexId)!;
    // 平时：单层共享选区关闭、不描边、不挂名字牌、地皮整片隐藏（2026-12-08 用户口径）。
    assert.equal(selectionLayerOf()?.strokes ?? 0, 0);
    assert.equal(selectionLayerOf()?.enabled ?? false, false);
    assert.equal(empty.nameLabel.node.active, false);
    assert.equal(terrainOf(209).node.active, false);
    render({ ui: { pendingBuildingId: 2 } });
    assert.equal(selectionLayerOf()?.enabled, true, '建造态开启单层共享选区');
    assert.equal(selectionLayerOf()?.strokes, 399, '建造态给 399 个已开放空格描可放性边');
    const clears = selectionLayerOf()?.clears;
    render({ ui: { pendingBuildingId: 2 } });
    assert.equal(selectionLayerOf()?.clears, clears, '相同选择签名不得清空共享绘制层');
    assert.equal(selectionLayerOf()?.strokes, 399);
    assert.equal(terrainOf(209).node.active, true, '建造态点亮可放置区域');
    assert.equal(empty.nameLabel.node.active, false, '空地不再挂「空地」名字牌');
    render({ ui: { pendingBuildingId: 0 } });
    assert.equal(selectionLayerOf()?.strokes ?? 0, 0);
    assert.equal(selectionLayerOf()?.enabled ?? false, false);
    assert.equal(terrainOf(209).node.active, false);
    render({ ui: { pendingMoveInstanceId: 7 } });
    assert.equal(selectionLayerOf()?.enabled, true);
    assert.equal(selectionLayerOf()?.strokes, 399);
    assert.equal(terrainOf(209).node.active, true);
    render({ ui: { pendingMoveInstanceId: 0 } });
    assert.equal(selectionLayerOf()?.strokes ?? 0, 0);
    assert.equal(selectionLayerOf()?.enabled ?? false, false);
    assert.equal(terrainOf(209).node.active, false);
    assert.equal(empty.nameLabel.node.active, false);
});

test('可放置区与 ghost 足迹分成两档颜色：一块浅、一块浅绿，退出建造整片收回', () => {
    // 主城占 3 格：ghost 足迹必须把三格都染成第二档色，否则玩家看不出「这块地占多大」。
    const { view, render } = harness({ buildingConfigs: new Map([[2, { occupyHex: 3, canMove: true }]]) });
    const spriteOf = (hexId: number) => (view as unknown as {
        terrainByHex: Map<number, { node: { active: boolean }; color: unknown }>;
    }).terrainByHex.get(hexId)!;
    // 夹具不下发 `plotRows / plotCols`：视图按格号反推成 20×20（这批格子的真实形状）。
    render({ ui: { pendingBuildingId: 2, aimPlotHexId: 210 } });
    const footprint = bigMapFootprintHexIds(20, 20, 3, 210);
    assert.equal(footprint.length, 3, '主城足迹必须是 3 格');
    const footprintColor = spriteOf(footprint[0]).color;
    for (const hexId of footprint) {
        assert.equal(spriteOf(hexId).node.active, true, `足迹格 ${hexId} 要点亮`);
        assert.equal(spriteOf(hexId).color, footprintColor, `足迹格 ${hexId} 要同一档色`);
    }
    // 0 号格在建造区里、是空地、也不在这次足迹内 ⇒ 走「可放置区域」那一档。
    assert.equal(footprint.includes(0), false);
    assert.equal(spriteOf(0).node.active, true, '可放置区域同样要点亮');
    assert.notEqual(spriteOf(0).color, footprintColor, '可放置区与足迹必须能被一眼分开');
    // 退出摆放态：两档色都不许留在场上（用户口径「平时隐藏格子」）。
    render({ ui: { pendingBuildingId: 0 } });
    assert.equal(spriteOf(footprint[0]).node.active, false);
    assert.equal(spriteOf(0).node.active, false);
});

test('建造态铺满整片建造区：未解锁格暗色可见，确认按钮跟随落点', () => {
    const { view, render, cells } = harness();
    const lockedIds = [0, 1, 2, 3, 4];
    const unlockedPlotHexIds = cells.filter((cell) => !lockedIds.includes(cell.hexId)).map((cell) => cell.hexId);
    const selectionLayerOf = () => (view as unknown as { selectionLayer: Graphics }).selectionLayer;
    const spriteOf = (hexId: number) => (view as unknown as {
        terrainByHex: Map<number, { node: { active: boolean }; color: unknown }>;
    }).terrainByHex.get(hexId)!;
    render({ ui: { pendingBuildingId: 2 }, unlockedPlotHexIds, plotRows: 20, plotCols: 20 });
    for (const hexId of lockedIds) {
        assert.equal(spriteOf(hexId).node.active, true, `未解锁格 ${hexId} 也要显示（用户口径：完整范围）`);
        assert.notEqual(spriteOf(hexId).color, spriteOf(10).color, '未解锁格用暗色，和已开放格一眼可分');
    }
    assert.equal(selectionLayerOf().strokes, 399,
        '整片建造区都描边：已解锁格按可放性描色，未解锁格描暗色');

    // 确认按钮跟随：返回落点格心下方、含相机偏移的父节点坐标。
    render({ ui: { pendingBuildingId: 2, aimPlotHexId: 211 }, unlockedPlotHexIds, plotRows: 20, plotCols: 20 });
    const point = (view as unknown as { confirmPointInParent(): { x: number; y: number } | null }).confirmPointInParent();
    const hex = view.layout.points.get(211)!;
    assert.ok(point, '有落点时必须给出按钮位置');
    assert.ok(Math.abs(point.x - (view.camera.x + hex.x * view.camera.zoom)) < 0.01);
    assert.ok(point.y < view.camera.y + hex.y * view.camera.zoom, '按钮落在落点下方');
});

test('建造态可放六边形为绿色填充，内外两侧 1~2px 淡绿发光', () => {
    const { view, render, cells, skinColors } = harness({
        buildingConfigs: new Map([[2, { occupyHex: 3, canMove: true }]]),
    });
    const lockedIds = [0, 1, 2, 3, 4];
    const emptyIds = cells.filter((cell) => cell.slot === 'empty').map((cell) => cell.hexId);
    const unlockedPlotHexIds = emptyIds.filter((id) => !lockedIds.includes(id));
    const placeable = unlockedPlotHexIds.filter((id) => id !== 209);
    const layer = (view as unknown as { selectionLayer: Graphics }).selectionLayer;
    const terrain = (hexId: number) => (view as unknown as {
        terrainByHex: Map<number, { node: { active: boolean }; color: unknown }>;
    }).terrainByHex.get(hexId)!;
    render({ ui: { pendingBuildingId: 2, aimPlotHexId: 210 },
        placeableHexIds: placeable, unlockedPlotHexIds, plotRows: 20, plotCols: 20 });

    // 填充：可放区与足迹两档绿，未解锁格仍暗色。
    assert.equal(terrain(209).color, skinColors.plotArea, '可放区六边形绿填充');
    assert.equal(terrain(0).color, skinColors.plotLocked, '未解锁格保持暗色');
    const footprint = bigMapFootprintHexIds(20, 20, 3, 210);
    assert.equal(terrain(footprint[0]).color, skinColors.plotFootprint, '足迹格更实的绿填充');

    // 描边：每个 placeOk 格三层（外 2px 淡绿发光 / 主边 2px 绿 / 内 1.5px 淡绿发光），其余单条。
    assert.equal(layer.strokes, placeable.length * 3 + (emptyIds.length - placeable.length));

    const outerIndexes: number[] = [];
    layer.strokeCalls.forEach((call, index) => {
        if (call.color === skinColors.placeGlowOuter) outerIndexes.push(index);
    });
    assert.equal(outerIndexes.length, placeable.length, '每个可放格都有外侧发光');
    for (const index of outerIndexes) {
        const group = layer.strokeCalls.slice(index, index + 3);
        assert.deepEqual(group.map((call) => call.color),
            [skinColors.placeGlowOuter, skinColors.placeOk, skinColors.placeGlowInner],
            '外发光 → 绿主边 → 内发光');
        assert.deepEqual(group.map((call) => call.lineWidth), [2, 2, 1.5],
            '内外发光 1~2px，主边 2px');
    }
    const bad = layer.strokeCalls.filter((call) => call.color === skinColors.placeBad);
    assert.equal(bad.length, 1, '不可放格仍单条红边');
    const locked = layer.strokeCalls.filter((call) => call.color === skinColors.placeLocked);
    assert.equal(locked.length, lockedIds.length, '未解锁格仍单条灰边');
});

test('普通点击选中空地：绿色六边形填充 + 内外 1~2px 淡绿发光，不再画黑边', () => {
    const { view, render, skinColors } = harness();
    const layer = (view as unknown as { selectionLayer: Graphics }).selectionLayer;
    const terrain = (hexId: number) => (view as unknown as {
        terrainByHex: Map<number, { node: { active: boolean }; color: unknown }>;
    }).terrainByHex.get(hexId)!;
    const glow = (view.plotViews.get(209) as unknown as {
        glow: { node: { active: boolean }; color: unknown };
    }).glow;

    render({ ui: { selectedPlotHexId: 209, pendingBuildingId: 0 } });
    assert.equal(terrain(209).node.active, true, '选中格点亮绿色六边形地皮');
    assert.equal(terrain(209).color, skinColors.plotFootprint, '选中格为统一绿填充');
    assert.equal(terrain(208).node.active, false, '未选中格仍隐藏，不铺满屏幕');
    assert.equal(layer.strokes, 3, '选中格只画三层绿边');
    assert.deepEqual(layer.strokeCalls.map((call) => call.color),
        [skinColors.placeGlowOuter, skinColors.placeOk, skinColors.placeGlowInner],
        '外淡绿发光 → 绿主边 → 内淡绿发光，无黑色双环');
    assert.deepEqual(layer.strokeCalls.map((call) => call.lineWidth), [2, 2, 1.5]);
    assert.equal(glow.node.active, true);
    assert.equal(glow.color, skinColors.glowFill, '底光改为绿色');

    render({ ui: { selectedPlotHexId: -1, pendingBuildingId: 0 } });
    assert.equal(terrain(209).node.active, false, '取消选中后收回地皮');
    assert.equal(layer.strokes, 0);
    assert.equal(layer.enabled, false);
});

test('建筑视觉缩放 visualScale 只放大图标绘制，不改占格数', () => {
    // 主城配 visualScale=1.5，图标应比 1.0 时更大；占格足迹（footprint）不受影响。
    const normal = harness({ buildingConfigs: new Map([[1, { canMove: true, visualScale: 1 }]]) });
    const scaled = harness({ buildingConfigs: new Map([[1, { canMove: true, visualScale: 1.5 }]]) });
    const iconSize = (view: IView) => {
        const icon = view.plotViews.get(210)!.icon.node;
        return icon.getComponent(Transform)!;
    };
    normal.view.focusOn(210);
    scaled.view.focusOn(210);
    const base = iconSize(normal.view);
    const big = iconSize(scaled.view);
    assert.ok(big.width > base.width, 'visualScale=1.5 的图标应比 1.0 宽');
    assert.ok(Math.abs(big.width / base.width - 1.5) < 0.01, '宽度应按 1.5 倍放大');
    assert.ok(Math.abs(big.height / base.height - 1.5) < 0.01, '高度应按 1.5 倍放大');
    // 占格数来自配置 occupyHex，与视觉缩放无关；足迹仍是原样。
    assert.equal(normal.view.layout.points.size, scaled.view.layout.points.size);
});

test('缩放后点击资源图标仍能收取，拖动到图标松手不误收取', () => {
    const { view, harvests, taps } = harness();
    view.zoomBy(1.2);
    view.focusOn(210);
    const icon = view.plotViews.get(210)!.resource.node;
    const point = view.layout.points.get(210)!;
    const x = (point.x + icon.position.x) * view.camera.zoom + view.camera.x;
    const y = (point.y + icon.position.y) * view.camera.zoom + view.camera.y;
    view.onTouchStart(touch(x, y)); view.onTouchEnd(touch(x, y));
    assert.deepEqual(harvests, [7]);
    assert.equal(taps.length, 0);
    view.onTouchStart(touch(x - 30, y)); view.onTouchMove(touch(x, y)); view.onTouchEnd(touch(x, y));
    assert.deepEqual(harvests, [7]);
});

test('拖动、缩放及取消不触发建筑选择，普通点击仍准确拾取', () => {
    const { view, taps, harvests } = harness();
    view.onTouchStart(touch(0, 0)); view.onTouchMove(touch(60, 0)); view.onTouchEnd(touch(60, 0));
    assert.equal(taps.length, 0); assert.equal(harvests.length, 0);
    view.onTouchStart(touch(0, 0)); view.onTouchMove(touch(10, 0, 2)); view.onTouchEnd(touch(10, 0));
    assert.equal(taps.length, 0);
    view.onTouchStart(touch(0, 0)); view.onTouchCancel(); view.onTouchEnd(touch(0, 0));
    assert.equal(taps.length, 0);
    view.focusOn(210);
    view.onTouchStart(touch(0, 0)); view.onTouchEnd(touch(0, 0));
    assert.deepEqual(taps, [210]);
});

test('销毁时不访问已销毁的 viewport，清空展示数据与槽位', () => {
    const { view } = harness();
    const viewport = (view as unknown as { viewport: Transform }).viewport;
    const node = viewport.node;
    // 引擎 Node._onPreDestroyBase 的顺序是「eventProcessor → 子节点 → 自身组件」，
    // 走到 onDestroy 时 viewport 已被 _destruct 清空成 { node: null }。
    viewport.node = null as unknown as MockNode;
    (viewport as unknown as { destroyed: boolean }).destroyed = true;
    assert.doesNotThrow(() => (view as unknown as { onDestroy(): void }).onDestroy());
    assert.equal(node.targetOffCount, 0);
    assert.equal(view.plotViews.size, 0);
    const state = view as unknown as { data: unknown; art: unknown };
    assert.equal(state.data, null);
    assert.equal(state.art, null);
});

test('重复构建与禁用再启用不重复绑定或移除 viewport 监听', () => {
    const { view, cells } = harness();
    const viewport = (view as unknown as { viewport: Transform }).viewport;
    assert.equal(viewport.node.onCount, 5);
    view.build(bigMapViewStateFixture({ plots: cells, mainBuildingId: 1 }), 720, 900);
    view.onTouchStart(touch(0, 0));
    view.onDisable();
    assert.equal(viewport.node.onCount, 5);
    assert.equal(viewport.node.targetOffCount, 0);
    assert.equal((view as unknown as { dragStart: Vec | null }).dragStart, null);
});

// 长按手势专用：取某格建筑 icon 的屏幕坐标（含相机 zoom / 偏移）。
const iconScreenOf = (view: IView, hexId: number) => {
    const iconNode = view.plotViews.get(hexId)!.icon.node;
    const point = view.layout.points.get(hexId)!;
    return {
        x: (point.x + iconNode.position.x) * view.camera.zoom + view.camera.x,
        y: (point.y + iconNode.position.y) * view.camera.zoom + view.camera.y,
    };
};
const stepView = (view: IView, dt: number) =>
    (view as unknown as { update(dt: number): void }).update(dt);

test('移建松手后模型和足迹保留到确认，退出后清除', () => {
    const h = harness({ buildingConfigs: new Map([[1, { canMove: true, occupyHex: 3 }]]), moveableHexIds: [211] });
    const state = h.view as unknown as { plotGhost: Sprite; terrainByHex: Map<number, Sprite> };
    h.render({ ui: { pendingMoveInstanceId: 7, aimPlotHexId: 211, selectedPlotHexId: 210 } });
    assert.equal(state.plotGhost.node.active, true);
    assert.equal(state.plotGhost.node.position.x, h.view.layout.points.get(211).x);
    const footprint = bigMapFootprintHexIds(20, 20, 3, 211);
    for (const id of footprint) {
        assert.equal(state.terrainByHex.get(id).color, state.terrainByHex.get(211).color);
    }
    assert.notEqual(state.terrainByHex.get(211).color, state.terrainByHex.get(0).color);
    h.render({ ui: { pendingMoveInstanceId: 0, aimPlotHexId: -1 } });
    assert.equal(state.plotGhost.node.active, false);
    assert.equal(state.terrainByHex.get(211).node.active, false);
});

test('按住可移动建筑不动 0.4s 触发移建，原格松手不移动', () => {
    const h = harness({ buildingConfigs: new Map([[1, { canMove: true }]]) });
    h.view.focusOn(210);
    const p = iconScreenOf(h.view, 210);
    h.view.onTouchStart(touch(p.x, p.y));
    assert.deepEqual(h.moveBegins, []);
    stepView(h.view, 0.2);
    assert.deepEqual(h.moveBegins, [], '不到 0.4s 不触发');
    stepView(h.view, 0.2);
    assert.deepEqual(h.moveBegins, [7]);
    const ghost = (h.view as unknown as { plotGhost: Sprite }).plotGhost;
    assert.equal(ghost.node.active, true, '触发后应显示跟手 ghost');
    // 松手只把落点交给控制器（`aimPlotHexId`）；「拖回原格 = 取消」由控制器判，视图不再自己拦。
    h.view.onTouchEnd(touch(p.x, p.y));
    assert.deepEqual(h.taps, [210], '拖回原格只上报落点，不自己发起 / 拦下落位');
});

test('0.4s 内移动超 12px 仲裁为平移镜头，不触发移建', () => {
    const h = harness({ buildingConfigs: new Map([[1, { canMove: true }]]) });
    h.view.focusOn(210);
    const p = iconScreenOf(h.view, 210);
    h.view.onTouchStart(touch(p.x, p.y));
    h.view.onTouchMove(touch(p.x + 60, p.y));
    stepView(h.view, 0.5);
    assert.deepEqual(h.moveBegins, []);
    h.view.onTouchEnd(touch(p.x + 60, p.y));
    assert.deepEqual(h.taps, []);
});

test('短按松手仍是普通点选，不误触发移建', () => {
    const h = harness({ buildingConfigs: new Map([[1, { canMove: true }]]) });
    h.view.focusOn(210);
    const p = iconScreenOf(h.view, 210);
    h.view.onTouchStart(touch(p.x, p.y));
    stepView(h.view, 0.2);
    h.view.onTouchEnd(touch(p.x, p.y));
    assert.deepEqual(h.moveBegins, []);
    assert.deepEqual(h.taps, [210]);
});

test('canMove=false 的钉死建筑，长按不触发移建', () => {
    const h = harness({ buildingConfigs: new Map([[1, { canMove: false }]]) });
    h.view.focusOn(210);
    const p = iconScreenOf(h.view, 210);
    h.view.onTouchStart(touch(p.x, p.y));
    stepView(h.view, 0.5);
    assert.deepEqual(h.moveBegins, []);
});

test('双指缩放介入立刻取消长按，不触发移建', () => {
    const h = harness({ buildingConfigs: new Map([[1, { canMove: true }]]) });
    h.view.focusOn(210);
    const p = iconScreenOf(h.view, 210);
    h.view.onTouchStart(touch(p.x, p.y));
    h.view.onTouchMove(touch(p.x, p.y, 2));
    stepView(h.view, 0.5);
    assert.deepEqual(h.moveBegins, []);
});

test('长按触发后拖到合法落点松手，发 plotTap 走 requestMove', () => {
    const h = harness({ buildingConfigs: new Map([[1, { canMove: true }]]), moveableHexIds: [209] });
    h.view.focusOn(210);
    const p = iconScreenOf(h.view, 210);
    h.view.onTouchStart(touch(p.x, p.y));
    stepView(h.view, 0.4);
    assert.deepEqual(h.moveBegins, [7]);
    const targetPoint = h.view.layout.points.get(209)!;
    const tx = targetPoint.x * h.view.camera.zoom + h.view.camera.x;
    const ty = targetPoint.y * h.view.camera.zoom + h.view.camera.y;
    h.view.onTouchMove(touch(tx, ty));
    h.view.onTouchEnd(touch(tx, ty));
    assert.deepEqual(h.taps, [209]);
});
