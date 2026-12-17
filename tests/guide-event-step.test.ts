/**
 * 新手引导「旁支步」（`guideStep.triggerType = event`）的行为网。
 *
 * 旁支步存在的理由：巡逻宝箱救援这类演出是**条件触发**（玩家点了那一格才播），
 * 可能永远不触发、也可能在主链走到一半时被点开。所以它不能挂进 `nextStep` 链 ——
 * 主链游标是「线性前缀」，`remoteCursorToData` 直接拿行下标前缀当已完成集推服务端。
 *
 * 这里钉住四条口径，任何一条破了都会静默错：
 *   ① 旁支不进 `completedSteps`（否则服务端游标算歪）；
 *   ② 旁支播过就不再播（用户 12-07 口径「只播第一次」）；
 *   ③ 旁支在播时 `isFinished` 必须为 false（否则视图直接收层、台词不出现）；
 *   ④ 表里把旁支插到主链前面 / 给它接 `nextStep` 要在构造期就拒绝。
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

test('真表：旁支步（救援 8-1、战斗宝箱 9-1/9-2、关卡预告 10-2、更换阵容 11-1）都 event / nextStep=end，且排在主链之后', () => {
    const events = STEPS.filter(isGuideEventStep);
    assert.deepEqual(events.map(step => step.stepId), ['8-1', '9-1', '9-2', '10-2', '11-1'],
        '救援 8-1 + 战斗宝箱两步 + 关卡预告一步 + 更换阵容一步，五步都必须在表里（8-2 已升成主链尾巴）');

    // 2026-12-15 起主链收尾是 `8-2 解救完成`（原 `6-2 拯救完成` 已并入；旧 `7-1` 已删）。
    const lastMainIndex = STEPS.map(step => step.stepId).lastIndexOf('8-2');
    assert.ok(lastMainIndex >= 0, '主链收尾步 8-2 不见了');
    assert.equal(STEPS.some(step => step.stepId === '6-2'), false, '6-2 已并入 8-2，不许留半截');
    for (const step of events) {
        assert.equal(step.nextStep, GUIDE_STEP_END, `旁支 ${step.stepId} 不该接主链`);
        assert.ok(step.dialogId, `旁支 ${step.stepId} 必须有台词组`);
        assert.ok(STEPS.indexOf(step) > lastMainIndex,
            `旁支 ${step.stepId} 必须排在主链最后一步之后（行前缀会被当成已完成前缀）`);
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
    const row = table.v.find((one) => one[table.k.indexOf('cellId')] === 267);
    assert.ok(row, '救援宝箱表缺 267 那一行');
    assert.equal(row[col('dialogId')], byId.get('8-1')?.dialogId);
    assert.equal(row[col('afterDialogId')], byId.get('8-2')?.dialogId);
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

test('更换阵容（11-1 / D21）：激活 332 后播一次，焦点指阵容页「队伍编辑」，判据 teamEditTapped', () => {
    const byId = new Map(STEPS.map((step) => [step.stepId, step]));
    const step = byId.get('11-1');
    assert.ok(step, '11-1 不存在');
    assert.equal(isGuideEventStep(step), true, '11-1 是旁支步');
    assert.equal(step.dialogId, 'D21');
    assert.equal(step.focusNode, 'CardLineup/TeamEdit');
    assert.equal(step.maskType, 'hole', '孔内要能点到「队伍编辑」按钮，不能锁屏/吞点击');
    assert.equal(step.requireAction, 'click');
    assert.equal(step.completeCond, 'teamEditTapped');
    assert.equal(step.nextStep, GUIDE_STEP_END);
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

test('旁支插到主链之前：构造期拒绝（行前缀会错位）', () => {
    const moved = [...STEPS];
    const index = moved.findIndex(step => step.stepId === '8-1');
    const [eventStep] = moved.splice(index, 1);
    moved.splice(3, 0, eventStep);
    assert.throws(() => new GuideProgress(moved), /必须排在主链最后一步/);
});

test('旁支接了 nextStep：构造期拒绝（旁支不接链）', () => {
    const bad = STEPS.map(step => (step.stepId === '8-1' ? { ...step, nextStep: '1-2' } : step));
    assert.throws(() => new GuideProgress(bad), /nextStep 必须是 end/);
});

test('主链指向旁支：构造期拒绝（旁支不该被链推进）', () => {
    const bad = STEPS.map(step => (step.stepId === '6-1' ? { ...step, nextStep: '8-1' } : step));
    assert.throws(() => new GuideProgress(bad), /主链不能指向旁支步/);
});
