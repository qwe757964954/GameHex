/**
 * 新手引导「旁支步」（`guideStep.triggerType = event`）的行为网。
 *
 * 旁支步存在的理由：巡逻宝箱救援这类演出是**条件触发**（玩家点了那一格才播），
 * 可能永远不触发、也可能在主链走到一半时被点开。所以它不能挂进 `nextStep` 链 ——
 * 主链游标与远端前缀都严格以 `firstLogin → nextStep` 拓扑链为准，不依赖表内物理行序。
 *
 * 这里钉住四条口径，任何一条破了都会静默错：
 *   ① 旁支不进 `completedSteps`（否则服务端游标算歪）；
 *   ② 旁支播过就不再播（用户 12-07 口径「只播第一次」）；
 *   ③ 旁支在播时 `isFinished` 必须为 false（否则视图直接收层、台词不出现）；
 *   ④ 旁支可按自然编号排在主链前面（如 8-1 在 8-2 前），但给它接 `nextStep` 或主链指向旁支要在构造期拒绝。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    GUIDE_STEP_END,
    isGuideEventStep,
    parseGuideSteps,
    type GuideStep,
} from '../assets/script/app/guide/model/GuideStepConfig';
import { GuideProgress } from '../assets/script/app/guide/model/GuideProgress';

const RAW = JSON.parse(
    readFileSync('assets/remoteRef/guideStep.json', 'utf8'),
) as { k: string[]; v: unknown[][] };

const STEPS: GuideStep[] = parseGuideSteps(
    RAW.v.map(row => Object.fromEntries(RAW.k.map((key, i) => [key, row[i]]))),
);

/** 一步一步点到底；`complete` 返回 null 说明表/机不一致，直接失败而不是死循环。 */
function walkAll(progress: GuideProgress): void {
    for (let guard = 0; guard < STEPS.length + 5; guard += 1) {
        const current = progress.current;
        if (!current) return;
        assert.ok(progress.complete(current.stepId), `走不动了：${current.stepId}`);
    }
    assert.fail('步骤机在预期步数内没有结束');
}

test('真表：旁支步（救援 8-1、战斗宝箱 9-1/9-2、关卡预告 10-2、解锁分裂菇 + 更换阵容 11-1~11-5、首领战前/战后 12-1/13-1）都 event / nextStep=end 且均带台词组', () => {
    const events = STEPS.filter(isGuideEventStep);
    assert.deepEqual(events.map(step => step.stepId),
        ['8-1', '9-1', '9-2', '10-2', '11-1', '11-2', '11-3', '11-4', '11-5', '12-1', '13-1'],
        '救援 8-1 + 战斗宝箱两步 + 关卡预告一步 + 解锁分裂菇/更换阵容五步 + 10005 战前/战后两步，十一步都必须在表里（8-2 已升成主链尾巴）');

    // 2026-12-15 起主链收尾是 `8-2 解救完成`（原 `6-2 拯救完成` 已并入；旧 `7-1` 已删）。
    const lastMainIndex = STEPS.map(step => step.stepId).lastIndexOf('8-2');
    assert.ok(lastMainIndex >= 0, '主链收尾步 8-2 不见了');
    assert.equal(STEPS.some(step => step.stepId === '6-2'), false, '6-2 已并入 8-2，不许留半截');
    for (const step of events) {
        assert.equal(step.nextStep, GUIDE_STEP_END, `旁支 ${step.stepId} 不该接主链`);
        assert.ok(step.dialogId, `旁支 ${step.stepId} 必须有台词组`);
    }
});

