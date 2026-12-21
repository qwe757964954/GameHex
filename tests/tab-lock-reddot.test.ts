/**
 * 底栏「未解锁」与「红点」互斥（2026-12-08 第 146 批）。
 *
 * 需求原文：「红点提示和未解锁 icon 做互斥，有未解锁，就不会有红点」。
 *
 * 症状：`角色` 格被 `open` 表锁住后，右上角同时画了白色锁图标（`TabButton.lockIcon`）
 * 和红点（`[RDTabGem]+([RDEquipLevelUp])`），两个角标叠在同一点，看不清是哪个。
 *
 * 单靠 `setEnabled` 里写一次 `setRedDot(0)` **不够**：红点由 `RdExprBinding` 的表达式回调驱动，
 * 引擎下一次推送就把值又写回来。所以真正的闸在 `RdExprBinding` 这一层（`setGate` / `refresh`），
 * `TabButton` 只负责把「已解锁」这一条件接上去，并在锁态翻转时重写一遍。
 *
 * 分段：
 *   A. `RdExprBinding` 的值闸 —— 锁定期间推送被压成 0，解锁后能拿回**最近一次**的引擎值（不丢）。
 *   B. `TabButton` 的接线 —— 装了闸；`setEnabled` 触发重写；两条红点通路（表达式 / 直写）同一口径。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as shakeCore from '../assets/script/core/hex/ShakePresentation';
import { normalizeRedDotCount } from '../assets/script/app/common/RedDotState';

const { stripComments, transpile } = (() => ({
    stripComments: (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1'),
    transpile: (src: string): string => ts.transpileModule(src, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText,
}))();

type Count = number | boolean | null | undefined;

/** 记下每次 `setRedDot` 的入参；`isValid` 供绑定器判活。 */
class FakeRedDot {
    isValid = true;
    readonly calls: Array<[Count, number | undefined]> = [];
    setRedDot(count: Count, type?: number): void {
        this.calls.push([count, type]);
    }
    /** 最后一次写入的计数。 */
    get last(): Count {
        return this.calls.at(-1)?.[0];
    }
}

// ============================================================
// A. RdExprBinding 的值闸
// ============================================================

interface IBinding {
    bind(expr: string | null | undefined): boolean;
    unbind(): void;
    setGate(gate: ((value: number) => number) | null): void;
    refresh(): void;
}

/**
 * 用假 `ToolSet` 载入真的 `RdExprBinding`：`AddScriptListener` 会像引擎那样
 * 「绑上立即用当前值回调一次」，测试通过 `pushed` 拿到回调再模拟后续推送。
 */
function loadBinding(initial = 5): { ctor: new (redDot: FakeRedDot) => IBinding; pushed: Array<(value: unknown) => void> } {
    const pushed: Array<(value: unknown) => void> = [];
    const FakeToolSet = {
        createToolSet: () => ({
            AddScriptListener(_expr: string, cb: (value: unknown) => void) {
                pushed.push(cb);
                cb(initial);
                return { id: pushed.length };
            },
            RemoveScriptListener(): void { /* 解绑不参与断言 */ },
        }),
        destroyToolSet(): void { /* 同上 */ },
    };
    const exports: Record<string, new (redDot: FakeRedDot) => IBinding> = {};
    runInNewContext(transpile(readFileSync('assets/script/app/rd/RedDotBinding.ts', 'utf8')), {
        exports,
        require: (name: string) => {
            if (name === '../../framework/utils/Toolset') return { ToolSet: FakeToolSet };
            if (name === '../common/RedDot') return {};
            if (name === '../common/RedDotState') return { normalizeRedDotCount, RED_DOT_TYPE_ORDINARY: 0 };
            throw new Error(`Unexpected import: ${name}`);
        },
    });
    return { ctor: exports.RdExprBinding, pushed };
}

