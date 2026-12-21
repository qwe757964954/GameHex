import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { scopeAssetService } from '../assets/script/core/asset/AssetService';
/**
 * Toast（吐司）单测
 * ------------------------------------------------------------------
 * 验证三件事：
 *   1. 排队语义：多条消息只开一个实例、按 duration 依次播放、放空后自行关闭、再来消息能重开；
 *   2. 入参守卫：空串 / 非字符串被忽略（FW.G_W 目前返回 undefined，不能弹出空气泡）；
 *   3. 被外部强制关闭（切流程 closeAll）时丢弃剩余队列，而不是留到下次 show 时一起倒出来。
 *
 * 另外用源码断言锁住「FW.showTip 由组合根接到 Toast.show」这条接线 ——
 * framework 不能 import app，接错方向或漏接都不会报错，只能靠这条断言兜住。
 *
 * mock 约定沿用 tests/popup-lifecycle.test.ts：ts.transpileModule + runInNewContext，
 * 用假 cc 顶替引擎。
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as PopupDef from '../assets/script/framework/ui/PopupDef';
import { assetPath } from './helpers/asset-paths';

/**
 * 依赖表以「工程根相对路径」为 key（裸模块名如 'cc' 原样保留）。
 *
 * require 必须**按调用方所在目录解析**后再查表，不能拿 import 字符串直接匹配：
 * 上一版就是这么写的，于是把源码里多写一级的 `../../../framework/ui/PopupBase`
 * 原样抄进了依赖表，测试跟着错误路径一起通过，真机上才炸「找不到模块」。
 */
function resolveSpecifier(fromFile: string, specifier: string): string {
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) return specifier;
    const resolved = posix.normalize(posix.join(posix.dirname(fromFile), specifier));
    return resolved.endsWith('.ts') ? resolved : `${resolved}.ts`;
}

