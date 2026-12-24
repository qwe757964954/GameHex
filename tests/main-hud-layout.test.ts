/**
 * 主界面 HUD 适配（`MainHudLayout`）
 * ------------------------------------------------------------------
 * 用户 2026-12-04：「新手引导结束，UI 适配会偏高」（截图红框：任务入口 / 宝箱 / 「世界」闲聊条
 * 整条悬在七格导航栏上方一大截，中间是一段空地图）。
 *
 * 根因是一处**尺寸时序**（2026-12-11 按 Creator 3.8.8 的 `Widget` 源码复核了枚举值）：
 *   · `ArenaRoot` 的 `Widget` 是 `ON_WINDOW_RESIZE`（=2）：画布尺寸变化时把设计高 1280
 *     撑到实际可见高（720×1598 的手机上差 318），但**不跟父节点尺寸走**；
 *   · `BottomHud` / `TopHud` 是 `ALWAYS`（=1）：父节点尺寸一变，引擎每帧重排就自己跟上了；
 *   · `EntranceLayer` / `OSRankEntry` / `BeginGame` / `ChestBar` 也是 `ON_WINDOW_RESIZE`，
 *     根被撑高时它们还停在 1280 的坐标系里（长屏底边差 (可见高 − 1280) / 2 = 159px）。
 *
 * 钉住两件事：
 *   1. **行为**：根节点尺寸变化后补一次对齐，`ON_WINDOW_RESIZE` 的子模块落到按新尺寸算出的位置；
 *   2. **前提**：prefab 里 `ArenaRoot` = `ON_WINDOW_RESIZE`(2)、`BottomHud` = `ALWAYS`(1) 且底对齐
 *      —— 任何一条变了，这段补对齐就该重新评估。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { assetPath } from './helpers/asset-paths';
import * as hudTopLayout from '../assets/script/app/common/HudTopLayout';

// ---------------------------------------------------------------- 模块加载

function resolveSpecifier(fromFile: string, specifier: string): string {
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) return specifier;
    const resolved = posix.normalize(posix.join(posix.dirname(fromFile), specifier));
    return resolved.endsWith('.ts') ? resolved : `${resolved}.ts`;
}

const classDecorator = () => (value: unknown) => value;
const propertyDecorator = () => () => {};

const SIZE_CHANGED = 'size-changed';

/** 可见尺寸：默认按 720×1598 的长屏手机（720 / 1598 ≈ 0.45，与用户截图一致）。 */
const visible = { width: 720, height: 1598 };

class FakeWidget {
    isValid = true;
    enabled = true;
    node: FakeNode | null = null;
    top = 0;
    /** 盒高与底边距：`updateAlignment()` 按**当前**父级高度算落点（引擎同一套语义）。 */
    boxHeight = 260;
    bottom = 0;
    alignCount = 0;

    updateAlignment(): void {
        this.alignCount += 1;
        const parentHeight = this.node?.parent ? this.node.parent.height : 0;
        this.node?.setPosition(this.node.position.x, -parentHeight / 2 + this.boxHeight / 2 + this.bottom, 0);
    }
}

class FakeNode {
    isValid = true;
    name = '';
    height = 1280;
    children: FakeNode[] = [];
    parent: FakeNode | null = null;
    position = { x: 0, y: 0, z: 0 };
    private components: any[] = [];
    private listeners = new Map<string, Array<{ callback: () => void; target: any }>>();

    constructor(name = '') {
        this.name = name;
    }

    attach(component: any): void {
        component.node = this;
        this.components.push(component);
    }

    addChild(child: FakeNode): void {
        child.parent = this;
        this.children.push(child);
    }

    getComponent<T>(cls: new (...args: any[]) => T): T | null {
        return this.components.find((component) => component instanceof cls) ?? null;
    }

    on(event: string, callback: () => void, target?: any): void {
        const list = this.listeners.get(event) ?? [];
        list.push({ callback, target });
        this.listeners.set(event, list);
    }

    off(event: string, callback: () => void): void {
        const list = this.listeners.get(event) ?? [];
        this.listeners.set(event, list.filter((entry) => entry.callback !== callback));
    }

