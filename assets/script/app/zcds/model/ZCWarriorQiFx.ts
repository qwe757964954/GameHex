/**
 * 「战士通用剑气」序列帧的时间轴（菇八戒菌盾冲锋 101204 / 冲锋 102303 / 尖刺冲锋 102703 共用）。
 *
 * 用户口径原文：
 *   「生成 1_23~1_24 / 持续飞行 1_24 定格 / 接触目标或达到极限距离 1_24~1_34」。
 *
 * 于是 12 张帧（`070-1-Skill_1_23 … _34`）按事件已活秒数分三段：
 *
 *   [0, HEAD/FPS)              生成：1_23 → 1_24（起手两帧，一闪）
 *   [HEAD/FPS, flightSeconds)  飞行：定格 1_24，位置逐帧从起冲点插值到落点
 *   [flightSeconds, +TAIL/FPS) 命中：1_24 → 1_34 一次性，播完即藏
 *
 * 🔴 `flightSeconds` 是**飞行段自己的时长**（冲锋 = `ZC_EFFECT_TUNING.dashSeconds` 0.3），
 * 不是事件寿命：事件寿命 = 飞行 + 尾段（`zcWarriorQiTotalSeconds`）。
 * 两件事混成一个数，位置插值就会被尾段拖慢 —— 剑气飞了 0.7s 才到落点。
 *
 * 纯函数、零 cc：模型算事件寿命，视图算当前帧，共用同一份口径。
 */

import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';

/** 帧率：美术按 24 交付，第 49 批的生成脚本也是 `SAMPLE = 24`。*/
export const ZC_WARRIOR_QI_FPS = 24;

/**
 * 帧数（1_23 … 1_34 共 12 张）。
 * 模型拿它算尾段时长，视图按实际加载数组换帧，两边必须同一个数；
 * 美术补帧 / 删帧只改这里（同时复核 `ZC_WARRIOR_QI_HOLD_INDEX`）。
 */
export const ZC_WARRIOR_QI_FRAME_COUNT = 12;

/** 生成段张数（1_23、1_24）。*/
export const ZC_WARRIOR_QI_HEAD_FRAMES = 2;

/** 定格帧下标（0 基）= 1_24：飞行段与命中段的起点都是它。*/
export const ZC_WARRIOR_QI_HOLD_INDEX = 1;

/** 生成段时长（秒）：两张 @24fps。*/
export function zcWarriorQiHeadSeconds(): number {
    return ZC_WARRIOR_QI_HEAD_FRAMES / ZC_WARRIOR_QI_FPS;
}

/**
 * 尾段（命中）时长（秒）：从 1_24 到 1_34 共 11 张，每张停 1 帧 —— 含起点那张。
 * 🔴 不是「10 个间隔」：1_34 自己也要占满一帧窗口，否则它只在终点那一瞬出现
 * （`floor` 永远差一格，看着像「最后一帧被吞了」）。
 */
export function zcWarriorQiTailSeconds(): number {
    return Math.max(0, ZC_WARRIOR_QI_FRAME_COUNT - ZC_WARRIOR_QI_HOLD_INDEX) / ZC_WARRIOR_QI_FPS;
}

/**
 * 事件寿命 = 飞行段 + 尾段。
 * 少给尾段就是「命中帧被提前摘掉」—— 屏幕上只看到飞行定格，正是这次要修的症状。
 */
export function zcWarriorQiTotalSeconds(flightSeconds: number): number {
    const flight = Number.isFinite(flightSeconds) && flightSeconds > 0 ? flightSeconds : 0;
    return flight + zcWarriorQiTailSeconds();
}

/**
 * 这条特效路径是不是剑气的序列帧壳。换帧判据用**路径**而不是某个可选字段：
 * 路径是这条事件建 prefab 的真源，只要节点在判据就成立；可选字段可能半路丢掉。
 */
export function zcIsWarriorQiPrefabPath(path: string | null | undefined): boolean {
    return typeof path === 'string' && path === ZC_EFFECT_PATHS.warriorQi;
}

/**
 * 按事件已播秒数求当前帧。`visible = false` 表示还没开始 / 已播完（调用方关掉 sprite）。
 *
 * 生成段只占飞行开头的 `HEAD/FPS`：`flightSeconds` 比它还短时（配表被调小）整段生成压到飞行内，
 * 不会出现「还没飞完就已经在放命中帧」。
 */
export function zcWarriorQiFrame(
    frameCount: number,
    elapsedSeconds: number,
    flightSeconds: number,
): { index: number; visible: boolean } {
    const total = Math.max(0, Math.round(frameCount));
    if (total <= 0) return { index: 0, visible: false };
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) return { index: 0, visible: false };
    const hold = Math.min(Math.max(0, ZC_WARRIOR_QI_HOLD_INDEX), total - 1);
    const flight = Number.isFinite(flightSeconds) && flightSeconds > 0 ? flightSeconds : 0;
    const headSeconds = Math.min(zcWarriorQiHeadSeconds(), flight);
    const tailSeconds = Math.max(0, total - hold) / ZC_WARRIOR_QI_FPS;
    //  末段留 1e-9 余量：`flight + tail` 浮点相减会落在终点前一点点，
    //  不留余量就会在最后一帧上多停一个渲染帧（冰山陨落 / 水浪都踩过同一个坑）。
    if (elapsedSeconds >= flight + tailSeconds - 1e-9) {
        return { index: total - 1, visible: false };
    }
    if (elapsedSeconds < headSeconds) {
        //  生成段：按帧率推进，但绝不越过定格帧。
        const index = Math.min(hold, Math.floor(elapsedSeconds * ZC_WARRIOR_QI_FPS));
        return { index: Math.max(0, index), visible: true };
    }
    if (elapsedSeconds < flight) {
        //  飞行段：整段定格 1_24，不推进也不循环。
        return { index: hold, visible: true };
    }
    const tailElapsed = elapsedSeconds - flight;
    const tailIndex = hold + Math.floor(tailElapsed * ZC_WARRIOR_QI_FPS);
    return { index: Math.min(total - 1, tailIndex), visible: true };
}
