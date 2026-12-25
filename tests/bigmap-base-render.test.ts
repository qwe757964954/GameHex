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
import * as baseGeometry from '../assets/script/app/bigmap/view/BigMapBasePresentation';
import * as worldGeometry from '../assets/script/app/bigmap/view/BigMapWorldLayout';
import * as presentationText from '../assets/script/app/bigmap/view/BigMapPresentationText';
import { bigMapPlotFootprintHexIds } from '../assets/script/app/bigmap/application/BigMapViewState';

function buildBase() {
    class Color {
        static WHITE = new Color(255, 255, 255, 255);
        constructor(public r = 255, public g = 255, public b = 255, public a = 255) {}
    }
    class Transform {
        width = 0; height = 0;
        setContentSize(width: number, height: number) { this.width = width; this.height = height; }
    }
    class Graphics {
        fillCount = 0;
        /** 每次 `rect(x, y, w, h)` 的实参：进度条几何断言要靠它（只记形状，不记颜色）。 */
        rects: number[][] = [];
        clear() { this.fillCount = 0; this.rects = []; }
        rect(x: number, y: number, w: number, h: number) { this.rects.push([x, y, w, h]); }
        fill() { this.fillCount++; }
        ellipse() {} moveTo() {} lineTo() {} close() {} stroke() {}
    }
    class Sprite { static SizeMode = { RAW: 2, CUSTOM: 0 }; static Type = { SLICED: 1 }; }
    class Label { static HorizontalAlign = { CENTER: 1 }; static Overflow = { SHRINK: 2 }; }
    class Mask { static Type = { GRAPHICS_RECT: 0 }; }
    class FakeNode {
        static EventType = { TOUCH_END: 'touch-end' };
        parent: FakeNode | null = null;
        children: FakeNode[] = [];
        active = true;
        position = { x: 0, y: 0 };
        scale = { x: 1, y: 1 };
        components = new Map<unknown, object>();
        constructor(public name = '') { this.addComponent(Transform); }
        addComponent<T extends object>(Type: new () => T): T {
            const component = Object.assign(new Type(), { node: this });
            this.components.set(Type, component);
            return component;
        }
        getComponent(type: unknown) { return this.components.get(type); }
        setParent(parent: FakeNode) { this.parent = parent; parent.children.push(this); }
        setPosition(x: number, y: number) { this.position = { x, y }; }
        setScale(x: number, y: number) { this.scale = { x, y }; }
        setSiblingIndex(index: number) {
            const children = this.parent?.children;
            if (!children) return;
            children.splice(children.indexOf(this), 1); children.splice(index, 0, this);
        }
        getSiblingIndex() { return this.parent ? this.parent.children.indexOf(this) : 0; }
        targetOff() {}
        destroy() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); }
        destroyAllChildren() { this.children = []; }
        on() {}
    }
    let instantiate: (template: object) => object;
    class Component { node = new FakeNode('Base'); }
    const createNode = (name: string, parent: FakeNode) => {
        const node = new FakeNode(name); node.setParent(parent); return node;
    };
    const skinColors = {
        cyan: Color.WHITE, text: Color.WHITE, gold: Color.WHITE, dark: Color.WHITE,
        placeOk: Color.WHITE, placeGlowOuter: Color.WHITE, placeGlowInner: Color.WHITE, placeBad: Color.WHITE,
        placeLocked: Color.WHITE, plotArea: Color.WHITE, plotFootprint: Color.WHITE, plotLocked: Color.WHITE,
        glowFill: Color.WHITE, ringUnder: Color.WHITE, ringDone: Color.WHITE, ringUrgent: Color.WHITE,
    };
    const skinModule = loadTsModule<{
        BIGMAP_SKIN_COLORS: typeof skinColors;
        requireBigMapTransform: (node: FakeNode) => Transform;
        fitBigMapSprite: (...args: unknown[]) => void;
        fitBigMapPlotIcon: (...args: unknown[]) => number;
    }>(
        'assets/script/app/bigmap/view/BigMapSkin.ts',
        { modules: {
            cc: { Node: FakeNode, Sprite, SpriteFrame: class {}, UITransform: Transform },
            '/BigMapTheme': { BIGMAP_DOCK_COLORS: {}, BIGMAP_HUD_COLORS: {}, BIGMAP_SKIN_COLORS: skinColors },
        } },
    );
    assert.deepEqual(skinModule.unresolved, []);
    const skin = {
        ...skinModule.exports,
        createBigMapSprite: (name: string, parent: FakeNode) => createNode(name, parent).addComponent(Sprite),
    };
    const plotModule = loadTsModule<{ BigMapBasePlot: new () => object }>(
        'assets/script/app/bigmap/view/BigMapBasePlot.ts',
        { modules: {
            cc: { _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {} }, Component, Label, Sprite, UITransform: Transform },
            '/BigMapSkin': skin,
            '/BigMapPresentationText': presentationText,
        } },
    );
    assert.deepEqual(plotModule.unresolved, []);
    const Plot = plotModule.exports.BigMapBasePlot;
    const exports: Record<string, unknown> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/bigmap/view/BigMapBaseView.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, { exports, require(name: string) {
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/BigMapEvents')) return mvcEvents;
        if (name === 'cc') return { _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {} }, instantiate: (template: object) => instantiate(template),
            Component, Color, Graphics, Sprite, Label, Mask, Node: FakeNode, UITransform: Transform };
        if (name === './BigMapBasePlot') return { BigMapBasePlot: Plot };
        if (name.endsWith('/BigMapViewState')) return { bigMapPlotFootprintHexIds };
        if (name === './BigMapBasePresentation') return baseGeometry;
        if (name === './BigMapWorldLayout') return worldGeometry;
        if (name === './BigMapSkin') return skin;
        if (name === './BigMapTheme') return { BIGMAP_COLORS: { text: Color.WHITE }, createUiNode: createNode,
            createLabel: (parent: FakeNode) => createNode('Label', parent).addComponent(Label) };
        // 几何 / 格式化纯函数用真实实现（`bigMapHexCorners`、`buildBigMapProgressPolyline`）：
        // 在 mock 里抄一份的话，真实实现改了这里仍然绿。
        if (name === './BigMapPresentationText') return presentationText;
        return { BIGMAP_PRESENTATION_TEXT: { emptyPlot: '空地' } };
    } });
    interface ISprite { node: FakeNode; spriteFrame: object | null; color: Color; sizeMode: number; trim: boolean }
    interface ISlot {
        node: FakeNode;
        glow: ISprite;
        progressRing: ISprite;
        progressFill: ISprite;
        icon: ISprite;
        badge: ISprite;
        nameLabel: { node: FakeNode; string: string; color: Color };
        status: { node: FakeNode; string: string; color: Color };
        resource: ISprite;
        resetRenderCache(): void;
        iconTop(): number;
        render(input: Record<string, unknown>): void;
    }
    const View = exports.BigMapBaseView as new () => {
        node: FakeNode;
        build(data: object, width: number, height: number): void;
        render(data: object): void;
        resize(width: number, height: number): void;
        setArt(art: object): void;
        layout: baseGeometry.IBigMapBaseLayout; plotViews: Map<number, ISlot>; content: FakeNode; background: ISprite;
    };
    const cells = Array.from({ length: 9 }, (_, hexId) => ({
        hexId, row: Math.floor(hexId / 3), column: hexId % 3,
        buildingId: hexId === 4 ? 71001 : 0, slot: hexId === 4 ? 'building' : 'empty',
        level: 1, stored: 0, remainSeconds: 0,
    }));
    const view = new View();
    const fixture = bigMapPrefabFixture({ 'cc.Node': FakeNode, 'cc.UITransform': Transform,
        'cc.Sprite': Sprite, 'cc.Graphics': Graphics, 'cc.Label': Label, BigMapBasePlot: Plot });
    instantiate = fixture.instantiate;
    view.node = fixture.findNode('BaseView');
    Object.assign(view, [...view.node.components.values()].find((item: object) => 'plotTemplate' in item));
    view.build(bigMapViewStateFixture({ plots: cells, world: { seed: 2718 }, mainBuildingId: 71001 }), 720, 900);
    const ground = { rect: { width: 147, height: 96 }, offset: { x: 0, y: 0 } };
    const art = { ground, groundVariants: [ground], baseBackground: null,
        buildings: new Map(), resources: new Map(), ui: new Map([['plot', { rect: { width: 397, height: 301 } }]]) };
    const render = (fields: Record<string, unknown> = {}): void => {
        view.render(bigMapViewStateFixture({ plots: cells, world: { seed: 2718 }, mainBuildingId: 71001, ...fields }));
    };
    const select = (hexId: number): void => render({ ui: { selectedPlotHexId: hexId } });
    return { view, art, ground, cells, render, select, Transform, Plot };
}