    setPosition(x: number, y: number, z = 0): void {
        this.position = { x, y, z };
    }

    /** 模拟「这棵子树被撑到新高度」。 */
    resize(height: number): void {
        this.height = height;
        for (const entry of this.listeners.get(SIZE_CHANGED) ?? []) entry.callback.call(entry.target);
    }
}

class FakeComponent {
    node!: FakeNode;
    isValid = true;
}

class FakeUITransform {
    isValid = true;
    node: FakeNode | null = null;
    constructor(public width = 720, public height = 1280) {}
}

function loadLayout(): any {
    const context = {
        exports: {} as any,
        console,
        require: (name: string) => {
            if (name === 'cc') {
                return {
                    _decorator: { ccclass: classDecorator, property: propertyDecorator },
                    Component: FakeComponent,
                    Node: { EventType: { SIZE_CHANGED } },
                    sys: { getSafeAreaRect: () => ({ y: 0, height: visible.height }) },
                    UITransform: FakeUITransform,
                    view: { getVisibleSize: () => visible, on: () => {}, off: () => {} },
                    Widget: FakeWidget,
                };
            }
            if (name === '../common/HudTopLayout') return hudTopLayout;
            assert.fail(`MainHudLayout 不该再引用 ${name}（解析为 ${resolveSpecifier('assets/script/app/main/MainHudLayout.ts', name)}）`);
        },
    } as any;
    context.module = { exports: context.exports };
    const output = ts.transpileModule(readFileSync('assets/script/app/main/MainHudLayout.ts', 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            experimentalDecorators: true,
        },
    }).outputText;
    runInNewContext(output, context);
    return context.exports;
}

/** 造一个「ArenaRoot + 底栏」的页面：根节点撑满可见区，底栏靠 Widget 贴底。 */
function buildPage(): { root: FakeNode; layout: any; bottomHud: FakeNode; widget: FakeWidget } {
    const { MainHudLayout } = loadLayout();
    const root = new FakeNode('ArenaRoot');
    root.height = 1280;

    const viewport = new FakeUITransform(720, 1280);
    viewport.node = root;

    const topHud = new FakeNode('TopHud');
    topHud.attach(new FakeWidget());
    root.addChild(topHud);

    const bottomHud = new FakeNode('BottomHud');
    const widget = new FakeWidget();
    bottomHud.attach(widget);
    root.addChild(bottomHud);

    const layout = new MainHudLayout();
    layout.node = root;
    layout.viewport = viewport;
    layout.topHudWidget = topHud.getComponent(FakeWidget);
    return { root, layout, bottomHud, widget };
}

// ---------------------------------------------------------------- 1. 行为

test('适配：根节点撑到可见高后，底栏重新对齐到底边（不许停在设计高 1280 的底）', () => {
    const { root, layout, bottomHud } = buildPage();

    layout.onEnable();
    assert.equal(bottomHud.position.y, -510, '按设计高 1280 落位＝−510（prefab 里的值）');

    // 第一帧 update：`ArenaRoot` 的 Widget（ON_WINDOW_RESIZE）把 1280 撑到可见高 1598。
    root.height = visible.height;
    layout.viewport.height = visible.height;
    // 🔴 这一发就是本次修复：根节点尺寸变化 ⇒ 底部挂件跟着换底边。
    root.resize(visible.height);
    assert.equal(bottomHud.position.y, -669, '底边跟着撑高走：(1598 − 1280) / 2 = 159px 的差必须补掉');
    // 旧行为是停在 −510，于是底栏悬在导航栏（152 高）上方 159px —— 用户截图里的「偏高」。
    assert.notEqual(bottomHud.position.y, -510);
});

test('适配：顶栏仍在根节点尺寸变化时重算，不被底栏那条分支带偏', () => {
    const { root, layout } = buildPage();
    layout.onEnable();
    // 根节点撑高时，`viewport`（同一节点的 UITransform）跟着变成可见高。
    root.height = visible.height;
    layout.viewport.height = visible.height;
    root.resize(visible.height);
    // 长屏：可见高 1598 ⇒ 额外高度 318，一半 159 超过上限 (131 − 16) ⇒ 取 115。
    assert.equal(layout.topHudWidget.top, 16 + 115, '顶栏顶部留白取「长屏上限」这一支');
});

