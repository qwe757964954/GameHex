import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

/**
 * 2026-12-04：底栏挂载改为「组件绑定」——
 * 页面侧用 `BigMapPageLayout.designDock`（Inspector 绑定），底栏侧用 `MainTabHost` 绑定的
 * `Widget` / `UITransform` 句柄；`BigMapNavigation` 只做换父节点 / 排顺序 / 贴底。
 */
function loadNavigation(): { source: string; exports: Record<string, Function> } {
    const source = readFileSync('assets/script/app/bigmap/view/BigMapNavigation.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    const exports: Record<string, Function> = {};
    // 新实现只接收调用方绑定好的引用，运行时不再 require('cc') 取节点/组件。
    runInNewContext(code, { exports, require: () => ({}) });
    return { source, exports };
}

/** `MainTabHost` 只依赖 cc 与三个轻模块；借出 / 归还底栏的逻辑可在沙箱里直接跑。 */
function loadMainTabHost(): Record<string, any> {
    const source = readFileSync('assets/script/app/main/MainTabHost.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    const exports: Record<string, any> = {};
    runInNewContext(code, { exports, require: (name: string) => {
        if (name === 'cc') return {
            _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
            Component: class { isValid = true; }, Node: class {}, UITransform: class {}, Widget: class {},
            Button: { EventType: { CLICK: 'click' } }, CCInteger: Number, Vec3: { ZERO: {} },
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
    isValid = true;
    parent: FakeNode | null = null;
    children: FakeNode[] = [];
    position = { x: 12, y: 23, z: 0, clone() { return { ...this }; } };
    constructor(name = '') { this.name = name; }
    getChildByName(name: string) { return this.children.find(child => child.name === name) ?? null; }
    getSiblingIndex() { return this.parent?.children.indexOf(this) ?? 0; }
    setSiblingIndex(index: number) {
        if (!this.parent) return;
        const siblings = this.parent.children;
        siblings.splice(siblings.indexOf(this), 1);
        siblings.splice(index, 0, this);
    }
    setParent(parent: FakeNode | null) {
        if (this.parent) this.parent.children.splice(this.getSiblingIndex(), 1);
        this.parent = parent;
        parent?.children.push(this);
    }
    setPosition(position: { x: number; y: number; z: number } | number, vertical?: number) {
        if (typeof position === 'number') Object.assign(this.position, { x: position, y: vertical, z: 0 });
        else Object.assign(this.position, position);
    }
}

test('借底栏：挂到 DesignDock 同层且排在它前面，归还父节点/顺序/位置且只释放一次', () => {
    const { exports } = loadNavigation();
    const mainRoot = new FakeNode('MainRoot');
    const navigation = new FakeNode('BottomNav');
    navigation.setParent(mainRoot);
    const page = new FakeNode('BigMapPage');
    const dock = new FakeNode('DesignDock');
    dock.setParent(page);
    const afterDock = new FakeNode('Backdrop');
    afterDock.setParent(page);

    let releases = 0;
    const bar = { node: navigation, height: 150, release: () => { releases += 1; } };
    const mounted = exports.mountBigMapNavigation(bar, { dock, pageHeight: 1466 });

    assert.equal(navigation.parent, page);
    assert.equal(navigation.getSiblingIndex(), 0, '底栏必须排在 DesignDock 之前（同层）');
    assert.equal(dock.getSiblingIndex(), 1);
    assert.equal(afterDock.getSiblingIndex(), 2);
    assert.equal(navigation.position.y, -658, '贴页面底边：-pageHeight/2 + height/2');
    assert.equal(releases, 0, '挂载阶段不释放');

    mounted.restore();
    mounted.restore();
    assert.equal(navigation.parent, mainRoot);
    assert.equal(navigation.getSiblingIndex(), 0);
    assert.equal(navigation.position.x, 12);
    assert.equal(navigation.position.y, 23);
    assert.equal(releases, 1, '归还只恢复一次底栏 Widget');
});

test('MainTabHost 借出底栏：高度来自 Inspector 绑定，Widget 借出停用、归还恢复且只写一次', () => {
    const { MainTabHost } = loadMainTabHost();
    const host = new MainTabHost() as any;
    host.navBar = { name: 'BottomNav' };
    let enabled = true;
    let writes = 0;
    host.navBarWidget = {
        isValid: true,
        get enabled() { return enabled; },
        set enabled(value: boolean) { writes += 1; enabled = value; },
    };
    host.navBarTransform = { height: 152 };
    assert.equal(host.navBarHeight, 152, '底栏高度来自绑定的 UITransform');
    const bar = host.borrowNavBar();
    assert.equal(bar.node, host.navBar);
    assert.equal(bar.height, 152);
    assert.equal(enabled, false, '借出期间必须先停用贴底 Widget');
    bar.release();
    bar.release();
    assert.equal(enabled, true, '归还恢复 Widget 原状态');
    assert.equal(writes, 2, '借出 1 次 + 归还 1 次；重复归还不重复写');
});

test('取用方式：运行期不按节点名找页面结构，也不 getComponent 摸底栏', () => {
    const { source } = loadNavigation();
    const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /getChildByName/, '页面结构必须来自组件绑定，不能按节点名猜');
    assert.doesNotMatch(code, /getComponent\(/, '底栏 Widget/高度必须来自借用句柄');
    assert.doesNotMatch(code, /['"]DesignDock['"]|['"]BigMapPage['"]/, '不再依赖页面预制体内部节点名');
    assert.match(code, /IMainNavBarBorrow/, '底栏布局状态由 MainTabHost 的借用句柄持有');
});

test('prefab 绑定：页面 DesignDock 是根的直接子节点，主界面把底栏自己的 Widget/UITransform 绑进 MainTabHost', () => {
    const pageObjects = JSON.parse(
        readFileSync('assets/bundles/bigmap/ui/BigMapPage.prefab', 'utf8')) as Array<Record<string, any>>;
    const layout = pageObjects.find(object => object && 'designDock' in object);
    assert.ok(layout, 'BigMapPageLayout 未序列化 designDock');
    const dock = pageObjects[layout.designDock.__id__];
    assert.equal(dock._name, 'DesignDock');
    assert.equal(dock._parent.__id__, layout.node.__id__, 'DesignDock 必须是页面预制体根的直接子节点，底栏才与它同层');

    const mainObjects = JSON.parse(
        readFileSync('assets/resources/ui/main/MainRoot.prefab', 'utf8')) as Array<Record<string, any>>;
    const tabHost = mainObjects.find(object => object && 'navBar' in object);
    assert.ok(tabHost, 'MainTabHost 未序列化 navBar');
    const navBarId = tabHost.navBar.__id__;
    for (const [key, type] of [['navBarWidget', 'cc.Widget'], ['navBarTransform', 'cc.UITransform']] as const) {
        assert.ok(tabHost[key], `MainTabHost 缺 ${key} 绑定`);
        const component = mainObjects[tabHost[key].__id__];
        assert.equal(component.__type__, type, `${key} 绑错了组件类型`);
        assert.equal(component.node.__id__, navBarId, `${key} 必须绑在 BottomNav 节点上`);
    }
});
