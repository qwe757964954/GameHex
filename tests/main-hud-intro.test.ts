/**
 * 章节地图（主城 / 领地页）模块入场单测
 * ------------------------------------------------------------------
 * 需求（2026-11-18）③：*回到【章节地图】各模块的 UI 平滑进入*。
 *
 * 2026-12-11 按审查结论收敛职责：模块 / UIOpacity / Widget 全部由 `ArenaRoot.prefab`
 * 序列化绑定，播放器只做时序、逐帧姿态与复位。钉住五件事：
 *   1. **prefab 绑定**：targets / opacities / widgets 与节奏表同序、等长、指向模块自己；
 *   2. **节奏表 / 进度公式**：模块名是真实直接子节点，延迟递增，边界不抛；
 *   3. **播放器行为**：预备即藏、就绪起表、2.5s 兜底、只播一次、打断 / 调度失败复位；
 *   4. **布局单写者**：入场期间模块的 Widget 关着（否则 ALWAYS 每帧重排会抹掉位移），
 *      收尾交还并按**当前**父级尺寸落位；
 *   5. **接线**：`MainPage` 直接持有播放器，presented 触发，`onLoad` 不起播。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as UIMotion from '../assets/script/framework/ui/UIMotion';
import {
    MAIN_HUD_INTRO_PLAN,
    mainHudIntroProgress,
    mainHudIntroTotalSeconds,
} from '../assets/script/app/main/MainHudMotion';
import { assetPath } from './helpers/asset-paths';
import { readSource } from './helpers/source-text';

// ---------------------------------------------------------------- 模块加载

function resolveSpecifier(fromFile: string, specifier: string): string {
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) return specifier;
    const resolved = posix.normalize(posix.join(posix.dirname(fromFile), specifier));
    return resolved.endsWith('.ts') ? resolved : `${resolved}.ts`;
}

/** 可控时钟：`Date.now()` 由用例推进。 */
let clockMs = 0;

function loadModule(path: string, dependencies: Record<string, unknown>): any {
    const context = {
        exports: {} as any,
        console,
        Date: { now: () => clockMs },
        require: (name: string) => {
            if (name.endsWith('/UIMotion')) return UIMotion;
            const key = resolveSpecifier(path, name);
            assert.ok(key in dependencies, `${path} 引用了未提供的依赖：${name}（解析为 ${key}）`);
            return dependencies[key];
        },
    };
    const output = ts.transpileModule(readFileSync(path, 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            experimentalDecorators: true,
        },
    }).outputText;
    runInNewContext(output, context);
    return context.exports;
}

const classDecorator = () => (value: unknown) => value;
const propertyDecorator = () => () => {};

// ---------------------------------------------------------------- 假 cc 夹具

class Vec3 {
    constructor(public x = 0, public y = 0, public z = 0) {}
    set(x: number, y: number, z = 0): this {
        this.x = x;
        this.y = y;
        this.z = z;
        return this;
    }
}

class FakeUIOpacity {
    isValid = true;
    opacity = 255;
    node: FakeNode | null = null;
}

/**
 * 布局组件替身：`updateAlignment()` 把节点摆到 {@link restingY}（模拟「按当前父级尺寸算出来的落点」）。
 * 父级撑高的过程在用例里就是改这个数 —— 它一变，下一帧对齐就该落到新位置。
 */
class FakeWidget {
    isValid = true;
    enabled = true;
    node: FakeNode | null = null;
    /** 当前布局给出的静止位 y。 */
    restingY = 0;
    alignCount = 0;
    /** 注入一次对齐异常（用例验「中途抛异常也要复位」）。 */
    failNextAlign = false;

    updateAlignment(): void {
        this.alignCount += 1;
        if (this.failNextAlign) {
            this.failNextAlign = false;
            throw new Error('align failed');
        }
        if (!this.node) return;
        this.node.setPosition(this.node.position.x, this.restingY, this.node.position.z);
    }
}

class FakeNode {
    isValid = true;
    activeInHierarchy = true;
    name = '';
    position = new Vec3();
    scale = new Vec3(1, 1, 1);

