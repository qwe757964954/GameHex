import { EventMgr } from '../assets/script/framework/event/EventMgr';
import * as mvcEvents from '../assets/script/app/bigmap/application/BigMapEvents';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import * as presentationText from '../assets/script/app/bigmap/view/BigMapPresentationText';
import * as infoLayout from '../assets/script/app/bigmap/model/BigMapInfoLayout';
import * as bigMapTypes from '../assets/script/app/bigmap/model/BigMapTypes';
import * as bigMapViewState from '../assets/script/app/bigmap/application/BigMapViewState';
import * as bigMapCampRoleInfo from '../assets/script/app/bigmap/model/BigMapCampRoleInfo';
import * as compactNumber from '../assets/script/core/math/CompactNumber';
import * as hudTopLayout from '../assets/script/app/common/HudTopLayout';
// `BigMapTopHudTypes` 的 `formatBigMapResourceAmount` 落在 `core/math/CompactNumber`（纯 TS、无 cc），
// 桩成 `{}` 会在资源格刷数字时炸 `… is not a function`（2026-11-25 补）。
import * as compactNumber from '../assets/script/core/math/CompactNumber';
import { bigMapViewStateFixture } from './helpers/bigmap-view-state-fixture';
import { bigMapPrefabFixture } from './helpers/bigmap-prefab-fixture';

