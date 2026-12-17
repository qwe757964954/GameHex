/**
 * 章节地图「云海」的**时间轴与演出曲线**（纯函数真源，零 `cc` 依赖）。
 *
 * 几何拼接那一套（平铺格点 / 贴边云 / 缺瓣变体 / 挡云多边形 / 面积积分）已随云海改用
 * `shaders/territory-cloud-sea` 全部删除 —— 雾的形状来自 `model/TerritoryCloudFogField`
 * 烘的密度场。本文件只留三件仍然需要精确控制的东西：
 *
 * · **解锁炸开环**：`cloud_dissolve_body_*` 序列帧的缩放 / 不透明度时间轴（{@link territoryCloudDissolveFrame}）；
 * · **全图通关镜头散场**：拉远 1.1s → 云海淡出 2s → 拉回 0.7s（{@link territoryCloudDollyZoom}）；
 * · **该演还是直接收**：{@link territoryCloudClearAction}。
 *
 * 🔴 这里刻意不引 `cc`：`quartOut` 在下面内联了一份（原来从 `cc.easing` 取，导致整个模块
 *    没法在 Node 里跑基准与单测，`npm run test:raw` 还得给它打 stub）。
 */

import { HEX_GRID_FACE_HEIGHT, HEX_GRID_FACE_WIDTH } from '../../../core/hex/HexGridLayout';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';
import type { TerritoryMapConfig } from '../model/TerritoryMapConfig';

/** 消散（炸开环）总时长（秒）。 */
export const TERRITORY_CLOUD_DISSOLVE_SECONDS = 0.75;

/** 云体「原样」保持全不透明的进度比例；之后缩小与淡出同一条进度一起走。 */
const TERRITORY_CLOUD_DISSOLVE_HOLD = 0.06;

/** 云体收尾倍率 —— 云自身缩到这一档（不是散成碎块）。 */
const TERRITORY_CLOUD_DISSOLVE_BODY_SCALE = 0.42;

/** 影子收尾倍率：云缩没了，地上的投影只会更小。 */
const TERRITORY_CLOUD_DISSOLVE_SHADOW_SCALE = 0.3;

/** 影子提前消失的进度，到该比例时影子已全透明（云还在缩，投影先没）。 */
const TERRITORY_CLOUD_DISSOLVE_SHADOW_GONE = 0.7;

/** 炸开环的起手倍率：约一格宽（格面 123 ÷ 云图 200 ≈ 0.6）。 */
const TERRITORY_CLOUD_DISSOLVE_BURST_START = 0.6;

/** 炸开环的收尾倍率（≈ 2.3 格宽 —— 扩出地块一圈才读得出"扩散"）。 */
const TERRITORY_CLOUD_DISSOLVE_BURST_END = 1.42;

/** 炸开环从该进度开始淡出（比云体晚灭：云先缩没，环再散尽）。 */
const TERRITORY_CLOUD_DISSOLVE_BURST_HOLD = 0.36;

/** 炸开环美术的视觉中心相对画布中心的偏移（美术像素，向上为正）。 */
export const TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y = 60;

/** 云的显示倍率（云体精灵按迷雾场尺寸铺满，炸开环仍按这一档基准缩放）。 */
export const TERRITORY_CLOUD_SCALE = 1;

/** 铺满层退场时长，与炸开环的消散时间相同（不带镜头的那一路）。 */
export const TERRITORY_CLOUD_FILL_FADE_SECONDS = TERRITORY_CLOUD_DISSOLVE_SECONDS;

/** 全解锁后云海散场的镜头分段：拉远 1.1 秒、淡出 2 秒、拉回 0.7 秒。 */
export const TERRITORY_CLOUD_DOLLY_OUT_SECONDS = 1.1;
export const TERRITORY_CLOUD_DOLLY_FADE_SECONDS = 2;
export const TERRITORY_CLOUD_DOLLY_IN_SECONDS = 0.7;

/** 拉远时给地图四周留的余量（0~1）。0.94 ⇒ 最长的那一边占满 94% 视口。 */
export const TERRITORY_CLOUD_DOLLY_FIT_MARGIN = 0.94;

