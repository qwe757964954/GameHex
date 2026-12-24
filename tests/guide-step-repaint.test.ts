/**
 * 引导被打断后必须能接回去：旁支步播完 ⇒ 立刻重画主链那一步，且**不重播台词**。
 *
 * 用户 2026-12-08 第 1 条：「关卡预告对话结束后引导去卡牌升级（现在卡牌升级的引导被打断后没有出来了）」。
 *
 * 原来的两处配合是错的：
 * ① `GuideComposition` 在 `detachedEnded` 时把当前主链 `stepId` 记进 `suppressedStepId`，
 *    之后同一 `stepId` 的 `renderState` 一律 `view.hide()` —— 意图是「别把玩家正在读的台词
 *    再弹一遍」。但旁支抢在主链那步之前播时（`10-2` 关卡预告当初就在 `5-1` 卡牌升级之前），
 *    玩家一个字都没看到，这个键等于把那一步**永久吞掉**。
 * ② `GuideDialogView.render` 每次进来都 `index = 0`，所以当年只能靠「干脆别画」来避免重播。
 *
 * 现在改成：`render` 对「同一步重画」幂等（保留拍序 / 对话条开合 / 选项层），
 * 组合层于是可以放心地在旁支收尾时把主链那一步画出来。
 *
 * 这两条互为前提 —— 少哪一条，不是「台词被吞」就是「引导再也不回来」。
 *
 * 2026-12-14 补第三块：旁支收尾那条路会先 `view.hide()` 再重画，`hide()` 把 `stepId` 清空，
 * 于是那次重画仍算「换步」⇒ `index` 归零 ⇒ 主链那句从头再念。现场是 `6-1`（`D12` 1201
 * 「攻击力提升了，先返回主页」）：D11 之后念一遍，点开巡逻宝箱播完 `D19` 又念一遍。
 * 现在按 `stepId` 记一份播到哪儿，回来接着播；只有整段引导结束才作废。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { GuideMaskType } from '../assets/script/app/guide/model/GuideStepConfig';

const VIEW = 'assets/script/app/guide/ui/GuideDialogView.ts';
const COMPOSITION = 'assets/script/app/bootstrap/guide/GuideComposition.ts';

const viewText = readFileSync(VIEW, 'utf8');
const compositionText = readFileSync(COMPOSITION, 'utf8');

test('同一步重画不重置台词进度（否则旁支回来会把话吞掉）', () => {
    assert.match(viewText, /const stepChanged = this\.stepId !== state\.stepId;/,
        'render 要先认「换步了没有」');
    // 只有换步才重置拍序与选项层（拍序可能是「接着旁支前那句」，见下一条）。
    assert.match(viewText, /if \(stepChanged\) \{[\s\S]{0,2400}?this\.index = resumed \?[\s\S]{0,800}?this\.hideChoices\(\);/,
        'index / dialogClosed / 选项层只在换步时重置');
    // 同一步重画只刷遮罩与光圈，然后直接返回。
    assert.match(viewText, /if \(!stepChanged\) \{[\s\S]{0,300}?this\.dialogBox\.active = !this\.dialogClosed;[\s\S]{0,200}?this\.placeFocusRing\(true\);[\s\S]{0,80}?return;/,
        '同一步重画只刷遮罩 / 光圈，不许再 playLine(0)');
    assert.match(viewText, /this\.playLine\(this\.index\);/,
        '换步仍要开口（无记录时 index 就是 0，等价于原来的 playLine(0)）');
});

test('被打断后回到主链步：只恢复指引，不再念一遍台词', () => {
    // 现场（用户 2026-12-14 两张截图）：`6-1` 的 `D12` 1201 在 D11 之后念一遍，
    // 点开巡逻宝箱、播完 `D19` 之后又念一遍。旁支收尾是「先 `hide()` 再照主链状态重画」，
    // `hide()` 把 `stepId` 清空 ⇒ 那次重画仍算换步 ⇒ 拍序归零、对话条重铺。
    assert.match(
        viewText,
        /private readonly playedProgress = new Map<string, \{ index: number; dialogClosed: boolean \}>\(\);/,
        '需要一份「每一步播到哪儿」的记录',
    );
    // 离开一步时存（render 的换步分支），收层时也存（hide）—— 两条路都会把 stepId 抹掉。
    assert.match(
        viewText,
        /if \(stepChanged && this\.stepId\) \{[\s\S]{0,400}?this\.playedProgress\.set\(this\.stepId, \{ index: this\.index, dialogClosed: this\.dialogClosed \}\);/,
        '换步时先记下拍序（`hide()` 之前）',
    );
    // 2026-12-15：本地记录只在同一页有效；切 Tab 会重建视图，断点由控制器随状态下发
    // （`state.dialogProgress`，来自存档 `GuideProgress.dialogProgress`）。
    assert.match(viewText,
        /const resumed = stepChanged\s*\? this\.playedProgress\.get\(state\.stepId\) \?\? state\.dialogProgress\s*: undefined;/,
        '回到某一步时先查本页记录，没有就用控制器下发的存档断点（跨页）');
    assert.match(
        viewText,
        /this\.index = resumed \? Math\.min\(resumed\.index, Math\.max\(0, this\.beats\.length - 1\)\) : 0;/,
        '有记录接着原句（越界夹到最后一拍），没有才从 0 起',
    );
    assert.match(viewText, /const pureClickDialog = !state\.focusNode && state\.completeCond === 'click';/,
        '区分无焦点纯对话 click 步与有焦点/非 click 步');
    assert.match(viewText, /this\.dialogClosed = resumed[\s\S]{0,120}?\(!pureClickDialog \|\| resumed\.dialogClosed\)/,
        '有焦点或非 click 步恢复仅留指引不重念；无焦点纯对话 click 步按断点 dialogClosed 决定是否续播');
    assert.match(
        viewText,
        /this\.dialogBox\.active = !this\.dialogClosed;[\s\S]{0,160}?if \(!this\.dialogClosed\) this\.playLine\(this\.index\);/,
        '恢复时只重铺「还没收起」的那一句',
    );
    // hide() 也要存：旁支收尾 / 弹窗让位都走「先 hide 再重画」。
    const hideAt = viewText.indexOf('hide(): void {');
    assert.ok(hideAt > 0, '找不到 hide()');
    const hideBody = viewText.slice(hideAt, hideAt + 1800);
    assert.match(hideBody, /this\.playedProgress\.set\(this\.stepId, \{ index: this\.index, dialogClosed: true \}\);/,
        '收起层时把当前步记成「已收起」');
    assert.ok(!hideBody.includes('playedProgress.clear'),
        '🔴 hide() 不许清记录：清了就等于没存；作废只在 `render(finished)`');
    // 整段引导结束才作废（必须在 hide 之后清，hide 自己会写一条）。
    assert.match(viewText, /if \(state\.finished\) \{[\s\S]{0,200}?this\.hide\(\);[\s\S]{0,120}?this\.playedProgress\.clear\(\);/,
        '引导结束要清空：重来一遍必须从第一句念起');
});

test('旁支播完必须重画主链那一步 —— 不再挂「按 stepId 抑制」的键', () => {
    const branch = compositionText.slice(
        compositionText.indexOf('if (output.detachedEnded)'),
        compositionText.indexOf('this.renderState(output.state)', compositionText.indexOf('if (output.detachedEnded)')),
    );
    assert.ok(branch.length > 0, '找不到 detachedEnded 分支');
    assert.match(branch, /this\.territoryView\?\.restorePreviewGuideCamera\(\);/,
        '预告演出推过的镜头要收回来');
    assert.ok(!branch.includes('suppressedStepId'),
        '🔴 抑制键不许回来：它分不清「主链那步在播」与「旁支抢在它前面播」，后者会被永久吞掉');

    // 分支里那行 `this.renderState(output.state)` 就是「接着画主链步」。
    assert.match(
        compositionText,
        /if \(output\.detachedEnded\)[\s\S]{0,1400}?if \(mainStepId\) this\.renderState\(output\.state\);/,
        '旁支收尾后没人会再 publish，主链那一步必须在这里补画',
    );
    // 链式旁支（9-1 → 9-2）仍然要先接上、且接上了就不收层。
    const chainAt = branch.indexOf('if (chained && this.controller?.enterEvent(chained)) return;');
    const hideAt = branch.indexOf('this.view?.hide();');
    assert.ok(chainAt >= 0 && hideAt > chainAt, '接上下一条旁支就不许走收层那条路');
});

test('抑制键整体退场：字段与分支都不该再出现在组合层', () => {
    assert.ok(!compositionText.includes('suppressedStepId'),
        '字段已删；留着就说明有人把「别重画」那套又接回去了');
});

test('断点跨页（切 Tab 重建视图）也要接得上：进度随 `state.dialogProgress` 下发，视图实时上报', () => {
    // 用户 2026-12-15：`6-1` 的 D12「攻击力提升了，先返回主页」在卡牌页播 1 次，
    // 回领地页又播 1 次。切 Tab 会销毁旧页、重建组合层与视图，实例里的 `playedProgress` 跟着丢。
    // 所以断点必须：视图实时上报 → 控制器写进步骤机存档 → 新页面 `publish()` 随状态带回。
    assert.match(viewText,
        /this\.playedProgress\.get\(state\.stepId\) \?\? state\.dialogProgress/,
        '本地记录查不到时要用控制器下发的存档断点（跨页）');
    const playAt = viewText.indexOf('private playLine(index: number): void {');
    assert.ok(playAt > 0, '找不到 playLine');
    assert.match(viewText.slice(playAt, playAt + 700),
        /this\.emitDialogProgress\(this\.dialogClosed\);/,
        '翻句就要上报断点（中途切页回来接着播这一句）');
    const dismissAt = viewText.indexOf('private dismissDialog(): void {');
    assert.ok(dismissAt > 0, '找不到 dismissDialog');
    assert.match(viewText.slice(dismissAt, dismissAt + 900),
        /this\.emitDialogProgress\(true\);/,
        '收起对话条也要上报（玩家不点、直接切页 ⇒ 新页面别再念一遍）');
    assert.match(viewText, /EventMgr\.instance\.emit\(GuideEvent\.DialogProgress, \{[\s\S]{0,160}?stepId: this\.stepId/,
        '上报要用 `GuideEvent.DialogProgress`，步骤号由视图自己带');
    const controllerText = readFileSync('assets/script/app/guide/application/GuideController.ts', 'utf8');
    assert.match(controllerText, /this\.listen\(GuideEvent\.DialogProgress, this\.onDialogProgress\)/,
        '控制器要监听断点上报');
    assert.match(controllerText, /\.\.\.\(dialogProgress \? \{ dialogProgress \} : \{\}\),/,
        '发布状态要带上当前步的断点，否则新页面拿不到');
    const saveText = readFileSync('assets/script/app/guide/model/GuideSaveStore.ts', 'utf8');
    assert.match(saveText, /dialogProgress: saved\.dialogProgress,/,
        'restoreGuideProgress 必须把 dialogProgress 传回步骤机（漏了就每次重念）');
});

/**
 * 用户 2026-12-15：「领取宝箱奖励后 点击 1-1 关卡没有弹出来」。
 *
 * 现场：点开 `2-2` 宝箱 → 奖励开箱演出 `ChestPresentation { playing: true }` ⇒ 组合层
 * `view.hide()` 让位 → 关掉奖励弹窗回到 `2-3`（空台词、`completeCond: click`，靠点击推进）。
 * `hide()` 把当前步记成 `{ dialogClosed: true }` 并上报控制器落盘；回来时 `render` 照抄
 * `resumed.dialogClosed = true` ⇒ `needsFullScreenBlock()` 判 false ⇒ `Dim` / `Blocker` /
 * 四块遮罩全关，整层变成一层**看不见也接不住点击**的空壳（截图：地图上没有任何引导元素），
 * 玩家点 1-1 只被 `2-3` 的 `click` 落空吞掉，「点击关卡」那一步迟迟不弹。
 *
 * 判据：`dialogClosed` 只对**有台词的步**成立；空台词步让位回来仍是整屏拦截。
 */
