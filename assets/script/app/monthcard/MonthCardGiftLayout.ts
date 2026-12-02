/**
 * 月卡礼包版面真源 —— 纯逻辑，不依赖引擎。
 *
 * 坐标已按 FairyGUI 原稿（720×1280，左上原点、y 向下）换算成 Cocos 中心原点、
 * y 向上的最终值；注释里的 `x,y w×h` 是 FGUI XML 原值，prefab 与
 * `tests/fixtures/monthcard-gift-layout.ts` 按这些数字对账。
 */

const ENTRY_HEIGHT = 380;
const LIST_HEIGHT = 756;

export interface ILayoutPoint {
    readonly x: number;
    readonly y: number;
}

/** 条目内随状态 / 卡型动态重定位的元素坐标（父容器 = 条目 633×380）。 */
export const MONTHCARD_ENTRY_LAYOUT = {
    /** 未购买态按钮；y 要叠加 layoutDy。FGUI `402,259 166×61`。 */
    buyPos: { x: 168.5, y: -99.5 },
    /** 续费态按钮：只挪位置，尺寸仍 166×61。FGUI `406,292 166×61`。 */
    renewPos: { x: 172.5, y: -132.5 },
    /** 已购买角标；y 要叠加 boughtTagDy。FGUI `-23,14 119×74`。 */
    boughtTagPos: { x: -280, y: 139 },
    /** FGUI anchor `483,263`。 */
    timePos: { x: 166.5, y: -73 },
    /** 有效期说明；y 要叠加 layoutDy。FGUI `377,215 214×33`。 */
    descPos: { x: 167.5, y: -41.5 },
    /** 卡名坐标随类型不同。FGUI `199,3 227×68` / `202,9 227×68`。 */
    titlePos: {
        1: { x: -4, y: 153 },
        2: { x: -1, y: 147 },
    } as Readonly<Record<number, ILayoutPoint>>,
} as const;

/** 第 index 个条目在容器里的位置（居中、纵向步进）。 */
export function entryPosition(index: number): ILayoutPoint {
    return {
        x: 0,
        y: LIST_HEIGHT / 2 - ENTRY_HEIGHT / 2 - index * ENTRY_HEIGHT,
    };
}
