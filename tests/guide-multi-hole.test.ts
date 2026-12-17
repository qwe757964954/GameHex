/**
 * 引导「多孔」（同一句台词同时高亮两块区域）的几何与接线网。
 *
 * 起因（用户 2026-12-07）：救援宝箱那句「点升级，奖励更值钱」要同时挖掉
 * **奖励栏**与**升级按钮**两块 —— 两者中间隔着「开始挑战」，并成一个大孔会把挑战按钮
 * 一起点亮（看起来像让玩家去打架），所以只能各挖各的。
 *
 * 三层各自钉住：
 * · 几何：`maskRectsAroundHoles` 把宿主减掉 N 个孔，**一个孔都不许被压暗**，面积守恒；
 * · 接线：`GuideFocusAnchor.alsoKey` → `IGuideFocusTarget.holes` → 附加光圈；
 * · 单孔不许回归：没有附加孔时仍旧走原来的四块拼接。
 */
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { maskRectsAroundHoles } from '../assets/script/app/guide/model/GuidePresentation';

const read = (path: string) => readFileSync(path, 'utf8');
const VIEW = 'assets/script/app/guide/ui/GuideDialogView.ts';
const ANCHOR = 'assets/script/app/guide/ui/GuideFocusAnchor.ts';
const COMPOSITION = 'assets/script/app/bootstrap/guide/GuideComposition.ts';
const PANEL = 'assets/script/app/territory/view/TerritoryMonsterBoxPanel.ts';

interface IHole { readonly x: number; readonly y: number; readonly halfWidth: number; readonly halfHeight: number }

/** 矩形与孔的相交判定（半开区间，贴边不算盖上）。 */
function coversHole(rect: { x: number; y: number; width: number; height: number }, hole: IHole): boolean {
    return Math.abs(rect.x - hole.x) < (rect.width / 2 + hole.halfWidth) - 1e-6
        && Math.abs(rect.y - hole.y) < (rect.height / 2 + hole.halfHeight) - 1e-6;
}

const area = (rect: { width: number; height: number }) => rect.width * rect.height;

// 救援面板实测（720×1560 宿主）：
// 奖励栏 = RewardSection/RewardRow（531×151，中心 y≈-195）；升级按钮 = BtnUpgrade（321×108，中心 y=-388）。
const REWARDS: IHole = { x: 0, y: -195, halfWidth: 531 / 2 + 4, halfHeight: 151 / 2 + 4 };
const UPGRADE: IHole = { x: 119, y: -388, halfWidth: 321 / 2 + 4, halfHeight: 108 / 2 + 4 };

test('单孔：退化成原来的四块（上 / 下 / 带内左右），面积 = 宿主 − 孔', () => {
    const host = { width: 720, height: 1560 };
    const rects = maskRectsAroundHoles(host.width, host.height, [REWARDS]);
    assert.equal(rects.length, 4, '单孔还是四块拼接，别悄悄多出块来');
    for (const rect of rects) assert.ok(!coversHole(rect, REWARDS), '孔内不许有任何一块压暗');
    const expected = host.width * host.height - REWARDS.halfWidth * 2 * REWARDS.halfHeight * 2;
    assert.ok(Math.abs(rects.reduce((sum, rect) => sum + area(rect), 0) - expected) < 1e-6, '整屏减去孔，不能漏也不能多');
});

test('两孔上下排：两块都不被压暗，中间那片照常压暗，面积守恒', () => {
    const host = { width: 720, height: 1560 };
    const rects = maskRectsAroundHoles(host.width, host.height, [REWARDS, UPGRADE]);
    for (const rect of rects) {
        assert.ok(!coversHole(rect, REWARDS), '奖励栏的孔被盖住了');
        assert.ok(!coversHole(rect, UPGRADE), '升级按钮的孔被盖住了');
    }
    // 横带：3 条整宽（底 / 两孔之间 / 顶）+ 每条带内左右各一块 ⇒ 7 块。
    assert.equal(rects.length, 7);
    const holes = REWARDS.halfWidth * 2 * REWARDS.halfHeight * 2 + UPGRADE.halfWidth * 2 * UPGRADE.halfHeight * 2;
    const expected = host.width * host.height - holes;
    assert.ok(Math.abs(rects.reduce((sum, rect) => sum + area(rect), 0) - expected) < 1e-6);
    // 「开始挑战」在两孔之间的那条横带里（y≈-388 与奖励栏之间），必须仍被压暗。
    const challenge = { x: -166, y: -388 };
    assert.ok(rects.some(rect => Math.abs(rect.x - challenge.x) <= rect.width / 2
        && Math.abs(rect.y - challenge.y) <= rect.height / 2), '挑战按钮不该被顺带点亮');
});