test('空台词 click 步（2-3）让位重画后仍铺满整屏点击区：领宝箱奖励后「点击 1-1 关卡」引导不丢', () => {
    const text = readFileSync(VIEW, 'utf8');
    const sourceFile = ts.createSourceFile('GuideDialogView.ts', text, ts.ScriptTarget.Latest, true);
    const viewClass = sourceFile.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'GuideDialogView') as ts.ClassDeclaration;
    const pick = (name: string): string => {
        const found = viewClass.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(sourceFile) === name);
        assert.ok(found, `GuideDialogView 缺少 ${name}`);
        return found.getText(sourceFile);
    };
    const exports: { View?: new () => Record<string, unknown> } = {};
    runInNewContext(ts.transpileModule(
        `exports.View = class { ${pick('render')} ${pick('hide')} ${pick('needsFullScreenBlock')} ${pick('waitsForLevelFocus')} ${pick('shouldHoldForDialog')} };`,
        { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } },
    ).outputText, {
        exports,
        console: { log() {}, warn() {} },
        devLog: () => {},
        GuideMaskType,
        DIALOG_PROGRESS_LIMIT: 8,
        buildGuideDialogScript: (lines: readonly unknown[]) => lines.slice(),
    });
    const createView = () => {
        const emitted: Array<{ stepId: string; dialogClosed: boolean }> = [];
        const host = {
            groups: new Map<string, unknown[]>(), playedProgress: new Map<string, { index: number; dialogClosed: boolean }>(),
            stepId: '', index: 0, beats: [] as unknown[], dialogClosed: false, canAdvance: false, pinchSkipReady: false,
            idleArmed: false, forcedGuide: false, narrationPending: false, pendingState: null as unknown,
            focusKey: '', focusTarget: null as unknown, focusTransform: null as unknown, focusRing: { active: false },
            currentMaskType: GuideMaskType.Full, node: { active: false }, dialogBox: { active: false },
            nameText: { string: '' }, contentText: { string: '' },
            pinchHint: { active: false }, pinchBackdrop: { active: false }, optionLayer: { active: false },
            portraitSprite: null as unknown, portraitShown: false, portraitSuppressed: false,
            idleArmedCount: 0, playedCalls: [] as number[], emitted,
            applyMaskStyle() {}, applyHints() {}, armPinchSkip() {}, hideChoices() {},
            hidePortrait() {}, armIdleTimer() { this.idleArmedCount += 1; }, placeFocusRing() {},
            layoutBlocker() {}, unschedule() {}, disarmPinchSkip() {},
            playLine(next: number) { this.playedCalls.push(next); this.index = next; },
            emitDialogProgress(dialogClosed: boolean) { emitted.push({ stepId: this.stepId, dialogClosed }); },
            onIdleTimeout: () => {},
        };
        return Object.assign(new exports.View!(), host) as Record<string, any> & { emitted: typeof emitted; rendered?: unknown };
    };
    const emptyClickStep = {
        stepId: '2-3', finished: false, flowName: 'full', maskType: GuideMaskType.Full,
        focusNode: '', dialogId: '', requireAction: 'click', completeCond: 'click',
    };

    const view = createView();
    view.render(emptyClickStep);
    assert.equal(view.canAdvance, true);
    assert.equal(view.idleArmedCount, 1, '首次渲染照旧武装 8s 兜底');
    // 奖励开箱演出：组合层 `view.hide()` 让位。
    view.hide();
    assert.equal(view.node.active, false);
    assert.equal(view.playedProgress.has('2-3'), false, '空台词步没有台词断点可记，不许记成「已收起」');
    assert.deepEqual(view.emitted, [], '不许把空台词步的 dialogClosed 落盘');
    // 奖励弹窗关掉 ⇒ 组合层拿同一步重画。
    view.render({ ...emptyClickStep });
    assert.equal(view.dialogClosed, false, '重画后的空台词步不算「对话条已收起」');
    assert.equal(view.canAdvance, true);
    assert.equal(view.needsFullScreenBlock(), true, '没有孔、没有台词 ⇒ 必须整屏拦（Dim 与 Blocker 亮）');
    assert.equal(view.idleArmedCount, 2, '重新开层后 8s 兜底照旧武装');

    // 旧存档已经落盘了 `{ stepId: '2-3', dialogClosed: true }`：跨页恢复也要兜住。
    const stale = createView();
    stale.render({ ...emptyClickStep, dialogProgress: { index: 0, dialogClosed: true } });
    assert.equal(stale.dialogClosed, false, '空台词步不吃旧存档里的 dialogClosed:true');
    assert.equal(stale.needsFullScreenBlock(), true);

    // 反向：有台词的步让位回来仍按「已收起」恢复，不重念（12-14 口径不动）。
    const dialog = createView();
    dialog.groups.set('D10', [{}, {}]);
    const dialogStep = {
        stepId: '5-2', finished: false, flowName: 'full', maskType: GuideMaskType.HoleLock,
        focusNode: 'CardList/Card_68001', dialogId: 'D10', requireAction: 'click', completeCond: 'cardSelected:68001',
    };
    dialog.render({ ...dialogStep });
    dialog.hide();
    assert.equal(dialog.playedProgress.get('5-2')?.dialogClosed, true, '有台词的步仍按已收起记断点');
    assert.deepEqual(dialog.emitted, [{ stepId: '5-2', dialogClosed: true }]);
    dialog.render({ ...dialogStep });
    assert.equal(dialog.dialogClosed, true, '有台词的步恢复时照旧不重念');
    assert.deepEqual(dialog.playedCalls, [0], '只念过一次（首次渲染）');

    const clickView = createView();
    clickView.groups.set('D02', [{}, {}, {}]);
    const clickStep = {
        stepId: '1-2', finished: false, flowName: '苏醒', maskType: GuideMaskType.Full,
        focusNode: '', dialogId: 'D02', requireAction: 'click', completeCond: 'click',
        dialogProgress: { index: 1, dialogClosed: false },
    };
    clickView.render(clickStep);
    assert.equal(clickView.dialogClosed, false, '无焦点纯对话 click 步未读完重登时应续播原拍，避免全屏黑幕无提示');
    assert.equal(clickView.canAdvance, true);
    assert.equal(clickView.needsFullScreenBlock(), true);
    assert.deepEqual(clickView.playedCalls, [1], '从断点拍 index=1 接着播');

    const closedClickView = createView();
    closedClickView.groups.set('D02', [{}, {}, {}]);
    closedClickView.render({ ...clickStep, dialogProgress: { index: 2, dialogClosed: true } });
    assert.equal(closedClickView.dialogClosed, true, '已显式收起的纯对话 click 步不重播台词');
    assert.equal(closedClickView.needsFullScreenBlock(), true, '整屏点击区仍在');
    assert.equal(closedClickView.idleArmedCount, 1, '已收起的 click 步同样武装 8s 自动推进兜底，不卡黑屏');
    assert.deepEqual(closedClickView.playedCalls, []);
});