    constructor(name = '') {
        this.name = name;
    }

    setScale(x: number | Vec3, y?: number, z = 1): void {
        if (x instanceof Vec3) {
            this.scale.set(x.x, x.y, x.z);
            return;
        }
        this.scale.set(x, y ?? x, z);
    }

    setPosition(x: number | Vec3, y = 0, z = 0): void {
        if (x instanceof Vec3) {
            this.position.set(x.x, x.y, x.z);
            return;
        }
        this.position.set(x, y, z);
    }

    destroy(): void {
        this.isValid = false;
    }
}

class FakeComponent {
    node!: FakeNode;
    isValid = true;
    /** 注入一次 `schedule` 失败（`play()` 的启动失败复位）。 */
    failSchedule = false;
    /** 注入一次 `scheduleOnce` 失败（`prepare()` 的预备失败复位）。 */
    failScheduleOnce = false;
    private readonly scheduled = new Set<() => void>();
    private readonly once = new Set<() => void>();

    schedule(callback: () => void, _interval = 0): void {
        if (this.failSchedule) {
            this.failSchedule = false;
            throw new Error('schedule failed');
        }
        this.scheduled.add(callback);
    }

    /** 兜底计时（`prepare` 用）；与逐帧调度分开记，用例可以单独触发。 */
    scheduleOnce(callback: () => void, _delay = 0): void {
        if (this.failScheduleOnce) {
            this.failScheduleOnce = false;
            throw new Error('scheduleOnce failed');
        }
        this.once.add(callback);
    }

    unschedule(callback: () => void): void {
        this.scheduled.delete(callback);
        this.once.delete(callback);
    }

    runScheduled(): void {
        for (const callback of Array.from(this.scheduled)) callback();
    }

    /** 触发兜底计时（模拟"等太久了"）。 */
    runOnce(): void {
        for (const callback of Array.from(this.once)) {
            this.once.delete(callback);
            callback();
        }
    }

    get scheduledCount(): number {
        return this.scheduled.size;
    }

    get onceCount(): number {
        return this.once.size;
    }
}

let introModule: any = null;

function loadIntro(): any {
    if (!introModule) {
        introModule = loadModule('assets/script/app/main/MainHudIntro.ts', {
            cc: {
                _decorator: { ccclass: classDecorator, property: propertyDecorator },
                Component: FakeComponent,
                Node: FakeNode,
                UIOpacity: FakeUIOpacity,
                Vec3,
                Widget: FakeWidget,
            },
            'assets/script/app/main/MainHudMotion.ts': {
                MAIN_HUD_INTRO_PLAN,
                mainHudIntroProgress,
                mainHudIntroTotalSeconds,
            },
        });
    }
    return introModule;
}

/** 与 prefab 一致的静止落点（只影响断言数字，不影响公式）。 */
const RESTING_Y: Readonly<Record<string, number>> = {
    EntranceLayer: 0,
    TopHud: 400,
    BottomHud: -510,
    OSRankEntry: -326,
    BeginGame: -345,
    ChestBar: -329,
};

/** prefab 里默认收起的模块（`active=false`）：入场必须跳过。 */
const HIDDEN_BY_DEFAULT = new Set(['EntranceLayer', 'OSRankEntry', 'ChestBar']);

interface IHarness {
    readonly player: any;
    readonly targets: FakeNode[];
    readonly opacities: FakeUIOpacity[];
    readonly widgets: FakeWidget[];
    nodeOf(name: string): FakeNode;
    opacityOf(name: string): FakeUIOpacity;
    widgetOf(name: string): FakeWidget;
}

