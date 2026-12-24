/**
 * 点击链路探针（`[guide-click]`）的单测 + 接线守卫。
 *
 * 用户 2026-12-08：「新手引导点击无反馈，增加一个点击事件查看到底是什么问题」。
 * 探针本身不改玩法，但它有两类风险，所以两边都钉住：
 *   ① 行为：一行一条、字段可读、`traceOnce` 真的只打一次、总开关能关；
 *   ② 接线：五个卡点各留一条日志。谁把某条删了，这里直接红 —— 否则下次再出
 *      「点了没反应」，控制台又会变成一片空白。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    GUIDE_CLICK_TAG,
    guideClickTrace,
    guideClickTraceOnce,
    isGuideClickProbeEnabled,
    lastGuideClickTouch,
    noteGuideClickTouch,
    rectBrief,
    resetGuideClickProbe,
    setGuideClickProbeEnabled,
} from '../assets/script/app/guide/application/GuideClickProbe';

const read = (path: string): string => readFileSync(path, 'utf8');

/** 捕获一次调用期间 `console.log` 的输出。 */
function capture(fn: () => void): string[] {
    const lines: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]): void => { lines.push(args.map(String).join(' ')); };
    try { fn(); } finally { console.log = original; }
    return lines;
}

test('一行一条：`[guide-click] 阶段 · k=v`，数字取两位、空值省略', () => {
    const lines = capture(() => {
        guideClickTrace('intent', { kind: 'siteTap', cell: 12, ratio: 1.23456, empty: '', missing: undefined });
    });
    assert.equal(lines.length, 1);
    assert.ok(lines[0].startsWith(`${GUIDE_CLICK_TAG} intent`), lines[0]);
    assert.match(lines[0], /kind=siteTap/);
    assert.match(lines[0], /cell=12/);
    assert.match(lines[0], /ratio=1\.23/);
    assert.doesNotMatch(lines[0], /empty=/);
    assert.doesNotMatch(lines[0], /missing=/);
});

test('全局触摸坐标会被后续日志带上（节点回调只有 Button，拿不到坐标）', () => {
    noteGuideClickTouch(320.4, 540.6);
    assert.deepEqual(lastGuideClickTouch(), { x: 320, y: 541 });
    const lines = capture(() => guideClickTrace('mask'));
    assert.match(lines[0], /ui=320,541/);
});

test('traceOnce：同 key 只打一次，换 key 照打；关掉总开关后一条都不打', () => {
    setGuideClickProbeEnabled(true);
    const first = capture(() => {
        guideClickTraceOnce('k1', 'complete 落空', { got: 'tileFlipped' });
        guideClickTraceOnce('k1', 'complete 落空', { got: 'tileFlipped' });
        guideClickTraceOnce('k2', 'complete 落空', { got: 'siteTap' });
    });
    assert.equal(first.length, 2, '同一个 key 第二次必须静默');

    setGuideClickProbeEnabled(false);
    assert.equal(isGuideClickProbeEnabled(), false);
    assert.equal(capture(() => guideClickTrace('touch')).length, 0);
    setGuideClickProbeEnabled(true);
    // 关掉时清空去重表 ⇒ 再打开后同一个 key 能重新打（排查时反复点同一格仍看得到）。
    assert.equal(capture(() => guideClickTraceOnce('k1', 'complete 落空')).length, 1);

    noteGuideClickTouch(10, 20);
    resetGuideClickProbe();
    assert.equal(lastGuideClickTouch(), null, 'resetGuideClickProbe 应清掉上次触摸坐标');
    assert.equal(capture(() => guideClickTraceOnce('k1', 'complete 落空')).length, 1, 'resetGuideClickProbe 应清掉去重集');
});

test('rectBrief：给「孔在哪 / 遮罩块在哪」一个可读缩写', () => {
    assert.equal(rectBrief({ x: 10.4, y: 20.6, width: 100, height: 50 }), '10,21 100x50');
    assert.equal(rectBrief(null), '-');
});

test('接线：五个卡点各有一条探针，删了就红', () => {
    const view = read('assets/script/app/guide/ui/GuideDialogView.ts');
    // ① 全局触摸（挂在 input 上，先于任何节点回调）
    assert.match(view, /\[guide-click\] touch|`\[guide-click\] touch/);
    // ② 引导层吃掉（Blocker / 孔上 catcher）
    assert.match(view, /\[guide-click\] overlay 吃掉/);
    // ③ 压暗黑区吃掉
    assert.match(view, /\[guide-click\] mask 吃掉/);
    // 孔的世界矩形要一起打出来，否则判断不了「孔是不是挖歪了」
    assert.match(view, /clickProbeHoles\(\): string \{/);

    // ④ 地图视图发出意图
    assert.match(read('assets/script/app/main/MainTerritoryMap.ts'), /guideClickTrace\('intent'/);
    // ⑤ 控制器拒收
    assert.match(read('assets/script/app/territory/application/TerritoryController.ts'), /guideClickTrace\('controller 拒收'/);
    // ⑥ 引导判定落空
    assert.match(read('assets/script/app/guide/application/GuideController.ts'), /guideClickTraceOnce\(`complete:\$\{step\.stepId\}/);
});

test('守卫：探针只许打日志，不许改推进判断，且视图与总开关同源', () => {
    const view = read('assets/script/app/guide/ui/GuideDialogView.ts');
    // `onTap` 的开头两行是行为契约（选项屏不推进），日志必须排在它之后。
    assert.match(view,
        /private onTap\(\): void \{\r?\n        if \(this\.choicesVisible\) return;/);
    assert.match(view, /return DEBUG && isGuideClickProbeEnabled\(\);/,
        '视图点击探针必须复用 DEBUG 与 GuideClickProbe 总开关，避免 Release 包每点都做包围盒与字符串拼接');
    assert.doesNotMatch(view, /private clickProbeOn = true;/, '不再维护独立常开副本开关');
    // 上报仍与受理强绑定：不许为埋点把 `selectSite(...)` 的返回值挪进变量。
    const controller = read('assets/script/app/territory/application/TerritoryController.ts');
    assert.match(controller, /if \(this\.model\.selectRandomResource\(intent\.cellId\)\) reportGuideComplete\('tileFlipped'\)/);
    assert.match(controller, /if \(site && this\.model\.selectSite\(site\)\) \{/);
});