test('单格建筑图标按格高撑满：换一张图不会变小也不会偏出格子', () => {
    const h = buildBase();
    // 212×212 的新美术图：正方形，内容四周留白。
    const building = { rect: { width: 212, height: 212 }, originalSize: { width: 212, height: 212 }, offset: { x: 0, y: 0 } };
    h.view.setArt({ ...h.art, buildings: new Map([[71001, building]]) });
    const slot = h.view.plotViews.get(4) as unknown as { icon: { node: InstanceType<typeof h.Transform> & { scale: { x: number }; position: { x: number } } } };
    const iconNode = slot.icon.node as unknown as {
        getComponent: (t: unknown) => { width: number; height: number };
        scale: { x: number }; position: { x: number };
    };
    const transform = iconNode.getComponent(h.Transform);
    const expected = h.view.layout.tileHeight;
    assert.ok(Math.abs(transform.height - expected) < 0.5,
        `图标高 ${transform.height} 应 ≈ ${expected}（格子高 ${h.view.layout.tileHeight}）`);
    assert.ok(Math.abs(transform.width - expected) < 0.5, '正方形图：宽应等于高');
    // 关键：尺寸走 contentSize，不靠 scale —— 靠 scale 时换图（212 / 279）就会漂。
    assert.equal(iconNode.scale.x, 1, '不应再用 setScale 缩放图标');
    assert.equal(iconNode.position.x, 0, '必须水平居中');
});