/** 按 prefab 的绑定方式直接组装播放器：targets / opacities / widgets 与节奏表同序。 */
function createPlayer(): IHarness {
    const { MainHudIntroPlayer } = loadIntro();
    const targets = MAIN_HUD_INTRO_PLAN.map((item) => {
        const node = new FakeNode(item.name);
        node.setPosition(0, RESTING_Y[item.name], 0);
        node.activeInHierarchy = !HIDDEN_BY_DEFAULT.has(item.name);
        return node;
    });
    const opacities = targets.map((node) => {
        const opacity = new FakeUIOpacity();
        opacity.node = node;
        return opacity;
    });
    const widgets = targets.map((node) => {
        const widget = new FakeWidget();
        widget.node = node;
        widget.restingY = node.position.y;
        return widget;
    });
    const player = new MainHudIntroPlayer();
    player.node = new FakeNode('ArenaRoot');
    player.targets = targets;
    player.opacities = opacities;
    player.widgets = widgets;
    const indexOf = (name: string): number => MAIN_HUD_INTRO_PLAN.findIndex((item) => item.name === name);
    return {
        player,
        targets,
        opacities,
        widgets,
        nodeOf: (name) => targets[indexOf(name)],
        opacityOf: (name) => opacities[indexOf(name)],
        widgetOf: (name) => widgets[indexOf(name)],
    };
}

// ---------------------------------------------------------------- prefab 读取

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Cocos 的脚本 cid（uuid 压缩）：prefab 里组件的 `__type__`。 */
function compressUuid(uuid: string): string {
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const value = parseInt(hex.slice(i, i + 3), 16);
        out += ALPHABET[value >> 6] + ALPHABET[value & 63];
    }
    return out;
}

function scriptCid(metaPath: string): string {
    return compressUuid(JSON.parse(readFileSync(metaPath, 'utf8')).uuid as string);
}

function prefabObjects(): Array<Record<string, any>> {
    return JSON.parse(readFileSync(assetPath('ui/main/ArenaRoot.prefab'), 'utf8')) as Array<Record<string, any>>;
}

function nodeIdOf(objects: Array<Record<string, any>>, name: string): number {
    const id = objects.findIndex((entry) => entry.__type__ === 'cc.Node' && entry._name === name);
    assert.ok(id >= 0, `ArenaRoot.prefab 找不到节点 ${name}`);
    return id;
}

function componentIdsOf(objects: Array<Record<string, any>>, nodeId: number): number[] {
    return ((objects[nodeId]._components as Array<{ __id__: number }> | undefined) ?? []).map((ref) => ref.__id__);
}

function deref(objects: Array<Record<string, any>>, list: Array<{ __id__: number }>): Array<Record<string, any>> {
    return list.map((ref) => objects[ref.__id__]);
}

// ---------------------------------------------------------------- 1. prefab 绑定

test('prefab 绑定：播放器按节奏表顺序绑好 targets / opacities / widgets', () => {
    const objects = prefabObjects();
    const rootId = nodeIdOf(objects, 'ArenaRoot');
    const introCid = scriptCid('assets/script/app/main/MainHudIntro.ts.meta');
    const mainPageCid = scriptCid('assets/script/app/main/MainPage.ts.meta');
    const playerId = componentIdsOf(objects, rootId).find((id) => objects[id].__type__ === introCid);
    assert.ok(playerId != null, 'ArenaRoot 必须挂 MainHudIntroPlayer（不再运行时补挂）');
    const player = objects[playerId!];

    const names = MAIN_HUD_INTRO_PLAN.map((item) => item.name);
    const targetNodes = deref(objects, player.targets);
    assert.deepEqual(targetNodes.map((node) => node._name), names,
        'targets 的顺序必须与 MAIN_HUD_INTRO_PLAN 一致：运行时就按这个下标取节奏');
    assert.equal(targetNodes.length, names.length);
    assert.equal(player.opacities.length, names.length, 'opacities 必须与 targets 等长');
    assert.equal(player.widgets.length, names.length, 'widgets 必须与 targets 等长');

    const directChildren = new Set(((objects[rootId]._children as Array<{ __id__: number }>) ?? []).map((ref) => ref.__id__));
    for (let index = 0; index < names.length; index += 1) {
        const label = names[index];
        const nodeId = nodeIdOf(objects, label);
        assert.equal(objects.indexOf(targetNodes[index]), nodeId, `${label} 的绑定位置`);
        assert.ok(directChildren.has(nodeId), `${label} 必须是 ArenaRoot 的直接子节点`);

        const opacityId = player.opacities[index].__id__ as number;
        const opacity = objects[opacityId];
        assert.equal(opacity.__type__, 'cc.UIOpacity', `${label} 必须序列化引用自己的 UIOpacity`);
        assert.equal(opacity.node.__id__, nodeId, `${label} 的 UIOpacity 必须挂在模块自己身上`);
        assert.equal(opacity._opacity, 255, `${label} 的初始透明度必须是 255（入场首帧才写 0）`);
        assert.equal(opacity._enabled, true);

        const widget = objects[player.widgets[index].__id__ as number];
        assert.equal(widget.__type__, 'cc.Widget', `${label} 必须序列化引用自己的 Widget`);
        assert.equal(widget.node.__id__, nodeId, `${label} 的 Widget 必须挂在模块自己身上`);
        assert.equal(widget._enabled, true, `${label} 的 Widget 在 prefab 里必须是开的（入场由播放器临时关）`);
    }

    const mainPage = objects.find((entry) => entry.__type__ === mainPageCid);
    assert.ok(mainPage, 'ArenaRoot.prefab 必须挂 MainPage');
    assert.deepEqual(mainPage!.hudIntro, { __id__: playerId }, 'MainPage 必须序列化引用播放器');
});

