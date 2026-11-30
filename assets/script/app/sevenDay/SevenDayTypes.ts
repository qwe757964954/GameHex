/**
 * 七日狂欢的**界面身份**枚举（零 `cc` 依赖：宿主、子组件、Node 用例都能直接用）。
 *
 * 用途只有一个 —— 让 prefab 上的每个可点条目**自己带身份**，点击时把身份传回来：
 *   · `SevenDayDayTab.day`     → 「点的是哪一天」
 *   · `SevenDayPointBox.slot`  → 「点的是第几档宝箱」（= `snapshot.boxes` 下标）
 *
 * 为什么不在代码里按「排列顺序 / 坐标」反推（老写法是 `indexOf(tab) + 1`、
 * `getComponentsInChildren(...).sort(by x)`）：**改一个坐标、调一次父子顺序，身份就静默错位**，
 * 而且错得没有任何报错 —— 点第 5 天切到第 4 天、点第 3 个宝箱领第 2 档，只能靠肉眼发现。
 * 身份是 Inspector 数据，就该跟 prefab 一起走。
 */

/** 第几天（1..7，值域与表里的 `days` 一致）。 */
export const SevenDayDay = {
    Day1: 1,
    Day2: 2,
    Day3: 3,
    Day4: 4,
    Day5: 5,
    Day6: 6,
    Day7: 7,
} as const;
export type SevenDayDay = (typeof SevenDayDay)[keyof typeof SevenDayDay];

/** 宝箱槽位（0..4 = `snapshot.boxes` 的下标，从低档到高档）。 */
export const SevenDayBoxSlot = {
    First: 0,
    Second: 1,
    Third: 2,
    Fourth: 3,
    Fifth: 4,
} as const;
export type SevenDayBoxSlot = (typeof SevenDayBoxSlot)[keyof typeof SevenDayBoxSlot];
