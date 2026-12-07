import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

/**
 * 2026-12-04：世界页不再借走底栏。
 *
 * 页面挂进 `MainRoot`、排在 `BottomNav` 之前；底栏留在原地，`Widget` 始终生效。
 * 建造面板全屏盖住底栏时只切 `active`，关页恢复 —— 没有换父节点、位置写入和兄弟序号快照。
 */

function loadMainTabHost(): Record<string, any> {
    const source = readFileSync('assets/script/app/main/MainTabHost.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    const exports: Record<string, any> = {};
    runInNewContext(code, { exports, require: (name: string) => {
        if (name === 'cc') return {
            _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
            Component: class { isValid = true; node: any = null; },
            Node: class {}, UITransform: class {}, Button: { EventType: { CLICK: 'click' } },
            CCInteger: Number, Vec3: { ZERO: {} },
        };
        if (name.endsWith('/EventMgr')) return { EventMgr: { instance: { emit: () => undefined, on: () => undefined } } };
        if (name.endsWith('/MainTabModel')) return { MainTab: { Territory: 3 }, isMainTabLocked: () => false };
        if (name.endsWith('/MainTabItems')) return { mainTabItem: () => undefined };
        if (name.endsWith('/MainTabEvents')) return { MainTabEvent: { Select: 'select', Warmup: 'warmup' } };
        if (name.endsWith('/TabButton')) return { TabButton: class {} };
        return {};
    } });
    return exports;
}

class FakeNode {
    name = '';
    active = true;
    isValid = true;
    parent: FakeNode | null = null;
    children: FakeNode[] = [];
    constructor(name = '') { this.name = name; }
    getSiblingIndex() { return this.parent?.children.indexOf(this) ?? 0; }
    setSiblingIndex(index: number) {
        if (!this.parent) return;
        const siblings = this.parent.children;
        siblings.splice(siblings.indexOf(this), 1);
        siblings.splice(Math.max(0, Math.min(index, siblings.length)), 0, this);
    }
    setParent(parent: FakeNode) {
        if (this.parent) this.parent.children.splice(this.getSiblingIndex(), 1);
        this.parent = parent;
        parent.children.push(this);
    }
}

test('覆盖页挂进 MainRoot：排在 BottomNav 之前，底栏父节点与顺序不动', () => {
    const { MainTabHost } = loadMainTabHost();
    const host = new MainTabHost() as any;
    const root = new FakeNode('MainRoot');
    const content = new FakeNode('Content');
    content.setParent(root);
    const navigation = new FakeNode('BottomNav');
    navigation.setParent(root);
    host.node = root;
    host.navBar = navigation;

    const page = new FakeNode('BigMapPageHost');
    host.mountOverlay(page);

    assert.equal(page.parent, root);
    assert.deepEqual(root.children.map((child: FakeNode) => child.name), ['Content', 'BigMapPageHost', 'BottomNav']);
    assert.equal(navigation.parent, root, '底栏必须留在 MainRoot');
    assert.equal(navigation.active, true);
});

test('底栏显隐只切 active：父节点、兄弟序和 Widget 都不参与', () => {
    const { MainTabHost } = loadMainTabHost();
    const host = new MainTabHost() as any;
    const root = new FakeNode('MainRoot');
    const navigation = new FakeNode('BottomNav');
    navigation.setParent(root);
    host.node = root;
    host.navBar = navigation;

    host.setNavBarVisible(false);
    assert.equal(navigation.active, false);
    host.setNavBarVisible(false);
    assert.equal(navigation.active, false, '重复收起不重复写');
    host.setNavBarVisible(true);
    assert.equal(navigation.active, true);
    assert.equal(navigation.parent, root);
    assert.equal(navigation.getSiblingIndex(), 0);
});

test('取用方式：入口不再借底栏，页面只上报建造面板显隐', () => {
    const entry = readFileSync('assets/script/app/bigmap/application/BigMapEntry.ts', 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    assert.doesNotMatch(entry, /BigMapNavigation|borrowNavBar|navigationAnchor|navigationRestore/,
        '世界页不能再搬动底栏');
    assert.match(entry, /mountOverlay\(/);
    assert.match(entry, /setDockVisibilityListener\(/);
    assert.match(entry, /setNavBarVisible\(/);

    const page = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    assert.doesNotMatch(page, /navigationAnchor|IBigMapNavigationAnchor/);

    const layout = readFileSync('assets/script/app/bigmap/view/BigMapPageLayout.ts', 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    assert.match(layout, /setDockVisibilityListener\(/);
    assert.match(layout, /syncDock\(/);
});

test('prefab 绑定：MainTabHost 只留 navBar / navBarTransform，BottomNav 用 ALWAYS Widget 贴底', () => {
    const objects = JSON.parse(
        readFileSync('assets/resources/ui/main/MainRoot.prefab', 'utf8')) as Array<Record<string, any>>;
    const tabHost = objects.find(object => object && 'navBar' in object);
    assert.ok(tabHost, 'MainTabHost 未序列化 navBar');
    assert.ok(tabHost.navBarTransform, 'MainTabHost 缺 navBarTransform 绑定');
    assert.equal('navBarWidget' in tabHost, false, '借出协议已删除，navBarWidget 绑定应一并移除');

    const navBarId = tabHost.navBar.__id__;
    const navBarNode = objects[navBarId];
    assert.equal(navBarNode._name, 'BottomNav');
    const transform = objects[tabHost.navBarTransform.__id__];
    assert.equal(transform.__type__, 'cc.UITransform');
    assert.equal(transform.node.__id__, navBarId);
    assert.ok(transform._contentSize.height > 0, '底栏高度必须来自 UITransform');

    const widget = objects.find(object => object && object.__type__ === 'cc.Widget'
        && object.node?.__id__ === navBarId);
    assert.ok(widget, 'BottomNav 必须保留贴底 Widget');
    assert.equal(widget._alignMode, 2, 'Widget 必须是 ALWAYS，换父节点/改尺寸后自动贴底');
});
