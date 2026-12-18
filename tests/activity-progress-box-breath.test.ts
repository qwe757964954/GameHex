import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

/**
 * ActivityProgressBox 呼吸动效：startedAt/elapsed + 纯函数进度 + update(dt)。
 * 覆盖：四段等长曲线与周期回绕、render 切态启动/停止并归位、销毁期无效节点不抛错。
 */

const BOX_SRC = 'assets/script/app/activity/ActivityProgressBox.ts';
const PhaseStub = { Taken: 'taken', Claimable: 'claimable', Locked: 'locked' };

let cachedModule: any = null;

function loadBoxModule(): any {
    if (cachedModule) return cachedModule;
    const source = readFileSync(BOX_SRC, 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    const loaded = { exports: {} as Record<string, any> };
    new Function('require', 'module', 'exports', compiled)((name: string) => {
        if (name === 'cc') {
            return {
                _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {} },
                Button: { EventType: { CLICK: 'click' } },
                Component: class {},
                Label: class {},
                Node: class {},
                Sprite: { SizeMode: { CUSTOM: 0, TRIMMED: 1 } },
                SpriteFrame: class {},
                UITransform: class {},
            };
        }
        if (name === '../common/CommonTheme') {
            return { COMMON_THEME_COLORS: { white: { name: 'white' }, lockedTint: { name: 'locked' } } };
        }
        if (name === '../common/RedDot') return { RedDot: class {} };
        if (name === './LayerActivityTable') return { ActivityBoxPhase: PhaseStub };
        throw new Error(`unexpected require: ${name}`);
    }, loaded, loaded.exports);
    cachedModule = loaded.exports;
    return cachedModule;
}

function approximate(actual: number, expected: number, message: string): void {
    assert.ok(Math.abs(actual - expected) < 1e-6, `${message}: 期望 ${expected}，实际 ${actual}`);
}

function createBox() {
    const module = loadBoxModule();
    const box = new module.ActivityProgressBox();
    const button = {
        isValid: true,
        scale: { x: 1, y: 1, z: 1 },
        scaleWrites: 0,
        listeners: [] as string[],
        on(event: string) { this.listeners.push(event); },
        setScale(x: number, y: number, z: number) { this.scale = { x, y, z }; this.scaleWrites += 1; },
    };
    const chestIcon = {
        sizeMode: 1,
        spriteFrame: { face: 'default' } as unknown,
        color: null,
        node: { getComponent: () => ({ width: 0, height: 0, setContentSize(w: number, h: number) { this.width = w; this.height = h; } }) },
    };
    box.chestButton = button;
    box.chestIcon = chestIcon;
    box.checkMark = { active: false };
    const redDots: boolean[] = [];
    box.redDot = { setRedDot(value: boolean) { redDots.push(value); } };
    box.hintLabel = { string: '' };
    box.costLabel = { string: '' };
    const art = { taken: { face: 'taken' }, claimable: { face: 'claimable' }, locked: { face: 'locked' } };
    (box as unknown as { onLoad(): void }).onLoad();
    return { box, button, chestIcon, redDots, art };
}

function step(box: any, dt: number): void {
    (box as { update(dt: number): void }).update(dt);
}

test('activityBreathScale：1 → 1.1 → 1 → 0.9 → 1，四段等长并周期回绕', () => {
    const { activityBreathScale } = loadBoxModule();
    approximate(activityBreathScale(0), 1, '起点');
    approximate(activityBreathScale(0.25), 1.05, '上升段中点');
    approximate(activityBreathScale(0.5), 1.1, '峰值');
    approximate(activityBreathScale(0.75), 1.05, '回落段中点');
    approximate(activityBreathScale(1), 1, '回中');
    approximate(activityBreathScale(1.25), 0.95, '下沉段中点');
    approximate(activityBreathScale(1.5), 0.9, '谷值');
    approximate(activityBreathScale(1.75), 0.95, '回升段中点');
    approximate(activityBreathScale(2), 1, '整周期回 1');
    approximate(activityBreathScale(2.25), 1.05, '按周期取模');
    approximate(activityBreathScale(Number.NaN), 1, '非法时间回 1');
    approximate(activityBreathScale(-1), 1, '负时间回 1');
});

