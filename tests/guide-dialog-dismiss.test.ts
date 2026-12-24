/**
 * 「台词播完 → 收起对话条 → 只剩光圈 / 手指的强制引导」这条链路的判据。
 *
 * 需求（2026-11-17）：对话结束后关掉对话框，强制引导阶段只剩光圈 / 手指 / 气泡。
 * 两个不报错的失败点：
 * ① 非 `click` 步（翻地块 / 抽卡 / 确认按钮）最后一句点了没反应 ⇒ 对话条常驻屏幕底部，
 *    玩家以为还要继续点，实际该点光圈里的目标；
 * ② 反过来，焦点解析不出来（光圈没显示）时**也必须能收起**：那一步世界本来就没被挡，
 *    收起只会让玩家更自由；旧判据「没有孔就不许收」让 5-2 那种步永远收不掉（第 19 条）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { GuideEvent } from '../assets/script/app/guide/application/GuideEvents';

const PATH = 'assets/script/app/guide/ui/GuideDialogView.ts';
const viewSource = readFileSync(PATH, 'utf8');
const source = ts.createSourceFile('GuideDialogView.ts', viewSource, ts.ScriptTarget.Latest, true);
const viewClass = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'GuideDialogView') as ts.ClassDeclaration;

function methodText(name: string): string {
    const found = viewClass.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(source) === name);
    assert.ok(found, `GuideDialogView 缺少 ${name}`);
    return found.getText(source);
}

interface ISignal {
    readonly name: string;
    readonly payload: { readonly stepId: string };
    readonly source: object;
}

const signals: ISignal[] = [];

const exports: { View?: new () => object } = {};
runInNewContext(ts.transpileModule(
    `exports.View = class { dialogClosed = false; isClickProbeActive() { return false; } ${methodText('onTap')} ${methodText('dismissDialog')} ${methodText('emitDialogProgress')} };`,
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } },
).outputText, {
    exports,
    console,
    devLog: () => {},
    EventMgr: { instance: { emit: (name: string, payload: ISignal['payload'], source: object) => { signals.push({ name, payload, source }); } } },
    GuideEvent,
});

function fixture(lines: number, ringVisible = true) {
    signals.length = 0;
    const stub = {
        index: 0, beats: new Array(lines).fill({}) as readonly object[], canAdvance: false, idleArmed: true, dialogClosed: false,
        stepId: '2-1', dialogBox: { active: true }, focusRing: { active: ringVisible },
        // 2026-12-15 起收起对话条会把台词断点记进本地 + 上报控制器（跨 Tab 恢复用）。
        playedProgress: new Map<string, { index: number; dialogClosed: boolean }>(),
        // 第 19 条起 `dismissDialog` 会在同一帧撤掉点击区（`blockerNode.active = false`）。
        blockerNode: { active: true },
        played: 0, portraits: 0, layouts: 0, flushes: 0,
        unschedule(this: { idleArmed: boolean }) { this.idleArmed = false; },
        playLine(this: { index: number; played: number }, next: number) { this.index = next; this.played += 1; },
        hidePortrait(this: { portraits: number }) { this.portraits += 1; },
        layoutBlocker(this: { layouts: number }) { this.layouts += 1; },
        // 第 20 条：收起台词的那一帧要把「被挡住的换步」补上。
        flushPendingState(this: { flushes: number }) { this.flushes += 1; },
    };
    return Object.assign(new exports.View!(), stub) as typeof stub & { onTap(): void };
}

test('中间句只推进下一步，不碰对话条也不发推进信号', () => {
    const view = fixture(3);
    view.onTap();
    assert.equal(view.index, 1);
    assert.equal(view.played, 1);
    assert.equal(view.dialogBox.active, true);
    assert.deepEqual(signals, []);
});

test('click 步最后一句只报告推进意图，对话条交给下一步重开', () => {
    const view = fixture(2);
    view.index = 1;
    view.canAdvance = true;
    view.onTap();
    assert.deepEqual(signals.map(item => item.name), [GuideEvent.Advance]);
    assert.equal(view.dialogBox.active, true, 'click 步不在这里收对话条');
});

test('非 click 步最后一句收起对话条：连立绘一起收，点击区按剩余画面重排', () => {
    const view = fixture(2);
    view.index = 1;
    view.onTap();
    assert.equal(view.dialogBox.active, false, '对话结束就该关掉对话框');
    assert.equal(view.portraits, 1, '立绘跟着对话条一起收');
    assert.equal(view.layouts, 1, '点击区要按新尺寸重排');
    assert.equal(view.flushes, 1, '收起这一帧就要把「被台词挡住的换步」补上（第 20 条）');
    // 不是 click 步 ⇒ 不报 Advance；但收起那一刻要把台词断点报给控制器（跨 Tab 回来不重念）。
    assert.ok(!signals.some(item => item.name === GuideEvent.Advance), '不是 click 步，不该往 Controller 报推进');
    const progress = signals.find(item => item.name === GuideEvent.DialogProgress);
    assert.ok(progress, '收起也要记断点');
    assert.equal(progress.payload.stepId, '2-1');
    assert.equal((progress.payload as { index?: number }).index, 1);
    assert.equal((progress.payload as { dialogClosed?: boolean }).dialogClosed, true);
    assert.equal(view.playedProgress.get('2-1')?.dialogClosed, true, '本页也记一份');
});

test('光圈还没显示（焦点未就绪）时也能收起：那一步的世界本来就没被挡（第 19 条）', () => {
    const view = fixture(2, false);
    view.index = 1;
    view.onTap();
    // 旧行为是「不收」：5-2 的 `CardList/Card_68001` 解析不出来时，对话条就此钉在屏幕底部 ——
    // 玩家点不掉、8s 超时那条也点不掉。
    assert.equal(view.dialogBox.active, false, '焦点没就绪也必须收得掉');
    assert.equal(view.portraits, 1, '立绘跟着收');
    assert.equal(view.blockerNode.active, false, '同一帧撤掉点击区，别白吃一次点击');
});

test('对话已收起的 click 步再点：直接报 Advance，不再空翻看不见的台词', () => {
    const view = fixture(3);
    view.dialogClosed = true;
    view.canAdvance = true;
    view.onTap();
    assert.equal(view.played, 0, '台词已收不许再翻隐藏拍');
    assert.deepEqual(signals.map(item => item.name), [GuideEvent.Advance]);
});

test('强制引导（holeLock）：点对话框既不翻句也不收层，只能点孔里的控件', () => {
    // 用户 2026-12-09（卡牌升级 5-2 / 5-3）：「点击对话框也不会继续别的对话」。
    // 这一步的台词就是「选中豌豆游侠射手卡 / 点升级」，点掉之后屏幕上只剩光圈和指头。
    const last = fixture(1);
    (last as unknown as { forcedGuide: boolean }).forcedGuide = true;
    last.onTap();
    assert.equal(last.dialogBox.active, true, '锁屏步的对话条不许被点掉');
    assert.deepEqual(signals, [], '也不许往 Controller 报推进');
    // 多句同样不翻页：锁屏期间点哪儿都只有孔里的控件生效。
    const multi = fixture(3);
    (multi as unknown as { forcedGuide: boolean }).forcedGuide = true;
    multi.onTap();
    assert.equal(multi.index, 0, '连「下一句」都不许点出来');
    assert.equal(multi.played, 0);
});

test('重复点击已收起的对话条不会重复收立绘/重排', () => {
    const view = fixture(2);
    view.index = 1;
    view.onTap();
    view.onTap();
    view.onTap();
    assert.equal(view.portraits, 1);
    assert.equal(view.layouts, 1);
});

test('每帧对齐不得把收起的对话条又打开（placeFocusRing 必须判 dialogClosed）', () => {
    // 第 24 条在这条判断里加了一个 `awaitingNarration`（等关卡光圈），dialogClosed 仍然必须在。
    assert.match(viewSource,
        /this\.dialogBox\.active = !waitingForBattleFocus && !awaitingNarration\s*\n?\s*&& !this\.dialogClosed && this\.beats\.length > 0/,
        'placeFocusRing 每帧重设 active，漏掉 dialogClosed 就会把对话条立刻打开');
});

// 第 20 条：换步不能把还没说完的台词一起拆掉（战斗抽卡那张牌只活 1.156s）。
const holdExports: { View?: new () => object } = {};
runInNewContext(ts.transpileModule(
    `exports.View = class { stepId = ''; beats = []; dialogClosed = false; focusKey = ''; ${methodText('shouldHoldForDialog')} };`,
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } },
).outputText, { exports: holdExports });

interface IHoldView {
    stepId: string;
    beats: readonly object[];
    dialogClosed: boolean;
    focusKey: string;
    shouldHoldForDialog(state: { stepId: string; dialogId: string }): boolean;
}

function holdFixture(): IHoldView {
    return Object.assign(new holdExports.View!(), {
        stepId: '4-3', beats: [{}, {}, {}], dialogClosed: false, focusKey: 'Battle/DrawnCard',
    }) as IHoldView;
}

test('战斗抽卡：卡牌 1.156s 就没了，切 4-4 时台词必须留在屏幕上（第 20 条）', () => {
    const view = holdFixture();
    // `4-3` 的 D06 有 3 句、`4-4` 没有台词 ⇒ 挡住，等台词按 8s/句播完（或点掉）再切画面。
    assert.equal(view.shouldHoldForDialog({ stepId: '4-4', dialogId: '' }), true);
    // 上一步的台词已经收起 ⇒ 立刻切。
    view.dialogClosed = true;
    assert.equal(view.shouldHoldForDialog({ stepId: '4-4', dialogId: '' }), false);
});

test('新的一步自己有台词时不挡：否则下一步的推进点击会被吞掉（`cardLevelUp` 落在旧步上）', () => {
    const view = holdFixture();
    assert.equal(view.shouldHoldForDialog({ stepId: '5-3', dialogId: 'D09' }), false);
    // 同一步重刷（弹窗开关 / 事件回流）绝不挡。
    assert.equal(view.shouldHoldForDialog({ stepId: '4-3', dialogId: '' }), false);
});

test('玩家自己点出来的换步不挡（4-1 点关卡 → 4-2）：只拦战斗内的完成判定', () => {
    const view = holdFixture();
    view.stepId = '4-1';
    view.focusKey = 'Map/Level_10001';
    assert.equal(view.shouldHoldForDialog({ stepId: '4-2', dialogId: '' }), false);
});

test('`render` 先判「要不要等台词」，`hide` 丢掉暂存状态', () => {
    assert.match(viewSource, /if \(this\.shouldHoldForDialog\(state\)\) \{\r?\n            this\.pendingState = state;/,
        'render 开头就要拦，不能先改 stepId 再判');
    assert.match(methodText('dismissDialog'), /this\.flushPendingState\(\);/, '收起台词的那一帧补上换步');
    assert.match(methodText('hide'), /this\.pendingState = null;/, '整层收起时别留着旧状态');
});

/**
 * 需求（2026-11-17）的静态口径：对话框贴屏幕底部留 10px、立绘按绿框 233 高、立绘在对话条下层。
 * 这三条都在 prefab 里，代码改坏了样式也看不出来，所以钉在资源上。
 */
