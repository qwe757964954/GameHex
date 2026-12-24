/**
 * 战斗宝箱功能引导（`9-1` 点入口 → `9-2` 点解锁）的回归网。
 *
 * 由来（用户 2026-12-08）：pvp 异步据点通关解锁「战斗掉落宝箱」后，要弹一次强制对话：
 *   ① 【恭喜你获得了一个战斗宝箱，点击查看。】 —— 底栏宝箱 icon 挖孔；
 *   ② 点开宝箱栏后【点击解锁，等待一定时间就可以打开宝箱了。】 —— 栏位上那颗「解锁」挖孔。
 *
 * 这段引导有三处**只有一侧改了会静默失效**的地方，所以都钉在源码上：
 *  · 「解锁那一拍」的判据（首次有效判定不拉，老号重登不能重播）；
 *  · 「点开宝箱栏」只报边沿（收起 / 重复展开不许再触发一次）；
 *  · 圈哪一颗按钮（本页第一颗还能解锁的槽位，翻页 / 解完要挪走）。
 *
 * 另外两张表（步骤 / 台词）与常量必须对齐：常量在 `ChestGuideConfig`，表在 `X-新手引导.xlsx`，
 * 两边任何一侧改了 id / 焦点名，这里都会红。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CHEST_GUIDE_DIALOGS, CHEST_GUIDE_FOCUS, CHEST_GUIDE_START_DELAY_SECONDS, CHEST_GUIDE_STEPS } from '../assets/script/app/main/ChestGuideConfig';
import { CHEST_ENTRY_POP_SECONDS } from '../assets/script/app/main/ChestEntryGate';

const MAIN_PAGE = readFileSync('assets/script/app/main/MainPage.ts', 'utf8');
const CHEST_BAR = readFileSync('assets/script/app/main/ChestBar.ts', 'utf8');
const GUIDE = readFileSync('assets/script/app/bootstrap/guide/GuideComposition.ts', 'utf8');

const STEP_TABLE = JSON.parse(readFileSync('assets/remoteRef/guideStep.json', 'utf8')) as { k: string[]; v: unknown[][] };
const DIALOG_TABLE = JSON.parse(readFileSync('assets/remoteRef/guideDialog.json', 'utf8')) as { k: string[]; v: unknown[][] };

/** 取一列：`cols` 是 json 的 `k`。 */
const column = (table: { k: string[]; v: unknown[][] }, name: string): unknown[] =>
    table.v.map((row) => row[table.k.indexOf(name)]);

const stepRow = (stepId: string): Record<string, unknown> => {
    const at = column(STEP_TABLE, 'stepId').indexOf(stepId);
    assert.ok(at >= 0, `guideStep.json 里没有 ${stepId}`);
    return Object.fromEntries(STEP_TABLE.k.map((key, index) => [key, STEP_TABLE.v[at][index]]));
};

/** 去掉注释再匹配源码：守卫不该被一段说明文字骗过去。 */
const stripped = (source: string): string => source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

// ---------------------------------------------------------------------------
// ① 两张表 + 常量
// ---------------------------------------------------------------------------

test('两步都配成旁支步：event / hole / 各指一处焦点 / nextStep=end', () => {
    const open = stepRow(CHEST_GUIDE_STEPS.open);
    assert.equal(open.triggerType, 'event', '解锁时机不在主线上 —— 必须走 event 旁支，否则服务端游标会歪');
    assert.equal(open.maskType, 'hole', '要挖孔高亮宝箱 icon');
    assert.equal(open.focusNode, CHEST_GUIDE_FOCUS.entry);
    assert.equal(open.requireAction, 'click');
    assert.equal(open.dialogId, CHEST_GUIDE_DIALOGS.open);
    assert.equal(open.completeCond, 'chestPanelOpened', '完成判据是「点开宝箱栏」');
    assert.equal(open.nextStep, 'end', '旁支步不接主链');

    const unlock = stepRow(CHEST_GUIDE_STEPS.unlock);
    assert.equal(unlock.triggerType, 'event');
    assert.equal(unlock.maskType, 'hole');
    assert.equal(unlock.focusNode, CHEST_GUIDE_FOCUS.unlock, '第二句挖的是栏位那颗「解锁」');
    assert.equal(unlock.dialogId, CHEST_GUIDE_DIALOGS.unlock);
    assert.equal(unlock.completeCond, 'chestUnlockTapped');
    assert.equal(unlock.nextStep, 'end');
});