test('三格主城只画一栋，模型按足迹居中，迁移后覆盖格不残留旧图', () => {
    const h = buildBase();
    const building = { rect: { width: 212, height: 212 } };
    h.view.setArt({ ...h.art, buildings: new Map([[71001, building]]) });
    const footprintHexIds = [4, 1, 7];
    for (const anchorHexId of [4, 1]) {
        const plots = h.cells.map(cell => footprintHexIds.includes(cell.hexId)
            ? { ...cell, buildingId: 71001, slot: 'building', anchorHexId, footprintHexIds } : cell);
        h.render({ plots, ui: { selectedPlotHexId: anchorHexId } });
        const points = footprintHexIds.map(id => h.view.layout.points.get(id));
        const centerX = points.reduce((sum, p) => sum + p.x, 0) / points.length;
        for (const id of footprintHexIds) {
            const slot = h.view.plotViews.get(id) as unknown as { icon: { node: FakeNode }; nameLabel: { node: FakeNode } };
            assert.equal(slot.icon.node.active, id === anchorHexId);
            assert.equal(slot.nameLabel.node.active, id === anchorHexId);
            if (id !== anchorHexId) continue;
            const size = slot.icon.node.getComponent(h.Transform);
            assert.ok(size.height > h.view.layout.tileHeight && size.height <= 2 * h.view.layout.tileHeight);
            assert.ok(Math.abs(slot.icon.node.position.x + h.view.layout.points.get(id).x - centerX) < 0.01);
        }
    }
});