class Transform {
    width = 0; height = 0;
    get contentSize() { return this; }
    setContentSize(w: number, h: number) { this.width = w; this.height = h; }
}
class Node {
    static EventType = { TOUCH_END: 'end' };
    name: string; active = true; isValid = true;
    parent: Node | null = null; children: Node[] = [];
    components = new Map<unknown, any>();
    events = new Map<string, (...args: any[]) => void>();
    position = { x: 0, y: 0 }; scale = { x: 1, y: 1 };
    constructor(name = '') { this.name = name; }
    addComponent(Type: new () => any) { const item = new Type(); item.node = this; this.components.set(Type, item); return item; }
    getChildByName(name: string) { return this.children.find(child => child.name === name); }
    getComponent(Type: unknown) { return this.components.get(Type); }
    setPosition(x: number | { x: number; y: number }, y = 0) { this.position = typeof x === 'number' ? { x, y } : x; }
    setScale(x: number, y: number) { this.scale = { x, y }; }
    setParent(parent: Node) { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = parent; parent.children.push(this); }
    setSiblingIndex(index: number) { const siblings = this.parent!.children; siblings.splice(siblings.indexOf(this), 1); siblings.splice(index, 0, this); }
    getSiblingIndex() { return this.parent ? this.parent.children.indexOf(this) : 0; }
    on(event: string, callback: (...args: any[]) => void, caller: object) { this.events.set(event, callback.bind(caller)); }
}
class Button { static EventType = { CLICK: 'click' }; interactable = true; }
class Label { static Overflow = { NONE: 0 }; string = ''; lineHeight = 21; color = { r: 238, g: 235, b: 214, a: 255 }; }
class Sprite { static SizeMode = { CUSTOM: 0 }; }
class Widget { bottom = 0; alignmentUpdates = 0; updateAlignment() { this.alignmentUpdates++; } }
// `circle / moveTo / lineTo` 是放置确认按钮（纯 Graphics 画的圆底白勾）要用的：
// 桩缺这几个方法时，一进摆放态渲染就崩，而平时不摆放态根本跑不到。
class Graphics { clear() {} roundRect() {} circle() {} moveTo() {} lineTo() {} fill() {} stroke() {} }
class BaseView {
    node!: Node;
    confirmPoint: { x: number; y: number } | null = { x: 12, y: -34 };
    build() {} render() {} setArt() {} setMapOffset() {}
    confirmPointInParent() { return this.confirmPoint; }
}
class Color { static WHITE = new Color(); }
let visibleSize = { width: 720, height: 1280 };
let safeAreaRect = { y: 0, height: 1280 };
const modules = new Map<string, any>();
let instantiate: (template: object) => object;
let toastMessage = '';
function load(name: string): any {
    if (modules.has(name)) return modules.get(name);
    const exports = {};
    modules.set(name, exports);
    const code = ts.transpileModule(readFileSync(`assets/script/app/bigmap/view/${name}.ts`, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    runInNewContext(code, { exports, require: (id: string) => {
        if (id.endsWith('/EventMgr')) return { EventMgr };
        if (id.endsWith('/BigMapEvents')) return mvcEvents;
        if (id.endsWith('/Toast')) return { Toast: { show: (msg: string) => { toastMessage = msg; } } };
        if (id.endsWith('/HudTopLayout')) return hudTopLayout;
        if (id === 'cc') return { _decorator: { ccclass: () => (c: unknown) => c, property: (_type: unknown, key?: string) => key ? undefined : () => undefined, executeInEditMode: (c: unknown) => c },
            Component: class {}, Node, UITransform: Transform, Widget, Button, Label, Sprite, Graphics, Color, BlockInputEvents: class {},
            Vec3: class { constructor(public x = 0, public y = 0) {} }, instantiate: (template: object) => instantiate(template),
            sys: { getSafeAreaRect: () => safeAreaRect },
            view: { getVisibleSize: () => visibleSize } };
        if (id.endsWith('/ResourceScope')) return { ResourceScope };
        if (id === './BigMapBaseView') return { BigMapBaseView: BaseView };
        if (id.endsWith('/CompactNumber')) return compactNumber;
        if (id.endsWith('/MainResBar')) return { MainResBar: class {} };
        if (id.endsWith('/BigMapInfoLayout')) return infoLayout;
        if (id.endsWith('/CompactNumber')) return compactNumber;
        if (id === './BigMapPresentationText') return presentationText;
        if (id.endsWith('/BigMapTypes')) return bigMapTypes;
        if (id.endsWith('/BigMapViewState')) return bigMapViewState;
        if (id.endsWith('/BigMapCampRoleInfo')) return bigMapCampRoleInfo;
        const dependency = id.split('/').pop()!;
        if (['BigMapPageLayout', 'BigMapSkin', 'BigMapTheme', 'BigMapTopHud', 'BigMapTopHudTypes'].includes(dependency)) return load(dependency);
        return {};
    } });
    return exports;
}

// 大地图只负责把资源快照喂给 HudTopBar 公共件；这里断言 entries 的语义，不重复测 MainResBarSlot 的渲染。
class HudTopBarStub {
    node: Node | null = null;
    playerCard: unknown;
    resBar: unknown;
    entries: any[] = [];
    setPortraitFrame(): void {}
    renderEntries(entries: any[]): void { this.entries = entries; }
}

function hudEntries(layout: any): any[] {
    const bar = layout.topHud.hudTopBar;
    assert.ok(bar && Array.isArray(bar.entries), 'BigMapTopHud.hudTopBar 必须绑定 HudTopBar 公共件并收到 renderEntries');
    return bar.entries;
}

test('真实页面模板绑定全部控件、重复行、地图层级和按钮禁用状态', () => {
    const { BigMapPage } = load('BigMapPage');
    const { BigMapPageLayout } = load('BigMapPageLayout');
    const { BigMapTopHud } = load('BigMapTopHud');
    class MainResBarStub {
        node: Node | null = null;
        setPortraitFrame(): void {}
    }
    const fixture = bigMapPrefabFixture({ 'cc.Node': Node, 'cc.UITransform': Transform, 'cc.Label': Label,
        'cc.Button': Button, 'cc.Sprite': Sprite, 'cc.Graphics': Graphics, 'cc.Widget': Widget, BigMapPageLayout, BigMapTopHud,
        HudTopBar: HudTopBarStub, MainResBar: MainResBarStub, BigMapBaseView: BaseView });
    instantiate = fixture.instantiate;
    const page = new BigMapPage();
    page.node = new Node('Host');
    page.node.addComponent(Transform);
    page.layout = fixture.root.getComponent(BigMapPageLayout);
    const world = new Node('World');
    page.worldView = { node: world, build() {}, render() {} };
    page.refreshInfo = () => {};
    page.data = bigMapViewStateFixture({ canHarvest: true,
        resources: [{ type: 'grain', name: '粮食', amount: 1200, cap: 2000, pending: 0 }],
        queueUnlock: { canUnlock: true, current: 1, max: 3, cost: 100 },
        buildMenu: [
            { buildingId: 71002, kind: 1, name: '粮田', unlocked: true, count: 0, maxOwnNum: 5, buildTime: 65 },
            { buildingId: 71007, kind: 2, name: '木场', unlocked: true, count: 0, maxOwnNum: 5, buildTime: 70 },
            { buildingId: 0, kind: 3, name: '铁矿', unlocked: false, reason: '未解锁', count: 0, maxOwnNum: 5 }
        ] });
    const layout = page.layout;
    layout.onLoad();
    layout.topHud.onLoad?.();
    const earlyIntents: unknown[] = [];
    EventMgr.instance.on(mvcEvents.BigMapUiEvent.Intent, (event: unknown) => earlyIntents.push(event), layout);
    try {
        layout.exploreButton.node.events.get('click')();
        layout.modeNode.events.get('click')();
        assert.equal(earlyIntents.length, 0, 'onLoad 后、initialize 前的输入不得派发');
    } finally { EventMgr.instance.offTarget(layout); }
    page.ready = true;
    page.buildUi(page.data);
    assert.equal(fixture.root.children[0], world, '世界地图插入为底层渲染面');
    assert.equal(fixture.root.children.some((c: any) => c.name === 'Backdrop'), false, 'Backdrop 节点已移除');
    // 建造目录与升级统一收归底栏 DesignDock，Layout 不再持有 buildRows，页面不再打开独立弹窗。
    assert.equal((layout as unknown as { buildRows?: unknown }).buildRows, undefined,
        'Layout 不该再持有 buildRows');
    assert.equal((page as unknown as { refreshBuildMenu?: unknown }).refreshBuildMenu, undefined,
        'Page 不该再持有 refreshBuildMenu —— 建造收归底栏 DesignDock');
    const intents: mvcEvents.BigMapIntent[] = [];
    EventMgr.instance.on(mvcEvents.BigMapUiEvent.Intent, (event: mvcEvents.IBigMapIntentEvent) => intents.push(event.intent), page);
    try {
        // 建造页签只切页签，不再兼作「开/关建造菜单」：面板开合归锤子 / 队列卡 / 空白接收层，
        // 页签点击不得派发意图（否则「空地打开面板」那条路径会被整块收掉）。
        layout.buildMenuButton.node.events.get('click')();
        layout.exploreButton.node.events.get('click')();
        layout.modeNode.events.get('click')();
        assert.deepEqual(JSON.parse(JSON.stringify(intents)), [
            { kind: 'searchMonster' }, { kind: 'mode', mode: 'base' } ]);
        const base = { ...page.data, ui: { ...page.data.ui, mode: 'base', buildMenuVisible: true } };
        layout.render(base);
        // 2026-11-11 用户口径：「基地界面隐藏 搜索icon，搜索icon 只在大地图显示」。
        assert.equal(layout.exploreButton.node.active, false, '基地界面没有搜索按钮');
        // 按钮文案写的是「点下去会去哪」：基地模式 ⇒ 大地图。
        assert.equal(layout.modeLabel.string, '大地图');
        assert.equal(layout.modeLabel.node.active, true, '基地模式下文案节点同样必须是开的');
        assert.equal(layout.harvestButton.node.active, false, '一键收取按钮已删除，基地模式同样不显示');
        assert.equal(layout.topHud.queueCard.active, true, '基地模式显示建造队列整卡');
        assert.equal(layout.buildEntryButton.node.active, true, '基地模式显示左侧建造入口');
        const baseEntries = hudEntries(layout);
        assert.deepEqual(Array.from(baseEntries, (entry: any) => entry.key), ['grain', 'wood', 'iron', 'stamina'],
            '基地按设计稿只保留 4 格资源（无金币）');
        assert.equal(baseEntries.every((entry) => entry.showPlus === true), true, '基地资源格显示绿色加号');
        assert.equal(baseEntries[0].valueText, '1.2K');
        layout.setArt({ resources: new Map(), hud: new Map(), buildings: new Map() });
        layout.render(base);
        assert.equal(hudEntries(layout)[0].valueText, '1.2K');
        const recovering = { ...base, actionRecoverSeconds: 12,
            resources: [{ type: 'stamina', amount: 0, amountKnown: false, cap: 100, pending: 0 }] };
        layout.render(recovering);
        assert.equal(hudEntries(layout).find((entry) => entry.key === 'stamina').valueText, '12s');
        layout.render({ ...recovering, actionRecoverSeconds: null });
        assert.equal(hudEntries(layout).find((entry) => entry.key === 'stamina').valueText, '—');
        layout.render(base);
        assert.equal(layout.modeNode.active, false);
        assert.equal(layout.baseBackButton.node.active, true);
        assert.equal(layout.designCardLockReason.string, '未解锁');
        assert.equal(layout.designCardNames[1].string, '粮田');
        assert.equal(layout.designCardTimers[0].string, '00:01:05');
        for (const button of layout.designCardButtons) button.node.events.get('click')(button);
        layout.upgradeTab.node.events.get('click')();
        layout.render({ ...base, plotDetails: new Map([[17, {
            name: '主城', buildingId: 71001, level: 2, buildTime: 300, queueSlotIndex: -1,
        }]]) });
        assert.equal(layout.designCardActions[0].string, '升级');
        const upgrade = layout.designCardButtons[0];
        upgrade.node.events.get('click')(upgrade);
        layout.baseBackButton.node.events.get('click')();
        assert.deepEqual(JSON.parse(JSON.stringify(intents.splice(2))), [
            { kind: 'build', buildingKind: 1 }, { kind: 'build', buildingKind: 2 },
            { kind: 'clear' }, { kind: 'plotTap', hexId: 17 }, { kind: 'mode', mode: 'world' },
        ]);
        assert.equal(layout.topHud.researchQueueValue.string, '—');
        assert.equal(layout.topHud.buildQueueValue.string, '0/0');

        // 2026-12-04：空地入口把 `buildMenuVisible` 从关翻到开时，面板必须回到「建造」页，
        // 不能停留在上次看过的「升级」页 —— 玩家点的是「在这儿建」，却看不到建造目录。
        assert.equal(layout.designCardActions[0].string, '升级', '前置：此时仍在升级页');
        layout.render({ ...base, plotDetails: new Map(), ui: { ...base.ui, buildMenuVisible: false } });
        layout.render({ ...base, plotDetails: new Map(), ui: { ...base.ui, buildMenuVisible: true } });
        assert.equal(layout.designCardActions[0].string, '建造', '空地打开面板必须回到建造页');

        // 验证点击图2（QueueCard）打开和收起图1（DesignDock）
        const normalBase = { ...page.data, ui: { ...page.data.ui, mode: 'base', buildMenuVisible: false } };
        layout.render(normalBase);
        assert.equal(layout.designDock.active, false, '未点击图2时，底栏建造面板默认收起');
        assert.equal(layout.modeNode.active, true, '底栏收起时，模式切换按钮保持可见');
        assert.equal(layout.buildEntryButton.node.active, true, '基地左侧显示建造锤子入口');
        layout.buildEntryButton.node.events.get('click')();
        assert.equal(layout.designDock.active, true, '点击左侧建造锤子，图1建造面板打开');
        assert.equal(layout.modeNode.active, false, '左侧建造入口打开图1后，模式切换按钮隐藏');
        layout.topHud.queueCardButton.node.events.get('click')();
        assert.equal(layout.designDock.active, false, '顶部队列卡的点击仍保留，可收起图1');
        layout.topHud.queueCardButton.node.events.get('click')();
        assert.equal(layout.designDock.active, true, '再次点击图2建造队列，图1建造面板打开');
        assert.equal(layout.dockBlankCatcher.node.active, true, '建造面板打开时，空白点击接收层激活');
        // 点击空白处隐藏
        layout.dockBlankCatcher.node.events.get('click')();
        assert.equal(layout.designDock.active, false, '点击空白处后，图1建造面板收起隐藏');
        assert.equal(layout.dockBlankCatcher.node.active, false, '建造面板收起后，空白接收层恢复隐藏');
        assert.equal(layout.modeNode.active, true, '图1收起后，模式切换按钮重新可见');

        // 点击赛季与战争未开放页签，统一弹出「功能暂未开放」Toast 提示
        toastMessage = '';
        layout.seasonButton.node.events.get('click')();
        assert.equal(toastMessage, '功能暂未开放', '点击赛季按钮弹出功能暂未开放');
        toastMessage = '';
        layout.warButton.node.events.get('click')();
        assert.equal(toastMessage, '功能暂未开放', '点击战争按钮弹出功能暂未开放');

        // 2026-12-23：一键收取按钮已删除，入战锁定期与大地图/基地模式都不得出现。
        layout.render({ ...base, canHarvest: true, ui: { ...base.ui, enteringBattle: true, buildMenuVisible: false } });
        assert.equal(layout.harvestButton.interactable, false, '入战锁定期收获按钮不得看起来可点');
        assert.equal(layout.harvestButton.node.active, false, '收获按钮始终不显示');
        layout.render({ ...base, canHarvest: false, ui: { ...base.ui, enteringBattle: true, buildMenuVisible: false } });
        assert.equal(layout.harvestButton.interactable, false);
        assert.equal(layout.harvestButton.node.active, false);
        layout.exploreButton.node.events.get('click')();
        layout.modeNode.events.get('click')();
        layout.buildEntryButton.node.events.get('click')();
        assert.equal(intents.length, 2, '入战锁同时约束所有 Layout 输入');
        layout.render(page.data);
        assert.equal(layout.baseView.node.active, false);
        assert.equal(layout.designDock.active, false);
        assert.equal(layout.topHud.queueCard.active, false, '世界模式必须连图标/标题/数值一起收起');
        assert.equal(layout.buildEntryButton.node.active, false, '世界模式收起基地建造入口');
        const worldEntries = hudEntries(layout);
        assert.deepEqual(Array.from(worldEntries, (entry: any) => entry.key), ['grain', 'wood', 'iron', 'stamina', 'coin'],
            '世界模式展开 5 格（金币补在第 5 格）');
        assert.equal(worldEntries.every((entry) => entry.showPlus === false), true, '世界顶栏不带基地加号');
        assert.equal(layout.exploreButton.node.active, true, '回到大地图，搜索按钮要回来');
        assert.equal(layout.modeLabel.string, '基地');
        // 2026-11-25 事故：prefab 里 `ModeLabel` 是 `_active:false`，代码只写 string 不开节点
        // ⇒ 模式按钮只剩图标，「基地 / 大地图」四个字整条消失。文案显隐必须由 Layout 自己管。
        assert.equal(layout.modeLabel.node.active, true, '模式按钮的文案节点必须被代码打开');
        layout.exploreButton.node.events.get('click')();
        assert.equal(intents.length, 3, '取消入战后恢复输入');

        // 未解锁建筑在建造列表内不显示建造按钮：隐藏按钮，改为灰底解锁条件文本，点击不派发任何意图。
        layout.render({ ...base, buildMenu: [
            { buildingId: 71002, kind: 1, name: '粮田', unlocked: true, count: 0, maxOwnNum: 5, buildTime: 65 },
            { buildingId: 0, kind: 2, name: '木场', unlocked: false, reason: '通关冒险第 3 章解锁', count: 0, maxOwnNum: 5 },
            { buildingId: 0, kind: 3, name: '铁矿', unlocked: false, reason: '通关冒险第 12 章解锁', count: 0, maxOwnNum: 5 },
        ] });
        assert.equal(layout.designCardLockReason.string, '通关冒险第 3 章解锁', '首个未解锁建筑展示解锁条件');
        assert.equal(layout.designCardButtons[0].node.active, true, '已解锁建筑显示建造按钮');
        assert.equal(layout.designCardButtons[0].interactable, true, '已解锁建筑按钮可点');
        assert.equal(layout.designCardButtons[1].node.active, false, '未解锁建筑不显示建造按钮');
        assert.equal(layout.designCardButtons[1].interactable, false, '未解锁建筑不可点');
        assert.equal(layout.designCardButtons[1].node.parent!.getChildByName('LockPlate')!.active, true,
            '未解锁建筑显示解锁条件底板');
        assert.equal(layout.designCardActions[1].string, '通关冒险第 12 章解锁', '未解锁建筑文案显示解锁条件');
        assert.equal(layout.designCardActions[1].fontSize, 16, '解锁条件用小字号放进底板');
        const beforeLockedClick = intents.length;
        layout.designCardButtons[1].node.events.get('click')(layout.designCardButtons[1]);
        assert.equal(intents.length, beforeLockedClick, '点击未解锁建筑不得派发建造意图');
        assert.equal(layout.designDock.active, true, '点击未解锁建筑不关闭面板');
    } finally { EventMgr.instance.offTarget(page); }
    page.layout.applyNavigationHeight(88);
    for (const name of ['InfoPanel', 'InfoDim', 'Toast', 'EnteringBattleMask']) assert.equal(fixture.findNode(name), undefined);
    for (const [width, height, navigation] of [[720, 1280, 150], [720, 1600, 150], [390, 900, 88]]) {
        let worldSize: number[] = [];
        let baseSize: number[] = [];
        let worldInsets: { top: number; bottom: number } | undefined;
        let baseOffsetY = 0;
        page.worldView.build = (_data: object, w: number, h: number, insets: { top: number; bottom: number }) => {
            worldSize = [w, h];
            worldInsets = insets;
        };
        layout.baseView.build = (_data: object, w: number, h: number) => { baseSize = [w, h]; };
        layout.baseView.setMapOffset = (_x: number, y: number) => { baseOffsetY = y; };
        page.node.getComponent(Transform).setContentSize(width, height);
        page.navigationHeight = navigation;
        const worldState = { ...page.data, ui: { ...page.data.ui, mode: 'world' } };
        page.buildUi(worldState);
        assert.deepEqual(worldSize, [width, height]);
        assert.deepEqual(baseSize, [], '世界首屏不创建基地地块');
        page.render({ ...worldState, ui: { ...worldState.ui, mode: 'base' } });
        assert.deepEqual(baseSize, [width, height]);
        page.render(worldState);
        for (const map of [page.worldView, layout.baseView]) {
            assert.deepEqual(map.node.position, { x: 0, y: 0 });
        }
        assert.deepEqual({ ...worldInsets }, { top: 340, bottom: navigation });
        assert.equal(baseOffsetY, 68 + (navigation - 340) / 2);
        const explore = page.layout.exploreButton.node;
        const widget = explore.getComponent(Widget);
        assert.equal(widget.bottom, navigation + 128);
        assert.ok(widget.alignmentUpdates > 0);
        const buildWidget = page.layout.buildEntryButton.node.getComponent(Widget);
        assert.equal(buildWidget.bottom, navigation + 128, '锤子入口底边必须跟随 navigationHeight，不能写死');
        assert.ok(buildWidget.alignmentUpdates > 0);
        const modeWidget = page.layout.modeNode.getComponent(Widget);
        assert.equal(modeWidget.bottom, navigation + 20);
        const modeHeight = page.layout.modeNode.getComponent(Transform).height;
        assert.ok(buildWidget.bottom >= modeWidget.bottom + modeHeight + 20,
            `navigationHeight=${navigation} 时锤子入口与模式按钮不得重叠`);
    }
});

test('探索按钮由Prefab Widget贴左贴底，代码不手动设置坐标', () => {
    const objects = JSON.parse(readFileSync('assets/bundles/bigmap/ui/BigMapPage.prefab', 'utf8'));
    const node = objects.find((item: any) => item.__type__ === 'cc.Node' && item._name === 'ExploreButton');
    const widget = node._components.map((ref: any) => objects[ref.__id__]).find((item: any) => item.__type__ === 'cc.Widget');
    assert.ok(widget);
    assert.equal(widget._enabled, true);
    assert.equal(widget._alignFlags, 12);
    assert.ok(widget._left >= 0);
    assert.ok(widget._bottom >= 0);
    assert.equal(widget._alignMode, 2);
    const source = readFileSync('assets/script/app/bigmap/view/BigMapPageLayout.ts', 'utf8');
    assert.doesNotMatch(source, /this\.exploreButton\.node\.setPosition/);
});

test('左侧建造入口按蓝湖切图落位：锤子压在深色底板上，点击与顶部队列卡共用开关', () => {
    const objects = JSON.parse(readFileSync('assets/bundles/bigmap/ui/BigMapPage.prefab', 'utf8'));
    const node = (name: string) => objects.find((item: any) => item.__type__ === 'cc.Node' && item._name === name);
    const children = (owner: any) => owner._children.map((ref: any) => objects[ref.__id__]);
    const component = (owner: any, typeName: string) => owner._components
        .map((ref: any) => objects[ref.__id__]).find((item: any) => item.__type__ === typeName);

    const entry = node('BuildEntryButton');
    assert.ok(entry, '页面必须有左侧建造入口 BuildEntryButton');
    assert.equal(entry._parent.__id__, 1, '建造入口挂在页面根，与顶部队列卡同级');
    const entryTransform = component(entry, 'cc.UITransform');
    assert.deepEqual([entryTransform._contentSize.width, entryTransform._contentSize.height], [111, 95],
        '按钮包围盒按设计稿 111×95');
    const entryWidget = component(entry, 'cc.Widget');
    assert.ok(entryWidget, '建造入口必须挂 cc.Widget 贴左');
    assert.equal(entryWidget._alignFlags, 12);
    assert.equal(entryWidget._left, 17, '左边缘与基地模式按钮对齐');
    assert.equal(entryWidget._bottom, 216, '贴底位置与探索按钮同槽位');
    const entryButton = component(entry, 'cc.Button');
    assert.ok(entryButton, '建造入口必须挂 cc.Button');
    assert.equal(entryButton._transition, 0, '按钮 transition 必须是 NONE(0)');
    assert.equal(entryButton._target, null, '按钮 target 必须是 null');

    const plate = children(entry).find((child: any) => child._name === 'Plate');
    assert.ok(plate, '底板必须是建造入口子节点');
    const plateTransform = component(plate, 'cc.UITransform');
    assert.deepEqual([plateTransform._contentSize.width, plateTransform._contentSize.height], [111, 79],
        '底板按设计稿 111×79，不能随包围盒拉伸');
    assert.deepEqual([plate._lpos.x, plate._lpos.y], [0, -8], '底板下移 8px 对齐设计稿');
    assert.equal(component(plate, 'cc.Sprite')._spriteFrame.__uuid__,
        '6d900bf7-7853-4917-8756-fea31dfe1d56@f9941', '底板直接使用蓝湖深色 task tab 切图');

    const hammer = children(entry).find((child: any) => child._name === 'Hammer');
    assert.ok(hammer, '锤子必须是建造入口子节点');
    const hammerTransform = component(hammer, 'cc.UITransform');
    assert.deepEqual([hammerTransform._contentSize.width, hammerTransform._contentSize.height], [68, 68],
        '锤子按设计稿 68×68，允许压出底板上沿');
    assert.deepEqual([hammer._lpos.x, hammer._lpos.y], [-3.5, 13.5], '锤子略偏左、上压 13.5px');
    const hammerSprite = component(hammer, 'cc.Sprite');
    assert.equal(hammerSprite._spriteFrame.__uuid__, '6be37852-b869-4ce5-895c-4d5dbda16428@f9941',
        '锤子直接使用蓝湖 icon_jz 切图');
    assert.equal(hammerSprite._isTrimmedMode, false, '锤子按原始方形画布缩放，不被裁剪成 52×49');

    const label = children(entry).find((child: any) => child._name === 'Label');
    assert.ok(label, '文字必须是建造入口子节点');
    const labelData = component(label, 'cc.Label');
    assert.equal(labelData._string, '建造');
    assert.equal(labelData._fontSize, 22, '设计稿 22px 白字');
    assert.equal(labelData._enableOutline, true, '文字必须有黑色描边');
    assert.equal(labelData._outlineWidth, 2);
    assert.deepEqual([label._lpos.x, label._lpos.y], [1.5, -22.5], '文字落在底板下部');

    const layout = objects.find((item: any) => 'buildEntryButton' in item && 'exploreButton' in item);
    assert.ok(layout, 'BigMapPageLayout 必须持有 buildEntryButton');
    const boundButton = objects[layout.buildEntryButton.__id__];
    assert.equal(boundButton.__type__, 'cc.Button', 'buildEntryButton 必须引用 Button 组件');
    assert.equal(objects[boundButton.node.__id__]._name, 'BuildEntryButton',
        'buildEntryButton 必须解析到左侧锤子入口');
});

test('Layout控件引用私有，宿主只调用展示接口，不持有控件或渲染其内容', () => {
    const source = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    assert.doesNotMatch(source, /this\.(?:resLabels|resourceIcons|buildRows|buildPanel|harvestButton|buildMenuButton|queueLabel|queuePanel|modeButton|baseView)\b/);
    assert.doesNotMatch(source, /(?:ui|this\.layout)\.(?:resourceLabels|resourceIcons|baseView|harvestButton|buildMenuButton|modeNode|modeLabel|modeIcon|modeFrame|modeFallback|buildPanel|buildRowTemplate|exploreButton|queuePanel|queueLabel)\b/);
    const layout = readFileSync('assets/script/app/bigmap/view/BigMapPageLayout.ts', 'utf8');
    const lines = layout.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
        if (!lines[index].includes('@property(')) continue;
        assert.ok(/\)\s+private\s/.test(lines[index]) || /^\s*private\s/.test(lines[index + 1] ?? ''),
            lines[index]);
    }
});