/** 演出总时长（秒）；`elapsed >= 它` 就是收工，地图必须还原。 */
export function territoryCloudDollyTotalSeconds(): number {
    return TERRITORY_CLOUD_DOLLY_OUT_SECONDS
        + TERRITORY_CLOUD_DOLLY_FADE_SECONDS
        + TERRITORY_CLOUD_DOLLY_IN_SECONDS;
}

/** 演出已用时 → 镜头「拉远程度」（0 = 初始高度，1 = 整张图入画）。纯函数。 */
export function territoryCloudDollyZoom(seconds: number): number {
    const total = territoryCloudDollyTotalSeconds();
    if (!(seconds > 0) || !(seconds < total)) return 0;
    if (seconds < TERRITORY_CLOUD_DOLLY_OUT_SECONDS) {
        return easeOut(seconds / TERRITORY_CLOUD_DOLLY_OUT_SECONDS);
    }
    const backAt = TERRITORY_CLOUD_DOLLY_OUT_SECONDS + TERRITORY_CLOUD_DOLLY_FADE_SECONDS;
    if (seconds < backAt) return 1;
    return 1 - easeOut((seconds - backAt) / TERRITORY_CLOUD_DOLLY_IN_SECONDS);
}

/** 云海该不该开始淡 —— 拉远到位那一刻才起跑，否则玩家还没看清全图雾就淡一半了。 */
export function territoryCloudDollyFadeDue(seconds: number): boolean {
    return seconds >= TERRITORY_CLOUD_DOLLY_OUT_SECONDS;
}

/** 让「整张图入画」的内容层缩放（≤ 1，只缩小不放大）。 */
export function territoryCloudDollyFitScale(
    mapWidth: number,
    mapHeight: number,
    viewportWidth: number,
    viewportHeight: number,
): number {
    if (!Number.isFinite(mapWidth) || !Number.isFinite(mapHeight)) return 1;
    if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight)) return 1;
    if (!(mapWidth > 0) || !(mapHeight > 0)) return 1;
    if (!(viewportWidth > 0) || !(viewportHeight > 0)) return 1;
    const width = mapWidth + HEX_GRID_FACE_WIDTH;
    const height = mapHeight + HEX_GRID_FACE_HEIGHT;
    const fit = Math.min(viewportWidth / width, viewportHeight / height) * TERRITORY_CLOUD_DOLLY_FIT_MARGIN;
    if (!Number.isFinite(fit) || !(fit > 0)) return 1;
    return Math.min(1, fit);
}

/** 「这一章通关了 ⇒ 整片雾收掉」这一拍该做什么，见 {@link territoryCloudClearAction}。 */
export enum TerritoryCloudClearAction {
    None = 'none',
    Animate = 'animate',
    Instant = 'instant',
}

/** 判断通关时该散雾还是直接收掉。 */
export function territoryCloudClearAction(
    cleared: boolean,
    animate: boolean,
    resolved: boolean,
): TerritoryCloudClearAction {
    if (!cleared) return TerritoryCloudClearAction.None;
    if (resolved) return TerritoryCloudClearAction.None;
    return animate ? TerritoryCloudClearAction.Animate : TerritoryCloudClearAction.Instant;
}

/** 一个二维点（只在本文件与视图之间传递，不引 `cc`）。 */
export interface ITerritoryCloudPoint {
    readonly x: number;
    readonly y: number;
}

/** 消散某一帧的姿态。视图照着写节点，不再做二次换算。 */
export interface ITerritoryCloudDissolveFrame {
    /** 云体的缩放倍率（乘在这朵云的**基础倍率**上）。 */
    readonly scale: number;
    /** 云体不透明度（`1 → 0`，视图乘 255 取整）。 */
    readonly opacity: number;
    /** 影子的缩放比例（相对基础倍率）：比云体收得更小。 */
    readonly shadowScale: number;
    /** 影子的不透明度：比云体**更早**归零（云缩没了，地上的投影先没）。 */
    readonly shadowOpacity: number;
    /** 炸开环用第几帧（`0…frameCount-1`，序列 = `cloud_dissolve_body_*`）。 */
    readonly burstIndex: number;
    /** 炸开环的缩放（`BURST_START → BURST_END`，乘在基础倍率上）。 */
    readonly burstScale: number;
    /** 炸开环的不透明度（比云体晚灭 —— 云先缩没，环再散尽）。 */
    readonly burstOpacity: number;
}

