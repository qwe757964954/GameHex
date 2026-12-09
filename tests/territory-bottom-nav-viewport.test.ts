/**
 * 新手阶段被引导收起底栏时，**地图视口要补到屏幕底**（2026-12-01 用户口径
 * 「隐藏了底部菜单栏时，底部的UI栏直接隐藏，让整个背景是连贯的」）。
 *
 * 真因：`GuideComposition` 把 `BottomNav` + `BottomHud` 一起 `active = false` 了，
 * 但 `MapViewport` 还留着 prefab 的 `Widget.bottom = 168`（给底栏让位）⇒ 视口底边到屏幕底
 * 那 168px 里只剩页面级地形底图，云在视口底边被切成一条直线（截图：云田 → 白边 → 橙土）。
 *
 * 锁四件事：
 * ① 底栏在 ⇒ 视口一律不动（含"找不到底栏"：这时候也当它在，宁窄勿冲）；
 * ② 底栏收起 ⇒ `bottom = 0` 并 `updateAlignment`，视口真长到屏幕底、滚动边界重量；
 * ③ 底栏回来 ⇒ 还原成**量到的** prefab 基准（不硬编码 168）；同状态重复调不重复写；
 * ④ `update` 里排在所有早退之前（整页过场 / 战斗前奏期间引导也在收底栏），
 *    且**不许顺手重算留白** —— 那会让内容层偏移跳一百多像素（底栏显隐不该让地图挪窝）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as layoutModule from '../assets/script/app/territory/model/TerritoryMapLayout';

const MAP_PATH = 'assets/script/app/main/MainTerritoryMap.ts';

const src = (): string => readFileSync(MAP_PATH, 'utf8');
/** 去掉块 / 行注释，只留真代码 —— 防止「注释里写了就算接线」的假绿。 */
const body = (): string => src()
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

/** 从 `startMarker` 起按花括号配平切一个函数体（切不到返回空串，让断言直接红）。 */
function sliceMethod(source: string, startMarker: string): string {
    const from = source.indexOf(startMarker);
    if (from < 0) return '';
    let depth = 0;
    for (let index = from; index < source.length; index += 1) {
        const ch = source[index];
        if (ch === '{') depth += 1;
        else if (ch === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(from, index + 1);
        }
    }
    return source.slice(from);
}

// ============================================================
// 页面级夹具：转译真页面 + 假 ScrollView / Widget / UITransform
// ============================================================

/** 设计分辨率下的页面高（`Widget` 的 `top = 0`，所以视口高 = 页面高 − bottom）。 */
const PAGE_HEIGHT = 1280;

class UITransformStub {
    width = 720;
    height = 1112;
    isValid = true;
}

class WidgetStub {
    bottom = 168;
    top = 0;
    alignments = 0;
    isValid = true;
    private readonly transform: UITransformStub;

    constructor(transform: UITransformStub) {
        this.transform = transform;
    }

    /** 真 `cc.Widget` 对齐之后会改宿主 `UITransform` 的尺寸 —— 夹具照抄这一拍，否则量不到"视口变高了"。 */
    updateAlignment(): void {
        this.alignments += 1;
        this.transform.height = PAGE_HEIGHT - this.top - this.bottom;
    }
}

interface IPageFixture {
    readonly page: any;
    readonly widget: WidgetStub;
    readonly transform: UITransformStub;
    readonly viewport: number[];
    readonly pads: { bottom: number; top: number };
    readonly boundaryCalls: () => number;
    readonly nav: { isValid: boolean; activeInHierarchy: boolean } | null;
    readonly noWidget: boolean;
    readonly findHost: () => { navBar: unknown } | null;
}

