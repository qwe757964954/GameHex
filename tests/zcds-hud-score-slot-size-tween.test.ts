import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { easing } from 'cc';

/**
 * ZCGameHudScoreSlot 领先状态切换的尺寸补间 + 变化反馈行为断言。
 *
 * 动画已改为 startedAt + 纯函数进度 + update(dt)，测试直接步进 update 并对照纯函数：
 * · 首次 render 直接落位、不起动画；
 * · leading false→true 放大（backOut / 0.25s），true→false 缩小（quadInOut / 0.2s）；
 * · 动画中途反向从当前尺寸起步，无缝衔接；
 * · 相同状态重复 render 不重起尺寸动画；
 * · onDisable / onDestroy 停掉动画；
 * · 新领先者登场 ⇒ 整格弹跳（scale 1 → 1.2 → 1）；失去领先不弹；
 * · 数字增减、领先状态不变 ⇒ 只有数字（Value 节点）跳，整格（Score 根节点）不动；
 * · 领先格数字加大加粗（36/44 + isBold），失去领先还原 32/39。
 */

const SLOT_SRC = 'assets/script/app/zcds/view/ZCGameHudScoreSlot.ts';

let cachedModule: any = null;

function loadSlotModule(): any {
    if (cachedModule) return cachedModule;
    const source = readFileSync(SLOT_SRC, 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    const loaded = { exports: {} as Record<string, any> };
    class UITransformStub {}
    new Function('require', 'module', 'exports', compiled)((name: string, ...rest: unknown[]) => {
        assert.equal(name, 'cc');
        // 嵌套 require 由测试运行器的 cc 钩子提供。
        assert.equal(rest.length, 0);
        return {
            _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {} },
            Component: class {}, Label: class {}, Sprite: class {}, UITransform: UITransformStub,
            easing,
        };
    }, loaded, loaded.exports);
    cachedModule = { ...loaded.exports, UITransformStub };
    return cachedModule;
}

function approximate(actual: number, expected: number, message: string): void {
    assert.ok(Math.abs(actual - expected) < 1e-6, `${message}: 期望 ${expected}，实际 ${actual}`);
}

function createSlot() {
    const module = loadSlotModule();
    const UITransformStub = module.UITransformStub;
    const slot = new module.ZCGameHudScoreSlot();
    const rect = {
        width: 94, height: 66,
        setContentSize(width: number, height: number) { this.width = width; this.height = height; },
    };
    const node = {
        scale: { x: 1, y: 1, z: 1 },
        setScale(x: number, y?: number, z?: number) { this.scale = { x, y: y ?? x, z: z ?? 1 }; },
        getComponent: (c: unknown) => (c === UITransformStub ? rect : null),
    };
    // 数字节点（Value）独立于 Score 根节点 —— 数字弹跳只动它，不碰整格。
    const valueNode = {
        scale: { x: 1, y: 1, z: 1 },
        setScale(x: number, y?: number, z?: number) { this.scale = { x, y: y ?? x, z: z ?? 1 }; },
    };
    (slot as unknown as { node: unknown }).node = node;
    // 字号 / 行高 / isBold 与 prefab 出厂值一致：首帧（普通格）不该有任何字样写入。
    slot.value = { enabled: true, string: '', fontSize: 32, lineHeight: 39, isBold: false, node: valueNode };
    slot.cross = { enabled: false };
    // 普通尺寸 / 字号来自 prefab：onLoad 从节点 UITransform 与 Value Label 读。
    (slot as unknown as { onLoad(): void }).onLoad();
    return { module, slot, rect, node, valueNode };
}

function step(slot: any, dt: number): void {
    (slot as { update(dt: number): void }).update(dt);
}