/** 消散进度 → 这一帧的姿态；`null` = 已经散尽（该把环收掉了）。 */
export function territoryCloudDissolveFrame(
    seconds: number,
    frameCount: number,
    totalSeconds: number = TERRITORY_CLOUD_DISSOLVE_SECONDS,
): ITerritoryCloudDissolveFrame | null {
    if (!(frameCount > 0)) return null;
    const total = totalSeconds > 0 ? totalSeconds : 0;
    const hold = TERRITORY_CLOUD_DISSOLVE_HOLD;
    const bodyEnd = TERRITORY_CLOUD_DISSOLVE_BODY_SCALE;
    const shadowEnd = TERRITORY_CLOUD_DISSOLVE_SHADOW_SCALE;
    const shadowGone = TERRITORY_CLOUD_DISSOLVE_SHADOW_GONE;
    const burstStart = TERRITORY_CLOUD_DISSOLVE_BURST_START;
    const burstEnd = TERRITORY_CLOUD_DISSOLVE_BURST_END;
    const burstHold = TERRITORY_CLOUD_DISSOLVE_BURST_HOLD;
    // `!(seconds > 0)` 一次挡掉 NaN / 0 / 负数：NaN 的比较恒 false，正是想要的语义。
    if (!(seconds > 0)) {
        return {
            scale: 1,
            opacity: 1,
            shadowScale: 1,
            shadowOpacity: 1,
            burstIndex: 0,
            burstScale: burstStart,
            burstOpacity: 1,
        };
    }
    if (!(seconds < total)) return null;
    const t = seconds / total;
    // ---- 云体 / 影子：hold 之后同一条进度一起缩 + 淡（前段陡 = "快速"）----
    const shrink = t <= hold ? 0 : clamp01((t - hold) / (1 - hold));
    const eased = easeOut(shrink);
    const scale = 1 + (bodyEnd - 1) * eased;
    const opacity = 1 - eased;
    // 影子比云体收得更小、更早归零（云缩没了，地上不该还剩一团灰）。
    const shadowProgress = shadowGone > hold ? clamp01((t - hold) / (shadowGone - hold)) : shrink;
    const shadowEased = easeOut(shadowProgress);
    const shadowScale = 1 + (shadowEnd - 1) * shadowEased;
    const shadowFade = 1 - shadowEased;
    // ---- 炸开环：全程由小扩到大，帧号按总进度均分 ----
    const burstScale = burstStart + (burstEnd - burstStart) * easeOut(t);
    const burstOpacity = t <= burstHold ? 1 : 1 - clamp01((t - burstHold) / (1 - burstHold));
    const burstIndex = Math.min(frameCount - 1, Math.floor(t * frameCount));
    return {
        scale,
        opacity,
        shadowScale,
        shadowOpacity: shadowFade,
        burstIndex,
        burstScale,
        burstOpacity,
    };
}

/** 一朵云要盖在哪：只要格号与格心坐标（坐标 = 布局点，未加 `HEX_GRID_CONTENT_LIFT`）。 */
export interface ITerritoryCloudCell {
    readonly cellId: number;
    readonly x: number;
    readonly y: number;
}

/** 要盖云的格：`sites` + `randomSites.candidateCells`（+ 起始格）。 */
export function territoryCloudCells(
    map: Pick<TerritoryMapConfig, 'sites' | 'randomSites' | 'startCellId'>,
    points: ReadonlyMap<number, ITerritoryCloudPoint>,
): ITerritoryCloudCell[] {
    const out: ITerritoryCloudCell[] = [];
    const seen = new Set<number>();
    const add = (cellId: number): void => {
        if (seen.has(cellId)) return;
        const point = points.get(cellId);
        if (!point) return;
        seen.add(cellId);
        out.push({ cellId, x: point.x, y: point.y });
    };
    for (const site of map.sites) add(site.cellId);
    for (const cellId of map.randomSites?.candidateCells ?? []) add(cellId);
    add(map.startCellId);
    out.sort((a, b) => a.cellId - b.cellId);
    return out;
}

/** 缓出（快起慢收）：`x ∈ [0,1]`。与 `cc.easing.quartOut` 同一条曲线（内联是为了去掉 `cc` 依赖）。 */
function easeOut(x: number): number {
    const t = clamp01(x);
    const inverse = 1 - t;
    return 1 - inverse * inverse * inverse * inverse;
}