test('放置确认按钮只在摆放/移建态出现：落点非法压暗禁点，点了才发 placeConfirm', () => {
    const { BigMapPageLayout } = load('BigMapPageLayout');
    const { BigMapTopHud } = load('BigMapTopHud');
    class MainResBarStub {
        node: Node | null = null;
        setPortraitFrame(): void {}
    }
    const fixture = bigMapPrefabFixture({ 'cc.Node': Node, 'cc.UITransform': Transform, 'cc.Label': Label,
        'cc.Button': Button, 'cc.Sprite': Sprite, 'cc.Graphics': Graphics, 'cc.Widget': Widget, BigMapPageLayout,
        BigMapTopHud, HudTopBar: HudTopBarStub, MainResBar: MainResBarStub, BigMapBaseView: BaseView });
    instantiate = fixture.instantiate;
    const layout = fixture.root.getComponent(BigMapPageLayout);
    layout.onLoad();
    layout.topHud.onLoad?.();
    // 基地态空快照：不摆放/不移建时这颗按钮必须整个不出现。
    const idle = bigMapViewStateFixture({ ui: { mode: 'base' } });
    layout.initialize(idle, 0);
    layout.setArt({ resources: new Map(), hud: new Map(), buildings: new Map() });
    const intents: mvcEvents.BigMapIntent[] = [];
    const owner = {};
    EventMgr.instance.on(mvcEvents.BigMapUiEvent.Intent, (event: mvcEvents.IBigMapIntentEvent) => intents.push(event.intent), owner);
    try {
        assert.equal(layout.placeConfirmButton.node.active, false, '什么都不摆时不该出现第二颗按钮');

        // 开始摆放但还没点格子：按钮出现但压暗禁点（没有落点）。
        const placing = (extra: Record<string, any> = {}) => ({
            ...idle, ui: { ...idle.ui, pendingBuildingId: 71001, ...extra },
        });
        layout.render(placing());
        assert.equal(layout.placeConfirmButton.node.active, true, '摆放态必须给一颗确认按钮');
        assert.equal(layout.placeConfirmButton.interactable, false, '没有落点就不能点');

        // 落点在图鉴外（controller 判定放不下）：同样禁点，别让玩家点了才吃 Toast。
        layout.render(placing({ aimPlotHexId: 11 }));
        assert.equal(layout.placeConfirmButton.interactable, false, '落点不在 placeableHexIds 里就该禁点');
        layout.render({ ...placing({ aimPlotHexId: 11 }), placeableHexIds: [8, 11] });
        assert.equal(layout.placeConfirmButton.interactable, true, '落点合法才可点');
        assert.deepEqual(layout.placeConfirmButton.node.position, { x: 12, y: -49 },
            '确认按钮跟随落点并再下移 15px，不再钉在屏幕底部');
        (layout.baseView as any).confirmPoint = { x: 88, y: -120 };
        layout.update(0.016);
        assert.deepEqual(layout.placeConfirmButton.node.position, { x: 88, y: -135 },
            '镜头/拖动时按钮逐帧跟随落点，保持 15px 下移量');

        // 移建态用 `moveableHexIds` 判：两套集合不能混用。
        const moving = { ...idle, ui: { ...idle.ui, pendingMoveInstanceId: 99, aimPlotHexId: 11 }, moveableHexIds: [11] };
        layout.render(moving);
        assert.equal(layout.placeConfirmButton.interactable, true, '移建态按 moveableHexIds 放行');
        layout.render({ ...moving, moveableHexIds: [8] });
        assert.equal(layout.placeConfirmButton.interactable, false, '移建态不能拿 placeableHexIds 蒙对');

        // 要进战斗 / 输入锁死时整颗按钮收起，避免和「开战」抢点击。
        layout.render({ ...placing({ aimPlotHexId: 11 }), placeableHexIds: [11],
            ui: { ...idle.ui, pendingBuildingId: 71001, aimPlotHexId: 11, enteringBattle: true } });
        assert.equal(layout.placeConfirmButton.node.active, false, '进战斗时要收起确认按钮');

        // 点击才派发落位意图：拖动过程只改落点，不落位。
        layout.render({ ...placing({ aimPlotHexId: 11 }), placeableHexIds: [11] });
        assert.deepEqual(JSON.parse(JSON.stringify(intents)), [], '渲染本身不许发落位意图');
        layout.placeConfirmButton.node.events.get('click')();
        assert.deepEqual(JSON.parse(JSON.stringify(intents)), [{ kind: 'placeConfirm' }], '点 ✓ 才发 placeConfirm');
    } finally {
        EventMgr.instance.offTarget(owner);
    }
});

