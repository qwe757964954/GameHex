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
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const VIEW = 'assets/script/app/guide/ui/GuideDialogView.ts';
const COMPOSITION = 'assets/script/app/bootstrap/guide/GuideComposition.ts';

const viewText = readFileSync(VIEW, 'utf8');
const compositionText = readFileSync(COMPOSITION, 'utf8');

test('同一步重画不重置台词进度（否则旁支回来会把话吞掉）', () => {
    assert.match(viewText, /const stepChanged = this\.stepId !== state\.stepId;/,
        'render 要先认「换步了没有」');
    // 只有换步才重置拍序与选项层。
    assert.match(viewText, /if \(stepChanged\) \{[\s\S]{0,400}?this\.index = 0;[\s\S]{0,300}?this\.hideChoices\(\);/,
        'index / dialogClosed / 选项层只在换步时重置');
    // 同一步重画只刷遮罩与光圈，然后直接返回。
    assert.match(viewText, /if \(!stepChanged\) \{[\s\S]{0,300}?this\.dialogBox\.active = !this\.dialogClosed;[\s\S]{0,200}?this\.placeFocusRing\(\);[\s\S]{0,80}?return;/,
        '同一步重画只刷遮罩 / 光圈，不许再 playLine(0)');
    assert.match(viewText, /this\.playLine\(0\);/,
        '换步仍要开口（上面那条 !stepChanged 的 return 之后才是这里）');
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