test('救援段：主链 6-1 播 D12 → 8-2 播 D20；旁支 8-1 挂 D19，与救援宝箱表同源', () => {
    // 用户 2026-12-14「核心流程」：去救（6-1，点 267 那颗巡逻宝箱）→ 打完回主链收尾（8-2，发奖励）。
    // 2026-12-15：原 `6-2 拯救完成` 并入 `8-2`（两步合成一步，奖励只发一份）。
    const byId = new Map(STEPS.map((step) => [step.stepId, step]));
    assert.equal(byId.get('6-1')?.dialogId, 'D12', '出发那句挂在主链上');
    assert.equal(byId.get('6-1')?.focusNode, 'Map/Chest_Rescue');
    assert.equal(byId.get('6-1')?.completeCond, 'patrolChestWon');
    assert.equal(byId.get('6-2'), undefined, '6-2 已并入 8-2');
    assert.equal(byId.get('8-2')?.dialogId, 'D20', '救出来之后播入队，且是主链尾巴');
    assert.equal(isGuideEventStep(byId.get('8-2')!), false, '8-2 是主链收尾步，不再是旁支');
    // 点箱子那一刻点名播旁支，开箱后接着播入队 —— 台词组由 `monsterBoxRescue` 表下发。
    assert.equal(byId.get('8-1')?.dialogId, 'D19', '点巡逻宝箱格播「救救我」');
    const eventStep = byId.get('8-1');
    assert.ok(eventStep, '8-1 不存在');
    assert.equal(isGuideEventStep(eventStep), true, '8-1 是旁支步');
    // 🔴 表里点名的两组必须就是这两步挂的组：改一处不改另一处 = 台词播不出来（反查不到步骤）。
    const table = JSON.parse(readFileSync('assets/remoteRef/monsterBoxRescue.json', 'utf8')) as
        { k: string[]; v: unknown[][] };
    const col = (name: string) => table.k.indexOf(name);
    // 2026-12-21：宝箱从 267 挪到 247（开箱 / 对话 / 奖励都在 247），267 只剩纯气泡行。
    const row = table.v.find((one) => one[table.k.indexOf('cellId')] === 247);
    assert.ok(row, '救援宝箱表缺 247 那一行');
    assert.equal(row[col('dialogId')], byId.get('8-1')?.dialogId);
    assert.equal(row[col('afterDialogId')], byId.get('8-2')?.dialogId);
    const bubbleOnly = table.v.find((one) => one[table.k.indexOf('cellId')] === 267);
    assert.ok(bubbleOnly, '救援宝箱表缺 267 纯气泡行（女主格）');
    assert.equal(bubbleOnly[col('bubbleText')], '救救我！');
    assert.equal(bubbleOnly[col('dialogId')], '', '267 不挂开箱引导组');
    assert.equal(bubbleOnly[col('heroCardId')], 0, '267 不站救援主角（女主是预告卡面 1001）');
});

test('走完主链：旁支不被算进已完成（那是服务端游标前缀）', () => {
    const progress = new GuideProgress(STEPS);
    walkAll(progress);

    assert.equal(progress.isFinished, true);
    assert.equal(progress.current, null);
    const done = progress.completedSteps.slice().sort();
    const main = STEPS.filter(step => !isGuideEventStep(step)).map(step => step.stepId).sort();
    assert.deepEqual(done, main);
});

test('旁支只播一次：重复进入幂等，播完再请求被拒', () => {
    const progress = new GuideProgress(STEPS);
    assert.equal(progress.enterEvent('8-1'), true);
    assert.equal(progress.current?.stepId, '8-1', '进入后当前步是旁支');
    assert.equal(progress.mainCursor?.stepId, '1-1', '主链游标不许被旁支带走');
    assert.equal(progress.enterEvent('8-1'), true, '同一段重复请求是幂等的，不报错也不重播');

    const done = progress.complete('8-1');
    assert.ok(done);
    assert.equal(done!.next?.stepId, '1-1', '播完回到主链原来那一步');
    assert.ok(!progress.completedSteps.includes('8-1'), '旁支不进已完成集');
    assert.equal(progress.enterEvent('8-1'), false, '播过就不再播');
    assert.deepEqual(progress.toSave().playedEventSteps, ['8-1']);
});

test('主链走完后仍能播旁支，且旁支期间不算「已结束」', () => {
    const progress = new GuideProgress(STEPS);
    walkAll(progress);
    assert.equal(progress.isFinished, true);

    assert.equal(progress.enterEvent('8-1'), true);
    assert.equal(progress.isFinished, false, '旁支在播时必须让视图继续出层，否则台词不出现');
    assert.equal(progress.mainCursor, null, '主链仍保持已结束');

    progress.complete('8-1');
    assert.equal(progress.isFinished, true);
});