test('放置确认按钮复用公共绿勾按钮 common/ui/button/btn_gou，尺寸略大且旧白勾子节点已隐藏', () => {
    const objects = JSON.parse(readFileSync('assets/bundles/bigmap/ui/BigMapPage.prefab', 'utf8'));
    const node = (name: string) => objects.find((item: any) => item.__type__ === 'cc.Node' && item._name === name);
    const component = (owner: any, typeName: string) => owner._components
        .map((ref: any) => objects[ref.__id__]).find((item: any) => item.__type__ === typeName);
    const place = node('PlaceConfirm');
    assert.ok(place, '页面必须有 PlaceConfirm');
    const sprite = component(place, 'cc.Sprite');
    assert.equal(sprite._spriteFrame.__uuid__,
        '5f18794c-236e-4cba-94b4-13c297595dbc@f9941',
        '共用公共绿勾 btn_gou.png（原 battle 分包副本迁入 resources，battle 与 bigmap 共引同一 UUID）');
    assert.equal(sprite._isTrimmedMode, false, '按原始画布缩放');
    const transform = component(place, 'cc.UITransform');
    assert.deepEqual([transform._contentSize.width, transform._contentSize.height], [96, 98],
        '比战斗 80×82 略大');
    assert.deepEqual([place._lscale.x, place._lscale.y], [0.9, 0.9],
        '整体缩放到 90%（视觉 86.4×88.2）');
    const checkIcon = node('CheckIcon');
    assert.equal(checkIcon._active, false, '旧绿圆白勾子节点不再显示');
    const source = readFileSync('assets/script/app/bigmap/view/BigMapPageLayout.ts', 'utf8');
    assert.doesNotMatch(source, /PLACE_CONFIRM_DOCK_GAP/, '确认按钮不再固定在屏幕底部');
});

