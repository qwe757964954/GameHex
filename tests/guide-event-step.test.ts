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

test('真表：旁支步（救援 8-1/8-2、战斗宝箱 9-1/9-2、关卡预告 10-2）都 event / nextStep=end，且排在主链之后', () => {
    const events = STEPS.filter(isGuideEventStep);
    assert.deepEqual(events.map(step => step.stepId), ['8-1', '8-2', '9-1', '9-2', '10-2'],
        '救援两步 + 战斗宝箱两步 + 关卡预告一步，五步都必须在表里');

    const lastMainIndex = STEPS.map(step => step.stepId).lastIndexOf('7-1');
    assert.ok(lastMainIndex >= 0, '主链收尾步 7-1 不见了');
    for (const step of events) {
        assert.equal(step.nextStep, GUIDE_STEP_END, `旁支 ${step.stepId} 不该接主链`);
        assert.ok(step.dialogId, `旁支 ${step.stepId} 必须有台词组`);
        assert.ok(STEPS.indexOf(step) > lastMainIndex,
            `旁支 ${step.stepId} 必须排在主链最后一步之后（行前缀会被当成已完成前缀）`);
    }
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

    assert.equal(progress.enterEvent('8-2'), true);
    assert.equal(progress.isFinished, false, '旁支在播时必须让视图继续出层，否则台词不出现');
    assert.equal(progress.mainCursor, null, '主链仍保持已结束');

    progress.complete('8-2');
    assert.equal(progress.isFinished, true);
});

test('enterEvent 只认旁支：主链步请求被拒，不能绕过 nextStep 链', () => {
    const progress = new GuideProgress(STEPS);
    assert.equal(progress.enterEvent('2-1'), false);
    assert.equal(progress.enterEvent(''), false);
    assert.equal(progress.current?.stepId, '1-1', '被拒后当前步不变');
});

test('存档带上 playedEventSteps：重进不再播，另一段旁支不受影响', () => {
    const played = new GuideProgress(STEPS);
    played.enterEvent('8-2');
    played.complete('8-2');

    const restored = new GuideProgress(STEPS, played.toSave());
    assert.equal(restored.enterEvent('8-2'), false, '播过的旁支存档后仍不重播');
    assert.equal(restored.enterEvent('8-1'), true, '没播过的那段照常能进');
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
    const bad = STEPS.map(step => (step.stepId === '7-1' ? { ...step, nextStep: '8-1' } : step));
    assert.throws(() => new GuideProgress(bad), /主链不能指向旁支步/);
});