test('prefab 绑定：TopHud / EntranceLayer 自带的 UIOpacity 不是运行时补的', () => {
    const objects = prefabObjects();
    const introCid = scriptCid('assets/script/app/main/MainHudIntro.ts.meta');
    const player = objects[componentIdsOf(objects, nodeIdOf(objects, 'ArenaRoot'))
        .find((id) => objects[id].__type__ === introCid)!];
    const byName = new Map(MAIN_HUD_INTRO_PLAN.map((item, index) => [item.name, index]));
    for (const name of ['TopHud', 'EntranceLayer']) {
        const index = byName.get(name)!;
        const nodeId = nodeIdOf(objects, name);
        const owned = componentIdsOf(objects, nodeId).filter((id) => objects[id].__type__ === 'cc.UIOpacity');
        assert.deepEqual(owned, [player.opacities[index].__id__],
            `${name} 必须恰好挂一个 UIOpacity，且就是播放器绑定的那个`);
    }
});

test('源码：播放器不再运行时找节点 / 补挂组件，包装函数已删除', () => {
    const source = readSource('assets/script/app/main/MainHudIntro.ts');
    assert.doesNotMatch(source, /getChildByName/, '不许再按节点名找模块（prefab 已按顺序绑定）');
    assert.doesNotMatch(source, /addComponent/, '不许再运行时补挂 UIOpacity');
    assert.doesNotMatch(source, /getComponent\(/, '不许再运行时查 Widget');
    assert.doesNotMatch(source, /playMainHudIntro|prepareMainHudIntro/, '外层包装函数已删除，页面直接持有播放器');
});

// ---------------------------------------------------------------- 2. 节奏表

test('入场节奏表：模块名必须是 ArenaRoot 的真实直接子节点', () => {
    const objects = prefabObjects();
    const rootId = nodeIdOf(objects, 'ArenaRoot');
    const names = ((objects[rootId]._children as Array<{ __id__: number }>) ?? [])
        .map((child) => objects[child.__id__]._name as string);
    assert.ok(names.length > 0);

    const planned = MAIN_HUD_INTRO_PLAN.map((item) => item.name);
    assert.equal(new Set(planned).size, planned.length, '节奏表不许出现重名模块');
    for (const name of planned) {
        assert.ok(names.includes(name), `节奏表里的 ${name} 不在 ArenaRoot 的直接子节点里（改名了？）`);
    }
    // 顶栏 / 底栏这两块必须在，否则「各模块平滑进入」名不副实。
    for (const required of ['TopHud', 'BottomHud']) {
        assert.ok(planned.includes(required), `节奏表缺少 ${required}`);
    }
    // 🔴 `MapRoot` **不许**进节奏表：它是这一页的底图，加载期间必须一直在位。
    // 给它做位移 / 淡入就等于「等地图就绪了再把整屏推开」= 用户 2026-11-23 说的
    // 「出现一个空场景…画面会显得跳一下」。
    assert.ok(!planned.includes('MapRoot'), '节奏表不许再动 MapRoot（底图必须一到就在）');
});

test('入场节奏表：延迟递增，顶栏从上落下、底栏从下浮起', () => {
    let previousDelay = -1;
    for (const item of MAIN_HUD_INTRO_PLAN) {
        assert.ok(item.delay > previousDelay, `${item.name} 的延迟必须比前一个更大（同时起播就没有层次）`);
        previousDelay = item.delay;
        assert.ok(item.seconds > 0, `${item.name} 必须有正的时长`);
        assert.ok(item.scaleFrom > 0 && item.scaleFrom <= 1, `${item.name} 的起始缩放落在 (0, 1]`);
    }

    const byName = new Map(MAIN_HUD_INTRO_PLAN.map((item) => [item.name, item]));
    assert.ok(byName.get('TopHud')!.offsetY > 0, '顶栏从上往下落');
    assert.ok(byName.get('BottomHud')!.offsetY < 0, '底栏从下往上升');
});

test('入场进度：按各自的 delay / 时长推进，边界不抛', () => {
    assert.equal(mainHudIntroProgress(0.2, 0.4, 0), 0, '还没到自己的延迟');
    assert.equal(mainHudIntroProgress(0.2, 0.4, 0.2), 0, '刚到延迟那一刻是起点');
    assert.equal(mainHudIntroProgress(0.2, 0.4, 0.4), 0.5, '过半时长就是半程');
    assert.equal(mainHudIntroProgress(0.2, 0.4, 5), 1, '超过就停在终点');
    assert.equal(mainHudIntroProgress(0.2, 0, 5), 1, '零时长视为已经到位');
    assert.equal(mainHudIntroProgress(Number.NaN, 0.4, 0.5), 1, '脏延迟直接落终点（宁可不动，也不要卡住）');

    const total = mainHudIntroTotalSeconds();
    assert.ok(total > 0);
    assert.equal(total, Math.max(...MAIN_HUD_INTRO_PLAN.map((item) => item.delay + item.seconds)));
});

// ---------------------------------------------------------------- 3. 播放器

test('入场播放：起播当帧落起始态，走完逐项复位并停调度', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    harness.player.play();
    const top = harness.nodeOf('TopHud');
    assert.equal(harness.opacityOf('TopHud').opacity, 0, '起播当帧顶栏就该是透明的');
    assert.equal(top.position.y, 440, '起播当帧应当在上方 40px 处');

    clockMs += mainHudIntroTotalSeconds() * 1000;
    harness.player.runScheduled();
    assert.equal(harness.opacityOf('TopHud').opacity, 255, '走完必须完全不透明');
    assert.equal(top.position.y, 400, '走完必须回到布局给出的落点');
    assert.equal(top.scale.x, 1);
    assert.equal(harness.widgetOf('TopHud').enabled, true, '走完必须把 Widget 交还');
    assert.equal(harness.player.scheduledCount, 0, '落位即停调度');
});