test('同步渲染显式接收必填快照，不用 nullable data 静默跳过初始化错误', () => {
    const layout = readFileSync('assets/script/app/bigmap/view/BigMapPageLayout.ts', 'utf8');
    assert.doesNotMatch(layout, /this\.data|private data:/);
    assert.ok(layout.includes('refreshQueue(data: IBigMapViewState)'));
    const topHud = readFileSync('assets/script/app/bigmap/view/BigMapTopHud.ts', 'utf8');
    assert.ok(topHud.includes('render(data: IBigMapViewState)'));
    const page = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    assert.doesNotMatch(page, /if \(!data\)|if \(!this\.data\)|this\.data\?\./);
    for (const name of ['refreshAll', 'refreshInfo', 'refreshInfoContent', 'buildInfoPopupContent']) {
        assert.ok(page.includes(name + '(data: IBigMapViewState)'));
    }
});

test('大地图集结抽屉：锚点/把手开合、自动加入状态、切基地收起与导航避让', () => {
    const { BigMapPage } = load('BigMapPage');
    const { BigMapPageLayout } = load('BigMapPageLayout');
    const { BigMapTopHud } = load('BigMapTopHud');
    class MainResBarStub {
        node: Node | null = null;
        setPortraitFrame(): void {}
    }
    const fixture = bigMapPrefabFixture({ 'cc.Node': Node, 'cc.UITransform': Transform, 'cc.Label': Label,
        'cc.Button': Button, 'cc.Sprite': Sprite, 'cc.Graphics': Graphics, 'cc.Widget': Widget, BigMapPageLayout, BigMapTopHud,
        HudTopBar: HudTopBarStub, MainResBar: MainResBarStub, BigMapBaseView: BaseView });
    instantiate = fixture.instantiate;
    const page = new BigMapPage();
    page.node = new Node('Host');
    page.node.addComponent(Transform);
    page.layout = fixture.root.getComponent(BigMapPageLayout);
    page.worldView = { node: new Node('World'), build() {} };
    page.data = bigMapViewStateFixture();
    const layout = page.layout;
    layout.onLoad();
    layout.topHud.onLoad?.();
    page.ready = true;
    page.buildUi(page.data);
    const intents: mvcEvents.BigMapIntent[] = [];
    EventMgr.instance.on(mvcEvents.BigMapUiEvent.Intent, (event: mvcEvents.IBigMapIntentEvent) => intents.push(event.intent), page);
    try {
        const bar = layout.rallyEntryBar;
        const rootSize = bar.getComponent(Transform);
        const panelSize = layout.rallyPanelBg.getComponent(Transform);
        const contentSize = layout.rallyExpandedContent.getComponent(Transform);
        const drawerWidget = bar.getComponent(Widget);
        assert.equal(rootSize.width, 146, '默认收起宽 146');
        assert.equal(rootSize.height, 124);
        assert.equal(panelSize.width, 104, '收起态面板宽 104');
        assert.equal(layout.rallyExpandedContent.active, false);
        assert.equal(layout.rallyHandleBg.position.x, -146);
        assert.equal(layout.rallyHandleButton.node.position.x, -125);
        assert.equal(layout.rallyExpandedContent.position.x, -104);
        assert.equal(contentSize.width, 2, '收起态展开区裁切宽为 2');
        assert.equal(layout.rallyArrowLeft.active, true);
        assert.equal(layout.rallyArrowRight.active, false);
        assert.equal(layout.rallyStatusDot.active, false);
        assert.equal(drawerWidget.bottom, 164, '默认页脚 88 时抽屉底距 164');

        layout.applyNavigationHeight(152);
        assert.equal(drawerWidget.bottom, 228, '导航 152（720x1280）时抽屉底距 228');
        layout.applyNavigationHeight(88);
        assert.equal(drawerWidget.bottom, 164, '导航变矮时抽屉跟随避让');

        layout.setRallyAutoJoinOpen(true);
        assert.equal(layout.rallyToggleOn.active, true);
        assert.equal(layout.rallyToggleOff.active, false);
        assert.equal(layout.rallyToggleThumb.position.x, 13);
        assert.equal(layout.rallyStatusDot.active, true, '自动加入开启时锚点显示绿点');
        layout.setRallyAutoJoinOpen(false);
        assert.equal(layout.rallyToggleOn.active, false);
        assert.equal(layout.rallyToggleOff.active, true);
        assert.equal(layout.rallyToggleThumb.position.x, -13);
        assert.equal(layout.rallyStatusDot.active, false);

        layout.rallyAnchorButton.node.events.get('click')();
        assert.equal(layout.rallyExpandedContent.active, true, '展开动画期间展开区保持激活');
        assert.equal(layout.rallyArrowRight.active, true);
        assert.equal(layout.rallyArrowLeft.active, false);
        layout.update(0.1);
        assert.ok(Math.abs(rootSize.width - 305.25) < 0.01, `cubicOut 半程宽应为 305.25，实际 ${rootSize.width}`);
        layout.update(0.1);
        assert.equal(rootSize.width, 328, '展开完成宽 328');
        assert.equal(panelSize.width, 286, '展开态面板宽 286');
        assert.equal(contentSize.width, 184, '展开态展开区裁切宽 184');
        assert.equal(layout.rallyHandleBg.position.x, -328);
        assert.equal(layout.rallyHandleButton.node.position.x, -307);
        assert.equal(layout.rallyExpandedContent.position.x, -286);
        assert.equal(layout.rallyExpandedContent.active, true);

        layout.rallyListButton.node.events.get('click')();
        layout.rallyAutoJoinButton.node.events.get('click')();
        assert.deepEqual(JSON.parse(JSON.stringify(intents)),
            [{ kind: mvcEvents.BigMapIntent.OpenRallyList }, { kind: mvcEvents.BigMapIntent.OpenRallyAutoJoin }]);

        layout.rallyHandleButton.node.events.get('click')();
        layout.update(0.2);
        assert.equal(rootSize.width, 146, '点把手收起回 146');
        assert.equal(layout.rallyExpandedContent.active, false);
        assert.equal(layout.rallyArrowLeft.active, true);

        layout.rallyAnchorButton.node.events.get('click')();
        layout.update(0.2);
        assert.equal(rootSize.width, 328);
        layout.render({ ...page.data, ui: { ...page.data.ui, mode: 'base' } });
        assert.equal(bar.active, false, '基地模式隐藏集结入口');
        assert.equal(rootSize.width, 146, '切回基地时直接收起');
        assert.equal(layout.rallyExpandedContent.active, false);
        layout.render({ ...page.data, ui: { ...page.data.ui, mode: 'world' } });
        assert.equal(bar.active, true);
        assert.equal(rootSize.width, 146, '回到大世界从收起态开始');
    } finally {
        EventMgr.instance.offTarget(page);
    }
});