test('解锁分裂菇 + 更换阵容（11-1~11-5 / D21~D25）：五段旁支逐步切换，全程强制到最后一段变弱引导', () => {
    const byId = new Map(STEPS.map((step) => [step.stepId, step]));
    const step = byId.get('11-1');
    assert.ok(step, '11-1 不存在');
    assert.equal(isGuideEventStep(step), true, '11-1 是旁支步');
    assert.equal(step.dialogId, 'D21');
    assert.equal(step.focusNode, 'CardList/Card_68014', '第一段只亮分裂菇卡牌');
    assert.equal(step.maskType, 'holeLock', '点英雄 icon 进卡牌页后整套流程都是强制引导');
    assert.equal(step.requireAction, 'click');
    assert.equal(step.completeCond, 'cardSelected:68014');
    assert.equal(step.nextStep, GUIDE_STEP_END);

    const unlock = byId.get('11-2');
    assert.ok(unlock, '11-2 不存在');
    assert.equal(unlock.dialogId, 'D22');
    assert.equal(unlock.focusNode, 'CardDetail/BtnUpgrade', '详情页亮「解锁」按钮');
    assert.equal(unlock.maskType, 'holeLock');
    assert.equal(unlock.completeCond, 'cardLevelUp:68014');
    assert.equal(unlock.nextStep, GUIDE_STEP_END);

    const back = byId.get('11-3');
    assert.ok(back, '11-3 不存在');
    assert.equal(back.dialogId, 'D23');
    assert.equal(back.focusNode, 'CardDetail/Back', '关掉新英雄解锁页后亮详情页返回按钮');
    assert.equal(back.maskType, 'holeLock');
    assert.equal(back.completeCond, 'cardDetailBackTapped:68014');
    assert.equal(back.nextStep, GUIDE_STEP_END);

    const edit = byId.get('11-4');
    assert.ok(edit, '11-4 不存在');
    assert.equal(edit.dialogId, 'D24');
    assert.equal(edit.focusNode, 'CardLineup/TeamEdit', '回卡牌页亮「队伍编辑」按钮');
    assert.equal(edit.maskType, 'holeLock');
    assert.equal(edit.completeCond, 'teamEditTapped');
    assert.equal(edit.nextStep, GUIDE_STEP_END);

    const board = byId.get('11-5');
    assert.ok(board, '11-5 不存在');
    assert.equal(board.dialogId, 'D25');
    assert.equal(board.focusNode, '', '弱引导只留对话条，不再挖孔');
    assert.equal(board.maskType, 'none', '打开布阵弹窗后变成弱引导');
    assert.equal(board.requireAction, 'click');
    assert.equal(board.completeCond, 'lineupCardDeployed', '点下阵再点新卡上阵后完成');
    assert.equal(board.nextStep, GUIDE_STEP_END);
});

test('10005 首领战前 / 战后（12-1 / 13-1）：弱引导不设遮罩，点击就关闭', () => {
    // 2026-12-17 用户：「对话引导强制弹出，不设遮罩，点击就关闭」⇒ maskType=none + 完成判据 click。
    const byId = new Map(STEPS.map((step) => [step.stepId, step]));
    const expected = [
        { stepId: '12-1', flowName: '首领战前', dialogId: 'D26' },
        { stepId: '13-1', flowName: '首领战后', dialogId: 'D27' },
    ] as const;
    for (const want of expected) {
        const step = byId.get(want.stepId);
        assert.ok(step, `${want.stepId} 不存在`);
        assert.equal(step.flowName, want.flowName);
        assert.equal(isGuideEventStep(step), true, '都是旁支步（不接主链、不进已完成集）');
        assert.equal(step.maskType, 'none', '不设遮罩');
        assert.equal(step.focusNode, '', '没有焦点控件，只出对话条');
        assert.equal(step.requireAction, 'click');
        assert.equal(step.dialogId, want.dialogId);
        assert.equal(step.completeCond, 'click', '点击就关闭并推进');
        assert.equal(step.skipAble, false, '强制弹出，不可跳过');
        assert.equal(step.nextStep, GUIDE_STEP_END);
    }
});