test('入场播放：收起的模块跳过，透明度 / 位置 / Widget 都不碰', () => {
    const harness = createPlayer();
    clockMs = 3_000;
    harness.player.play();
    for (const name of HIDDEN_BY_DEFAULT) {
        assert.equal(harness.opacityOf(name).opacity, 255, `${name} 不该被藏起来`);
        assert.equal(harness.nodeOf(name).position.y, RESTING_Y[name], `${name} 不该被挪动`);
        assert.equal(harness.widgetOf(name).enabled, true, `${name} 的 Widget 不该被接管`);
        assert.equal(harness.widgetOf(name).alignCount, 0);
    }
});

test('入场播放：被打断（切 tab / 进战斗）也要复位，不留半透明 HUD', () => {
    const harness = createPlayer();
    clockMs = 5_000;
    harness.player.play();
    clockMs += 60;
    harness.player.runScheduled();
    assert.ok(harness.opacityOf('TopHud').opacity < 255, '中途确实是半透明');

    harness.player.onDisable();
    assert.equal(harness.opacityOf('TopHud').opacity, 255, '打断必须立刻恢复不透明');
    assert.equal(harness.nodeOf('TopHud').position.y, 400, '打断必须把位置写回布局落点');
    assert.equal(harness.widgetOf('TopHud').enabled, true);
    assert.equal(harness.player.scheduledCount, 0);
});