test('基地与大地图顶栏的玩家卡和资源栏与冒险页同一顶部留白（普通屏 / 长屏）', () => {
    const { BigMapPageLayout } = load('BigMapPageLayout');
    const { BigMapTopHud } = load('BigMapTopHud');
    class MainResBarStub {
        node: Node | null = null;
        setPortraitFrame(): void {}
    }
    const fixture = bigMapPrefabFixture({ 'cc.Node': Node, 'cc.UITransform': Transform, 'cc.Label': Label,
        'cc.Button': Button, 'cc.Sprite': Sprite, 'cc.Graphics': Graphics, 'cc.Widget': Widget, BigMapPageLayout, BigMapTopHud,
        HudTopBar: HudTopBarStub, MainResBar: MainResBarStub, BigMapBaseView: BaseView });
    instantiate = fixture.instantiate;
    const layout = fixture.root.getComponent(BigMapPageLayout);
    layout.onLoad();
    layout.topHud.onLoad?.();
    const state = bigMapViewStateFixture({ ui: { mode: 'base' } });
    const rootTransform = fixture.root.getComponent(Transform) as Transform;
    const hudNode = layout.topHud.node.getChildByName('HudTopBar');
    assert.ok(hudNode, 'TopHud 下必须有 HudTopBar 嵌套实例');
    const hudHeight = hudNode.getComponent(Transform)!.height;
    const hudLocalY = hudNode.position.y;
    assert.ok(hudNode.getChildByName('PlayerCard'), '玩家卡在顶栏公共件内，随顶栏一起移动');
    assert.ok(hudNode.getChildByName('ResBar'), '资源栏同在顶栏公共件内，与玩家卡同步对齐上移');
    const topGap = (): number => {
        const pageTop = rootTransform.height / 2;
        return pageTop - (layout.topHud.node.position.y + hudLocalY + hudHeight / 2);
    };
    try {
        visibleSize = { width: 720, height: 1280 };
        safeAreaRect = { y: 0, height: 1280 };
        rootTransform.setContentSize(720, 1280);
        layout.initialize(state, 0);
        assert.equal(topGap(), hudTopLayout.resolveMainHudTop(720, 1280, 0, hudTopLayout.MAIN_HUD_TOP_LAYOUT),
            '普通屏顶栏上沿与冒险页一致（16px）');

        visibleSize = { width: 720, height: 1598 };
        safeAreaRect = { y: 0, height: 1598 };
        rootTransform.setContentSize(720, 1598);
        layout.initialize(state, 0);
        assert.equal(topGap(), hudTopLayout.resolveMainHudTop(720, 1598, 0, hudTopLayout.MAIN_HUD_TOP_LAYOUT),
            '长屏顶栏上沿与冒险页一致（按长屏/安全区口径重算，不再固定 156px）');
        assert.ok(topGap() > 16, '长屏顶栏下移到冒险页的长屏留白位置');
    } finally {
        visibleSize = { width: 720, height: 1280 };
        safeAreaRect = { y: 0, height: 1280 };
        rootTransform.setContentSize(720, 1280);
    }
});

