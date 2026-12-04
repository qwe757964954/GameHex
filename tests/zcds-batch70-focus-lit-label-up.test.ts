import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    ZC_MONSTER_FOCUS_LABEL_GAP,
    zcMonsterFocusLabelY,
    zcMonsterFocusSpineVisualOf,
} from '../assets/script/app/zcds/model/ZCMonsterPresentation';
import { loadViews } from './helpers/zcds-view-fixtures';

/**
 * 第 70 批（2026-11-30，附截图）两条 UI 口径：
 *
 * > 1. 野怪的按钮可激活颜色要点亮
 * > 2. 取消集火的提示文案上移不要遮挡按钮
 *
 * 截图里那颗按钮是「交叉双剑」的集火特效（`MonsterFocus/FocusSpine`），
 * 文案是它的子节点 `MonsterFocus/Text`。
 *
 * ① 点亮：第 59 批「灰跟野怪三态走」（解锁但没醒也压灰）**已作废** ——
 *    按钮自第 56 批起恒可点，灰只在「点不出结果（未解锁）」时才有意义。
 * ② 上移：文案原本摆在按钮框**正中**（prefab 局部 y = 5，框 150×42），
 *    交叉双剑就画在框里 ⇒ 字压在剑身上。现在底边恒落在「按钮框顶边 + 2px」之上。
 */

const read = (path: string): string => readFileSync(path, 'utf8');
const VIEW_SOURCE = read('assets/script/app/zcds/view/ZCHexView.ts');
const PREFAB_PATH = 'assets/bundles/battle/ui/ZCGameHex.prefab';

/** 只截 `renderMonsterFocus` + `applyMonsterFocusSpine` 两段（别让别处的同名调用混进来）。 */
function viewFocusSection(): string {
    const start = VIEW_SOURCE.indexOf('    renderMonsterFocus(');
    assert.ok(start >= 0, 'ZCHexView 里必须有 renderMonsterFocus');
    const end = VIEW_SOURCE.indexOf('    initialize(', start);
    assert.ok(end > start, 'renderMonsterFocus 之后必须紧接 initialize');
    return VIEW_SOURCE.slice(start, end);
}

/** 只截 `positionMonsterHeader` + `restoreMonsterHeader` 两段。 */
function viewHeaderSection(): string {
    const start = VIEW_SOURCE.indexOf('    private positionMonsterHeader(');
    assert.ok(start >= 0, 'ZCHexView 里必须有 positionMonsterHeader');
    const end = VIEW_SOURCE.indexOf('    private syncMonsterTrailingNodes(', start);
    assert.ok(end > start, 'positionMonsterHeader 之后必须紧接 syncMonsterTrailingNodes');
    return VIEW_SOURCE.slice(start, end);
}

// ── ① 可激活颜色点亮 ────────────────────────────────────────────────────────

test('① 点亮：三档仍在，但灰只落 `locked` 一档（循环分支恒原色）', () => {
    //  档位本身没变（`idle` / `active` 的区别留给动画节奏），变的是**颜色**。
    assert.equal(zcMonsterFocusSpineVisualOf({ unlocked: true, tintState: 'sleep' }), 'idle');
    assert.equal(zcMonsterFocusSpineVisualOf({ unlocked: true, tintState: 'awake' }), 'active');
    assert.equal(zcMonsterFocusSpineVisualOf({ unlocked: false, tintState: 'awake' }), 'locked');

    const section = viewFocusSection();
    //  循环分支（locked 之外）一律 `Color.WHITE` = prefab 原色 ⇒ 「可激活」就是亮的。
    assert.match(section, /spine\.color = Color\.WHITE;/,
        '可激活（已解锁）必须回原色 —— 用户原话「按钮可激活颜色要点亮」');
    //  🔴 反向守卫：旧的「只有 active 才白」三元式不许回来（它会把 idle 一起染灰）。
    assert.equal(/visual === ZCMonsterFocusSpineVisual\.Active \? Color\.WHITE/.test(section), false,
        'idle 也被染灰的三元式已下线（第 59 批口径）');
    //  定格分支仍要自己压一次灰：它走另一条 return 路径，不经过上面那行。
    const lockedBranch = section.slice(section.indexOf('if (visual !== ZCMonsterFocusSpineVisual.Locked)'));
    assert.match(lockedBranch, /spine\.color = MONSTER_FOCUS_DIM_TINT/,
        '未解锁（点不出结果）才压灰');
});

// ── ② 文案上移 ──────────────────────────────────────────────────────────────

test('② 几何：文案底边 = 按钮框顶边 + 2px（参数全从框高 / 字高推）', () => {
    assert.equal(ZC_MONSTER_FOCUS_LABEL_GAP, 2);
    //  谜面：框高 42、字高 30（见 prefab）⇒ 文案中心 38、底边 23 > 框顶 21。
    assert.equal(zcMonsterFocusLabelY(21, 15), 38);
    assert.equal(zcMonsterFocusLabelY(21, 15) - 15, 21 + ZC_MONSTER_FOCUS_LABEL_GAP,
        '底边必须正好落在框顶之上 2px');
    //  非法输入兜底（不产出 NaN —— NaN 写进 setPosition = 节点整块消失且零报错）。
    assert.equal(zcMonsterFocusLabelY(Number.NaN, Number.NaN), ZC_MONSTER_FOCUS_LABEL_GAP);
    //  字号变大时自动让位，不需要手调常数。
    assert.ok(zcMonsterFocusLabelY(21, 30) > zcMonsterFocusLabelY(21, 15));
});