test('建造倒计时画成建筑下方的横条：条顶距建筑图底边 2px，宽度按足迹', () => {
    const h = buildBase();
    const building = { rect: { width: 212, height: 212 }, originalSize: { width: 212, height: 212 }, offset: { x: 0, y: 0 } };
    h.view.setArt({ ...h.art, buildings: new Map([[71001, building]]) });
    // 主城那格进入在建：进度 40%、还剩 30s。
    const constructing = h.cells.map((cell: Record<string, unknown>) => (
        cell.hexId === 4 ? { ...cell, slot: 'constructing', progress: 0.4, remainSeconds: 30 } : cell
    ));
    h.render({ plots: constructing });
    const slot = h.view.plotViews.get(4) as unknown as {
        progressRing: { node: { active: boolean; position: { y: number }; getComponent: (t: unknown) => { width: number; height: number } } };
        progressFill: { node: { active: boolean; getComponent: (t: unknown) => { width: number; height: number } } } | null;
        icon: { node: { position: { y: number }; getComponent: (t: unknown) => { height: number } } };
    };
    assert.equal(slot.progressRing.node.active, true, '在建地块进度条底槽必须显示');
    assert.ok(slot.progressFill && slot.progressFill.node.active, '在建地块进度条填充段必须显示');
    const underTf = slot.progressRing.node.getComponent(h.Transform);
    const fillTf = slot.progressFill!.node.getComponent(h.Transform);
    assert.ok(Math.abs(fillTf.width - underTf.width * 0.4) < 0.01, '已完成段宽度 = 底槽 × 进度');
    const iconNode = slot.icon.node;
    const iconHeight = iconNode.getComponent(h.Transform).height;
    const iconBottom = iconNode.position.y - iconHeight / 2;
    const barTop = slot.progressRing.node.position.y + underTf.height / 2;
    assert.ok(Math.abs(barTop - (iconBottom - 2)) < 0.01,
        `条顶应距建筑图底边 2px（条顶 ${barTop} / 图底 ${iconBottom}）`);
    assert.ok(Math.abs(underTf.width - h.view.layout.tileWidth * 0.7) < 0.01, '单格建筑按格宽 70% 出条');
});

test('基地使用一张连续背景，选择和调整窗口不恢复旧地面贴片', () => {
    const h = buildBase();
    const background = { rect: { width: 2048, height: 2048 }, originalSize: { width: 2048, height: 2048 } };
    h.view.setArt({ ...h.art, tiledBackground: background });
    h.select(4);
    for (const [width, height] of [[720, 900], [390, 600], [720, 900]]) {
        h.view.resize(width, height);
        assert.equal(h.view.background.spriteFrame, background);
        assert.equal(h.view.background.sizeMode, 0);
        assert.equal(h.view.background.trim, false);
        const transform = h.view.background.node.getComponent(h.Transform) as InstanceType<typeof h.Transform>;
        assert.ok(transform.width >= h.view.layout.mapSize && transform.width >= width);
        assert.ok(transform.height >= h.view.layout.mapSize && transform.height >= height);
        for (const slot of h.view.plotViews.values()) {
            assert.equal(slot.node.children.some((node) => node.name === 'Foundation'), false);
        }
    }
});