test('纯函数：尺寸进度与弹跳曲线口径', () => {
    const { hudScoreSizeProgress, hudScorePulseScale } = loadSlotModule();
    approximate(hudScoreSizeProgress(0, 0.25, true), 0, '放大起点');
    approximate(hudScoreSizeProgress(0.125, 0.25, true), easing.backOut(0.5), '放大 0.5 进度走 backOut');
    approximate(hudScoreSizeProgress(0.25, 0.25, true), 1, '放大终点');
    approximate(hudScoreSizeProgress(0.1, 0.2, false), easing.quadInOut(0.5), '缩小 0.5 进度走 quadInOut');
    approximate(hudScoreSizeProgress(0.3, 0.2, false), 1, '超时钳到终点');

    approximate(hudScorePulseScale(0), 1, '弹跳起点');
    approximate(hudScorePulseScale(0.05), 1 + 0.2 * easing.sineOut(0.5), '上升段走 sineOut');
    approximate(hudScorePulseScale(0.1), 1.2, '0.1s 到峰值 1.2');
    approximate(hudScorePulseScale(0.19), 1.2 - 0.2 * easing.backOut(0.5), '回落段走 backOut');
    approximate(hudScorePulseScale(0.28), 1, '总时长 0.28s 回到 1');
    approximate(hudScorePulseScale(0.5), 1, '超时保持 1');
    approximate(hudScorePulseScale(Number.NaN), 1, '非法 dt 保持 1');
});

test('首次 render 直接落位，不播放尺寸动画（开局不演）', () => {
    const normal = createSlot();
    normal.slot.render({ value: 3, finished: false, leading: false });
    assert.deepEqual([normal.rect.width, normal.rect.height], [94, 66]);
    step(normal.slot, 0.1);
    assert.deepEqual([normal.rect.width, normal.rect.height], [94, 66]);

    const leader = createSlot();
    leader.slot.render({ value: 5, finished: false, leading: true });
    assert.deepEqual([leader.rect.width, leader.rect.height], [110, 77]);
    assert.deepEqual([leader.node.scale.x, leader.node.scale.y], [1, 1]);
});

test('失败方变领先：放大 0.25s backOut + 整格弹跳，逐帧插值到 110×77', () => {
    const { module, slot, rect, node, valueNode } = createSlot();
    slot.render({ value: 3, finished: false, leading: false });
    slot.render({ value: 5, finished: false, leading: true });
    assert.deepEqual([rect.width, rect.height], [94, 66], 'render 当帧不直接跳尺寸');
    assert.deepEqual([valueNode.scale.x, valueNode.scale.y], [1, 1], '大小切换时数字不单独跳');
    step(slot, 0.0625);
    const g = module.hudScoreSizeProgress(0.0625, 0.25, true);
    approximate(rect.width, 94 + (110 - 94) * g, '放大中途宽度');
    approximate(rect.height, 66 + (77 - 66) * g, '放大中途高度');
    approximate(node.scale.x, module.hudScorePulseScale(0.0625), '整格弹跳上升段');
    approximate(node.scale.y, module.hudScorePulseScale(0.0625), '整格弹跳等比');
    step(slot, 0.0375);
    approximate(node.scale.x, 1.2, '0.1s 到峰值 1.2');
    step(slot, 0.15);
    assert.deepEqual([rect.width, rect.height], [110, 77], '0.25s 落位');
    approximate(node.scale.x, module.hudScorePulseScale(0.25), '弹跳仍在回落段');
    step(slot, 0.05);
    assert.deepEqual([node.scale.x, node.scale.y], [1, 1], '弹跳结束归位');
});

test('领先方变失败：缩小 0.2s quadInOut，缩回那格不弹跳', () => {
    const { module, slot, rect, node, valueNode } = createSlot();
    slot.render({ value: 5, finished: false, leading: true });
    slot.render({ value: 2, finished: false, leading: false });
    assert.deepEqual([node.scale.x, node.scale.y], [1, 1], '失去领先不弹');
    assert.deepEqual([valueNode.scale.x, valueNode.scale.y], [1, 1], '大小切换时数字也不单独跳');
    step(slot, 0.1);
    approximate(rect.width, 110 + (94 - 110) * 0.5, '缩小中点宽度');
    approximate(rect.height, 77 + (66 - 77) * 0.5, '缩小中点高度');
    step(slot, 0.1);
    assert.deepEqual([rect.width, rect.height], [94, 66]);
    assert.deepEqual([node.scale.x, node.scale.y], [1, 1]);
});

