/**
 * 新手引导步骤机（`GuideProgress`）的行为判据。
 *
 * 夹具直接用 `assets/remoteRef/guideStep.json` 真表 —— 不复制算法、不另造一份假数据，
 * 表被改坏（断链 / 步数变化）这里会直接红。
 *
 * 覆盖四类风险：
 *   ① 乱序/重复完成；② 断线续跑重放已完成的步；
 *   ③ 客户端错误地生成已发奖标记；④ 表本身断链但没人发现。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUIDE_STEP_END, isGuideEventStep, parseGuideSteps, resolveGuideMainChain } from '../assets/script/app/guide/model/GuideStepConfig';
import type { GuideStep } from '../assets/script/app/guide/model/GuideStepConfig';
import { GuideProgress } from '../assets/script/app/guide/model/GuideProgress';

const RAW = JSON.parse(
    readFileSync('assets/remoteRef/guideStep.json', 'utf8'),
) as { k: string[]; v: unknown[][] };

/** 列存 `{k,v}` → 行对象数组（等价 `RefUtil.getRefAll` 的效果）。 */
function unflatten(raw: { k: string[]; v: unknown[][] }): Record<string, unknown>[] {
    return raw.v.map((row) => {
        const out: Record<string, unknown> = {};
        raw.k.forEach((key, index) => { out[key] = row[index]; });
        return out;
    });
}

const STEPS = parseGuideSteps(unflatten(RAW));

/** 一路点到指定步之前的最后一步；返回走到的步 id 序列。 */
function walkTo(progress: GuideProgress, stopAt: string): string[] {
    const walked: string[] = [];
    let guard = 0;
    while (progress.current && progress.current.stepId !== stopAt) {
        assert.ok(guard++ < 64, '推进次数超限，疑似链上有环');
        const done = progress.complete(progress.current.stepId);
        assert.ok(done, '当前步应当可以完成');
        walked.push(done.step.stepId);
    }
    return walked;
}

test('真实表：从首登入口走到 end，主链步数全覆盖且严格按 nextStep 拓扑链推进', () => {
    const progress = new GuideProgress(STEPS);
    assert.equal(progress.current?.stepId, '1-1');

    // 旁支步（`triggerType=event`，如巡逻宝箱救援 8-1）不在 nextStep 链上，
    // 走主链不该把它们算进已完成 —— 算法「全覆盖」只对主链成立。
    const main = resolveGuideMainChain(STEPS);
    const walked = walkTo(progress, '__never__');
    assert.deepEqual(walked, main.map((step: GuideStep) => step.stepId));
    assert.equal(walked.length, main.length);
    assert.equal(progress.isFinished, true);
    assert.equal(progress.current, null);
    assert.equal(progress.wasSkipped, false);
});

test('物理行序与 nextStep 链不一致（含旁支排主链前）时仍按 nextStep 拓扑链推进与恢复', () => {
    const shuffled = [...STEPS].reverse();
    const progress = new GuideProgress(shuffled);
    assert.equal(progress.current?.stepId, '1-1');

    const walked = walkTo(progress, '__never__');
    assert.deepEqual(walked, resolveGuideMainChain(STEPS).map((step: GuideStep) => step.stepId));
    assert.equal(progress.isFinished, true);

    const restored = new GuideProgress(shuffled, {
        currentStepId: '9-9',
        completedSteps: ['1-1', '1-2'],
        grantedSteps: [],
        skipped: false,
    });
    assert.equal(restored.current?.stepId, '2-1', '失效存档回退仍按主链拓扑序找首个未完成步');
});

test('表校验：存在重复步骤号时构造期拒绝', () => {
    const duplicated = parseGuideSteps([
        { stepId: '1-1', triggerType: 'firstLogin', nextStep: GUIDE_STEP_END },
        { stepId: '1-1', triggerType: 'event', nextStep: GUIDE_STEP_END },
    ]);
    assert.throws(() => new GuideProgress(duplicated), /重复步骤号：1-1/);
});