test('基地页在平铺沙地之上叠一张整幅主基地图，缺图就只留沙地', () => {
    const h = buildBase();
    const world = { name: 'bigMapBG' };
    const base = { name: 'baseMapBG' };
    // 2026-11-27 用户口径：「大地图--基地页面的背景图使用【主基地地图】」。
    // 两层分工：`background` 是无缝沙地（铺 bgSize、跟相机平移），`baseMap` 是整幅构图（SIMPLE、只铺 mapSize）。
    // 整幅图绝不能 TILED —— 四个角的废弃车/仙人掌会重复四份。
    h.view.setArt({ ...h.art, tiledBackground: world, baseBackground: base });
    assert.equal(h.view.baseMap.spriteFrame, base, '基地页要用整幅主基地图');
    assert.equal(h.view.baseMap.node.active, true);
    assert.equal(h.view.background.spriteFrame, world, '平铺沙地仍要留着兜住整幅图之外的镜头范围');
    assert.equal(h.view.background.node.active, true);
    // 整幅图缺失（图没进包 / 被重新导成 texture）时只是少一层装饰，不能连沙地一起黑掉。
    h.view.setArt({ ...h.art, tiledBackground: world, baseBackground: null });
    assert.equal(h.view.baseMap.node.active, false, '缺整幅图就藏掉该层');
    assert.equal(h.view.background.spriteFrame, world, '专用底图缺失必须回退 bigMapBG，而不是空着');
    assert.equal(h.view.background.node.active, true);
});

test('连续背景始终画在建筑层下方，建筑按纵向位置排序', () => {
    const h = buildBase();
    const slots = [...h.view.plotViews.values()];
    const parent = slots[0].node.parent;
    assert.ok(parent);
    assert.equal(parent.parent, h.view.content);
    assert.ok(h.view.content.children.indexOf(h.view.background.node) < h.view.content.children.indexOf(parent));
    for (const [width, height] of [[720, 900], [390, 600], [720, 900]]) {
        h.view.resize(width, height);
        assert.deepEqual(parent.children.map((node) => Number(node.name.slice(5))), h.view.layout.paintOrder);
    }
});

test('名字牌只在选中时出现：无底板、两行「名称 / 等级N」', () => {
    const h = buildBase();
    // 212×212 的新美术图：正方形。
    const building = { rect: { width: 212, height: 212 }, originalSize: { width: 212, height: 212 }, offset: { x: 0, y: 0 } };
    h.view.setArt({ ...h.art, buildings: new Map([[71001, building]]) });
    const slot = h.view.plotViews.get(4) as unknown as {
        nameLabel: { node: { active: boolean }; string: string };
        badge: { node: { active: boolean } };
    };
    // 未选中：什么都不挂（2026-11-11 用户口径：平时不要那圈黑底文字）。
    h.select(-1);
    assert.equal(slot.nameLabel.node.active, false, '未选中时名字牌不应显示');
    assert.equal(slot.badge.node.active, false, '底板不该显示');
    // 选中：两行「名称 / 等级N」，仍然没有底板。
    h.select(4);
    assert.equal(slot.nameLabel.node.active, true, '选中时必须显示名称等级');
    assert.match(slot.nameLabel.string, /\n等级\d+$/, '应为「名称\\n等级N」两行');
    assert.equal(slot.badge.node.active, false, '底板永不再显示（参考图无底板）');
});

test('建造中的格用这座建筑自己的图，不再退回通用脚手架', () => {
    const h = buildBase();
    const building = { rect: { width: 212, height: 212 }, originalSize: { width: 212, height: 212 }, offset: { x: 0, y: 0 } };
    h.view.setArt({ ...h.art, buildings: new Map([[71001, building]]) });
    // 4 号格改成「建造中」：`plotCells` 已从队列补出建筑身份，视图直接用 `cell.buildingId`。
    h.render({ plots: h.cells.map((cell) => (cell.hexId === 4
        ? { ...cell, slot: 'constructing', buildingId: 71001, name: '粮食田' } : cell)) });
    const slot = h.view.plotViews.get(4) as unknown as { icon: { spriteFrame: unknown } };
    assert.equal(slot.icon.spriteFrame, building, '在建也要用这座建筑自己的图（不要通用脚手架）');
});