function pageFixture(
    options: { navActive?: boolean; noNav?: boolean; noWidget?: boolean; bottom?: number } = {},
): IPageFixture {
    const transform = new UITransformStub();
    const widget = new WidgetStub(transform);
    widget.bottom = options.bottom ?? 168;
    transform.height = PAGE_HEIGHT - widget.bottom;
    const nav = options.noNav
        ? null
        : { isValid: true, activeInHierarchy: options.navActive ?? true };
    let boundary = 0;
    const node = {
        isValid: true,
        getComponent: (type: unknown) => {
            if (type === UITransformStub) return transform;
            if (type === WidgetStub) return options.noWidget ? null : widget;
            return null;
        },
    };
    const scroll = {
        isValid: true,
        node,
        _calculateBoundary: () => { boundary += 1; },
    };
    const viewport: number[] = [];
    const pads = { bottom: Number.NaN, top: Number.NaN };
    const mapView = {
        // `syncMapInsets` 会先判 `mapView.isValid`：漏了它整段静默跳过（用例就是靠这条抓出来的）。
        isValid: true,
        setContentPaddingBottom: (value: number) => { pads.bottom = value; },
        setContentPaddingTop: (value: number) => { pads.top = value; },
        setViewportSize: (width: number, height: number) => {
            viewport.length = 0;
            viewport.push(width, height);
        },
    };
    const findHost = (): { navBar: unknown } | null => (nav ? { navBar: nav } : null);

    const exports: { MainTerritoryMap?: new () => Record<string, unknown> } = {};
    const imports: Record<string, unknown> = {
        cc: {
            Component: class {},
            _decorator: {
                ccclass: () => (type: unknown) => type,
                property: () => () => undefined,
            },
            Widget: WidgetStub,
            UITransform: UITransformStub,
        },
        // 页面用真模块算留白（纯函数、零 cc）—— 换成空对象的话 `syncMapInsets` 会调 undefined。
        '../territory/model/TerritoryMapLayout': layoutModule,
    };
    const code = ts.transpileModule(src(), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            experimentalDecorators: true,
        },
    }).outputText;
    runInNewContext(code, { exports, console, require: (id: string) => imports[id] ?? {} });
    assert.ok(exports.MainTerritoryMap, '没转译出 MainTerritoryMap');

    const page = new exports.MainTerritoryMap!();
    Object.assign(page, {
        mapScrollView: scroll,
        mapView,
        // 视口 Widget / UITransform 由 prefab 绑定注入（页面不再 `getComponent`）。
        viewportWidget: options.noWidget ? null : widget,
        viewportTransform: transform,
        // 两条量尺换成定值：这里考的是"视口底边"，不是 HUD 测量（那两条另有 §3.11 的用例）。
        topHudBottom: () => 120,
        bottomHudInset: () => 300,
        hostHudRefs: { bottomNav: nav },
    });
    return { page, widget, transform, viewport, pads, boundaryCalls: () => boundary, nav, noWidget: !!options.noWidget, findHost };
}

// ============================================================
// ① 底栏在 / 找不到 ⇒ 视口一律不动
// ============================================================

test('① 底栏在：视口一动都不动（不留白重算、不重算边界）', () => {
    const f = pageFixture({ navActive: true });
    f.page.syncViewportForBottomNav();
    assert.equal(f.widget.bottom, 168, 'prefab 的 168 不该被碰');
    assert.equal(f.widget.alignments, 0);
    assert.equal(f.boundaryCalls(), 0);
    assert.equal(f.viewport.length, 0, '状态没变就别重算留白 / 视口尺寸');
});

test('① 找不到底栏：当"在"处理，绝不把视口顶到屏幕底', () => {
    const f = pageFixture({ noNav: true });
    f.page.syncViewportForBottomNav();
    assert.equal(f.widget.bottom, 168);
    assert.equal(f.widget.alignments, 0);
    assert.equal(f.boundaryCalls(), 0);
});

test('① 找不到底栏：直接跳过，不遍历组件树也不重试', () => {
    const f = pageFixture({ noNav: true });
    f.page.syncViewportForBottomNav();
    f.page.syncViewportForBottomNav();
    assert.equal(f.widget.bottom, 168);
    assert.equal(f.widget.alignments, 0);
    assert.equal(f.boundaryCalls(), 0);
    assert.equal(f.page.bottomNavProbeWait, undefined, '没有"探测倒计时"这套东西了（底栏由宿主注入）');
});

// ============================================================
// ② 底栏收起 ⇒ 补到屏幕底
// ============================================================

test('② 底栏收起：`bottom = 0` + 真对齐 + 视口高度变大', () => {
    const f = pageFixture({ navActive: false });
    f.page.syncViewportForBottomNav();
    assert.equal(f.widget.bottom, 0);
    assert.equal(f.widget.alignments, 1, '不显式对齐 ⇒ 这一帧量到的还是旧高度');
    assert.equal(f.transform.height, PAGE_HEIGHT, '视口要真的长到屏幕底，不能只改一个字段');
    assert.deepEqual(f.viewport, [720, PAGE_HEIGHT], '视图拿到的视口尺寸必须同步更新（散场镜头按它算倍率）');
    assert.equal(f.boundaryCalls(), 1, '视口变高要请 ScrollView 重算可滚边界（不然底下那段拖不进去）');
    assert.equal(Number.isNaN(f.pads.bottom), true,
        '🔴 不许顺手重算留白：内容层偏移 (bottom−top)/2 会跳一百多像素，底栏显隐不该让地图挪窝');
});