test('幂等：同一步重复完成返回 null，完成不等于服务端已发奖', () => {
    const progress = new GuideProgress(STEPS);
    // 2-3 是第一个带奖励的步（银币10 + 经验15 + 碎片3）；2-2 是「打开宝箱」，不带奖励
    walkTo(progress, '2-3');
    const first = progress.complete('2-3');
    assert.ok(first);
    assert.equal('rewards' in first, false);
    assert.deepEqual(progress.grantedSteps, []);

    const again = progress.complete('2-3');
    assert.equal(again, null);
    assert.equal(progress.current?.stepId, '4-1');
});

test('乱序回调拒绝：非当前步的完成事件不推进、不发奖', () => {
    const progress = new GuideProgress(STEPS);
    assert.equal(progress.complete('4-3'), null);
    assert.equal(progress.complete('8-2'), null);
    assert.equal(progress.current?.stepId, '1-1');
    assert.deepEqual(progress.completedSteps, []);
});

test('断线续跑：从存档步接着跑，不重放已完成的步，也不重复发奖', () => {
    const progress = new GuideProgress(STEPS, {
        currentStepId: '4-3',
        completedSteps: ['1-1', '1-2', '2-1', '2-2', '4-1', '4-2'],
        grantedSteps: ['2-2', '2-3'],
        skipped: false,
    });

    assert.equal(progress.current?.stepId, '4-3');

    const done = progress.complete('4-3');
    assert.equal(done?.next?.stepId, '4-4');
    assert.deepEqual(progress.grantedSteps, ['2-2', '2-3'], '旧标记只兼容读取，不增加到账记录');
});

test('存档里的步已失效（策划删/改名）：回退到首个未完成步，不卡死', () => {
    const progress = new GuideProgress(STEPS, {
        currentStepId: '9-9',
        completedSteps: ['1-1', '1-2'],
        grantedSteps: [],
        skipped: false,
    });
    assert.equal(progress.current?.stepId, '2-1');
});

test('热更插入中间步：旧档已完成其后全部步骤时，完成插入步直接越过已完成后继', () => {
    const completed = STEPS
        .map((step: GuideStep) => step.stepId)
        .filter((stepId) => stepId !== '2-2');
    const progress = new GuideProgress(STEPS, {
        currentStepId: '',
        completedSteps: completed,
        grantedSteps: [],
        skipped: false,
    });
    assert.equal(progress.current?.stepId, '2-2');

    const done = progress.complete('2-2');
    assert.ok(done);
    assert.equal(done.next, null);
    assert.equal(progress.current, null);
    assert.equal(progress.isFinished, true);
});

test('强制步不可跳过：当前步 skipAble=0 时 skip 无效', () => {
    const progress = new GuideProgress(STEPS);
    assert.equal(progress.canSkip, false);
    progress.skip();
    assert.equal(progress.current?.stepId, '1-1');
    assert.equal(progress.wasSkipped, false);
});

test('收尾步（8-2 解救完成）不可跳过：跳过整段引导只标记完成，不在客户端生成奖励', () => {
    // 旧 `7-1`（点任务入口）是 `skipAble=1` 的收尾步，台词条上挂着「跳过」；
    // 2026-12-14 收尾先落到 `6-2`，当天又把「拯救完成」并进 `8-2`（`D20` 三句 + 奖励）——
    // 它没有焦点控件，玩家没有「跳过」这个入口，所以置 `skipAble=0`，只能走强制跳过（GM / DEBUG）。
    const progress = new GuideProgress(STEPS);
    walkTo(progress, '8-2');
    assert.equal(progress.current?.stepId, '8-2');
    assert.equal(progress.canSkip, false, '收尾是场真战斗，不给「跳过」口号');

    progress.skip();
    assert.equal(progress.isFinished, false, '普通跳过在这一步无效');
    progress.skip(true);
    assert.deepEqual(progress.grantedSteps, []);
    assert.equal(progress.isFinished, true);
    assert.equal(progress.wasSkipped, true);
    progress.skip(true);
    assert.deepEqual(progress.grantedSteps, []);
});

test('走完整条引导也不计算奖励或写入本地已发奖标记', () => {
    const progress = new GuideProgress(STEPS);
    let guard = 0;
    while (progress.current && guard++ < 64) {
        const done = progress.complete(progress.current.stepId);
        assert.ok(done);
        assert.equal('rewards' in done, false);
    }
    assert.deepEqual(progress.toSave().grantedSteps, []);
});

