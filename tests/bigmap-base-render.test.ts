import { bigMapViewStateFixture } from './helpers/bigmap-view-state-fixture';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import * as mvcEvents from '../assets/script/app/bigmap/application/BigMapEvents';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { bigMapPrefabFixture } from './helpers/bigmap-prefab-fixture';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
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
    class Plot {}
    let instantiate: (template: object) => object;
    class Component { node = new FakeNode('Base'); }
    const createNode = (name: string, parent: FakeNode) => {
        const node = new FakeNode(name); node.setParent(parent); return node;
    };
    const skin = {
        BIGMAP_SKIN_COLORS: {
            cyan: Color.WHITE, text: Color.WHITE, gold: Color.WHITE, dark: Color.WHITE,
            selectOuter: Color.WHITE, selectInner: Color.WHITE, placeOk: Color.WHITE, placeBad: Color.WHITE,
            glowFill: Color.WHITE, ringUnder: Color.WHITE, ringDone: Color.WHITE, ringUrgent: Color.WHITE,
        },
        requireBigMapTransform: (node: FakeNode) => node.getComponent(Transform),
        createBigMapSprite: (name: string, parent: FakeNode) => createNode(name, parent).addComponent(Sprite),
        fitBigMapSprite(sprite: { spriteFrame: object | null; node: FakeNode }, frame: object | null) {
            sprite.spriteFrame = frame; sprite.node.active = !!frame;
        },
    };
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
    interface ISlot { root: FakeNode; selection: Graphics }
    const View = exports.BigMapBaseView as new () => {
        node: FakeNode;
        build(data: object, width: number, height: number): void;
        render(data: object): void;
        resize(width: number, height: number): void;
        setArt(art: object): void;
        layout: baseGeometry.IBigMapBaseLayout; slots: Map<number, ISlot>; content: FakeNode; background: ISprite;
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
    return { view, art, ground, cells, render, select, Transform };
}