test('同一条带里的重叠孔按并集挖，中间那道缝不许补一块压暗', () => {
    const left: IHole = { x: -150, y: 0, halfWidth: 100, halfHeight: 50 };   // [-250, -50]
    const right: IHole = { x: 0, y: 0, halfWidth: 100, halfHeight: 50 };     // [-100, 100]
    const rects = maskRectsAroundHoles(1200, 1000, [left, right]);
    // 并集 = [-250, 100]，宽 350：两块重叠的那 50px 只挖一次。
    const expected = 1200 * 1000 - 350 * 100;
    assert.ok(Math.abs(rects.reduce((sum, rect) => sum + area(rect), 0) - expected) < 1e-6);
    for (const rect of rects) {
        assert.ok(!coversHole(rect, left) && !coversHole(rect, right));
    }
});

test('孔跑到宿主外 / 尺寸非法 ⇒ 丢掉它；一个孔都没有 ⇒ 整屏一块压暗', () => {
    const outside = maskRectsAroundHoles(720, 1560, [{ x: 900, y: 0, halfWidth: 50, halfHeight: 50 }]);
    assert.deepEqual(outside, [{ x: 0, y: 0, width: 720, height: 1560 }], '屏幕外的孔不算孔，否则会挖出洞');

    const broken = maskRectsAroundHoles(720, 1560, [{ x: Number.NaN, y: 0, halfWidth: 10, halfHeight: 10 }]);
    assert.equal(broken.length, 1);

    assert.deepEqual(maskRectsAroundHoles(0, 0, [REWARDS]), [], '宿主没尺寸就别算');
});

test('接线：锚点的 alsoKey 变成第二个孔，且与主焦点各挖各的（不并包围盒）', () => {
    assert.match(read(ANCHOR), /alsoKey = '';/, '锚点要能声明第二个焦点标识');
    const composition = read(COMPOSITION);
    assert.match(composition, /const also = anchor\.alsoKey \? this\.findFocusAnchor\(anchor\.alsoKey\) : null;/);
    assert.match(composition, /holes: also \? \[also\.node\] : undefined/,
        '第二个节点要进 holes（各挖一个孔），不能进 extra（并成一个大孔）');
});

