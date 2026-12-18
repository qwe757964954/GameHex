/**
 * 双指步（`4-3`）的保底出口。
 *
 * 需求（用户 2026-12-08 第 4 条）：「这个新手加一个保底，等待超过 2.5s 后可以通过点击关闭，
 * 缩放可以提前关，等待 2.5s 后单击屏幕也可以关」。
 *
 * 这一步的完成判据是 `battleZoomed` —— 只有玩家**真的**双指捏过（对局侧上报）才推进，
 * 视图本身没有任何手动出口。不捏就一直卡着：台词点掉之后，屏幕上连一个能触发 `onTap`
 * 的地方都不剩（`needsFullScreenBlock` 在 `canAdvance=false` 时判 false）。
 *
 * 保底 = 等满 `PINCH_SKIP_ARM_SECONDS` 后把 `canAdvance` 打开 + 补铺一次点击区；
 * `GuideController` 侧再补一道：手势步的 `Advance` 打不中 `click` 时按完成处理。
 *
 * 两条都容易在后续重构里被抹掉（`render` 每帧重算 `canAdvance`、`onAdvance` 只是转发），
 * 所以用「源码守卫 + 真跑方法」两层盯着。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { IControllerContext } from '../assets/script/framework/controller/ControllerBase';
import { GuideController } from '../assets/script/app/guide/application/GuideController';
import { GuideEvent } from '../assets/script/app/guide/application/GuideEvents';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { parseGuideSteps } from '../assets/script/app/guide/model/GuideStepConfig';
import type { GuideStep } from '../assets/script/app/guide/model/GuideStepConfig';
import { createMemoryGuideStorage, GuideSaveStore } from '../assets/script/app/guide/model/GuideSaveStore';

const VIEW = 'assets/script/app/guide/ui/GuideDialogView.ts';
const CONTROLLER = 'assets/script/app/guide/application/GuideController.ts';

const viewText = readFileSync(VIEW, 'utf8');
const source = ts.createSourceFile('GuideDialogView.ts', viewText, ts.ScriptTarget.Latest, true);
const viewClass = source.statements.find(node =>
    ts.isClassDeclaration(node) && node.name?.text === 'GuideDialogView') as ts.ClassDeclaration;

/** 方法或箭头函数字段都搬得动：`onPinchSkipArmed` 是 `private readonly xxx = () => {}`。 */
const memberText = (name: string): string => {
    const found = viewClass.members.find(node =>
        (ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node)) && node.name.getText(source) === name);
    assert.ok(found, `GuideDialogView 缺少 ${name}`);
    return found.getText(source);
};

const armSeconds = Number((viewText.match(/const PINCH_SKIP_ARM_SECONDS = ([\d.]+);/) ?? [])[1]);
assert.ok(armSeconds > 0, 'PINCH_SKIP_ARM_SECONDS 必须在源码里定义成正数常量');

const pinchExports: { Cls?: new () => Record<string, unknown> } = {};
runInNewContext(ts.transpileModule(
    `const PINCH_SKIP_ARM_SECONDS = ${armSeconds};
     exports.Cls = class {
         constructor() {
             this.pinchSkipStep = '';
             this.pinchSkipReady = false;
             this.canAdvance = false;
             this.dialogClosed = false;
             this.focusKey = '';
             this.focusRing = { active: false };
             this.dialogBox = { active: true };
             this.blockerNode = { active: true };
             this.timers = [];
             this.layoutCalls = 0;
         }
         scheduleOnce(cb, seconds) { this.timers.push({ cb, seconds }); }
         unschedule(cb) { this.timers = this.timers.filter(item => item.cb !== cb); }
         layoutBlocker() { this.layoutCalls += 1; }
         fire() { const pending = this.timers; this.timers = []; for (const item of pending) item.cb(); }
         ${memberText('needsFullScreenBlock')}
         ${memberText('armPinchSkip')}
         ${memberText('onPinchSkipArmed')}
         ${memberText('disarmPinchSkip')}
     };`,
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } },
).outputText, { exports: pinchExports, console, devLog: () => {} });

const makeHost = (): Record<string, any> => new pinchExports.Cls!() as Record<string, any>;

test('双指步：武装后先不动，到点才放行，并补铺一次点击区', () => {
    const host = makeHost();
    host.armPinchSkip('4-3', true);

    assert.equal(host.pinchSkipStep, '4-3', '武装要记住是哪一步');
    assert.equal(host.pinchSkipReady, false, '武装只是一次定时，不能立刻放行');
    assert.equal(host.canAdvance, false, '2.5s 内点击仍不该推进（缩放才是正路）');
    assert.equal(host.timers.length, 1);
    assert.equal(host.timers[0].seconds, armSeconds, '等待时长必须读同一个常量');

    host.fire();

    assert.equal(host.pinchSkipReady, true);
    assert.equal(host.canAdvance, true, '到点后 onTap 要能走 Advance');
    assert.equal(host.layoutCalls, 1,
        '到点必须补铺点击区：对话条已收时 canAdvance 原本为 false，整屏没有能触发 onTap 的地方');
});