test('存档往返：toSave 再恢复，状态与奖励台账一致', () => {
    const progress = new GuideProgress(STEPS);
    walkTo(progress, '5-1');
    const saved = progress.toSave();
    assert.equal(saved.currentStepId, '5-1');

    const restored = new GuideProgress(STEPS, saved);
    assert.equal(restored.current?.stepId, '5-1');
    assert.deepEqual(restored.completedSteps.sort(), progress.completedSteps.sort());
    assert.deepEqual(restored.grantedSteps.sort(), progress.grantedSteps.sort());
});

test('表校验：空表直接抛（配置缺失不该静默走空流程）', () => {
    assert.throws(() => new GuideProgress([]), /表为空/);
});

test('表校验：nextStep 指向不存在的步要抛', () => {
    const broken = parseGuideSteps([
        { stepId: '1-1', triggerType: 'firstLogin', nextStep: '9-9' },
    ]);
    assert.throws(() => new GuideProgress(broken), /不存在的步骤：9-9/);
});

test('表校验：存在走不到的步要抛（多半是 nextStep 写错）', () => {
    const orphan = parseGuideSteps([
        { stepId: '1-1', triggerType: 'firstLogin', nextStep: GUIDE_STEP_END },
        { stepId: '1-2', triggerType: 'prevDone', nextStep: GUIDE_STEP_END },
    ]);
    assert.throws(() => new GuideProgress(orphan), /永远走不到）：1-2/);
});

test('表校验：firstLogin 入口必须唯一', () => {
    const twoEntries = parseGuideSteps([
        { stepId: '1-1', triggerType: 'firstLogin', nextStep: GUIDE_STEP_END },
        { stepId: '1-2', triggerType: 'firstLogin', nextStep: GUIDE_STEP_END },
    ]);
    assert.throws(() => new GuideProgress(twoEntries), /只能有 1 个 firstLogin/);
});

test('强制跳过忽略 skipAble，但不模拟发奖或新增奖励标记', () => {
    const progress = new GuideProgress(STEPS);
    // 正常路径跳不动（1-1 是强制步）
    assert.equal(progress.canSkip, false);
    progress.skip();

    progress.skip(true);
    assert.equal(progress.isFinished, true);
    assert.equal(progress.wasSkipped, true);
    assert.deepEqual(progress.toSave().grantedSteps, []);
    // 已经结束，再跳无效
    progress.skip(true);
    assert.deepEqual(progress.toSave().grantedSteps, []);
});

test('2-2「打开宝箱」是纯引导步：弱引导（不压暗）、不带台词、不发奖，推进判据与翻地同源', () => {
    const byId = new Map(STEPS.map((step: GuideStep) => [step.stepId, step]));
    const flip = byId.get('2-1');
    const chest = byId.get('2-2');
    const reward = byId.get('2-3');
    assert.ok(flip && chest && reward);

    // 链：翻第 1 块地 → 打开宝箱 → 奖励对话，三段首尾相接。
    assert.equal(flip.nextStep, '2-2');
    assert.equal(chest.nextStep, '2-3');
    assert.equal(reward.nextStep, '4-1');
    // 第一次点宝箱就不压暗（用户 2026-11-17 第 13 条 ③）：只留手指 + 光圈，
    // 后面开箱粒子动画自己会接管画面，遮罩留着反而挡视线。
    assert.equal(chest.maskType, 'none');
    assert.equal(chest.focusNode, 'Map/Chest_1');
    assert.equal(chest.requireAction, 'click');
    // 这一步只有手指 + 气泡，没有台词；推进复用翻地事件，不另开事件名。
    assert.equal(chest.dialogId, '');
    // 2026-12-14 按 v02：「点击地块会获得【卡牌碎片】和【卡牌经验】」这句落在翻地那一步（`2-1`），
    // 开宝箱与领奖两步都不念台词 —— 奖励对话由开箱演出自己播，别在这里再叠一句。
    assert.equal(flip.dialogId, 'D03');
    assert.equal(chest.completeCond, 'tileFlipped');
    assert.deepEqual(chest.rewards, [], '奖励不走引导表：宝箱产出是服务端按格子发的');
    assert.equal(reward.dialogId, '');
    // 奖励对话在宝箱页关掉之后才播 ⇒ 这一步不再指向弹窗（也就不会把立绘挡掉）。
    assert.equal(reward.focusNode, '');
    // 2026-11-17 表改版：卡牌碎片奖励挪到 4-4（通关结算那一步），2-3 只播台词。
    assert.deepEqual(reward.rewards, []);
});