test('适配：只碰直接子节点的 Widget，子节点没有 Widget 就跳过', () => {
    const { root, layout } = buildPage();
    const plain = new FakeNode('Plain');
    root.addChild(plain);
    layout.onEnable();
    const before = plain.position.y;
    root.resize(visible.height);
    assert.equal(plain.position.y, before, '没有 Widget 的模块位置由自己的逻辑管，不许被动');
});

// ---------------------------------------------------------------- 2. 前提

test('前提：ArenaRoot 是 ON_WINDOW_RESIZE、BottomHud 是 ALWAYS 且底对齐', () => {
    const prefab = JSON.parse(readFileSync(assetPath('ui/main/ArenaRoot.prefab'), 'utf8')) as Array<Record<string, any>>;
    const indexOfNode = (name: string): number => {
        const index = prefab.findIndex((entry) => entry.__type__ === 'cc.Node' && entry._name === name);
        assert.ok(index >= 0, `ArenaRoot.prefab 里找不到 ${name}`);
        return index;
    };
    const widgetOf = (index: number): Record<string, any> => {
        const node = prefab[index];
        for (const ref of (node._components as Array<{ __id__: number }>) ?? []) {
            const component = prefab[ref.__id__];
            if (component.__type__ === 'cc.Widget') return component;
        }
        assert.fail(`${node._name} 上没有 cc.Widget`);
    };

    // 枚举值以 Creator 3.8.8 `cocos/ui/widget.ts` 的 `AlignMode` 为准：ONCE=0、ALWAYS=1、ON_WINDOW_RESIZE=2。
    const rootWidget = widgetOf(indexOfNode('ArenaRoot'));
    assert.equal(rootWidget._alignMode, 2, 'ArenaRoot 是 ON_WINDOW_RESIZE：画布尺寸变化时撑到可见区');

    const bottomWidget = widgetOf(indexOfNode('BottomHud'));
    assert.equal(bottomWidget._alignMode, 1, 'BottomHud 是 ALWAYS：父级尺寸变化后自己跟到新底边');
    assert.equal(bottomWidget._alignFlags & 4, 4, 'BottomHud 要对齐底边');
    assert.equal(bottomWidget._bottom, 0, '底边留 0：整条 HUD 贴屏幕底，导航栏压在上面');
});

test('销毁顺序：viewport 的 node 被清空时 onDisable 不抛错', () => {
    const { layout } = buildPage();
    layout.onEnable();
    layout.viewport.node = null;
    assert.doesNotThrow(() => layout.onDisable());
});

test('前提：页面根尺寸变化时确实挂了重排（源码守卫）', () => {
    const source = readFileSync('assets/script/app/main/MainHudLayout.ts', 'utf8');
    assert.match(source, /this\.viewport\.node\.on\(Node\.EventType\.SIZE_CHANGED, this\.applyLayout, this\)/,
        '必须订阅根节点 SIZE_CHANGED —— 那是「撑好了」的唯一信号');
    const applyAt = source.indexOf('private applyLayout(');
    assert.ok(applyAt > 0);
    const applyBody = source.slice(applyAt, source.indexOf('private realignChildren('));
    assert.match(applyBody, /if \(this\.topHudWidget\.enabled\) this\.topHudWidget\.updateAlignment\(\);[\s\S]*this\.realignChildren\(\);/,
        '顶栏对齐要跳过被入场播放器接管的 Widget，再统一重排子模块');
    const realignAt = source.indexOf('private realignChildren(');
    const realignBody = source.slice(realignAt, source.indexOf('\n    }\n', realignAt));
    assert.match(realignBody, /for \(const child of this\.node\.children\)/, '只遍历直接子节点');
    assert.match(realignBody, /getComponent\(Widget\)/, '取子节点的 Widget');
    assert.match(realignBody, /widget\.isValid && widget\.enabled/, '失效 / 被禁用的 Widget 不许动');
});