function loadModule(path: string, dependencies: Record<string, unknown>): any {
    const context = {
        exports: {} as any,
        console,
        require: (name: string) => {
            if (name.endsWith('/ResourceScope')) return { ResourceScope };
            if (name.endsWith('/AssetService')) return { scopeAssetService };
            if (name.endsWith('/ProcedureManager')) return { ProcedureManager: { instance: null } };
            if (name.endsWith('/log/DevLog')) return { devLog: () => {} };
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

async function flushMicrotasks(): Promise<void> {
    for (let index = 0; index < 16; index += 1) await Promise.resolve();
}

/** 一次性的测试夹具：假 cc + 真 PopupBase + 假 PopupManager + 真 Toast。 */
function buildFixture() {
    class Vec2 {
        x = 0;
        y = 0;
        set(x: number, y: number): this { this.x = x; this.y = y; return this; }
    }
    class Vec3 extends Vec2 {
        z = 0;
        set(x: number, y: number, z = 0): this { super.set(x, y); this.z = z; return this; }
    }
    class Color {
        constructor(public r = 255, public g = 255, public b = 255, public a = 255) {}
    }
    class Sprite {
        color: Color | null = null;
        node: any = null;
    }
    class Label {
        /** 与 cc.Label.Overflow 对齐的取值。 */
        static Overflow = { NONE: 0, CLAMP: 1, SHRINK: 2, RESIZE_HEIGHT: 3 };
        string = '';
        /** 引擎默认 NONE：会把文本实测尺寸回写进 UITransform。 */
        overflow = Label.Overflow.NONE;
        enableWrapText = true;
        // 样式字段：`_applyTextStyle` 会往里写，用例拿它们和聊天条对值。
        fontSize = 40;
        lineHeight = 40;
        color: { r: number; g: number; b: number; a: number } | null = null;
        isBold = false;
        spacingX = 0;
        fontFamily = 'Arial';
        node: any = null;
    }
    class UITransform {
        contentSize = { width: 0, height: 0 };
        setContentSize(width: number, height: number): void { this.contentSize = { width, height }; }
    }
    class Node {
        static EventType = {
            TOUCH_START: 'touch-start',
            TOUCH_MOVE: 'touch-move',
            TOUCH_END: 'touch-end',
            TOUCH_CANCEL: 'touch-cancel',
        };
        isValid = true;
        active = true;
        activeInHierarchy = true;
        layer = 1;
        parent: Node | null = null;
        children: Node[] = [];
        private components: any[] = [];

        constructor(readonly name = '') {}

        attach(component: any): void {
            component.node = this;
            this.components.push(component);
        }

        getComponent<T>(cls: new (...args: any[]) => T): T | null {
            return this.components.find((component) => component instanceof cls) ?? null;
        }

        addComponent<T>(cls: new () => T): T {
            const component = new cls();
            this.attach(component);
            return component;
        }

        on(): void {}
        off(): void {}
        setParent(): void {}
        removeFromParent(): void {}
        setPosition(): void {}
        destroy(): void { this.isValid = false; }
    }
    class Component {
        node!: Node;
    }

    const cc = {
        _decorator: { ccclass: classDecorator, property: propertyDecorator },
        Color,
        Component,
        director: {
            getScene: () => ({ name: 'Root' }),
            once: () => {},
            off: () => {},
        },
        Director: { EVENT_AFTER_UPDATE: 'after-update' },
        EventTouch: class {},
        Label,
        Node,
        Sprite,
        UITransform,
        Vec2,
        Vec3,
    };

    // 假 PopupManager：只实现 PopupBase 用到的那几个成员。
    const state: { live: any; created: number; serial: number } = { live: null, created: 0, serial: 0 };
    const label = new Label();
    label.node = new Node('Label');
    const manager = {
        get inst() { return manager; },
        owns: (popup: any) => state.live === popup,
        openAsync: async (cls: any, params: any) => {
            if (state.live && state.live.isPopupOpen) return state.live; // 同类单实例
            const toast = new cls();
            toast.node = new Node('Toast');
            toast.label = label;
            state.created += 1;
            state.live = toast;
            await toast._internalOpen(++state.serial, params ?? {}, toast.popupLayer);
            if (!toast.isPopupOpen) {
                state.live = null;
                return null;
            }
            return toast;
        },
        close: (target: any) => {
            target._internalClose(PopupDef.PopupCloseReason.Manual);
            if (state.live === target) state.live = null;
        },
    };

    const { PopupBase } = loadModule('assets/script/framework/ui/PopupBase.ts', {
        cc,
        'assets/script/framework/ui/PopupDef.ts': PopupDef,
        'assets/script/framework/ui/PopupManager.ts': { PopupManager: manager },
    });
    const { Toast } = loadModule('assets/script/app/common/Toast.ts', {
        cc,
        'assets/script/framework/ui/PopupBase.ts': { PopupBase },
        'assets/script/framework/ui/PopupDef.ts': PopupDef,
    });

    return { Toast, manager, state, label, Label };
}

test('Toast 按队列依次播放，放空后自行关闭，再来消息能重新打开', async () => {
    const { Toast, state } = buildFixture();

    Toast.show('第一条');
    await flushMicrotasks();

    const first = state.live;
    assert.ok(first, 'show 之后应当有一个实例在播');
    assert.equal(state.created, 1);
    assert.equal(first.currentText, '第一条');
    assert.equal(Toast.pendingCount, 0);
    assert.equal(first.isPopupOpen, true);
    // 吐司不抢输入：不接受点空白关闭
    assert.equal(first.closeOnBlank, false);

    // 连着来两条：不该开第二个实例，而是排队
    Toast.show('第二条');
    Toast.show('第三条');
    await flushMicrotasks();
    assert.equal(state.created, 1, '队列里的消息不应触发新的打开');
    assert.equal(Toast.pendingCount, 2);
    assert.equal(first.currentText, '第一条');

    // 每条停留 duration（默认 2s）后切下一条
    first.update(2);
    assert.equal(first.currentText, '第二条');
    assert.equal(Toast.pendingCount, 1);

    first.update(2);
    assert.equal(first.currentText, '第三条');
    assert.equal(Toast.pendingCount, 0);

    // 最后一条播完 → 队列放空 → 自行关闭
    first.update(2);
    assert.equal(first.isPopupOpen, false, '队列放空后应当自行关闭');
    assert.equal(state.live, null);

    // 关闭后再来消息，应当重新打开一个新实例
    Toast.show('第四条');
    await flushMicrotasks();
    assert.equal(state.created, 2);
    assert.notEqual(state.live, first);
    assert.equal(state.live.currentText, '第四条');
});

test('样式口径：吐司的 Label 与主界面聊天条（ChatBar/ChatMsg）是同一套字 + 同一块黑底', () => {
    // 聊天条上的消息正文：ArenaRoot/BottomHud/ChatMsg（HUD 上唯一的"黑底说明文字"）
    const arena = JSON.parse(readFileSync(assetPath('ui/main/ArenaRoot.prefab'), 'utf8')) as any[];
    const chat = arena.find((item) => item.__type__ === 'cc.Label'
        && typeof item._string === 'string' && item._string.indexOf('空空如也') >= 0);
    assert.ok(chat, '聊天条消息 Label 改文案了？找不到 "空空如也消息~"');

    const prefab = JSON.parse(readFileSync(assetPath('ui/common/Toast.prefab'), 'utf8')) as any[];
    const label = prefab.find((item) => item.__type__ === 'cc.Label');
    assert.ok(label, 'Toast.prefab 里找不到 Label');

    const chatText = { r: chat._color.r, g: chat._color.g, b: chat._color.b, a: chat._color.a };
    assert.equal(label._fontSize, chat._fontSize, '字号要和聊天条一致');
    assert.equal(label._lineHeight, chat._lineHeight, '行高要和聊天条一致');
    assert.equal(label._spacingX, chat._spacingX, '字距要和聊天条一致');
    assert.equal(label._fontFamily, chat._fontFamily, '字体族要和聊天条一致');
    assert.equal(label._isBold, true, '聊天条正文加粗；吐司文字也跟着加粗');
    assert.deepEqual(
        { r: label._color.r, g: label._color.g, b: label._color.b, a: label._color.a },
        chatText,
        '字色（含 alpha 145 ≈ 57% 白）要和聊天条一致',
    );

    // 底条 60% 黑：取自聊天条底图 `image/main/hud/hud_chat_bar.png` 的实测像素 rgba(0,0,0,153)
    const sprite = prefab.find((item) => item.__type__ === 'cc.Sprite');
    assert.ok(sprite, 'Toast.prefab 里找不到底条 Sprite');
    assert.deepEqual(
        { r: sprite._color.r, g: sprite._color.g, b: sprite._color.b, a: sprite._color.a },
        { r: 0, g: 0, b: 0, a: 153 },
        '底条必须是聊天条同款 60% 黑',
    );
});

test('Toast.prefab 承载全部静态样式与 Widget 适配，Toast.ts 不再回写 Label 样式和尺寸', () => {
    const prefab = JSON.parse(readFileSync(assetPath('ui/common/Toast.prefab'), 'utf8')) as any[];
    // 自定义组件的 __type__ 是脚本 uuid 的压缩串，不是 cc.* —— 全文件只有这一个。
    const comp = prefab.find((item) => typeof item.__type__ === 'string' && !item.__type__.startsWith('cc.'));
    assert.ok(comp, 'Toast.prefab 里找不到 Toast 组件');
    assert.equal(comp.duration, 2);
    assert.equal(prefab[comp.label.__id__].__type__, 'cc.Label', 'Toast.label 应指向 Label 组件');
    for (const removed of ['panel', 'panelSprite', 'barWidth', 'barHeight', 'cornerRadius', 'barColor', 'paddingX', 'fontSize', 'lineHeight', 'fontColor', 'letterSpacing', 'fontFamily']) {
        assert.equal(removed in comp, false, `静态配置 ${removed} 只应存在于 prefab，不再挂在 Toast 组件上`);
    }

    const barNodeId = prefab.findIndex((item) => item.__type__ === 'cc.Node' && item._name === 'Bar');
    const labelNodeId = prefab.findIndex((item) => item.__type__ === 'cc.Node' && item._name === 'Label');
    assert.ok(barNodeId > 0 && labelNodeId > 0, 'Toast.prefab 缺少 Bar / Label 节点');

    const barUi = prefab.find((item) => item.__type__ === 'cc.UITransform' && item.node.__id__ === barNodeId);
    assert.deepEqual(barUi._contentSize, { __type__: 'cc.Size', width: 430, height: 56 });
    const barWidget = prefab.find((item) => item.__type__ === 'cc.Widget' && item.node.__id__ === barNodeId);
    assert.ok(barWidget, 'Bar 需要 Widget 居中适配');
    assert.equal(barWidget._enabled, true);
    assert.equal(barWidget._alignFlags, 18, 'Bar 水平垂直居中（CENTER|MID）');
    assert.equal(barWidget._horizontalCenter, 0);
    assert.equal(barWidget._verticalCenter, 0);
    assert.equal(barWidget._alignMode, 2, 'Widget 对齐模式应为 ALWAYS');

    const labelUi = prefab.find((item) => item.__type__ === 'cc.UITransform' && item.node.__id__ === labelNodeId);
    assert.deepEqual(labelUi._contentSize, { __type__: 'cc.Size', width: 334, height: 56 });
    const labelWidget = prefab.find((item) => item.__type__ === 'cc.Widget' && item.node.__id__ === labelNodeId);
    assert.ok(labelWidget, 'Label 需要 Widget 适配底条宽度');
    assert.equal(labelWidget._enabled, true);
    assert.equal(labelWidget._alignFlags, 45, 'Label 四边对齐到 Bar，左右各留 48 内边距');
    assert.equal(labelWidget._left, 48);
    assert.equal(labelWidget._right, 48);
    assert.equal(labelWidget._top, 0);
    assert.equal(labelWidget._bottom, 0);
    assert.equal(labelWidget._alignMode, 2);

    const label = prefab.find((item) => item.__type__ === 'cc.Label' && item.node.__id__ === labelNodeId);
    assert.equal(label._overflow, 2, 'Label 溢出策略为 SHRINK：文案超宽只缩字');
    assert.equal(label._enableWrapText, false, '吐司不折行');
    assert.equal(label._horizontalAlign, 1);
    assert.equal(label._verticalAlign, 1);

    const source = readFileSync('assets/script/app/common/Toast.ts', 'utf8');
    assert.doesNotMatch(source, /setContentSize|applyLayout|applyTextStyle/, 'Toast.ts 不再设置任何节点尺寸');
    assert.doesNotMatch(source, /label\.(overflow|enableWrapText|fontSize|lineHeight|color|isBold|spacingX|fontFamily)\s*=/, 'Label 样式只在 prefab 配置');
});

test('Toast 忽略非字符串与空白串（FW.G_W 未落地时会传进 undefined）', async () => {
    const { Toast, state } = buildFixture();

    Toast.show(undefined as unknown as string);
    Toast.show(null as unknown as string);
    Toast.show('');
    Toast.show('   ');
    Toast.show(42 as unknown as string);
    await flushMicrotasks();

    assert.equal(Toast.pendingCount, 0, '非法入参不应进队列');
    assert.equal(state.created, 0, '非法入参不应触发打开');
});

test('Toast 被外部强制关闭（切流程 closeAll）时丢弃剩余队列', async () => {
    const { Toast, state } = buildFixture();

    Toast.show('甲');
    Toast.show('乙');
    Toast.show('丙');
    await flushMicrotasks();
    assert.equal(Toast.pendingCount, 2);

    const instance = state.live;
    // 模拟 PopupManager.closeAll()：直接走内部关闭，不经过 Toast 自己的自关闭路径
    instance._internalClose(PopupDef.PopupCloseReason.Force);
    state.live = null;

    assert.equal(Toast.pendingCount, 0, '强制关闭后剩余队列应当被丢弃');

    Toast.show('丁');
    await flushMicrotasks();
    assert.equal(state.live.currentText, '丁', '丢弃旧队列后新消息仍能正常播放');
    assert.equal(Toast.pendingCount, 0);
});

test('Toast.clear 只清未播放的文案，不影响正在播放的那条', async () => {
    const { Toast, state } = buildFixture();

    Toast.show('在播');
    Toast.show('排队一');
    Toast.show('排队二');
    await flushMicrotasks();

    const instance = state.live;
    Toast.clear();
    assert.equal(Toast.pendingCount, 0);
    assert.equal(instance.currentText, '在播');

    instance.update(2);
    assert.equal(instance.isPopupOpen, false, '队列被清空后播完当前这条即关闭');
    assert.equal(state.live, null);
});

test('Toast.ts 的相对 import 都能在磁盘上解析到（防止多写/少写一层 ../）', () => {
    const path = 'assets/script/app/common/Toast.ts';
    const source = readFileSync(path, 'utf8');
    const relatives = [...source.matchAll(/from\s+'([^']+)'/g)]
        .map((match) => match[1])
        .filter((specifier) => specifier.startsWith('.'));

    assert.deepEqual(
        relatives,
        ['../../framework/ui/PopupBase', '../../framework/ui/PopupDef'],
        '相对引用应为两级 ../（app/common → app → script），多写一级会解析到 assets/ 外面',
    );
    for (const specifier of relatives) {
        const resolved = resolveSpecifier(path, specifier);
        assert.ok(existsSync(resolved), `${specifier} 解析为 ${resolved}，磁盘上不存在`);
    }
});

test('FW.showTip 由组合根按「framework 不反向依赖 app」的方式接到 Toast.show', () => {
    const fw = readFileSync('assets/script/framework/FW.ts', 'utf8');
    const bootstrap = readFileSync('assets/script/app/bootstrap/ProcedureBootstrap.ts', 'utf8');
    const toast = readFileSync('assets/script/app/common/Toast.ts', 'utf8');

    assert.match(fw, /static showTip: \(tip: string\) => void = /, 'FW.showTip 应当是可注入的空实现');
    assert.doesNotMatch(fw, /from ['"].*app\/common\/Toast['"]/, 'FW.ts 不能 import app 层');
    assert.match(
        bootstrap,
        /FW\.showTip = \(tip: string\) => \{ Toast\.show\(tip\); \}/,
        '组合根应当把 FW.showTip 接到 Toast.show',
    );
    assert.match(bootstrap, /import \{ Toast \} from '\.\.\/common\/Toast'/);
    assert.match(toast, /static prefabPath = 'ui\/common\/Toast'/);
    assert.match(toast, /this\.closeOnBlank = false/, '吐司必须关掉「点击空白关闭」');
});
