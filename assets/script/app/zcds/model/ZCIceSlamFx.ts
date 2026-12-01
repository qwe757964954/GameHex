/**
 * 「急冻瓜_冰山陨落」序列帧的**时间轴**（2026-11-27 第 62 批）。
 *
 * 需求原文：「急冻瓜的【冰山陨落】技能特效改成使用【急冻瓜_冰山陨落】特效，
 * 特效稍微慢速一点播放，播放到 197_12 时停止，等待时间配合技能的持续时间来播放
 * 剩下的序列帧效果，制作格式一致的序列帧」。
 *
 * 所以这条序列帧不是「一口气播完」，而是三段：
 *
 * ```
 *   ┌─ 前段 0…12 ─┐┌──── 停在 197_12（holdSeconds = 冰域 auraSeconds）────┐┌─ 尾段 13…26 ─┐
 *   冰山砸下来、立住             冰柱立着不动、区域每 0.5s 打一跳             融化 / 消散
 * ```
 *
 * 🔴 三个数各自是**独立的真源**，别互相推导：
 *  - `ZC_ICE_SLAM_FPS`：用户「稍微慢速一点」⇒ 24 → **20**（同一批帧、慢 20%）；
 *  - `ZC_ICE_SLAM_HOLD_INDEX`：停在第几张（`197_12` ⇒ 下标 12）。帧号跳过 23/27，
 *    按**目录排序后的下标**算，不按文件名数字算；
 *  - 停顿秒数不在这里给死 —— 由配表 `auraSeconds`（冰域持续时间 3s）传进来，
 *    这样「圈还在、冰山已经化完」或反过来的错位不会发生。
 *
 * 纯函数、零 `cc`：模型算事件时长、视图算当前帧，两边共用同一份口径。
 */

import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';

/** 冰山素材的所属单位（急冻瓜）。只有它的 `self_aura` 换这条序列帧。*/
export const ZC_ICE_SLAM_UNIT_ID = '68024';

/**
 * 该单位要用到的冰山序列帧 prefab 路径（资源计划用；非急冻瓜返回空数组）。
 *
 * 🔴 漏收 = 冰山那次施法「区域照常结算、天上一片空白」，而且一条错都不报
 * （`ZCVisualResourcePlan` 的每一条 push 都是一个静默开关）。
 */
export function zcIceSlamPathsForUnit(unitId: string | null | undefined): readonly string[] {
    return unitId === ZC_ICE_SLAM_UNIT_ID ? [ZC_EFFECT_PATHS.iceSlam] : [];
}

/** 播放帧率：用户「稍微慢速一点」⇒ 24 → 20。*/
export const ZC_ICE_SLAM_FPS = 20;

/** 停在 `197_12` 这一帧（按目录排序后的下标，0 基）。*/
export const ZC_ICE_SLAM_HOLD_INDEX = 12;

/** 素材原始像素（全部帧一致，1665×1623 竖版）。*/
export const ZC_ICE_SLAM_ART_WIDTH = 1665;
export const ZC_ICE_SLAM_ART_HEIGHT = 1623;

/**
 * 停帧 `197_12` 的**可见内容宽**（raw px，PNG alpha 包围盒实测 x 284…1367）。
 *
 * 🔴 1665 是**画布**宽，冰体只占中间 1083 —— 画布四周全是透明留白（第 68 批以前正是
 * 拿「画布铺成 212 屏上 px」当目标，结果可见冰体只有 138px，用户看到的就是
 * 「白圈 184px、圈里一坨小冰晶」）。「让冰山等于白圈」必须拿这个数算，别拿 1665。
 */
export const ZC_ICE_SLAM_VISIBLE_WIDTH = 1083;

/**
 * 冰山要「看起来等于」的那条直径（屏上 px）= **白圈直径 = 伤害范围直径**。
 *
 * 真源在配表（`pvpSkillPlan 102403`）：`auraRadius 120` × `combatDistanceScale 0.3`
 * = 36 世界 px 半径；世界 → 屏的横向比 92.25 / 36 = **2.5625** ⇒ 直径 = 2 × 36 × 2.5625。
 * 三者同源，用户口径「特效大小要匹配白圈大小和伤害范围大小，三个保持一致」。
 */
export const ZC_ICE_SLAM_RANGE_DIAMETER_PX = 184.5;

/**
 * prefab 根节点应烘焙的缩放 = 目标可见宽 ÷ 素材可见宽。
 *
 * 🔴 prefab 里的 `_lscale` 必须**等于这个数**（`zcds-batch62-freeze-deer` ④ 会拿 PNG 实测
 * 包围盒反算，配表改了 `auraRadius` 就会红 —— 那是故意的：白圈会跟着变，冰山必须跟着变）。
 */
export const ZC_ICE_SLAM_PREFAB_SCALE = ZC_ICE_SLAM_RANGE_DIAMETER_PX / ZC_ICE_SLAM_VISIBLE_WIDTH;

/**
 * 帧数（美术交付 27 张：`197_00`…`197_22`、`197_24/25/26/28`；跳号 23 / 27）。
 *
 * 🔴 模型算「事件该活多久」用它，视图按实际加载到的数组长度换帧 —— 两边必须同一个数，
 * 用例钉了「目录张数 === 本常量」。美术补帧/删帧只改这里，停帧下标也要跟着复核。
 */
export const ZC_ICE_SLAM_FRAME_COUNT = 27;

/** 停帧之前一共几张（含停帧那张）。*/
export function zcIceSlamHeadFrames(frameCount: number): number {
    if (!Number.isFinite(frameCount) || frameCount <= 0) return 0;
    return Math.min(Math.round(frameCount), ZC_ICE_SLAM_HOLD_INDEX + 1);
}