test('A1 锁定期间表达式推送被压成 0，解锁后 refresh 拿回最近一次的值（不丢计数）', () => {
    const { ctor, pushed } = loadBinding(5);
    const dot = new FakeRedDot();
    const binding = new ctor(dot);

    let unlocked = false;
    binding.setGate((value) => (unlocked ? value : 0));
    binding.bind('[RDTabGem]');

    assert.deepEqual(dot.calls.at(-1), [0, 0], '锁着 ⇒ 绑上立刻回调的那次也要被闸成 0（红点收起）');

    unlocked = true;
    binding.refresh();
    assert.deepEqual(dot.calls.at(-1), [5, 0], '解锁后恢复引擎值 5');

    pushed[0]!(7);
    assert.deepEqual(dot.calls.at(-1), [7, 0], '解锁期间推送原样透传');

    unlocked = false;
    binding.refresh();
    assert.deepEqual(dot.calls.at(-1), [0, 0], '再次锁上 ⇒ 立刻收起');

    pushed[0]!(9);
    assert.deepEqual(dot.calls.at(-1), [0, 0], '锁定期间引擎继续推也必须被压住');

    unlocked = true;
    binding.refresh();
    assert.deepEqual(dot.calls.at(-1), [9, 0], '要恢复的是最近一次（9），不是绑定时那次（5）');
});

test('A2 缺表达式 / 解绑：值与闸无关，一律收起（不会留下上一份计数）', () => {
    const { ctor, pushed } = loadBinding(3);
    const dot = new FakeRedDot();
    const binding = new ctor(dot);
    let unlocked = true;
    binding.setGate((value) => (unlocked ? value : 0));

    assert.equal(binding.bind('[X]'), true);
    assert.equal(dot.last, 3);
    // 解绑后引擎不再回调，但 `latest` 必须归 0 —— 否则 refresh 会把旧值写回来
    binding.unbind();
    binding.refresh();
    assert.equal(dot.last, 0, '解绑后 refresh 应当写 0');
    assert.equal(pushed.length, 1, '解绑只摘监听，不新增回调');

    const dot2 = new FakeRedDot();
    const binding2 = new ctor(dot2);
    unlocked = false;
    binding2.setGate((value) => (unlocked ? value : 0));
    assert.equal(binding2.bind(null), false);
    assert.equal(dot2.last, 0, '没配表达式 = 没有红点');
});

// ============================================================
// B. TabButton 的接线
// ============================================================

/** 假的 `RdExprBinding`：只实现 `TabButton` 用到的四个成员，暴露 `push` 供测试推值。 */
class FakeBinding {
    static made: FakeBinding[] = [];
    gate: ((value: number) => number) | null = null;
    latest = 0;
    refreshes = 0;
    expr = '';
    constructor(readonly redDot: FakeRedDot) {
        FakeBinding.made.push(this);
    }
    setGate(gate: ((value: number) => number) | null): void {
        this.gate = gate;
    }
    bind(expr: string | null | undefined): boolean {
        this.expr = expr ?? '';
        return !!expr;
    }
    refresh(): void {
        this.refreshes += 1;
        this.write();
    }
    /** 模拟表达式引擎推一个新值。 */
    push(value: number): void {
        this.latest = value;
        this.write();
    }
    private write(): void {
        this.redDot.setRedDot(this.gate ? this.gate(this.latest) : this.latest);
    }
}

interface ITabView {
    lockIcon: { active: boolean; isValid: boolean };
    redDot: FakeRedDot;
    bindRedDotExpr(expr: string | null | undefined): void;
    setRedDot(count: Count): void;
    setEnabled(enabled: boolean): void;
    setSelected(selected: boolean): void;
    bindSelect(handler: () => void): void;
}

function loadTabButton(): new () => ITabView {
    const exports: Record<string, new () => ITabView> = {};
    runInNewContext(transpile(readFileSync('assets/script/app/common/TabButton.ts', 'utf8')), {
        exports,
        require: (name: string) => {
            if (name === 'cc') return {
                _decorator: { ccclass: () => (type: unknown) => type, property: () => () => {} },
                Component: class {}, Color: class {}, CCFloat: Number, CCInteger: Number,
                Button: { EventType: { CLICK: 'click' } },
            };
            if (name === '../rd/RedDotBinding') return { RdExprBinding: FakeBinding };
            if (name === './RedDot') return {};
            if (name === './CommonTheme') return { COMMON_THEME_COLORS: { white: {}, tabDisabledTint: {} } };
            if (name === './LockBreak') return { LockBreakPlayer: class { play(): void {} update(): void {} stop(): void {} } };
            if (name === '../../core/hex/ShakePresentation') return shakeCore;
            throw new Error(`Unexpected import: ${name}`);
        },
    });
    return exports.TabButton;
}

