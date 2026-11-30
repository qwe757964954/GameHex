/**
 * 月卡礼包版面公式 —— 纯逻辑，不 import cc，可单测。
 * 把 FairyGUI「左上角原点、y 向下」坐标换算成 Cocos「中心原点、y 向上」。
 * 逐元素对齐真源与夹具已归档至 `tests/fixtures/monthcard-gift-layout.ts`，
 * 这里只保留生产运行时真正消费的入口定位与列表排布公式。
 */

import { fguiAnchorToCocos, fguiTopLeftToCocos } from '../../core/layout/FguiLayout';

const ENTRY_WIDTH = 633;
const ENTRY_HEIGHT = 380;
const LIST_HEIGHT = 756;

export interface ILayoutPoint {
    readonly x: number;
    readonly y: number;
}

/** 条目内随状态 / 卡型动态重定位的元素坐标（父容器 = 条目 633×380）。 */
export const MONTHCARD_ENTRY_LAYOUT = {
    /** 未购买态按钮；y 要叠加 layoutDy。 */
    buyPos: fguiTopLeftToCocos(402, 259, 166, 61, ENTRY_WIDTH, ENTRY_HEIGHT),
    /** 续费态按钮：只挪位置，尺寸仍 166×61。 */
    renewPos: fguiTopLeftToCocos(406, 292, 166, 61, ENTRY_WIDTH, ENTRY_HEIGHT),
    /** 已购买角标；y 要叠加 boughtTagDy。 */
    boughtTagPos: fguiTopLeftToCocos(-23, 14, 119, 74, ENTRY_WIDTH, ENTRY_HEIGHT),
    timePos: fguiAnchorToCocos(483, 263, ENTRY_WIDTH, ENTRY_HEIGHT),
    /** 有效期说明；y 要叠加 layoutDy。 */
    descPos: fguiTopLeftToCocos(377, 215, 214, 33, ENTRY_WIDTH, ENTRY_HEIGHT),
    /** 卡名坐标随类型不同。 */
    titlePos: {
        1: fguiTopLeftToCocos(199, 3, 227, 68, ENTRY_WIDTH, ENTRY_HEIGHT),
        2: fguiTopLeftToCocos(202, 9, 227, 68, ENTRY_WIDTH, ENTRY_HEIGHT),
    } as Readonly<Record<number, ILayoutPoint>>,
} as const;

/** 第 index 个条目在容器里的位置（居中、纵向步进）。 */
export function entryPosition(index: number): ILayoutPoint {
    return {
        x: 0,
        y: LIST_HEIGHT / 2 - ENTRY_HEIGHT / 2 - index * ENTRY_HEIGHT,
    };
}