test('② 同状态重复调是幂等的（引导每帧都会重算 HUD）', () => {
    const f = pageFixture({ navActive: false });
    f.page.syncViewportForBottomNav();
    const alignments = f.widget.alignments;
    for (let i = 0; i < 5; i += 1) f.page.syncViewportForBottomNav();
    assert.equal(f.widget.alignments, alignments, '状态没变就别每帧重新对齐（会打断 Widget 的脏标）');
    assert.equal(f.boundaryCalls(), 1);
});

test('② 底栏回来：还原成量到的 prefab 基准，不硬编码 168', () => {
    // prefab 被美术改成 200 ⇒ 还原必须回到 200（写死 168 的话视口会凭空多条缝）。
    const f = pageFixture({ navActive: false, bottom: 200 });
    f.page.syncViewportForBottomNav();
    assert.equal(f.widget.bottom, 0);
    assert.equal(f.transform.height, PAGE_HEIGHT);
    f.nav!.activeInHierarchy = true;
    f.page.syncViewportForBottomNav();
    assert.equal(f.widget.bottom, 200, '基准取自 prefab 现场值');
    assert.equal(f.transform.height, PAGE_HEIGHT - 200);
    assert.equal(f.boundaryCalls(), 2, '两次真的改了尺寸就各重算一次');
});

// ============================================================
// ③ 退化：拿不到 Widget 就什么都不做
// ============================================================

test('③ 视口上没有 Widget：静默跳过，不抛错', () => {
    const f = pageFixture({ navActive: false, noWidget: true });
    assert.doesNotThrow(() => f.page.syncViewportForBottomNav());
    assert.equal(f.widget.alignments, 0);
    assert.equal(f.boundaryCalls(), 0);
});

// ============================================================
// ④ 源码接线
// ============================================================

test('④ `update` 里排在所有早退之前（过场 / 战斗前奏期间也得跟得住）', () => {
    const updateBody = sliceMethod(body(), 'update(dt: number): void {');
    const at = updateBody.indexOf('this.syncViewportForBottomNav();');
    assert.ok(at > 0, '`update` 里没调视口同步');
    const before = updateBody.slice(0, at);
    assert.equal(before.includes('return'), false, '必须排在所有早退之前，否则过场期间视口就不跟了');
    assert.ok(before.includes('this.heroBadge?.step(step)'), '徽标那条既有口径（最早）不许被挤掉');
});

test('④ `onLoad` 里排在留白注入之前（视口高度决定留白）', () => {
    const onLoadBody = sliceMethod(body(), 'onLoad(): void {');
    const nav = onLoadBody.indexOf('this.syncViewportForBottomNav();');
    const inset = onLoadBody.indexOf('this.syncMapInsets();');
    assert.ok(nav > 0 && inset > 0);
    assert.ok(nav < inset, '留白要先知道视口多高');
});

test('④ 底栏由宿主页注入 `hostHudRefs.bottomNav`，不写魔法字符串；也不硬编码 168', () => {
    const code = body();
    assert.ok(code.includes('this.hostHudRefs?.bottomNav'), '底栏节点必须来自宿主页注入');
    assert.equal(code.includes('findHeroTabHost'), false, '页面不再爬层级找 TabHost');
    assert.equal(code.includes("'BottomNav'"), false, '页面里不该按名字大写字符串找底栏');
    assert.equal(code.includes('bottom = 168'), false, '基准值必须量 prefab');
    assert.ok(code.includes('_calculateBoundary'), '视口改高要请 ScrollView 重算边界');
    assert.ok(code.includes('nav.activeInHierarchy'), '判据是"底栏真的没在显示"，不是 `active` 字段');
});

test('④ 视口同步里不许顺手重算留白（内容层偏移会跳一百多像素）', () => {
    const fnBody = sliceMethod(body(), 'private syncViewportForBottomNav(): void {');
    assert.ok(fnBody.length > 0);
    assert.equal(fnBody.includes('syncMapInsets'), false,
        '底栏显隐不该让地图挪窝：留白留给页面尺寸变化去重量');
    assert.ok(fnBody.includes('setViewportSize'), '「整张图入画」的倍率要拿到新视口高度');
});