function makeView(Ctor: new () => ITabView): ITabView {
    const view = new Ctor();
    Object.assign(view, {
        redDot: new FakeRedDot(),
        lockIcon: { active: false, isValid: true },
        icon: {},
        bg: {},
        nameLabel: {},
        node: { on(): void { /* CLICK 由引擎负责 */ } },
    });
    return view;
}

test('B1 表达式通路：未解锁不亮红点，解锁后自动恢复；角标始终只有一个', () => {
    const Ctor = loadTabButton();
    const view = makeView(Ctor);

    view.setEnabled(false);
    view.bindRedDotExpr('[RDTabGem]+([RDEquipLevelUp])');
    const binding = FakeBinding.made.at(-1)!;
    assert.ok(binding.gate, 'TabButton 必须给 RdExprBinding 装值闸 —— 否则引擎下一次推送就把红点写回来');

    binding.push(4);
    assert.equal(view.redDot.last, 0, '锁着 ⇒ 有锁图标就没红点');
    assert.equal(view.lockIcon.active, true);

    view.setEnabled(true);
    assert.ok(binding.refreshes > 0, '解锁要触发重写（否则要等下一次表达式变化才恢复）');
    assert.equal(view.redDot.last, 4, '解锁后红点恢复');
    assert.equal(view.lockIcon.active, false);

    view.setEnabled(false);
    assert.equal(view.redDot.last, 0, '再锁上要立刻收起，不用等推送');
    assert.equal(view.lockIcon.active, true);
});

test('B2 直写通路（setRedDot）：未解锁同样不亮，解锁后按缓存值恢复', () => {
    const Ctor = loadTabButton();
    const view = makeView(Ctor);

    view.setEnabled(false);
    view.setRedDot(6);
    assert.equal(view.redDot.last, 0, '未解锁的格子直写计数也不亮');

    view.setEnabled(true);
    assert.equal(view.redDot.last, 6, '解锁后按最近一次计数恢复');

    view.setRedDot(0);
    view.setEnabled(false);
    view.setEnabled(true);
    assert.equal(view.redDot.last, 0, '计数本来就 0，解锁不该凭空点亮');
});

test('B3 红点组件已失效（isValid = false）时互斥逻辑跳过写入，不抛错', () => {
    const Ctor = loadTabButton();
    const view = new Ctor();
    const deadRedDot = new FakeRedDot();
    deadRedDot.isValid = false;
    deadRedDot.setRedDot = () => { throw new Error('失效红点不应被写入'); };
    Object.assign(view, { redDot: deadRedDot, lockIcon: { active: false, isValid: true }, icon: {}, bg: {}, nameLabel: {},
        node: { on(): void { /* 同上 */ } } });
    assert.doesNotThrow(() => {
        view.setEnabled(false);
        view.setEnabled(true);
    });
});

test('B4 源码形状：互斥只在一处收口，两条通路都过闸', () => {
    const tab = stripComments(readFileSync('assets/script/app/common/TabButton.ts', 'utf8'));
    assert.match(tab, /this\.syncRedDotLock\(\);/, 'setEnabled 末尾必须重写红点');
    assert.match(tab, /private gateRedDot\(value: number\): number \{\s*return this\.isEnabled \? value : 0;/, '闸门口径 = 锁定即 0');
    assert.match(tab, /setGate\(\(value\) => this\.gateRedDot\(value\)\)/, '表达式通路接闸');
    assert.match(tab, /this\.redDot\.setRedDot\(this\.isEnabled \? count : 0\)/, '直写通路同一口径');

    const binding = stripComments(readFileSync('assets/script/app/rd/RedDotBinding.ts', 'utf8'));
    assert.match(binding, /refresh\(\): void \{/, 'RdExprBinding 要能按最近一次值重写');
    assert.match(binding, /this\.latest = normalizeRedDotCount/, '推送要先存起来再经闸写，不能直接写');
});
