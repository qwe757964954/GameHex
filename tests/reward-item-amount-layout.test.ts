/**
 * 奖励格「数量 + 绿色增量」的排版几何（`common/RewardItemAmountLayout.ts`）。
 *
 * 这一条守的是**观感的两条硬线**：
 * ① 两段必须读成一句话（中间不留缝、也不叠字）；
 * ② 整组必须还在原来那段文字的中心 —— 偏一点，卡片上的数字就会整体左右挪，一眼能看出来。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { rewardAmountPairLayout } from '../assets/script/app/common/RewardItemAmountLayout';

/** 按「框宽 + 锚点」反推整组的左沿 / 右沿，用来验组心与接缝。 */
function spanOf(baseWidth: number, suffixWidth: number, anchorX = 0.5): { left: number; right: number } | null {
    const baseX = 0;
    const layout = rewardAmountPairLayout(baseWidth, suffixWidth, baseX, anchorX);
    if (!layout) return null;
    const left = layout.numX - anchorX * layout.groupWidth;
    const right = layout.suffixX + suffixWidth;
    return { left, right };
}

test('A1 组心落在原来那段文字的中心（换位数 / 换锚点都不动）', () => {
    const cases: [number, number, number][] = [
        [36, 44, 0.5],
        [12, 60, 0.5],
        [80, 20, 0.5],
        [36, 44, 0],
        [36, 44, 1],
        [36, 44, 0.25],
    ];
    for (const [baseWidth, suffixWidth, anchorX] of cases) {
        const span = spanOf(baseWidth, suffixWidth, anchorX);
        assert.ok(span, `${baseWidth}/${suffixWidth}/${anchorX} 应算出落点`);
        // 单段时文字中心 = baseX + (0.5 − anchor) × 框宽，baseX 取 0
        const expected = (0.5 - anchorX) * baseWidth;
        const center = (span.left + span.right) / 2;
        assert.ok(Math.abs(center - expected) < 1e-9, `组心 ${center} 应等于 ${expected}`);
    }
});

test('A2 增量紧贴底数右沿（中间不留缝、也不叠字）', () => {
    const layout = rewardAmountPairLayout(36, 44, 0, 0.5);
    assert.ok(layout);
    const left = layout.numX - 0.5 * layout.groupWidth;
    assert.equal(layout.suffixX, left + 36);
});

test('A3 锚点 0.5 时节点不用挪（prefab 就是这个锚点，两段就是纯增量排版）', () => {
    assert.equal(rewardAmountPairLayout(36, 44, 22, 0.5)?.numX, 22);
});

test('A4 组宽 = 两段相加（面板闪光带读的就是它）', () => {
    assert.equal(rewardAmountPairLayout(36, 44, 0)?.groupWidth, 80);
    assert.equal(rewardAmountPairLayout(10.5, 9.5, 12)?.groupWidth, 20);
});

test('A5 量不出宽度（0 / NaN / 负数 / 锚点越界）⇒ null，调用方退回整段白字', () => {
    const cases: [number, number, number, number][] = [
        [0, 44, 0, 0.5],
        [36, 0, 0, 0.5],
        [Number.NaN, 44, 0, 0.5],
        [36, Number.NaN, 0, 0.5],
        [36, 44, Number.NaN, 0.5],
        [-36, 44, 0, 0.5],
        [Infinity, 44, 0, 0.5],
        [36, 44, 0, Number.NaN],
        [36, 44, 0, -0.1],
        [36, 44, 0, 1.1],
    ];
    for (const [base, suffix, baseX, anchorX] of cases) {
        assert.equal(
            rewardAmountPairLayout(base, suffix, baseX, anchorX),
            null,
            `${base}/${suffix}/${baseX}/${anchorX} 应给 null`,
        );
    }
});