/**
 * `holeThrough`（挖孔高亮 + 孔外点击穿透）仍要被解析器接住。
 *
 * 这一档是用户 2026-11-25 为 `7-1`（高亮任务入口、让玩家自己点）加的；那一步 2026-12-14
 * 随「删除任务引导」整行删掉，表里暂时没人用它。但 `parseStep` 对**不认识的值一律回落 `full`**
 * （宁可多压一层也不能静默变成不挡点击）⇒ 解析器一旦漏接，将来哪个 step 标成 holeThrough
 * 就会退化成「全屏压暗 + 点哪都推不动台词」。这条守的是解析分支本身，不依赖表里还有行。
 */
test('`holeThrough` 仍被解析成自身（表里暂时没有步用它，漏接就会回落 full）', () => {
    const parsed = parseGuideSteps([{ stepId: '9-9', maskType: 'holeThrough' }]);
    assert.equal(parsed[0].maskType, 'holeThrough');
    assert.deepEqual(
        STEPS.filter((item: GuideStep) => item.maskType === 'holeThrough').map((item: GuideStep) => item.stepId),
        [], '7-1 删掉后表里不该再有 holeThrough（有新的就把它加进这条断言）');
});

test('主链尾巴：8-2 解救完成是最后一步，新手引导奖励挂在它身上', () => {
    // 表里末尾还挂着 4 个 `event` 旁支步（8-1、9-1、9-2、10-2），这里只认主链。
    const last = STEPS.filter((item: GuideStep) => item.triggerType !== 'event').slice(-1)[0];
    assert.equal(last.stepId, '8-2');
    assert.equal(last.nextStep, GUIDE_STEP_END);
    assert.equal(last.completeCond, 'click', 'D20 三句要玩家读完点掉，不能一回城就自动完成');
    assert.deepEqual(last.rewards, [{ resId: 10010, number: 30, pro: 10000 }], '新手引导奖励只在收尾步发一次');
    // 旧 `7-1`（点任务入口）已删，别再出现在表里。
    assert.equal(STEPS.some((item: GuideStep) => item.stepId === '7-1'), false);
});

/**
 * 卡牌升级（`5-2` / `5-3`）是**强制引导**：`maskType = holeLock`。
 *
 * 用户 2026-12-09：「只能点击光圈内的卡牌去升级，不能点击其他界面，点击对话框也不会继续
 * 别的对话」。跟 `holeThrough` 一样，解析器漏接这个新值就会**回落 `full`** —— 那一步会变成
 * 「全屏压暗 + 点哪都推不动台词又点不到卡」，比现在更糟。这条同时守「只有这两步用它」，
 * 免得哪天顺手把某一步也标成锁屏、玩家卡死在那里。
 */
test('5-2 / 5-3 与解锁分裂菇（11-1~11-4）的遮罩解析成 holeLock，只有这些强制步是锁屏（否则会回落 full）', () => {
    const locked = STEPS.filter((item: GuideStep) => item.maskType === 'holeLock');
    assert.deepEqual(locked.map((item: GuideStep) => item.stepId), ['5-2', '5-3', '11-1', '11-2', '11-3', '11-4'],
        '强制引导只给卡牌升级与解锁分裂菇的强制段；打开布阵弹窗后的 11-5 是弱引导（none）');
    assert.equal(locked[0].completeCond, 'cardSelected:68001');
    assert.equal(locked[1].completeCond, 'cardLevelUp:68001');
    assert.equal(locked[2].completeCond, 'cardSelected:68014');
    assert.equal(locked[3].completeCond, 'cardLevelUp:68014');
    assert.equal(locked[4].completeCond, 'cardDetailBackTapped:68014');
    assert.equal(locked[5].completeCond, 'teamEditTapped');
    // 未知值仍按老口径回落 full（宁可多压一层，也不能静默不挡点击）。
    const fallback = parseGuideSteps([{ stepId: '9-9', maskType: 'holeLocked' }]);
    assert.equal(fallback[0].maskType, 'full');
});