test('旁支步排在主链之后：主链前缀 = 已完成前缀，插在中间会让服务端游标错位', () => {
    const ids = column(STEP_TABLE, 'stepId').map(String);
    // 2026-12-14 起主链最后一步是 `8-2 解救完成`（`6-2` 已并入它，旧 `7-1` 早先已删）。
    const lastMain = ids.indexOf('8-2');
    assert.ok(lastMain >= 0);
    for (const stepId of [CHEST_GUIDE_STEPS.open, CHEST_GUIDE_STEPS.unlock]) {
        assert.ok(ids.indexOf(stepId) > lastMain, `${stepId} 必须排在 8-2（主链最后一步）之后`);
    }
});

test('两组台词都在表里，说话人是篮球少年（npc 口径）', () => {
    const ids = column(DIALOG_TABLE, 'id').map(Number);
    const groups = column(DIALOG_TABLE, 'group').map(String);
    const speakers = column(DIALOG_TABLE, 'speaker').map(String);
    const contents = column(DIALOG_TABLE, 'content').map(String);
    for (const [group, id, keyword] of [[CHEST_GUIDE_DIALOGS.open, 1601, '战斗宝箱'],
        [CHEST_GUIDE_DIALOGS.unlock, 1701, '点击解锁']] as const) {
        const at = ids.indexOf(id);
        assert.ok(at >= 0, `台词表缺 ${id}`);
        assert.equal(groups[at], group);
        assert.equal(speakers[at], '篮球少年');
        assert.match(contents[at], new RegExp(keyword));
    }
});

test('拉引导要等生成动画落位：延迟大于 icon 的弹出时长', () => {
    assert.ok(CHEST_GUIDE_START_DELAY_SECONDS > CHEST_ENTRY_POP_SECONDS,
        '动画中途挖孔只有几个像素 —— 必须等 scale 回到 1');
});

// ---------------------------------------------------------------------------
// ② 触发：只在「刚解锁」那一拍，且老号重登不重播
// ---------------------------------------------------------------------------

test('首次有效判定只记录不拉引导（老号重登时首次判定就已经是「已解锁」）', () => {
    const page = stripped(MAIN_PAGE);
    assert.match(page, /private chestEntryGateSettled = false;/,
        '要有「已做过有效判定」的门闩，否则老号每次登录都会被念一遍');
    const guide = page.slice(page.indexOf('private applyChestGuideOnUnlock'), page.indexOf('private readonly requestChestGuide'));
    assert.match(guide, /if \(!this\.chestEntryGateSettled\) \{\s*this\.chestEntryGateSettled = true;\s*return;\s*\}/,
        '第一次有效判定只置位、不拉引导');
    assert.match(guide, /if \(wasUnlocked\) return;/, '之前就解锁过 ⇒ 不重复拉');
    assert.match(guide, /this\.scheduleOnce\(this\.requestChestGuide, CHEST_GUIDE_START_DELAY_SECONDS\)/,
        '等生成动画落位再拉');
    // `rowMissing`（open 表还没到）那帧结果不可信，不能算「有效判定」。
    assert.match(page, /if \(!gate\.rowMissing\) this\.chestEntryGateSettled = true;/);
    assert.match(page, /const wasUnlocked = this\.chestEntryUnlocked;/,
        '要在覆写之前取上一帧的电平，否则永远比不出「刚解锁」');
});

test('「点开宝箱栏」只报上升边沿：收起 / 重复展开不许再触发一次', () => {
    const page = stripped(MAIN_PAGE);
    assert.match(page, /const wasOpen = this\.chestBar\.opened;/);
    assert.match(page, /if \(open && !wasOpen\) EventMgr\.instance\.emit\(CHEST_EVENTS\.PANEL_OPENED\);/);
});

test('点「解锁」那颗就上报 chestUnlockTapped（详情弹窗由玩家自己点，引导必须先收掉）', () => {
    const controller = readFileSync('assets/script/app/main/NewTreasureSession.ts', 'utf8');
    const action = controller.slice(controller.indexOf('private async onChestAction'), controller.indexOf('private onClose'));
    assert.match(action, /if \(item\.action === ChestSlotAction\.Activate\) reportGuideComplete\('chestUnlockTapped'\);/,
        '只认「解锁」；「开启」直接开箱不该算走完引导');
    // 顺序：先上报（引导收层），再弹详情 —— 反了的话弹窗会被引导层压在下面点不动。
    assert.ok(action.indexOf("reportGuideComplete('chestUnlockTapped')") < action.indexOf('await this.view.openChestDetail('),
        '引导要先收层，否则待挖孔的那层压在详情弹窗之上，玩家点不到确认');
});

// ---------------------------------------------------------------------------
// ③ 焦点：icon 走 HUD 引用；解锁按钮是「本页第一颗还能解锁的槽位」
// ---------------------------------------------------------------------------