/** 前段时长（秒）：从 0 播到停帧那一张走完。*/
export function zcIceSlamHeadSeconds(frameCount: number): number {
    const head = zcIceSlamHeadFrames(frameCount);
    return head > 0 ? head / ZC_ICE_SLAM_FPS : 0;
}

/** 尾段时长（秒）：停帧之后那几张播完要多久。*/
export function zcIceSlamTailSeconds(frameCount: number): number {
    const head = zcIceSlamHeadFrames(frameCount);
    if (!(head > 0)) return 0;
    return Math.max(0, Math.round(frameCount) - head) / ZC_ICE_SLAM_FPS;
}

/** 整段时长（秒）：前段 + 停顿 + 尾段。事件寿命就取它 —— 少一秒尾段会被提前摘掉。*/
export function zcIceSlamTotalSeconds(frameCount: number, holdSeconds: number): number {
    const head = zcIceSlamHeadFrames(frameCount);
    if (!(head > 0)) return 0;
    const hold = Number.isFinite(holdSeconds) && holdSeconds > 0 ? holdSeconds : 0;
    return head / ZC_ICE_SLAM_FPS + hold + zcIceSlamTailSeconds(frameCount);
}

/**
 * 视图用的停顿秒数：优先取事件带来的那个数，取不到就从**总时长反推**。
 *
 * 🔴 为什么要有反推这一档（2026-11-30 第 71 批）：
 * 视图原来靠 `event.iceSlamHoldSeconds !== undefined` 判断「这条事件要不要换帧」。
 * 那个字段是**可选**的 —— 只要它没传到视图（老事件 / 中途被整份回退、只有模型侧那三处
 * 接线还在的形态），整段换帧代码一次都不执行，而 prefab 里烘焙着 `197_00`（可见内容只有
 * 画布 15%）⇒ 屏幕上就是「圈里一小颗冰晶，一动不动」，**零日志、零报错**。
 * 停顿时长本身可以从前段/尾段的定值反推，不必依赖那个字段。
 *
 * @param holdSeconds 事件带来的停顿（可能是 `undefined` / 脏值）
 * @param totalSeconds 事件寿命（= {@link zcIceSlamTotalSeconds} 的返回值）
 */
export function zcIceSlamHoldSecondsOf(holdSeconds: unknown, totalSeconds: unknown): number {
    if (typeof holdSeconds === 'number' && Number.isFinite(holdSeconds) && holdSeconds > 0) {
        return holdSeconds;
    }
    const total = typeof totalSeconds === 'number' && Number.isFinite(totalSeconds) ? totalSeconds : 0;
    const head = zcIceSlamHeadSeconds(ZC_ICE_SLAM_FRAME_COUNT);
    return Math.max(0, total - head - zcIceSlamTailSeconds(ZC_ICE_SLAM_FRAME_COUNT));
}

/**
 * 这条特效路径是不是「冰山陨落」的序列帧壳。
 *
 * 🔴 换帧的判据用**路径**，不用 `iceSlamHoldSeconds`：路径是「这条事件凭什么建出这个 prefab」
 * 的同一条真源（`initialize` 就是拿它去 `effectVisualPrefabs` 里取的），只要节点存在，
 * 判据就一定成立；而可选字段可能半路丢掉（见 {@link zcIceSlamHoldSecondsOf} 的注释）。
 */
export function zcIsIceSlamPrefabPath(path: string | null | undefined): boolean {
    return typeof path === 'string' && path === ZC_EFFECT_PATHS.iceSlam;
}

/**
 * 按「事件已播秒数」求当前该显示第几帧。
 *
 * @param elapsedSeconds `now − startedAt`（可以小于 0：事件还没入场）
 * @param holdSeconds 停在 `197_12` 的秒数（= 冰域 `auraSeconds`）
 * @returns `visible = false` 表示还没开始 / 已经播完（宿主该把 sprite 关掉）
 */
export function zcIceSlamFrame(
    frameCount: number,
    elapsedSeconds: number,
    holdSeconds: number,
): { index: number; visible: boolean } {
    const total = Math.max(0, Math.round(frameCount));
    const head = zcIceSlamHeadFrames(total);
    if (head <= 0) return { index: 0, visible: false };
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) return { index: 0, visible: false };
    const hold = Number.isFinite(holdSeconds) && holdSeconds > 0 ? holdSeconds : 0;
    const headSeconds = head / ZC_ICE_SLAM_FPS;
    const tail = total - head;
    //  末段留 1e-9 余量：`headSeconds + hold + tail/FPS` 浮点相减会落在终点前一点点，
    //  不留余量就会在最后一帧上多停一个渲染帧（水浪那批踩过同一个坑）。
    if (elapsedSeconds >= headSeconds + hold + tail / ZC_ICE_SLAM_FPS - 1e-9) {
        return { index: total - 1, visible: false };
    }
    if (elapsedSeconds < headSeconds) {
        return { index: Math.min(head - 1, Math.floor(elapsedSeconds * ZC_ICE_SLAM_FPS)), visible: true };
    }
    if (elapsedSeconds < headSeconds + hold) {
        //  停住：整个冰域持续期间都显示 `197_12`，不推进也不循环。
        return { index: head - 1, visible: true };
    }
    const tailElapsed = elapsedSeconds - headSeconds - hold;
    const tailIndex = head + Math.floor(tailElapsed * ZC_ICE_SLAM_FPS);
    return { index: Math.min(total - 1, tailIndex), visible: true };
}