// ------------------------------------- 3b. 挂载先摆位、就绪只起表

test('入场预备：挂载当场藏好 HUD，但**不**开始播放（地图还没就绪）', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    harness.player.prepare();
    const top = harness.nodeOf('TopHud');
    assert.equal(harness.opacityOf('TopHud').opacity, 0, '挂载时就要把顶栏藏好');
    assert.equal(top.position.y, 440, '挂载时就停在起始姿态（布局落点 + 40）');
    assert.equal(harness.widgetOf('TopHud').enabled, false, '入场期间位置由播放器独占');
    assert.equal(harness.player.scheduledCount, 0, '还没到就绪时刻，不许起表');
    assert.equal(harness.player.onceCount, 1, '挂载时必须留一个"等太久就算了"的兜底计时');
});

test('入场预备 → 就绪起表：收尾落布局当前值，不写挂载时的旧快照', () => {
    const harness = createPlayer();
    clockMs = 2_000;

    harness.player.prepare();
    const bottom = harness.nodeOf('BottomHud');
    const widget = harness.widgetOf('BottomHud');
    assert.equal(bottom.position.y, -550, '起始姿态 = 布局落点 − 自己的入场偏移（−40）');

    // 第一帧之后页面根被撑到实际可见高（720×1598）：真实底边变成 −669。
    widget.restingY = -669;

    harness.player.play();
    assert.equal(harness.player.onceCount, 0, '起表了就不需要兜底计时了');
    clockMs += mainHudIntroTotalSeconds() * 1000;
    harness.player.runScheduled();

    // 🔴 用户 2026-12-04「新手引导结束，UI 适配会偏高」：把 −510 写回去，底栏就悬在
    //    `BottomNav` 上方 (1598 − 1280) / 2 = 159px。
    assert.equal(bottom.position.y, -669, '收尾必须落到布局按当前父级尺寸算出来的底边');
    assert.equal(harness.opacityOf('BottomHud').opacity, 255, '透明度照旧复位');
    assert.equal(widget.enabled, true);
});

test('入场兜底：地图一直不就绪 ⇒ 到点把 HUD 放出来，迟到 presented 不再重播', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    harness.player.prepare();
    const bottom = harness.nodeOf('BottomHud');
    harness.widgetOf('BottomHud').restingY = -669;
    assert.equal(harness.opacityOf('BottomHud').opacity, 0);

    harness.player.runOnce();
    assert.equal(harness.opacityOf('BottomHud').opacity, 255, '宁可没有动画，也不能让玩家对着没有 HUD 的页面');
    assert.equal(bottom.position.y, -669, '放出来时必须落到布局当前值');
    assert.equal(harness.widgetOf('BottomHud').enabled, true);
    assert.equal(harness.player.scheduledCount, 0);

    harness.player.play();
    assert.equal(bottom.position.y, -669, '已经放出来了就不要再播（那是"跳一下"）');
    assert.equal(harness.opacityOf('BottomHud').opacity, 255);
    assert.equal(harness.player.scheduledCount, 0);
});

test('入场播放只播一次：重复的 presented 不许把 HUD 再推开一次', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    harness.player.play();
    clockMs += mainHudIntroTotalSeconds() * 1000;
    harness.player.runScheduled();
    const top = harness.nodeOf('TopHud');
    assert.equal(top.position.y, 400);

    harness.player.play();
    assert.equal(top.position.y, 400, '重播会把顶栏再推到 440 —— 那就是跳一下');
    assert.equal(harness.opacityOf('TopHud').opacity, 255);
    assert.equal(harness.player.scheduledCount, 0);
});