test('数字增减、领先状态不变：只有数字跳，方块不动', () => {
    const { slot, rect, node, valueNode } = createSlot();
    slot.render({ value: 3, finished: false, leading: false });
    slot.render({ value: 4, finished: false, leading: false });
    step(slot, 0.05);
    approximate(valueNode.scale.x, 1 + 0.2 * easing.sineOut(0.5), '数字弹跳上升段');
    assert.deepEqual([node.scale.x, node.scale.y], [1, 1], '整格不跳');
    assert.deepEqual([rect.width, rect.height], [94, 66], '方块尺寸不动');
    step(slot, 0.05);
    approximate(valueNode.scale.x, 1.2, '数字 0.1s 到峰值');
    step(slot, 0.09);
    approximate(valueNode.scale.x, 1.2 - 0.2 * easing.backOut(0.5), '数字回落段');
    step(slot, 0.09);
    assert.deepEqual([valueNode.scale.x, valueNode.scale.y], [1, 1], '0.28s 弹完归位');
});

test('数字没变不弹；结束态（finished）不弹', () => {
    const { slot, valueNode } = createSlot();
    slot.render({ value: 8, finished: false, leading: false });
    slot.render({ value: 9, finished: false, leading: false });
    step(slot, 0.05);
    assert.ok(valueNode.scale.x > 1, '数字变了会弹');
    step(slot, 0.25);
    assert.deepEqual([valueNode.scale.x, valueNode.scale.y], [1, 1]);
    slot.render({ value: 9, finished: false, leading: false });
    step(slot, 0.05);
    assert.deepEqual([valueNode.scale.x, valueNode.scale.y], [1, 1], '数字没变不弹');
    slot.render({ value: 0, finished: true, leading: false });
    step(slot, 0.05);
    assert.deepEqual([valueNode.scale.x, valueNode.scale.y], [1, 1], '结束态显示红 X，数字不弹');
});

test('领先格数字加大加粗，失去领先还原；数值不变不重复写字样', () => {
    const { slot } = createSlot();
    const value = slot.value as { fontSize: number; lineHeight: number; isBold: boolean };
    slot.render({ value: 3, finished: false, leading: false });
    assert.deepEqual([value.fontSize, value.lineHeight, value.isBold], [32, 39, false], '普通格保持出厂字样');
    slot.render({ value: 3, finished: false, leading: true });
    assert.deepEqual([value.fontSize, value.lineHeight, value.isBold], [36, 44, true], '领先格加大加粗');
    slot.render({ value: 3, finished: false, leading: true });
    assert.deepEqual([value.fontSize, value.lineHeight, value.isBold], [36, 44, true], '状态不变不重写');
    step(slot, 0.3);
    slot.render({ value: 2, finished: false, leading: false });
    assert.deepEqual([value.fontSize, value.lineHeight, value.isBold], [32, 39, false], '失去领先还原');
});

