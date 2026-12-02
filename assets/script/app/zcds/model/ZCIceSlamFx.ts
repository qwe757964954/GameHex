/**
 * 「急冻瓜_冰山陨落」序列帧的时间轴。
 * 需求：特效稍慢速播放，放到 197_12 停住，等待时间配合技能持续时间，再播剩下的序列帧。
 * 所以分三段：前段 0…12 冰山砸下 → 停在 197_12（holdSeconds = 冰域 auraSeconds）→ 尾段 13…26 融化。
 * 三个数各自独立，别互相推导：
 * - ZC_ICE_SLAM_FPS：24 → 20（同一批帧慢 20%）；
 * - ZC_ICE_SLAM_HOLD_INDEX：停在下标 12（帧号跳过 23/27，按排序后下标算，不按文件名数字）；
 * - 停顿秒数由配表 auraSeconds 传入，避免「圈还在、冰山已化完」。
 * 纯函数、零 cc：模型算事件时长，视图算当前帧，共用同一份口径。
 */

import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';

/** 冰山素材的所属单位（急冻瓜）。只有它的 `self_aura` 换这条序列帧。*/
export const ZC_ICE_SLAM_UNIT_ID = '68024';

/**
 * 该单位用到的冰山序列帧 prefab 路径（资源计划用；非急冻瓜返回空数组）。
 * 漏收 = 冰山施法时区域照常结算、天上一片空白，且不报错。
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
 * 停帧 197_12 的可见内容宽（raw px，PNG alpha 包围盒实测 x 284…1367）。
 * 画布宽 1665，冰体只占中间 1083，四周是透明留白；「让冰山等于白圈」必须拿 1083 算。
 */
export const ZC_ICE_SLAM_VISIBLE_WIDTH = 1083;

/**
 * 冰山要「看起来等于」的直径（屏上 px）= 白圈直径 = 伤害范围直径。
 * 真源在 pvpSkillPlan 102403：auraRadius 120 × combatDistanceScale 0.3 = 36 世界 px 半径；
 * 世界→屏横向比 92.25 / 36 = 2.5625 ⇒ 直径 = 2 × 36 × 2.5625。
 */
export const ZC_ICE_SLAM_RANGE_DIAMETER_PX = 184.5;

/**
 * prefab 根节点应烘焙的缩放 = 目标可见宽 ÷ 素材可见宽。
 * prefab 的 _lscale 必须等于它；用例会拿 PNG 实测包围盒反算，配表改 auraRadius 就会红。
 */
export const ZC_ICE_SLAM_PREFAB_SCALE = ZC_ICE_SLAM_RANGE_DIAMETER_PX / ZC_ICE_SLAM_VISIBLE_WIDTH;

/**
 * 帧数（美术交付 27 张，跳号 23 / 27）。模型算事件寿命用它，视图按实际加载数组换帧，
 * 两边必须同一个数；美术补帧/删帧只改这里，停帧下标也要复核。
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
 * 视图用的停顿秒数：优先取事件带来的数，取不到就从总时长反推。
 * 反推是必要的：iceSlamHoldSeconds 是可选字段，一旦没传到视图（老事件 / 回退），
 * 换帧代码整段不执行，prefab 烘焙的 197_00 只有 15% 内容，屏幕上是「圈里一小颗冰晶、一动不动」，零报错。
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
 * 这条特效路径是不是冰山陨落的序列帧壳。换帧判据用路径而不是 iceSlamHoldSeconds：
 * 路径是这条事件的建 prefab 真源，只要节点存在判据就成立；可选字段可能半路丢掉。
 */
export function zcIsIceSlamPrefabPath(path: string | null | undefined): boolean {
    return typeof path === 'string' && path === ZC_EFFECT_PATHS.iceSlam;
}

/**
 * 按事件已播秒数求当前帧。visible = false 表示还没开始 / 已播完（宿主关 sprite）。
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