test('入场预备：`presented` 抢在 `start()` 前面到时，预备不许再摆位', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    // 章节数据在内存里 / 命中缓存 ⇒ 首帧就绪可能早于页面的 `start()`
    harness.player.play();
    clockMs += mainHudIntroTotalSeconds() * 1000;
    harness.player.runScheduled();

    harness.player.prepare();
    assert.equal(harness.opacityOf('TopHud').opacity, 255, 'HUD 不许被重新藏起来');
    assert.equal(harness.nodeOf('TopHud').position.y, 400);
    assert.equal(harness.player.onceCount, 0, '也不该挂兜底计时');
});

test('入场预备：挂载时还没亮出来的模块（门禁未过）在起表时补进来，起手就落到起始姿态', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    // 快速寻敌（BeginGame）在 `onLoad` 里先被压住，门禁过了才亮 —— 挂载时它是收起的
    const begin = harness.nodeOf('BeginGame');
    begin.activeInHierarchy = false;
    harness.player.prepare();
    assert.equal(harness.widgetOf('BeginGame').enabled, true, '挂载时收起的模块不碰它');

    // 门禁过了：此刻的落点就是基准
    begin.activeInHierarchy = true;
    harness.player.play();
    assert.equal(harness.opacityOf('BeginGame').opacity, 0, '补进来的模块要立刻藏住，否则会先闪一帧');
    assert.equal(begin.scale.x, 0.8, '并按自己的起始缩放落位');
    assert.equal(harness.widgetOf('BeginGame').enabled, false, '补进来的模块同样由播放器接管位置');

    clockMs += mainHudIntroTotalSeconds() * 1000;
    harness.player.runScheduled();
    assert.equal(harness.opacityOf('BeginGame').opacity, 255);
    assert.equal(begin.scale.x, 1);
    assert.equal(begin.position.y, -345, '回到布局给出的落点');
    assert.equal(harness.widgetOf('BeginGame').enabled, true);
});

// ------------------------------------- 3c. 布局单写者（P2：Widget 重排覆盖）

test('布局单写者：入场期间 Widget 关着，引擎每帧的自动重排不会抹掉位移', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    harness.player.play();
    const top = harness.nodeOf('TopHud');
    const widget = harness.widgetOf('TopHud');
    // TopHud 是 ALWAYS：widget 一旦还开着，AFTER_UPDATE 的 refreshScene 就会按落点重写位置，
    // 入场写下的 +40 在绘制前就没了（本轮审查的 P2）。
    assert.equal(widget.enabled, false, 'ALWAYS 的 Widget 必须让位');
    assert.equal(top.position.y, 440);

    const before = top.position.y;
    for (const candidate of harness.widgets) {
        if (candidate.enabled) candidate.updateAlignment();
    }
    assert.equal(top.position.y, before, '只对齐 enabled 的模块 ⇒ 顶栏的入场位移原样保留');

    clockMs += mainHudIntroTotalSeconds() * 1000;
    harness.player.runScheduled();
    assert.equal(widget.enabled, true, '收尾把 Widget 交还');
    assert.equal(top.position.y, 400, '交还后位置 = 布局落点');
});

test('布局单写者：长屏中途改父级高度，下一帧就按新落点算（不是挂载时快照）', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    harness.player.play();
    clockMs += 300;
    harness.player.runScheduled();
    const bottom = harness.nodeOf('BottomHud');
    const widget = harness.widgetOf('BottomHud');
    const early = bottom.position.y;
    assert.ok(early > -550 && early < -510, `中途应介于起始姿态 −550 与落点 −510 之间，实际 ${early}`);

    // 入场还没播完，页面根被撑高：底边从 −510 掉到 −669。
    widget.restingY = -669;
    clockMs += 220;
    harness.player.runScheduled();
    assert.equal(bottom.position.y, -669, '中途撑高，下一帧就落到新底点（不是挂载时快照）');

    clockMs += mainHudIntroTotalSeconds() * 1000;
    harness.player.runScheduled();
    assert.equal(bottom.position.y, -669);
});