test('动画中途领先状态翻转：从当前尺寸反向起步，不跳变，整格弹跳自然播完', () => {
    const { module, slot, rect, node } = createSlot();
    slot.render({ value: 3, finished: false, leading: false });
    slot.render({ value: 9, finished: false, leading: true });
    step(slot, 0.05);
    const midWidth = rect.width;
    const midHeight = rect.height;
    approximate(midWidth, 94 + 16 * easing.backOut(0.2), '0.05s 放大进度');
    approximate(midHeight, 66 + 11 * easing.backOut(0.2), '0.05s 放大高度');
    slot.render({ value: 2, finished: false, leading: false });
    assert.deepEqual([rect.width, rect.height], [midWidth, midHeight], '翻转当帧不跳回 94');
    step(slot, 0.05);
    approximate(rect.width, midWidth + (94 - midWidth) * easing.quadInOut(0.25), '反向缩小从当前尺寸起步');
    approximate(rect.height, midHeight + (66 - midHeight) * easing.quadInOut(0.25), '反向缩小高度');
    approximate(node.scale.x, 1.2, '整格弹跳不受影响');
    step(slot, 0.15);
    assert.deepEqual([rect.width, rect.height], [94, 66], '0.2s 缩回普通尺寸');
    approximate(node.scale.x, module.hudScorePulseScale(0.25), '整格弹跳仍在回落段');
    step(slot, 0.05);
    assert.deepEqual([node.scale.x, node.scale.y], [1, 1], '整格弹跳播完归位');
});

test('onDisable 停掉动画并归位缩放；重新激活后同状态 render 直接落位', () => {
    const { slot, rect, node, valueNode } = createSlot();
    slot.render({ value: 3, finished: false, leading: false });
    slot.render({ value: 9, finished: false, leading: true });
    step(slot, 0.05);
    const midWidth = rect.width;
    const midHeight = rect.height;
    (slot as unknown as { onDisable(): void }).onDisable();
    assert.deepEqual([rect.width, rect.height], [midWidth, midHeight], '尺寸停在当前值，不强制落位');
    assert.deepEqual([node.scale.x, node.scale.y], [1, 1], '半路的整格弹跳要归位');
    assert.deepEqual([valueNode.scale.x, valueNode.scale.y], [1, 1], '半路的数字弹跳要归位');
    step(slot, 0.1);
    assert.deepEqual([rect.width, rect.height], [midWidth, midHeight], '停用后 update 不再推进');
    assert.deepEqual([node.scale.x, node.scale.y], [1, 1]);
    slot.render({ value: 9, finished: false, leading: true });
    assert.deepEqual([rect.width, rect.height], [110, 77], '同状态 render 直接落位');
});

test('Value 子节点先于父节点组件销毁（value.node 被清空），onDisable / onDestroy 不抛错', () => {
    const { slot, node } = createSlot();
    slot.render({ value: 3, finished: false, leading: false });
    slot.render({ value: 9, finished: false, leading: true });
    step(slot, 0.05);
    (slot.value as unknown as { node: unknown }).node = null;
    assert.doesNotThrow(() => (slot as unknown as { onDisable(): void }).onDisable());
    assert.deepEqual([node.scale.x, node.scale.y], [1, 1], 'onDisable 仍归位整格缩放');
    assert.doesNotThrow(() => (slot as unknown as { onDestroy(): void }).onDestroy());
    assert.deepEqual([node.scale.x, node.scale.y], [1, 1], 'onDestroy 仍归位整格缩放');
});

test('onDestroy 停掉动画并通过无效 dt 防护', () => {
    const { slot, rect, node, valueNode } = createSlot();
    slot.render({ value: 3, finished: false, leading: false });
    slot.render({ value: 9, finished: false, leading: true });
    (slot as unknown as { onDestroy(): void }).onDestroy();
    step(slot, 0.1);
    assert.deepEqual([rect.width, rect.height], [94, 66], '销毁后 update 不再推进尺寸');
    assert.deepEqual([node.scale.x, node.scale.y], [1, 1]);
    assert.deepEqual([valueNode.scale.x, valueNode.scale.y], [1, 1]);

    const invalid = createSlot();
    invalid.slot.render({ value: 3, finished: false, leading: false });
    invalid.slot.render({ value: 4, finished: false, leading: false });
    step(invalid.slot, Number.NaN);
    step(invalid.slot, -1);
    assert.deepEqual([invalid.valueNode.scale.x, invalid.valueNode.scale.y], [1, 1]);
    step(invalid.slot, 0.05);
    approximate(invalid.valueNode.scale.x, 1 + 0.2 * easing.sineOut(0.5), '非法 dt 不推进时钟');
});