test('旁支在播（未读完）时存档带 pendingEventStepId：切页/重登仍在同一步，播完清掉', () => {
    const progress = new GuideProgress(STEPS);
    walkAll(progress);
    assert.equal(progress.isFinished, true);

    assert.equal(progress.enterEvent('11-1'), true);
    const saved = progress.toSave();
    assert.equal(saved.pendingEventStepId, '11-1', '在播旁支必须落盘（切 Tab 会重建步骤机）');

    const restored = new GuideProgress(STEPS, saved);
    assert.equal(restored.current?.stepId, '11-1', '跨页恢复后当前步仍是旁支，不回到已结束的主链');
    assert.equal(restored.isFinished, false);
    assert.equal(restored.mainCursor, null, '主链游标不受旁支影响');

    assert.ok(restored.complete('11-1'));
    assert.equal(restored.toSave().pendingEventStepId, '', '播完清掉在播标记');
    assert.equal(restored.enterEvent('11-1'), false, '播过的旁支不再进');
    assert.equal(new GuideProgress(STEPS, restored.toSave()).current, null);
});

test('主链走完且没有在播旁支时，存档的 pendingEventStepId 为空串', () => {
    const progress = new GuideProgress(STEPS);
    walkAll(progress);
    assert.equal(progress.toSave().pendingEventStepId, '');
});

test('enterEvent 只认旁支：主链步请求被拒，不能绕过 nextStep 链', () => {
    const progress = new GuideProgress(STEPS);
    assert.equal(progress.enterEvent('2-1'), false);
    assert.equal(progress.enterEvent(''), false);
    assert.equal(progress.current?.stepId, '1-1', '被拒后当前步不变');
});

test('存档带上 playedEventSteps：重进不再播，另一段旁支不受影响', () => {
    const played = new GuideProgress(STEPS);
    played.enterEvent('8-1');
    played.complete('8-1');

    const restored = new GuideProgress(STEPS, played.toSave());
    assert.equal(restored.enterEvent('8-1'), false, '播过的旁支存档后仍不重播');
    assert.equal(restored.enterEvent('9-1'), true, '没播过的那段照常能进');
});

test('老存档把旁支写进 completedSteps 时按主链忽略（不污染前缀）', () => {
    const progress = new GuideProgress(STEPS, {
        currentStepId: '2-1',
        completedSteps: ['1-1', '1-2', '8-1'],
        grantedSteps: [],
        skipped: false,
    });
    assert.equal(progress.current?.stepId, '2-1');
    assert.ok(!progress.completedSteps.includes('8-1'));
    assert.equal(progress.enterEvent('8-1'), true, '没记进 playedEvents ⇒ 还能播');
});

test('旁支排在主链之前（含 8-1 在 8-2 之前）：按 nextStep 拓扑解耦，构造与推进均正常', () => {
    const moved = [...STEPS];
    const index = moved.findIndex(step => step.stepId === '8-1');
    const [eventStep] = moved.splice(index, 1);
    moved.splice(0, 0, eventStep);
    const progress = new GuideProgress(moved);
    assert.equal(progress.current?.stepId, '1-1', '主链入口不因旁支排在首行而偏位');
    walkAll(progress);
    assert.equal(progress.isFinished, true);
    assert.ok(!progress.completedSteps.includes('8-1'), '旁支排在主链前面也不应混入已完成集');
    assert.equal(progress.enterEvent('8-1'), true);
});

test('旁支接了 nextStep：构造期拒绝（旁支不接链）', () => {
    const bad = STEPS.map(step => (step.stepId === '8-1' ? { ...step, nextStep: '1-2' } : step));
    assert.throws(() => new GuideProgress(bad), /nextStep 必须是 end/);
});

test('主链指向旁支：构造期拒绝（旁支不该被链推进）', () => {
    const bad = STEPS.map(step => (step.stepId === '6-1' ? { ...step, nextStep: '8-1' } : step));
    assert.throws(() => new GuideProgress(bad), /主链不能指向旁支步/);
});

test('bindGuideEventPlayedQuery 返回作用域解绑函数：旧实例释放不得清空新实例查询槽', async () => {
    const { bindGuideEventPlayedQuery, isGuideEventStepPlayed } = await import('../assets/script/app/guide/application/GuideEvents');
    const unbindOld = bindGuideEventPlayedQuery((id) => id === 'D19');
    assert.equal(isGuideEventStepPlayed('D19'), true);
    const unbindNew = bindGuideEventPlayedQuery((id) => id === 'D26');
    unbindOld();
    assert.equal(isGuideEventStepPlayed('D26'), true, '旧实例释放不得误清当前存活实例的查询口');
    unbindNew();
    assert.equal(isGuideEventStepPlayed('D26'), false, '当前实例自身释放后查询口归空');
});