// ------------------------------------- 3d. 失败复位（P2：启动抛异常）

test('入场调度失败：立刻复位，HUD 不会一直透明到页面禁用', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    harness.player.failSchedule = true;
    harness.player.play();
    assert.equal(harness.opacityOf('TopHud').opacity, 255, '调度失败必须把 HUD 放出来');
    assert.equal(harness.nodeOf('TopHud').position.y, 400);
    assert.equal(harness.widgetOf('TopHud').enabled, true);
    assert.equal(harness.player.scheduledCount, 0);
    assert.equal(harness.player.onceCount, 0);
});

test('入场预备失败（兜底计时挂不上）：同样立刻复位', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    harness.player.failScheduleOnce = true;
    harness.player.prepare();
    assert.equal(harness.opacityOf('TopHud').opacity, 255, '藏起来失败也要放回去');
    assert.equal(harness.nodeOf('TopHud').position.y, 400);
    assert.equal(harness.widgetOf('TopHud').enabled, true);
    assert.equal(harness.player.onceCount, 0);
    assert.equal(harness.player.scheduledCount, 0);

    // 之后真就绪了还能现抓现播（`armed` 没置上）
    harness.player.play();
    assert.equal(harness.opacityOf('TopHud').opacity, 0);
});

test('入场中途抛异常：复位到可见与布局落点，不留半透明', () => {
    const harness = createPlayer();
    clockMs = 1_000;

    harness.player.play();
    harness.widgetOf('TopHud').failNextAlign = true;
    clockMs += 20;
    harness.player.runScheduled();
    assert.equal(harness.opacityOf('TopHud').opacity, 255);
    assert.equal(harness.nodeOf('TopHud').position.y, 400);
    assert.equal(harness.widgetOf('TopHud').enabled, true);
    assert.equal(harness.player.scheduledCount, 0);
});

// ---------------------------------------------------------------- 4. 接线

test('接线：MainPage 直接持有播放器；start 预备、presented 起表，onLoad 不起播', () => {
    const page = readSource('assets/script/app/main/MainPage.ts');
    assert.match(page, /import \{ MainHudIntroPlayer \} from '\.\/MainHudIntro';/);
    assert.match(page, /@property\(\{ type: MainHudIntroPlayer,/, '播放器必须走序列化引用');
    assert.match(page, /EventMgr\.instance\.on\(TerritoryViewEvent\.Presented, this\.onTerritoryPresented, this\)/);
    assert.match(page, /if \(!this\.territoryMap\) return;/, '未挂载领地地图时不触发入场');
    assert.match(page, /if \(this\.hudIntroInitialized\) this\.hudIntro\.play\(\);/);
    assert.doesNotMatch(page, /playMainHudIntro|prepareMainHudIntro/, '包装函数已删除');

    const onLoad = page.slice(page.indexOf('onLoad(): void {'), page.indexOf('start(): void {'));
    assert.doesNotMatch(onLoad, /hudIntro\.(prepare|play)\(/, 'onLoad 不许起播（会被登录图 / 加载态盖住）');

    const start = page.slice(page.indexOf('start(): void {'), page.indexOf('onEnable(): void {'));
    // 2026-11-23 用户：「出现一个空场景，再加载了按钮，但是按钮的位置和空场景按钮的位置偏差，
    // 画面会显得跳一下」。根因是起播点（地图首帧就绪）远晚于页面显示 —— 到那一刻才摆起始姿态，
    // 等于把已经静止的 HUD 一把推开。所以挂载时就得先摆。
    assert.match(start, /if \(this\.hasTerritoryMap && !this\.territoryPresented\) this\.hudIntro\.prepare\(\);/,
        '有地图宿主 ⇒ 挂载时先摆成未入场姿态');
    assert.match(start, /else this\.hudIntro\.play\(\);/, '没有地图宿主（测试桩 / 预览）当场播完');
});