test('台词先被收起、2.5s 到点：点击区仍要重新点亮，否则保底点不到', () => {
    const host = makeHost();
    host.dialogClosed = true;
    host.dialogBox.active = false;
    host.blockerNode.active = false;
    host.armPinchSkip('4-3', true);

    host.fire();

    assert.equal(host.pinchSkipReady, true);
    assert.equal(host.canAdvance, true);
    assert.equal(host.needsFullScreenBlock(), true, '对话收起不能把整屏拦截判没');
    assert.equal(host.blockerNode.active, true, '对话条已收也要恢复点击区');
    assert.equal(host.layoutCalls, 1);
});

test('同一步重复 render 不重置倒计时（否则永远到不了点）', () => {
    const host = makeHost();
    host.armPinchSkip('4-3', true);
    host.armPinchSkip('4-3', true);
    host.armPinchSkip('4-3', true);

    assert.equal(host.timers.length, 1, '同一步只该排一次定时器');
});

test('换步立刻撤干净：定时器不能把新步设成「可点推进」', () => {
    const host = makeHost();
    host.armPinchSkip('4-3', true);
    host.fire();
    assert.equal(host.canAdvance, true);

    // 4-4 不是手势步（`requireAction=click`）⇒ 不武装，且上一步的 ready 必须归零。
    host.armPinchSkip('4-4', false);
    assert.equal(host.pinchSkipStep, '');
    assert.equal(host.pinchSkipReady, false);
    assert.equal(host.timers.length, 0, '撤销后定时要一起撤掉');
});

test('手势步之间换步重新起算', () => {
    const host = makeHost();
    host.armPinchSkip('4-3', true);
    host.armPinchSkip('9-9', true);
    assert.equal(host.pinchSkipStep, '9-9');
    assert.equal(host.timers.length, 1, '换步要替换而不是叠加');
});

test('接线守卫：render 并入保底位、hide 撤销、Advance 兜底限定手势步', () => {
    assert.match(viewText, /this\.armPinchSkip\(state\.stepId, state\.requireAction === 'pinch'\)/,
        'render 里要按 requireAction 武装保底');
    assert.match(viewText, /this\.canAdvance = state\.completeCond === 'click' \|\| this\.pinchSkipReady;/,
        '🔴 render 每帧重算 canAdvance，必须并入 pinchSkipReady，否则到点被下一帧打回 false');
    assert.match(viewText, /hide\(\): void \{[\s\S]{0,900}?this\.disarmPinchSkip\(\);/,
        'hide 里要撤销：留着到点回调会在下次开层时误放行新步');

    const controllerText = readFileSync(CONTROLLER, 'utf8');
    assert.match(
        controllerText,
        /if \(this\.notify\('click'\)\) return;[\s\S]{0,700}?step\.requireAction !== GuideRequireAction\.Pinch\) return;[\s\S]{0,200}?this\.completeStep\(step\);/,
        'onAdvance 要兜底手势步，且只兜手势步（别的步打不中就该老实等业务事件）',
    );
});

/** 最小两步表：第 1 步是要验的那一步，第 2 步只用来证明「真的推进了」。 */
function stepsWith(requireAction: string): GuideStep[] {
    return parseGuideSteps([
        {
            guideId: 1, stepId: '1-1', flowName: '双指', triggerType: 'firstLogin', maskType: 'full',
            focusNode: '', requireAction, dialogId: '', completeCond: 'battleZoomed',
            skipAble: 0, rewardJson: [], nextStep: '1-2',
        },
        {
            guideId: 1, stepId: '1-2', flowName: '继续', triggerType: 'prevDone', maskType: 'full',
            focusNode: '', requireAction: 'click', dialogId: '', completeCond: 'click',
            skipAble: 0, rewardJson: [], nextStep: 'end',
        },
    ]);
}

function startController(roleId: string, steps: readonly GuideStep[]): GuideController {
    const store = new GuideSaveStore({ roleId, serverId: 's1' }, createMemoryGuideStorage());
    const controller = new GuideController({} as IControllerContext, {
        store,
        steps,
        clock: { now: () => 1000 },
    });
    controller.start();
    return controller;
}

test('手势步的 Advance 打不中 click 也要放行（保底出口）', () => {
    const controller = startController('pinch-skip-on', stepsWith('pinch'));
    assert.equal(controller.currentStepId, '1-1');

    EventMgr.instance.emit(GuideEvent.Advance, { stepId: '1-1' });

    assert.equal(controller.currentStepId, '1-2', '手势步等满 2.5s 后点击 = 完成，不能永久卡死');
    controller.dispose();
});

test('非手势步不兜底：打不中判据就老实等着', () => {
    // 同一个 `battleZoomed` 判据，但 requireAction 不是 pinch ⇒ 不许被点击蒙过去。
    const controller = startController('pinch-skip-off', stepsWith('click'));
    assert.equal(controller.currentStepId, '1-1');

    EventMgr.instance.emit(GuideEvent.Advance, { stepId: '1-1' });

    assert.equal(controller.currentStepId, '1-1', '只有手势步有保底出口，别的步必须等自己的业务事件');
    controller.dispose();
});