test('可领取时呼吸；update 按 dt 推进缩放，周期回绕', () => {
    const { box, button, art } = createBox();
    box.render(100, PhaseStub.Claimable, art, '可领取');
    assert.deepEqual([button.scale.x, button.scale.y, button.scale.z], [1, 1, 1], '起手缩放 1');
    step(box, 0.25);
    approximate(button.scale.x, 1.05, '0.25s 上升中点');
    approximate(button.scale.y, 1.05, '等比');
    assert.equal(button.scale.z, 1);
    step(box, 0.25);
    approximate(button.scale.x, 1.1, '0.5s 峰值');
    step(box, 0.5);
    approximate(button.scale.x, 1, '1s 回中');
    step(box, 0.25);
    approximate(button.scale.x, 0.95, '1.25s 下沉');
    step(box, 0.25);
    approximate(button.scale.x, 0.9, '1.5s 谷值');
    step(box, 0.75);
    approximate(button.scale.x, 1.05, '跨周期 2.25s 回到上升段');
});

test('切到非可领取：停止驱动并把缩放归位 1，后续 update 不再写缩放', () => {
    const { box, button, art } = createBox();
    box.render(100, PhaseStub.Claimable, art, '可领取');
    step(box, 0.5);
    approximate(button.scale.x, 1.1, '先处于峰值');
    box.render(100, PhaseStub.Locked, art, '');
    assert.deepEqual([button.scale.x, button.scale.y, button.scale.z], [1, 1, 1], '切态绝对归位');
    const writes = button.scaleWrites;
    step(box, 0.25);
    assert.equal(button.scaleWrites, writes, '非呼吸态 update 不写缩放');
    box.render(100, PhaseStub.Taken, art, '');
    assert.equal(button.scaleWrites, writes, '已领取态仍不动缩放');
});

test('重复 render 同态会重起呼吸（与旧 stop+start 行为一致）', () => {
    const { box, button, art } = createBox();
    box.render(100, PhaseStub.Claimable, art, '可领取');
    step(box, 0.25);
    approximate(button.scale.x, 1.05, '起手 0.25s');
    box.render(100, PhaseStub.Claimable, art, '可领取');
    assert.deepEqual([button.scale.x, button.scale.y], [1, 1], '重铺归位');
    step(box, 0.25);
    approximate(button.scale.x, 1.05, '重新从 0 计时');
});

test('销毁期 chestButton 已失效：onDestroy 不抛错也不写缩放', () => {
    const { box, button, art } = createBox();
    box.render(100, PhaseStub.Claimable, art, '可领取');
    step(box, 0.25);
    button.isValid = false;
    const writes = button.scaleWrites;
    assert.doesNotThrow(() => (box as unknown as { onDestroy(): void }).onDestroy());
    assert.equal(button.scaleWrites, writes, '失效节点不调用 setScale');
});

test('非法 dt 不推进呼吸时钟', () => {
    const { box, button, art } = createBox();
    box.render(100, PhaseStub.Claimable, art, '可领取');
    step(box, Number.NaN);
    step(box, -1);
    approximate(button.scale.x, 1, '仍停在起点');
    step(box, 0.25);
    approximate(button.scale.x, 1.05, '随后正常推进');
});

test('切态缺图恢复预制体默认宝箱帧，不残留上一态', () => {
    const { box, chestIcon, art } = createBox();
    const defaultFace = chestIcon.spriteFrame;
    box.render(100, PhaseStub.Claimable, art, '可领取');
    assert.equal(chestIcon.spriteFrame, art.claimable);
    box.render(100, PhaseStub.Taken, { taken: null, claimable: null, locked: null }, '');
    assert.equal(chestIcon.spriteFrame, defaultFace);
});