test('单格建筑图标按格高撑满：换一张图不会变小也不会偏出格子', () => {
    const h = buildBase();
    // 212×212 的新美术图：正方形，内容四周留白。
    const building = { rect: { width: 212, height: 212 }, originalSize: { width: 212, height: 212 }, offset: { x: 0, y: 0 } };
    h.view.setArt({ ...h.art, buildings: new Map([[71001, building]]) });
    const slot = h.view.slots.get(4) as unknown as { icon: { node: InstanceType<typeof h.Transform> & { scale: { x: number }; position: { x: number } } } };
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
            const slot = h.view.slots.get(id) as unknown as { icon: { node: FakeNode }; name: { node: FakeNode } };
            assert.equal(slot.icon.node.active, id === anchorHexId);
            assert.equal(slot.name.node.active, id === anchorHexId);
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
    const slot = h.view.slots.get(4) as unknown as {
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
        for (const slot of h.view.slots.values()) {
            assert.equal(slot.root.children.some((node) => node.name === 'Foundation'), false);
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
    const slots = [...h.view.slots.values()];
    const parent = slots[0].root.parent;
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
    const slot = h.view.slots.get(4) as unknown as {
        name: { node: { active: boolean }; string: string };
        badge: { node: { active: boolean } };
    };
    // 未选中：什么都不挂（2026-11-11 用户口径：平时不要那圈黑底文字）。
    h.select(-1);
    assert.equal(slot.name.node.active, false, '未选中时名字牌不应显示');
    assert.equal(slot.badge.node.active, false, '底板不该显示');
    // 选中：两行「名称 / 等级N」，仍然没有底板。
    h.select(4);
    assert.equal(slot.name.node.active, true, '选中时必须显示名称等级');
    assert.match(slot.name.string, /\n等级\d+$/, '应为「名称\\n等级N」两行');
    assert.equal(slot.badge.node.active, false, '底板永不再显示（参考图无底板）');
});

test('建造中的格用这座建筑自己的图，不再退回通用脚手架', () => {
    const h = buildBase();
    const building = { rect: { width: 212, height: 212 }, originalSize: { width: 212, height: 212 }, offset: { x: 0, y: 0 } };
    h.view.setArt({ ...h.art, buildings: new Map([[71001, building]]) });
    // 4 号格改成「建造中」：`plotCells` 已从队列补出建筑身份，视图直接用 `cell.buildingId`。
    h.render({ plots: h.cells.map((cell) => (cell.hexId === 4
        ? { ...cell, slot: 'constructing', buildingId: 71001, name: '粮食田' } : cell)) });
    const slot = h.view.slots.get(4) as unknown as { icon: { spriteFrame: unknown } };
    assert.equal(slot.icon.spriteFrame, building, '在建也要用这座建筑自己的图（不要通用脚手架）');
});

test('地块模板的光效层级与名字牌描边由 BigMapBasePlot 自己保证，不依赖 prefab 子节点顺序', () => {
    class Transform { width = 0; height = 0; setContentSize(w: number, h: number) { this.width = w; this.height = h; } }
    class Graphics {}
    class Sprite { static SizeMode = { RAW: 2, CUSTOM: 0 }; static Type = { SLICED: 1 }; }
    class Label {}
    class FakeNode {
        parent: FakeNode | null = null;
        children: FakeNode[] = [];
        active = true;
        components = new Map<unknown, object>();
        constructor(public name = '') {}
        addComponent<T extends object>(Type: new () => T): T {
            const component = Object.assign(new Type(), { node: this });
            this.components.set(Type, component);
            return component;
        }
        getComponent(type: unknown) { return this.components.get(type); }
        setParent(parent: FakeNode) { this.parent = parent; parent.children.push(this); }
        setPosition() {}
        setScale() {}
        setSiblingIndex(index: number) {
            const children = this.parent?.children;
            if (!children) return;
            children.splice(children.indexOf(this), 1); children.splice(index, 0, this);
        }
        getSiblingIndex() { return this.parent ? this.parent.children.indexOf(this) : 0; }
        destroy() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); }
        destroyAllChildren() { this.children = []; }
        on() {}
        targetOff() {}
    }
    const outline = { r: 34, g: 30, b: 24, a: 255 };
    const plotModule = loadTsModule<{ BigMapBasePlot: new () => { onLoad(): void } }>(
        'assets/script/app/bigmap/view/BigMapBasePlot.ts',
        { modules: { cc: ccStub(), '/BigMapSkin': { BIGMAP_SKIN_COLORS: { nameOutline: outline } } } },
    );
    assert.deepEqual(plotModule.unresolved, []);
    const Plot = plotModule.exports.BigMapBasePlot;
    const fixture = bigMapPrefabFixture({
        'cc.Node': FakeNode, 'cc.UITransform': Transform,
        'cc.Sprite': Sprite, 'cc.Graphics': Graphics, 'cc.Label': Label, BigMapBasePlot: Plot,
    });
    const plotNode = fixture.instantiate(fixture.findNode('PlotTemplate')!);
    const plot = plotNode.getComponent(Plot) as { onLoad(): void };
    plot.onLoad();
    // 底光压在建筑图下面，进度环盖在建筑图上面。
    assert.deepEqual(plotNode.children.map((node) => node.name),
        ['Selection', 'Glow', 'Building', 'ProgressRing', 'Nameplate', 'BuildingName', 'Status', 'Harvest']);
    const label = plotNode.children.find((node) => node.name === 'BuildingName')!.getComponent(Label) as unknown as {
        enableOutline: boolean; outlineWidth: number; outlineColor: unknown;
    };
    assert.equal(label.enableOutline, true, '名字牌必须开描边');
    assert.equal(label.outlineWidth, 2);
    assert.equal(label.outlineColor, outline);
    // 再次触发（prefab 顺序已正确 / 重复激活）不能把光效又挪错位。
    plot.onLoad();
    assert.deepEqual(plotNode.children.map((node) => node.name),
        ['Selection', 'Glow', 'Building', 'ProgressRing', 'Nameplate', 'BuildingName', 'Status', 'Harvest']);
});