test('② prefab 真值：框 150×42、文案 148×30，算式结果与手推一致', () => {
    const prefab = JSON.parse(read(PREFAB_PATH)) as Array<Record<string, any>>;
    const node = (id: number) => prefab[id];
    const componentsOf = (id: number): Array<Record<string, any>> =>
        (node(id)._components ?? []).map((c: { __id__: number }) => prefab[c.__id__]);
    const focusNode = prefab.findIndex((o) => o.__type__ === 'cc.Node' && o._name === 'MonsterFocus');
    assert.ok(focusNode >= 0, 'prefab 里必须有 MonsterFocus 节点');
    const focusTransform = componentsOf(focusNode).find((c) => c.__type__ === 'cc.UITransform');
    assert.deepEqual([focusTransform!._contentSize.width, focusTransform!._contentSize.height], [150, 42],
        '按钮框尺寸是文案让位的基准，改它要重算 `zcMonsterFocusLabelY` 的入参（算式会自动跟）');
    //  文案节点：`MonsterFocus/Text`，父级就是按钮。
    const textNode = (node(focusNode)._children as Array<{ __id__: number }>)
        .map((c) => c.__id__)
        .find((id) => node(id)._name === 'Text');
    assert.ok(textNode !== undefined, '按钮下必须有 Text 子节点（文案是它的子节点才能跟着框走）');
    const labelTransform = componentsOf(textNode!).find((c) => c.__type__ === 'cc.UITransform');
    assert.equal(labelTransform!._contentSize.height, 30);
    assert.equal(zcMonsterFocusLabelY(42 / 2, 30 / 2), 38, '与手推值一致');
    //  老位置（局部 y = 5）落在框内 ⇒ 正是「字压剑身」的原因，别再写回去。
    assert.equal(node(textNode!)._lpos.y, 5, 'prefab 里那个 y 仍是 5（运行期每帧被算式覆盖）');
    assert.ok(node(textNode!)._lpos.y + 30 / 2 > 0, 'y=5 时文案中心在框内 —— 就是遮挡的成因');
});

test('② 接线：位置由 `positionMonsterHeader` 每帧写、`restoreMonsterHeader` 还原', () => {
    const header = viewHeaderSection();
    assert.match(header, /zcMonsterFocusLabelY\(halfButton, halfLabel\)/,
        '位置必须走纯函数（框高 / 字高各取一半）');
    assert.match(header, /if \(label && label\.parent === focus\) \{/,
        '🔴 只在「文案确实是按钮的子节点」时写 —— 老 prefab / 单测桩里它挂在别处，硬写会甩出屏幕');
    assert.match(header, /if \(this\.monsterLabelBase && this\.monsterFocusLabel\) \{\s*this\.monsterFocusLabel\.node\.setPosition\(this\.monsterLabelBase\);/,
        '离开野怪态必须还原（池化复用会把抬高带进下一格）');
    //  基准要在第一帧捕获，否则「还原」没有目标。
    assert.match(header, /this\.monsterLabelBase \?\?= label\.position\.clone\(\);/);
});

test('② 行为：把文案挂成按钮子节点后，真跑一次排布 ⇒ y = 38、还原回 5', () => {
    const { load, cc, FakeNode } = loadViews();
    const View = load('./ZCHexView').ZCHexView;
    const view = new View() as any;
    view.node = new FakeNode('Hex');
    const barNode = new FakeNode('HealthBar');
    barNode.getComponent(cc.UITransform).setContentSize(100, 8);
    const focusNode = new FakeNode('MonsterFocus');
    focusNode.getComponent(cc.UITransform).setContentSize(150, 42);
    const labelNode = new FakeNode('Text');
    labelNode.getComponent(cc.UITransform).setContentSize(148, 30);
    labelNode.setPosition(0, 5, 0);
    labelNode.setParent(focusNode);
    view.healthBar = { node: barNode, progress: 0, totalLength: 24, barSprite: { node: new FakeNode(), color: null, spriteFrame: null } };
    view.monsterFocusButton = { node: focusNode, interactable: true };
    view.monsterFocusLabel = { node: labelNode, string: '取消集火', color: null };
    view.monsterFocusSpine = null;
    //  私有字段直写：`monsterHeadY` 平时由 `injectResourceUnits` 按骨骼包络算出来。
    view.monsterHeadY = 100;
    view.monsterOffsetX = 0;
    view.monsterOffsetY = 0;
    view.monsterBarBase = null;
    view.monsterFocusBase = null;
    view.monsterLabelBase = null;

    view.positionMonsterHeader();
    //  半高：框 21、字 15 ⇒ 中心 38、底边 23，框顶 21 ⇒ 留 2px 不压剑身。
    assert.equal(labelNode.position.y, 38, '文案中心 y 必须 = 21 + 2 + 15');
    assert.ok(labelNode.position.y - 15 > 21, '文案底边必须在按钮框顶边之上');
    assert.equal(labelNode.position.x, 0, '横向保持居中');
    //  血条与按钮仍各就各位（别把这两行改坏）。
    assert.equal(barNode.position.y, 100 + 6 + 4, '血条中心 = 头顶 + 间隔 + 半高');
    assert.equal(focusNode.position.y, 100 + 6 + 8 + 3 + 21, '按钮底边贴血条顶边 + 3px');

    //  离开野怪态：文案回到 prefab 的 y（池化复用不许带着抬高走）。
    view.restoreMonsterHeader();
    assert.equal(labelNode.position.y, 5, '还原到 prefab 原值');
    assert.equal(view.monsterLabelBase, null, '基准缓存要清（下一格重新捕获）');
});