test('地块模板层级与名字牌描边由 prefab 数据保证，视图槽位直接持有 BigMapBasePlot 组件', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/bigmap/ui/BigMapPage.prefab', 'utf8')) as Array<Record<string, any>>;
    const plotIndex = prefab.findIndex((item) => item.__type__ === 'cc.Node' && item._name === 'PlotTemplate');
    assert.ok(plotIndex >= 0, 'prefab 应包含 PlotTemplate');
    const childIds = (prefab[plotIndex]._children as Array<{ __id__: number }>).map((child) => child.__id__);
    assert.deepEqual(childIds.map((id) => prefab[id]._name as string),
        ['Selection', 'Glow', 'Building', 'ProgressRing', 'Nameplate', 'BuildingName', 'Status', 'Harvest']);
    const nameIndex = childIds.find((id) => prefab[id]._name === 'BuildingName');
    assert.ok(nameIndex !== undefined);
    const label = (prefab[nameIndex]._components as Array<{ __id__: number }>)
        .map((component) => prefab[component.__id__])
        .find((component) => component.__type__ === 'cc.Label');
    assert.ok(label, 'BuildingName 应挂 cc.Label');
    assert.equal(label._enableOutline, true, '名字牌描边必须在 prefab 打开');
    assert.equal(label._outlineWidth, 2);
    assert.deepEqual(label._outlineColor, { __type__: 'cc.Color', r: 34, g: 30, b: 24, a: 255 });
    const h = buildBase();
    assert.ok(h.view.plotViews.get(4) instanceof h.Plot, '视图槽位应直接持有 BigMapBasePlot 组件');
});

test('建造首帧 progress=0 且 remainSeconds>0 时仍显示进度底槽并隐藏填充段', () => {
    const h = buildBase();
    const building = { rect: { width: 212, height: 212 }, originalSize: { width: 212, height: 212 }, offset: { x: 0, y: 0 } };
    h.view.setArt({ ...h.art, buildings: new Map([[71001, building]]) });
    const constructing = h.cells.map((cell) => (
        cell.hexId === 4 ? { ...cell, slot: 'constructing', progress: 0, remainSeconds: 30 } : cell
    ));
    h.render({ plots: constructing });
    const slot = h.view.plotViews.get(4)!;
    assert.equal(slot.progressRing.node.active, true, '首帧 progress=0 时底槽仍需显示');
    assert.equal(slot.progressFill.node.active, false, '首帧 progress=0 时填充段应隐藏');
    assert.equal(slot.status.node.active, true, '首帧倒计时文案应显示');
    assert.equal(slot.status.string, '00:30');
});

test('BigMapBasePlot 渲染幂等：art 晚到、footprint 变化与重置后取消选中都不留脏状态', () => {
    const h = buildBase();
    const slot = h.view.plotViews.get(4)!;
    const baseCell = {
        hexId: 4, row: 1, column: 1, instanceId: 1, anchorHexId: 4, footprintHexIds: [4],
        buildingId: 71001, name: '主城', resType: 'coin', level: 2, stored: 15,
        slot: 'building', remainSeconds: 0, progress: 0,
    };
    const renderDirect = (overrides: Record<string, unknown> = {}) => {
        slot.render({
            cell: baseCell,
            mainBuildingId: 71001,
            art: null,
            x: 0,
            y: 0,
            tileWidth: h.view.layout.tileWidth,
            tileHeight: h.view.layout.tileHeight,
            layoutScale: 1,
            visualScale: 1,
            footprint: null,
            selected: false,
            showName: true,
            ...overrides,
        });
    };

    // 先以 art=null 渲染，再直接传入新 art（不调用 resetRenderCache），图标和资源气泡必须刷新。
    renderDirect({ art: null, selected: true });
    assert.equal(slot.icon.node.active, false);
    assert.equal(slot.resource.node.active, false);
    assert.equal(slot.glow.node.active, true);

    const building = { rect: { width: 200, height: 200 }, originalSize: { width: 200, height: 200 }, offset: { x: 0, y: 0 } };
    const coin = { rect: { width: 64, height: 64 }, originalSize: { width: 64, height: 64 }, offset: { x: 0, y: 0 } };
    const loadedArt = { ...h.art, buildings: new Map([[71001, building]]), resources: new Map([['coin', coin]]) };
    renderDirect({ art: loadedArt, selected: true });
    assert.equal(slot.icon.spriteFrame, building, 'art 晚到无需 resetRenderCache 也应刷新建筑图');
    assert.equal(slot.icon.node.active, true);
    assert.equal(slot.resource.spriteFrame, coin, 'art 晚到无需 resetRenderCache 也应刷新资源图');
    assert.equal(slot.resource.node.active, true);

    // footprint 变更无需 resetRenderCache 也应更新建筑位置。
    renderDirect({ art: loadedArt, footprint: { centerX: 24, centerY: 12, width: 200, height: 140 }, selected: true });
    assert.equal(slot.icon.node.position.x, 24);

    // 重置缓存后再以 selected=false 渲染，底光必须熄灭（不能与未初始化哨兵冲突）。
    slot.resetRenderCache();
    renderDirect({ art: loadedArt, selected: false });
    assert.equal(slot.glow.node.active, false, 'resetRenderCache 后取消选中必须关闭底光');

    // 变为空地后 iconTop 立即归零，且 mainBuildingId=0 时空地不误挂 home 图。
    assert.ok(slot.iconTop() > 0);
    renderDirect({
        cell: { ...baseCell, slot: 'empty', buildingId: 0, stored: 0, resType: null },
        mainBuildingId: 0,
        art: { ...loadedArt, home: building },
        selected: false,
    });
    assert.equal(slot.icon.node.active, false);
    assert.equal(slot.icon.spriteFrame, null);
    assert.equal(slot.iconTop(), 0, '空地 iconTop 必须归零，不残留旧建筑高度');
});