test('宝箱 icon 的焦点由 `hudRefs.chestEntry` 提供（不按节点名满树找）', () => {
    const resolver = stripped(readFileSync('assets/script/app/bootstrap/guide/GuideFocusResolver.ts', 'utf8'));
    const hudGate = stripped(readFileSync('assets/script/app/bootstrap/guide/GuideHudGate.ts', 'utf8'));
    assert.match(resolver, /if \(key === CHEST_GUIDE_FOCUS\.entry\) \{[\s\S]{0,200}?context\.hudRefs\?\.chestEntry/);
    assert.match(hudGate, /readonly chestEntry: Node \| null;/);
    const composition = readFileSync('assets/script/app/bootstrap/main/MainPageComposition.ts', 'utf8');
    assert.match(composition, /chestEntry: main\.chestToggle/, '组合层要把入口 icon 注入进来');
});

test('解锁锚点只挂第一颗「解锁」槽位，其余格清空（翻页 / 解完要挪走）', () => {
    const bar = stripped(CHEST_BAR);
    const render = bar.slice(bar.indexOf('render(data: readonly IChestSlotData[])'), bar.indexOf('private applyUnlockGuideAnchor'));
    assert.match(render, /if \(!guideSlot && item\.action === ChestSlotAction\.Activate && item\.canActivate\) guideSlot = slot;/,
        '选中的是「现在就能解锁」那一格：空槽（开始战斗）和「等待解锁」都不圈');
    assert.match(render, /this\.applyUnlockGuideAnchor\(guideSlot\);/);

    const anchor = bar.slice(bar.indexOf('private applyUnlockGuideAnchor'), bar.indexOf('setPageButtonsVisible'));
    assert.match(anchor, /const node = slot\.guideAnchorNode\(\);/, '锚点挂按钮本体，不挂整格');
    assert.match(anchor, /if \(slot === target\) GuideFocusAnchor\.attach\(node, CHEST_GUIDE_FOCUS\.unlock\);/,
        '目标格挂解锁焦点，key 来自配置常量');
    assert.match(anchor, /else GuideFocusAnchor\.clearOn\(node\);/,
        '非目标格必须清空 key，否则光圈会停在一颗已经变成「开启」的按钮上');
});

test('槽位暴露按钮节点给引导指：`guideAnchorNode()` 返回 Btn，不是整格', () => {
    const slot = stripped(readFileSync('assets/script/app/main/ChestSlotView.ts', 'utf8'));
    const body = slot.slice(slot.indexOf('guideAnchorNode(): Node | null'), slot.indexOf('/** 全量赋值'));
    assert.match(body, /return this\.btn\?\.node\?\.isValid \? this\.btn\.node : null;/);
    assert.doesNotMatch(body, /return this\.node/, '整格会把卡面与宝箱图一起圈进去');
});

// ---------------------------------------------------------------------------
// ④ 演出：9-1 收尾直接接 9-2，不收层
// ---------------------------------------------------------------------------

test('宝箱栏展开事件在引导侧消费，且只认 9-1 正在等它', () => {
    const guide = stripped(GUIDE);
    assert.match(guide, /this\.listen\(CHEST_EVENTS\.PANEL_OPENED, this\.onChestPanelOpened\);/);
    const handler = guide.slice(guide.indexOf('private onChestPanelOpened'), guide.indexOf('private renderState'));
    assert.match(handler, /if \(this\.latestState\?\.stepId !== CHEST_GUIDE_STEPS\.open\) return;/,
        '普通玩家点开宝箱栏跟引导无关，不许弹台词');
    assert.match(handler, /this\.chainedEventStepId = CHEST_GUIDE_STEPS\.unlock;/);
    assert.match(handler, /reportGuideComplete\('chestPanelOpened'\)/);
});

test('9-2 指宝箱栏时保留底栏：ChestBar 不在 HUD 里，收掉会让底栏凭空少一块', () => {
    const hudGate = stripped(readFileSync('assets/script/app/bootstrap/guide/GuideHudGate.ts', 'utf8'));
    assert.match(hudGate, /const keepChestEntryHost = state\.focusNode === CHEST_GUIDE_FOCUS\.unlock;/);
    assert.match(hudGate, /if \(keepChestEntryHost && node === bottomHud\) return false;/,
        'BottomHud 要留在屏幕上（宝箱 icon 与四颗数量格在那里）');
});

test('detachedEnded 那一拍先接链式旁支，接上了就不收层（否则底栏闪一下）', () => {
    const guide = stripped(GUIDE);
    const branch = guide.slice(guide.indexOf('if (output.detachedEnded)'), guide.indexOf('this.renderState(output.state)'));
    const chainAt = branch.indexOf('if (chained && this.controller?.enterEvent(chained)) return;');
    const hideAt = branch.indexOf('this.view?.hide();');
    assert.ok(chainAt >= 0, '旁支结束要先看有没有下一步');
    assert.ok(hideAt > chainAt, '接上下一步就不许走收层那条路');
});