test('预制体：对话条贴底 10px、立绘盒 233、立绘排在对话条之前（渲染在下层）', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/Guide/GuideDialog.prefab', 'utf8')) as {
        __type__?: string; _name?: string; _parent?: { __id__?: number }; _children?: { __id__?: number }[];
        _components?: { __id__?: number }[]; portraitNode?: unknown; dialogBox?: unknown; portraitHeight?: number;
        [key: string]: unknown;
    }[];
    const node = (name: string) => prefab.find(item => item.__type__ === 'cc.Node' && item._name === name)!;
    const components = (owner: { _components?: { __id__?: number }[] }) =>
        (owner._components ?? []).map(ref => prefab[ref.__id__ ?? -1]);

    const box = node('DialogBox');
    const widget = components(box).find(item => item.__type__ === 'cc.Widget')!;
    assert.equal(widget._bottom, 10, '对话框要贴屏幕底部留 10px');

    const view = prefab.find(item => item.portraitNode && item.dialogBox)!;
    assert.equal(view.portraitHeight, 233, '立绘盒高度取绿框口径 233');

    // 渲染顺序 = 同级顺序：立绘必须排在 DialogBox 之前，才会被不透明的 Bg 挡住下半截。
    const siblings = (node('GuideDialog')._children ?? []).map(ref => prefab[ref.__id__ ?? -1]._name);
    assert.ok(siblings.indexOf('Portrait') >= 0 && siblings.indexOf('DialogBox') >= 0, '立绘与对话条都还在');
    assert.ok(siblings.indexOf('Portrait') < siblings.indexOf('DialogBox'), '立绘要置于对话框的下层');
});

test('强制引导（holeLock）不 arm 8s 自动收：只剩光圈时台词得留着', () => {
    // 用户 2026-12-09：锁屏步的台词就是「去点它」的指令。8s 后自己收掉＝玩家盯着一个空光圈。
    assert.match(methodText('armIdleTimer'), /if \(this\.forcedGuide\) return;/,
        '锁屏步不许起「无人点击自动推进」计时');
    // 标记只从表面数据来：换步 / 重画都按这一刻的 maskType 重算，不靠业务侧另喂一份。
    assert.match(viewSource, /this\.forcedGuide = state\.maskType === GuideMaskType\.HoleLock;/);
    // 孔上的透明点击区也不许铺（铺了就是命中即止，卡牌 / 升级按钮收不到点击）。
    const overlaySource = readFileSync('assets/script/app/guide/ui/GuideFocusOverlay.ts', 'utf8');
    assert.match(overlaySource, /maskType === GuideMaskType\.Hole && canAdvance/,
        '只有「点哪都推进」的 hole 步才铺孔上点击区');
});