test('有可收取产出的建筑在选中态下，图标、名字牌、状态文案与资源气泡纵向互不重叠', () => {
    const h = buildBase();
    const building = { rect: { width: 200, height: 200 }, originalSize: { width: 200, height: 200 }, offset: { x: 0, y: 0 } };
    const coin = { rect: { width: 64, height: 64 }, originalSize: { width: 64, height: 64 }, offset: { x: 0, y: 0 } };
    h.view.setArt({ ...h.art, buildings: new Map([[71001, building]]), resources: new Map([['coin', coin]]) });
    const plots = h.cells.map((cell) => (
        cell.hexId === 4
            ? { ...cell, name: '粮食田', level: 2, stored: 30, resType: 'coin', remainSeconds: 0, progress: 0 }
            : cell
    ));
    h.render({ plots, ui: { selectedPlotHexId: 4 } });
    const slot = h.view.plotViews.get(4)!;
    assert.equal(slot.icon.node.active, true);
    assert.equal(slot.nameLabel.node.active, true);
    assert.equal(slot.status.node.active, true);
    assert.equal(slot.resource.node.active, true);

    const iconHeight = slot.icon.node.getComponent(h.Transform)!.height;
    const nameHeight = slot.nameLabel.node.getComponent(h.Transform)!.height * slot.nameLabel.node.scale.y;
    const statusHeight = slot.status.node.getComponent(h.Transform)!.height * slot.status.node.scale.y;
    const resourceHeight = 26;

    const iconTop = slot.icon.node.position.y + iconHeight / 2;
    const nameBottom = slot.nameLabel.node.position.y - nameHeight / 2;
    const nameTop = slot.nameLabel.node.position.y + nameHeight / 2;
    const statusBottom = slot.status.node.position.y - statusHeight / 2;
    const statusTop = slot.status.node.position.y + statusHeight / 2;
    const resourceBottom = slot.resource.node.position.y - resourceHeight / 2;

    assert.ok(nameBottom > iconTop, `名字牌下沿 ${nameBottom} 应高于图标顶沿 ${iconTop}`);
    assert.ok(statusBottom > nameTop, `状态文案下沿 ${statusBottom} 应高于名字牌顶沿 ${nameTop}`);
    assert.ok(resourceBottom > statusTop, `资源气泡下沿 ${resourceBottom} 应高于状态文案顶沿 ${statusTop}`);
});