test('接线：手指跟着 handKey 落到「要点的那个孔」上，不是主孔中心', () => {
    // 用户 2026-12-09 第 1 条：多孔步（奖励栏 + 升级按钮）里手指压在奖励图标上，看着像让点图标。
    assert.match(read(ANCHOR), /handKey = '';/, '锚点要能声明手指指哪一块');
    const composition = read(COMPOSITION);
    assert.match(composition, /const hand = anchor\.handKey \? this\.findFocusAnchor\(anchor\.handKey\) : null;/);
    assert.match(composition, /hand: hand && hand\.node !== anchor\.node \? hand\.node : undefined/);
    // 视图：落点算在 `placeFocusHand` 里，`placeFocusRing` 末尾调它；动画仍只在 `update` 加浮动。
    const view = read(VIEW);
    assert.match(view, /this\.placeFocusHand\(\);/, 'placeFocusRing 每帧要把手指摆到落点');
    assert.match(view, /private placeFocusHand\(\): void \{[\s\S]{0,900}?this\.focusHandLocal\.set\(this\.focusLocal\.x, this\.focusLocal\.y, 0\);/,
        '没有 handKey 时退回主孔中心');
    assert.match(view, /this\.focusHand\.setPosition\(this\.focusHandLocal\.x,\s*\n\s*this\.focusHandLocal\.y \+ motion\.handLift, 0\);/,
        '手指必须读落点（读光圈位置＝多孔步又指回奖励栏）');
});

test('视图：有附加孔才走多孔铺遮罩，没有就照旧四块', () => {
    const view = read(VIEW);
    assert.match(view, /extraHoles = holeNodes && holeNodes\.length > 0 \? this\.measureExtraHoles\(holeNodes\) : NO_FOCUS_RECTS;/,
        '没有附加孔时不许碰多孔那套（老步零开销）');
    assert.match(view, /this\.layoutFocusHoles\(\[\{ x: this\.focusLocal\.x, y: this\.focusLocal\.y, halfWidth, halfHeight \},/);
    assert.match(view, /this\.layoutFocusMasks\(this\.focusLocal\.x, this\.focusLocal\.y, halfWidth, halfHeight\);/,
        '单孔必须还是原来的四块拼接');
    assert.match(view, /maskRectsAroundHoles\(this\.hostTransform\.width, this\.hostTransform\.height, holes\)/);
});

test('视图：追加的遮罩块压在立绘之下（NPC 不许被压暗）', () => {
    const view = read(VIEW);
    const start = view.indexOf('private ensureMaskPool');
    assert.ok(start > 0, '找不到遮罩池');
    const pool = view.slice(start, view.indexOf('private syncExtraHoleRings', start));
    // 用户 2026-12-09：救援宝箱那句「点升级，奖励更值钱」是多孔步（奖励栏 + 升级按钮 ⇒ 7 块），
    // 多出来的三块按 FocusRing 的序号插就落到立绘之后，NPC 跟着世界一起被压暗。
    assert.match(pool, /this\.portraitNode\.getSiblingIndex\(\)/, '克隆块要插到 Portrait 之前');
    assert.doesNotMatch(pool, /setSiblingIndex\(this\.focusRing\.getSiblingIndex\(\)\)/,
        '按光圈序号插 = 立绘之后 ⇒ 多孔步把 NPC 一起压暗');
});

test('面板：奖励栏锚点挂在列表行上，且与升级按钮配对同时挖孔（手指指升级按钮）', () => {
    const panel = read(PANEL);
    assert.match(panel, /this\.attachGuideAnchor\(this\.rewardGuideNode\(\), TERRITORY_CHEST_RESCUE_FOCUS\.rewards, \{\s*\n\s*alsoKey: TERRITORY_CHEST_RESCUE_FOCUS\.upgrade,\s*\n\s*handKey: TERRITORY_CHEST_RESCUE_FOCUS\.upgrade,/,
        '奖励栏那句要顺带点亮升级按钮，且手指指向升级按钮');
    // 🔴 挂容器（`RewardSection`，锚点在 y=0）孔会挖在奖励栏上方约 190px 的空白里。
    assert.doesNotMatch(panel, /attachGuideAnchor\(this\.rewardSection,/,
        '奖励栏锚点不许退回包裹容器（用户 12-07「没对准奖励栏」就是这么来的）');
    assert.match(panel, /const list = this\.rewardList\?\.node;/, '优先取列表行本体');
});

test('纯展示区不伸手指：锚点 hideHand → 焦点目标 → 视图只画光圈', () => {
    // 用户 2026-12-09 第 4 条：巡逻宝箱「但守箱的怪物也会更强。」高亮守护怪三格，
    // 那三格点开只有属性浮层 ⇒ 手指指过去等于让玩家点怪，要整根收掉。
    assert.match(read(ANCHOR), /hideHand = false;/, '锚点要能声明「这一块不要手指」');
    assert.match(read(COMPOSITION), /hideHand: anchor\.hideHand \|\| undefined,/, '组合层要把标记透传给视图');
    const view = read(VIEW);
    assert.match(view, /this\.focusHandHidden = target\?\.hideHand === true;/);
    assert.match(view, /this\.focusHand\.active = hintVisible && !this\.focusHandHidden;/,
        '手指显隐必须并上「不要手指」这一档（只关光圈会把「看这里」也一起关掉）');
    assert.match(read(PANEL), /this\.attachGuideAnchor\(this\.guardRoot, TERRITORY_CHEST_RESCUE_FOCUS\.guards, \{ hideHand: true \}\);/,
        '守护怪锚点要挂 hideHand');
});