test('城池界面保留玩家卡资源栏并收起主底栏，只留城池图像和城池相关按钮', () => {
    const { BigMapPage } = load('BigMapPage');
    const { BigMapPageLayout } = load('BigMapPageLayout');
    const { BigMapTopHud } = load('BigMapTopHud');
    class MainResBarStub {
        node: Node | null = null;
        setPortraitFrame(): void {}
    }
    const fixture = bigMapPrefabFixture({ 'cc.Node': Node, 'cc.UITransform': Transform, 'cc.Label': Label,
        'cc.Button': Button, 'cc.Sprite': Sprite, 'cc.Graphics': Graphics, 'cc.Widget': Widget, BigMapPageLayout, BigMapTopHud,
        HudTopBar: HudTopBarStub, MainResBar: MainResBarStub, BigMapBaseView: BaseView });
    instantiate = fixture.instantiate;
    const page = new BigMapPage();
    page.node = new Node('Host');
    page.node.addComponent(Transform);
    page.layout = fixture.root.getComponent(BigMapPageLayout);
    page.worldView = { node: new Node('World'), build() {} };
    page.data = bigMapViewStateFixture();
    const layout = page.layout;
    layout.onLoad();
    layout.topHud.onLoad?.();
    page.ready = true;
    page.buildUi(page.data);
    const chrome: boolean[] = [];
    layout.setDockVisibilityListener((hidden: boolean) => chrome.push(hidden));
    const base = { ...page.data, ui: { ...page.data.ui, mode: 'base', buildMenuVisible: false } };
    const world = { ...page.data, ui: { ...page.data.ui, mode: 'world', buildMenuVisible: false } };
    try {
        layout.render(base);
        assert.equal(layout.topHud.node.active, true, '基地模式保留玩家卡与资源栏');
        assert.equal(chrome.at(-1), false, '基地模式底栏保持原位');

        layout.render(world);
        assert.equal(layout.topHud.node.active, true, '城池界面保留顶部玩家卡和资源栏');
        assert.equal(chrome.at(-1), true, '城池界面隐藏主底栏');
        assert.equal(layout.exploreButton.node.active, true, '城池相关按钮仍保留');
        assert.equal(layout.modeNode.active, true, '基地/大地图切换按钮仍保留');
        assert.equal(layout.designDock.active, false);

        layout.render(base);
        assert.equal(layout.topHud.node.active, true, '切回基地恢复顶栏');
        assert.equal(chrome.at(-1), false, '切回基地恢复底栏');

        layout.render({ ...base, ui: { ...base.ui, buildMenuVisible: true } });
        assert.equal(layout.topHud.node.active, false, '基地建造面板展开时同样收起顶栏');
        assert.equal(chrome.at(-1), true, '基地建造面板展开时收起底栏');
    } finally {
        layout.setDockVisibilityListener(null);
    }
});
