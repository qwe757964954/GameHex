import { easing } from 'cc';

/** 未解锁云的摆放、挡云间隔、云洞缩放与消散时间轴（纯函数）。 */

import {
    HEX_GRID_CONTENT_LIFT,
    HEX_GRID_FACE_HEIGHT,
    HEX_GRID_FACE_WIDTH,
    HEX_GRID_TILE_SIDE_HEIGHT,
    HEX_GRID_VIEW_COLUMN_SPACING,
    HEX_GRID_VIEW_ROW_SPACING,
    hexGridNeighborIds,
    hexGridViewPoint,
    type HexGridPoint,
} from '../../../core/hex/HexGridLayout';
import type { TerritoryMapConfig } from '../model/TerritoryMapConfig';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';

/** 消散总时长（秒）。 */
export const TERRITORY_CLOUD_DISSOLVE_SECONDS = 0.75;

/** 云体「原样」保持全不透明的进度比例；之后缩小与淡出同一条进度一起走。 */
export const TERRITORY_CLOUD_DISSOLVE_HOLD = 0.06;

/** 云体收尾倍率 —— 云自身缩到这一档（不是散成碎块）。 */
export const TERRITORY_CLOUD_DISSOLVE_BODY_SCALE = 0.42;

/** 影子收尾倍率：云缩没了，地上的投影只会更小。 */
export const TERRITORY_CLOUD_DISSOLVE_SHADOW_SCALE = 0.3;

/** 影子提前消失的进度，到该比例时影子已全透明（云还在缩，投影先没）。 */
export const TERRITORY_CLOUD_DISSOLVE_SHADOW_GONE = 0.7;

/** 炸开环的起手倍率：约一格宽（格面 123 ÷ 云图 200 ≈ 0.6）。 */
export const TERRITORY_CLOUD_DISSOLVE_BURST_START = 0.6;

/** 炸开环的收尾倍率（≈ 2.3 格宽 —— 扩出地块一圈才读得出"扩散"，再大就是整片云炸了）。 */
export const TERRITORY_CLOUD_DISSOLVE_BURST_END = 1.42;

/** 炸开环从该进度开始淡出（比云体晚灭：云先缩没，环再散尽）。 */
export const TERRITORY_CLOUD_DISSOLVE_BURST_HOLD = 0.36;

/** 炸开环美术的视觉中心相对画布中心的偏移（美术像素，向上为正）。 */
export const TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y = 60;

/** 云与地块轮廓之间的固定间隔（地图坐标像素）。 */
export const TERRITORY_CLOUD_KEEP_OUT_PX = 15;

/** 云的显示倍率（`1` = 美术原图 200×240 的 1:1）。 */
export const TERRITORY_CLOUD_SCALE = 1;

/** 云美术「视觉重心」相对画布中心的偏移（美术像素，向上为正）。 */
const TERRITORY_CLOUD_ART_CENTER_Y = 21.5;

/** 云节点相对「格面中心」的 y 偏移（地图像素）—— 必须按显示倍率算。 */
export function territoryCloudArtOffsetY(scale: number = TERRITORY_CLOUD_SCALE): number {
    const value = Number.isFinite(scale) ? scale : TERRITORY_CLOUD_SCALE;
    return -TERRITORY_CLOUD_ART_CENTER_Y * value;
}

/** 0 倍下的 y 偏移（= `territoryCloudArtOffsetY(TERRITORY_CLOUD_SCALE)`）。 */
export const TERRITORY_CLOUD_ART_OFFSET_Y = territoryCloudArtOffsetY(TERRITORY_CLOUD_SCALE);

/** 云体（alpha 主体，不含地面投影）的尺寸 —— 美术实测 `cloud_body_0` 的 `alpha > 40` 包围盒。 */
export const TERRITORY_CLOUD_BODY_WIDTH = 200;
export const TERRITORY_CLOUD_BODY_HEIGHT = 120;
/** 整朵云（云体 + 地面投影）的高度 —— 美术实测 `cloud_idle_0` 包围盒 `y = 0…197`。 */
export const TERRITORY_CLOUD_FULL_HEIGHT = 198;

/** 铺满层退场时长，与最后一朵真实云的消散时间相同。 */
export const TERRITORY_CLOUD_FILL_FADE_SECONDS = TERRITORY_CLOUD_DISSOLVE_SECONDS;

/** 全解锁后云雾散场的镜头分段：拉远 1.1 秒、淡出 2 秒、拉回 0.7 秒。 */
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

/** 铺满层该不该开始淡 —— 拉远到位那一刻才起跑，否则玩家还没看清全图雾就淡一半了。 */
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

/** 铺满层退场时间轴：已用时 → 不透明度（0~1）。纯函数，`easeOut`（快起慢收）⇒ */
export function territoryCloudFillOpacity(
    seconds: number,
    totalSeconds: number = TERRITORY_CLOUD_FILL_FADE_SECONDS,
): number {
    const total = totalSeconds > 0 ? totalSeconds : 0;
    // 与消散同一条挡脏参数的分界：`!(x > 0)` 一次吃掉 NaN / 0 / 负数。
    if (!(seconds > 0)) return 1;
    if (total <= 0) return 0;
    if (!(seconds < total)) return 0;
    return 1 - easeOut(seconds / total);
}

// ── 雾散的「扩散波」：靠近地块的先散、越远越慢 ──

/** 近端缩短多少（占整条时长的比例，`0~1`）：贴着地块的那朵只淡 `1 - 它`。 */
export const TERRITORY_CLOUD_FILL_WAVE_SPREAD = 0.45;

/** 远端推迟多少（占整条时长的比例，`0~1`）：最远那朵晚这么多秒才起淡。 */
export const TERRITORY_CLOUD_FILL_WAVE_STAGGER = 0.25;

/** 「这一朵雾离地块多远」→ 波次（`0` = 贴着地块、`1` = 最远的那朵）。纯函数。 */
export function territoryCloudFillWaveOrder(distance: number, maxDistance: number): number {
    if (!Number.isFinite(distance) || !Number.isFinite(maxDistance) || !(maxDistance > 0)) return 0;
    return clamp01(distance / maxDistance);
}

/** 一朵雾的淡出窗口（秒，相对**整条时间轴的起点**）。 */
export interface ITerritoryCloudFillWaveWindow {
    /** 晚多少秒起淡（近端 0）。 */
    readonly delay: number;
    /** 自己这条淡出曲线有多长（近端短、远端长）。 */
    readonly duration: number;
}

/** 波次 → 这一朵的淡出窗口（`[delay, delay + duration] ⊆ [0, 总时长]`）。纯函数。 */
export function territoryCloudFillWaveWindow(
    order: number,
    totalSeconds: number = TERRITORY_CLOUD_FILL_FADE_SECONDS,
): ITerritoryCloudFillWaveWindow {
    const total = Number.isFinite(totalSeconds) && totalSeconds > 0 ? totalSeconds : 0;
    const wave = clamp01(order);
    const delay = wave * TERRITORY_CLOUD_FILL_WAVE_STAGGER * total;
    const duration = total - delay - TERRITORY_CLOUD_FILL_WAVE_SPREAD * total * (1 - wave);
    // 窗长被脏参数（比如把两个手感参数配成 SPREAD + STAGGER > 1）压到非正 ⇒ 退回"整条一条曲线"。
    if (!(duration > 0)) return { delay: 0, duration: total };
    return { delay, duration };
}

/** 一朵雾在「整条时间轴已用时 `seconds`」时的不透明度（`0~1`）。纯函数。 */
export function territoryCloudFillWaveOpacity(
    seconds: number,
    order: number,
    totalSeconds: number = TERRITORY_CLOUD_FILL_FADE_SECONDS,
): number {
    const window = territoryCloudFillWaveWindow(order, totalSeconds);
    return territoryCloudFillOpacity(seconds - window.delay, window.duration);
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

/** 格面**六边形的 6 个顶点（相对格面中心，逆时针，y 向上）—— 只有"台面"，不含侧壁。 */
export function territoryFaceOutlinePoints(): ITerritoryCloudPoint[] {
    const hw = HEX_GRID_FACE_WIDTH / 2;
    const hh = HEX_GRID_FACE_HEIGHT / 2;
    const qw = HEX_GRID_FACE_WIDTH / 4;
    return [
        { x: hw, y: 0 },
        { x: qw, y: hh },
        { x: -qw, y: hh },
        { x: -hw, y: 0 },
        { x: -qw, y: -hh },
        { x: qw, y: -hh },
    ];
}

/** 地块可见轮廓的 6 个顶点（相对格面中心，逆时针，y 向上）。 */
export function territoryTileOutlinePoints(): ITerritoryCloudPoint[] {
    const hw = HEX_GRID_FACE_WIDTH / 2;
    const hh = HEX_GRID_FACE_HEIGHT / 2;
    const qw = HEX_GRID_FACE_WIDTH / 4;
    const bottom = -hh - HEX_GRID_TILE_SIDE_HEIGHT;
    return [
        { x: hw, y: 0 },
        { x: qw, y: hh },
        { x: -qw, y: hh },
        { x: -hw, y: 0 },
        { x: -qw, y: bottom },
        { x: qw, y: bottom },
    ];
}

/** 边 `a → b` 的**外法线**（逆时针多边形：`(dy, -dx)` 归一化）。 */
function edgeNormal(a: ITerritoryCloudPoint, b: ITerritoryCloudPoint): ITerritoryCloudPoint {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (!(length > 0)) return { x: 0, y: 0 };
    return { x: dy / length, y: -dx / length };
}

/** 地块可见轮廓向外平移 `inset` 像素后的 6 个顶点（相对格面中心，逆时针，y 向上）。 */
let cachedDefaultKeepOutPoints: readonly ITerritoryCloudPoint[] | null = null;

export function territoryCloudKeepOutPoints(
    inset: number = TERRITORY_CLOUD_KEEP_OUT_PX,
    outline: readonly ITerritoryCloudPoint[] = territoryTileOutlinePoints(),
): readonly ITerritoryCloudPoint[] {
    const isDefault = (inset === TERRITORY_CLOUD_KEEP_OUT_PX || inset === undefined)
        && (outline === undefined || outline.length === 6);
    if (isDefault && cachedDefaultKeepOutPoints) {
        return cachedDefaultKeepOutPoints;
    }
    const gap = Number.isFinite(inset) ? (inset > 0 ? inset : 0) : TERRITORY_CLOUD_KEEP_OUT_PX;
    const count = outline.length;
    const out: ITerritoryCloudPoint[] = [];
    for (let index = 0; index < count; index += 1) {
        const previous = outline[(index - 1 + count) % count];
        const current = outline[index];
        const next = outline[(index + 1) % count];
        const first = edgeNormal(previous, current);
        const second = edgeNormal(current, next);
        const denominator = 1 + (first.x * second.x + first.y * second.y);
        // 180° 反向的两条边（退化多边形）时分母为 0；此时退化成"沿法线直推"。
        const mx = denominator > 1e-6 ? (first.x + second.x) / denominator : first.x;
        const my = denominator > 1e-6 ? (first.y + second.y) / denominator : first.y;
        out.push({ x: current.x + mx * gap, y: current.y + my * gap });
    }
    if (isDefault) {
        cachedDefaultKeepOutPoints = Object.freeze(out);
    }
    return out;
}

/** 消散某一帧的姿态。视图照着写节点，不再做二次换算。 */
export interface ITerritoryCloudDissolveFrame {
    /** 云体的缩放倍率（乘在这朵云的**基础倍率**上：正常层 1.0、云洞 0.6）。 */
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

/** 缓出（快起慢收）：`x ∈ [0,1]`。"快速缩小"靠的就是前段陡。 */
/** 消散用的缓出：前段陡、后段缓（快进缓出）。 */
function easeOut(x: number): number {
    return easing.quartOut(clamp01(x));
}

/** 消散进度 → 这一帧的姿态；`null` = 已经散尽（该把云收掉了）。 */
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

// ── 「铺满整个背景」与「被地块包围的云洞」 ──

/** 云图的名义尺寸（美术原图 200×240）。 */
export const TERRITORY_CLOUD_ART_WIDTH = 200;
export const TERRITORY_CLOUD_ART_HEIGHT = 240;

// ── 这里**没有**任何"切片换算"，别再加回来 ──

/** 云洞内云朵额外的缩小倍率，乘在 TERRITORY_CLOUD_SCALE 上。 */
export const TERRITORY_CLOUD_POCKET_SCALE = 0.6;

/** 被地块包围的云洞最多按几格处理。 */
export const TERRITORY_CLOUD_POCKET_MAX_CELLS = 8;

/** 云与云的横向重叠下限（逻辑 px）。 */
export const TERRITORY_CLOUD_SLOT_OVERLAP_MIN = 70;

/** 云与云的横向重叠上限（逻辑 px）。见 {@link TERRITORY_CLOUD_SLOT_OVERLAP_MIN}。 */
export const TERRITORY_CLOUD_SLOT_OVERLAP_MAX = 82;

/** 云与云的横向重叠（逻辑 px，全片同一个值）。 */
export const TERRITORY_CLOUD_SLOT_OVERLAP = 76;

/** 行与行的纵向重叠下限（逻辑 px）。 */
export const TERRITORY_CLOUD_ROW_OVERLAP_MIN = 8;

/** 行与行的**纵向重叠**上限（逻辑 px）。见 {@link TERRITORY_CLOUD_ROW_OVERLAP_MIN}。 */
export const TERRITORY_CLOUD_ROW_OVERLAP_MAX = 24;

/** 行与行的纵向重叠（逻辑 px，全片同一个值）。 */
export const TERRITORY_CLOUD_ROW_OVERLAP = 16;

/** 菱形收口时允许装饰云比「地块实际需要的宽度」多出的列数。 */
export const TERRITORY_CLOUD_DIAMOND_RING_COLUMNS = 1;

/** 隔列上下错开**的量（占一个行距的比例）。0 = 不交错，0.5 = 错开半个行距。 */
export const TERRITORY_CLOUD_COLUMN_STAGGER = 0.5;

/** 云体边缘允许压过已解锁地块格心的最大深度（逻辑 px）。 */
export const TERRITORY_CLOUD_KISS_PX = 16;

/** 认领判据的宽容量（逻辑 px）：格心离云体边缘这么近，也算"这格已经被云盖住了"。 */
export const TERRITORY_CLOUD_CLAIM_SLACK_PX = 2;

/** 兜底云允许压进已解锁格心的上限（px）；超过就不补这一朵。 */
export const TERRITORY_CLOUD_FALLBACK_KISS_PX = 24;

/**
 * 预告格（`previewCells`）额外要的「云块整块让开」距离（px）。
 *
 * 已解锁格只用 {@link TERRITORY_CLOUD_KISS_PX} 卡「云体边缘别压进格心太深」——
 * 云块 200×120 比格面 123×90 大一圈，所以地形露出来之后外圈那层云仍然贴得很紧
 * （镜头里读成「这一片还在雾里」）。预告是「先把这一片给你看」，外观要**和已解锁区
 * 一样干净** ⇒ 预告格按 {@link TERRITORY_CLOUD_KEEP_OUT_PX}「地块轮廓外扩」这条既有
 * 口径**严格执行**：云块矩形一碰这个框就整朵不铺（不是换变体图，是这一朵不要）。
 */
export const TERRITORY_CLOUD_PREVIEW_KEEP_OUT_PX = TERRITORY_CLOUD_KEEP_OUT_PX;

// ── 压在已解锁地块上的云块要「让位」—— 换成缺一侧的变体图 ──

/** 变体总数（含 0 = 完整云体）。 */
export const TERRITORY_CLOUD_BLOCK_VARIANTS = 5;

/** 重叠侧 → 变体下标（见上表；**反侧**映射，不是笔误）。 */
export const TERRITORY_CLOUD_BLOCK_VARIANT_BY_SIDE = {
    top: 2,
    right: 3,
    bottom: 1,
    left: 4,
} as const;

export type TerritoryCloudCoverSide = keyof typeof TERRITORY_CLOUD_BLOCK_VARIANT_BY_SIDE;

/** 多侧同时最大时的优先级（用户口径：上 → 右 → 下 → 左）。 */
export const TERRITORY_CLOUD_COVER_SIDE_PRIORITY: readonly TerritoryCloudCoverSide[] =
    ['top', 'right', 'bottom', 'left'] as const;

/** 四张让位变体各自从哪一边、削掉多厚 */
export const TERRITORY_CLOUD_VARIANT_CULL_EDGE = {
    1: { side: 'top', thickness: 16 },
    2: { side: 'bottom', thickness: 15 },
    3: { side: 'left', thickness: 51 },
    4: { side: 'right', thickness: 53 },
} as const;

/** 「换一个方向削」值不值得：削掉的这条边必须至少盖住地块面积的这个比例。 */
export const TERRITORY_CLOUD_VARIANT_SWITCH_MIN_RATIO = 0.15;

/** 「压住了」的面积门槛：盖住地块面积的这个比例就算（含等于）。 */
export const TERRITORY_CLOUD_BLOCK_COVER_RATIO = 0.25;

/** 一朵云 `(x, y)`（节点坐标系，未加 {@link territoryCloudArtOffsetY}）的可视矩形 */
export function territoryCloudBlockVariant(
    cloud: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    revealed: readonly ITerritoryCloudPoint[] | null | undefined,
    tileWidth: number = HEX_GRID_FACE_WIDTH,
    tileHeight: number = HEX_GRID_FACE_HEIGHT,
): number {
    if (!revealed || revealed.length === 0) return 0;
    const halfW = Number(cloud.width) / 2;
    const halfH = Number(cloud.height) / 2;
    const tileW = Number(tileWidth);
    const tileH = Number(tileHeight);
    if (!Number.isFinite(halfW) || !Number.isFinite(halfH)) return 0;
    if (!(halfW > 0) || !(halfH > 0)) return 0;
    if (!(tileW > 0) || !(tileH > 0)) return 0;
    const tileArea = tileW * tileH;
    const halfTileW = tileW / 2;
    const halfTileH = tileH / 2;
    const cloudLeft = Number(cloud.x) - halfW;
    const cloudRight = Number(cloud.x) + halfW;
    const cloudBottom = Number(cloud.y) - halfH;
    const cloudTop = Number(cloud.y) + halfH;
    if (!Number.isFinite(cloudLeft) || !Number.isFinite(cloudTop)) return 0;

    let bestRatio = 0;
    let bestCovered = -1;
    let bestSide: TerritoryCloudCoverSide = 'top';
    let bestCell: ITerritoryCloudPoint | null = null;
    for (const cell of revealed) {
        if (!cell) continue;
        const left = Math.max(cloudLeft, cell.x - halfTileW);
        const right = Math.min(cloudRight, cell.x + halfTileW);
        if (!(right > left)) continue;
        const bottom = Math.max(cloudBottom, cell.y - halfTileH);
        const top = Math.min(cloudTop, cell.y + halfTileH);
        if (!(top > bottom)) continue;
        const width = right - left;
        const height = top - bottom;
        const ratio = (width * height) / tileArea;
        if (!(ratio >= TERRITORY_CLOUD_BLOCK_COVER_RATIO)) continue;
        // 并列不比（严格大于）⇒ 靠前的格赢；跨格也按比例严格大于才替换。
        if (!(ratio > bestRatio)) continue;
        // 以地块中心为界劈四块；四块的理论上限都是半个地块面积 ⇒ 直接比面积。
        const areas: Record<TerritoryCloudCoverSide, number> = {
            top: width * Math.max(0, top - cell.y),
            right: height * Math.max(0, right - cell.x),
            bottom: width * Math.max(0, cell.y - bottom),
            left: height * Math.max(0, cell.x - left),
        };
        let side: TerritoryCloudCoverSide = TERRITORY_CLOUD_COVER_SIDE_PRIORITY[0];
        let covered = areas[side];
        for (let index = 1; index < TERRITORY_CLOUD_COVER_SIDE_PRIORITY.length; index += 1) {
            const candidate = TERRITORY_CLOUD_COVER_SIDE_PRIORITY[index];
            if (!(areas[candidate] > covered)) continue;
            side = candidate;
            covered = areas[candidate];
        }
        bestRatio = ratio;
        bestCovered = covered;
        bestSide = side;
        bestCell = cell;
    }
    if (bestCovered < 0 || !bestCell) return 0;
    // 方位只决定兜底（四张都露不出东西时用它）
    return territoryCloudBestVariant(cloud, bestCell, tileW, tileH,
        TERRITORY_CLOUD_BLOCK_VARIANT_BY_SIDE[bestSide]);
}

/** 一张变体换上去以后，能被它削掉的、落在地块上的面积（地图像素²）。 */
function territoryCloudCullGain(
    cloud: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    cell: ITerritoryCloudPoint,
    tileW: number,
    tileH: number,
    edge: { readonly side: TerritoryCloudCoverSide; readonly thickness: number },
): number {
    const width = Number(cloud.width);
    const height = Number(cloud.height);
    if (!(width > 0) || !(height > 0)) return 0;
    // 缺口厚度是 200×120 云体里的美术像素 ⇒ 按显示倍率换算。
    const scale = width / TERRITORY_CLOUD_BODY_WIDTH;
    const thickness = edge.thickness * scale;
    const halfW = width / 2;
    const halfH = height / 2;
    const cloudLeft = Number(cloud.x) - halfW;
    const cloudRight = Number(cloud.x) + halfW;
    const cloudBottom = Number(cloud.y) - halfH;
    const cloudTop = Number(cloud.y) + halfH;
    let left = cloudLeft;
    let right = cloudRight;
    let bottom = cloudBottom;
    let top = cloudTop;
    switch (edge.side) {
        case 'top': bottom = cloudTop - thickness; break;
        case 'bottom': top = cloudBottom + thickness; break;
        case 'left': right = cloudLeft + thickness; break;
        default: left = cloudRight - thickness; break;
    }
    const intersectLeft = Math.max(left, Number(cell.x) - tileW / 2);
    const intersectRight = Math.min(right, Number(cell.x) + tileW / 2);
    if (!(intersectRight > intersectLeft)) return 0;
    const intersectBottom = Math.max(bottom, Number(cell.y) - tileH / 2);
    const intersectTop = Math.min(top, Number(cell.y) + tileH / 2);
    if (!(intersectTop > intersectBottom)) return 0;
    return (intersectRight - intersectLeft) * (intersectTop - intersectBottom);
}

/** 在四张变体里挑换完以后压住地块最少的那张（严格大于才换 ⇒ 并列保留兜底）。 */
function territoryCloudBestVariant(
    cloud: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    cell: ITerritoryCloudPoint,
    tileW: number,
    tileH: number,
    fallback: number,
): number {
    const fallbackEdge = TERRITORY_CLOUD_VARIANT_CULL_EDGE[fallback as 1 | 2 | 3 | 4];
    const minGain = tileW * tileH * TERRITORY_CLOUD_VARIANT_SWITCH_MIN_RATIO;
    let best = fallback;
    let bestGain = minGain;
    if (fallbackEdge) {
        bestGain = Math.max(bestGain, territoryCloudCullGain(cloud, cell, tileW, tileH, fallbackEdge));
    }
    for (const variant of [1, 2, 3, 4] as const) {
        const gain = territoryCloudCullGain(cloud, cell, tileW, tileH,
            TERRITORY_CLOUD_VARIANT_CULL_EDGE[variant]);
        if (!(gain > bestGain)) continue;
        bestGain = gain;
        best = variant;
    }
    return best;
}

/** 「压在已解锁地块上」判定要用的格心（升序）。 */
function revealedCoverCells(
    revealPoints: ReadonlyMap<number, ITerritoryCloudPoint> | null | undefined,
    revealed: ReadonlySet<number>,
    cells: readonly { readonly id: number; readonly x: number; readonly y: number; readonly hidden: boolean }[],
): ITerritoryCloudPoint[] {
    if (!revealPoints || revealPoints.size === 0) {
        const out: ITerritoryCloudPoint[] = [];
        for (const cell of cells) {
            if (!cell.hidden) out.push({ x: cell.x, y: cell.y });
        }
        return out;
    }
    const ids: number[] = [];
    for (const cellId of revealed) {
        if (revealPoints.has(cellId)) ids.push(cellId);
    }
    ids.sort((a, b) => a - b);
    const out: ITerritoryCloudPoint[] = [];
    for (const cellId of ids) {
        const point = revealPoints.get(cellId);
        if (!point) continue;
        const x = Number(point.x);
        const y = Number(point.y) + HEX_GRID_CONTENT_LIFT;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        out.push({ x, y });
    }
    return out;
}

/** 一朵云块（平铺结果）。 */
export interface ITerritoryCloudSlot {
    /** 平铺列号（与 {@link row} 组成稳定 key，供视图差量复用节点；同格重复时由视图加序号）。 */
    readonly column: number;
    /** 平铺排号。 */
    readonly row: number;
    readonly x: number;
    readonly y: number;
    /** 这一朵压住的**未解锁**格（升序）。空数组 = 未解锁区边缘「多出来的那一朵」。 */
    readonly cells: readonly number[];
    /** 该换成哪张变体图：`0` = 完整云体（`cloud_body_0` + 独立影子），`1..4` = `cloud_idle_1..4`。 */
    readonly variant: number;
    /** 是不是兜底云（平铺挑不出干净位置、最后补的那一朵）。 */
    readonly fallback?: boolean;
}

/** 云块平铺：只铺未解锁的地块（+ 贴着地块的那一圈装饰云），白云之间轻微重叠。 */
export function territoryCloudSlots(
    points: ReadonlyMap<number, ITerritoryCloudPoint> | null | undefined,
    revealed: ReadonlySet<number>,
    scale: number = TERRITORY_CLOUD_SCALE,
    pockets: readonly number[] = [],
    revealPoints: ReadonlyMap<number, ITerritoryCloudPoint> | null | undefined = null,
    /**
     * 当前**由预告披露**的格（`ITerritoryMapRenderInput.previewCells`）。
     *
     * 这些格的云要整朵让开（见 `TERRITORY_CLOUD_PREVIEW_KEEP_OUT_PX`）：不传 = 与非预告格
     * 同口径，老章节 / 老用例的铺法一字不变。
     */
    previewCells: ReadonlySet<number> | null | undefined = null,
): ITerritoryCloudSlot[] {
    const out: ITerritoryCloudSlot[] = [];
    if (!points || points.size === 0) return out;
    const s = Number.isFinite(scale) && scale > 0 ? scale : TERRITORY_CLOUD_SCALE;
    const tileW = TERRITORY_CLOUD_BODY_WIDTH * s;
    const tileH = TERRITORY_CLOUD_BODY_HEIGHT * s;
    if (!(tileW > 0) || !(tileH > 0)) return out;

    const cells: { id: number; x: number; y: number; hidden: boolean }[] = [];
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let hiddenCount = 0;
    for (const [cellId, point] of points) {
        if (!point) continue;
        const x = Number(point.x);
        // 与 `TerritoryCloudView.startDissolve` 同口径：`point.y` 是格根，云重心落在**格面中心**。
        const y = Number(point.y) + HEX_GRID_CONTENT_LIFT;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const hidden = !revealed.has(cellId);
        if (hidden) hiddenCount += 1;
        cells.push({ id: cellId, x, y, hidden });
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
    }
    // 地块全解锁 ⇒ 一朵都不铺（收工后还要留着云就是"全解锁后还挂着一圈雾"）。
    if (hiddenCount === 0) return out;
    cells.sort((a, b) => a.id - b.id);

    // 已解锁格心（升序）—— 兜底云落点用这一份（只看云格自己）。
    const revealedCells = cells.filter((cell) => !cell.hidden);
    // 「压在已解锁地块上 ⇒ 换变体图」用更宽的那一份：页面注入了全量格网时连
    const coverCells = revealedCoverCells(revealPoints, revealed, cells);

    const halfW = tileW / 2;
    const halfH = tileH / 2;
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    // 四周各外扩一朵：边缘那圈「完整的云」就从这里来（不外扩就只有被裁掉半个的云）。
    const spanX = (maxX - minX) + tileW * 2;
    const spanY = (maxY - minY) + tileH * 2;
    // 等距格的步长（第八轮）：重叠量**全片恒定**，不再逐列逐排摇。
    const stepX = tileW - TERRITORY_CLOUD_SLOT_OVERLAP;
    const stepY = tileH - TERRITORY_CLOUD_ROW_OVERLAP;
    // 隔列上下错开的量（第九轮）：0.5 ⇒ 相邻两列错开半个行距，一列"上下两朵之间那道横缝"
    const stagger = stepY * TERRITORY_CLOUD_COLUMN_STAGGER;
    const columns = Math.max(1, Math.ceil(spanX / stepX) + 1);
    // 奇数列整体上移半个行距 ⇒ 顶部要多留一排，否则上移那列铺不到最上面。
    const rows = Math.max(1, Math.ceil(spanY / stepY) + 1 + (stagger > 0 ? 1 : 0));
    const offsetY = territoryCloudArtOffsetY(s);
    // 边缘那朵的判据：中心离最近未解锁格不超过一朵宽的 0.75。
    const ringReach = tileW * 0.75;
    const slack = TERRITORY_CLOUD_CLAIM_SLACK_PX;

    // 预告格的「禁铺框」：格面矩形外扩 15px。云块矩形碰进来 ⇒ 这一朵整朵不铺。
    // 格心优先取注入的全量格网（预告格可能不在 `cloudCells` 里，`chapter_02` 起就是这样）。
    const previewRejects: { x: number; y: number }[] = [];
    if (previewCells && previewCells.size > 0) {
        const source = revealPoints ?? points;
        for (const cellId of previewCells) {
            if (!revealed.has(cellId)) continue;
            const point = source?.get(cellId);
            if (!point) continue;
            const x = Number(point.x);
            const y = Number(point.y) + HEX_GRID_CONTENT_LIFT;
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
            previewRejects.push({ x, y });
        }
    }
    const previewHalfW = HEX_GRID_FACE_WIDTH / 2 + TERRITORY_CLOUD_PREVIEW_KEEP_OUT_PX;
    const previewHalfH = HEX_GRID_FACE_HEIGHT / 2 + TERRITORY_CLOUD_PREVIEW_KEEP_OUT_PX;
    /** 这一朵落在这里会不会碰到预告格（碰了就不铺 —— 预告区要和已解锁区一样干净）。 */
    const touchesPreview = (x: number, y: number): boolean => {
        for (let i = 0; i < previewRejects.length; i += 1) {
            const cell = previewRejects[i];
            if (Math.abs(cell.x - x) < halfW + previewHalfW
                && Math.abs(cell.y - y) < halfH + previewHalfH) return true;
        }
        return false;
    };

    // 相位全片唯一（第八轮）：横向整片居中 ⇒ 每列 x 完全相等、上下成竖列。
    const startX = centerX - ((columns - 1) * stepX) / 2;
    // 纵向沿用老锚点（最下一排压在包围盒外半个云高）：兜底云落点与用例都按它对齐。
    const startY = centerY - spanY / 2 + halfH;
    const columnX = (column: number): number => startX + column * stepX;
    /** 第 `column` 列第 `row` 排的云中心 y —— **奇数列整体上移 `stagger`**。 */
    const columnY = (column: number, row: number): number =>
        startY + row * stepY + (column % 2 === 1 ? stagger : 0);

    // 于是「地块本身是菱形」的章（`chapter_01`）边缘被抹直，「不规则的一坨」的章
    const columnMiddle = (columns - 1) / 2;
    let limitMiddle = 0;
    for (const cell of cells) {
        if (!cell.hidden) continue;
        const lo = Math.ceil((cell.x - halfW - slack - startX) / stepX);
        const hi = Math.floor((cell.x + halfW + slack - startX) / stepX);
        limitMiddle = Math.max(limitMiddle, columnMiddle - lo, hi - columnMiddle);
    }
    limitMiddle = Math.min(Math.max(limitMiddle, 0), columnMiddle);
    const ringColumns = TERRITORY_CLOUD_DIAMOND_RING_COLUMNS;
    /** 收口半宽按**云的高度**算（不按排数）：奇数列上移半行之后"第几排"已经不是一个 y 了。 */
    const verticalHalf = Math.max(1, spanY / 2);
    /** 落在这个 y 上的装饰云允许的菱形半宽（列数）：过中心最宽，往上下两端线性收到 0。 */
    const limitOf = (y: number): number =>
        Math.min(limitMiddle + ringColumns, columnMiddle)
        * Math.max(0, 1 - Math.abs(y - centerY) / verticalHalf);

    const claimed = new Set<number>();
    /** 这一朵要不要换成「缺一侧」的变体图。 */
    const variantAt = (x: number, y: number): number =>
        territoryCloudBlockVariant({ x, y, width: tileW, height: tileH }, coverCells);
    // 逐列记下落点 y（升序）—— 兜底云要回到格点上，别悬在两朵之间。
    const columnYs: number[][] = [];

    // 一个格点值不值得铺：认领了几格 / 有没有压到已解锁格 / 离最近一朵未解锁格多远。
    const evaluate = (x: number, y: number): {
        covered: number[];
        buries: boolean;
        nearestSq: number;
    } => {
        const covered: number[] = [];
        let buries = false;
        let nearestSq = Number.POSITIVE_INFINITY;
        // 预告格是**整朵让开**（不是"别压太深"）：碰框就当真 · 这格点不铺。
        if (touchesPreview(x, y)) buries = true;
        // 两条口径分开算（2026-11-27 第三轮第 1 条）
        for (const cell of cells) {
            const dx = Math.abs(cell.x - x);
            const dy = Math.abs(cell.y - y);
            if (!cell.hidden) {
                if (Math.min(halfW - dx, halfH - dy) > TERRITORY_CLOUD_KISS_PX) buries = true;
                continue;
            }
            if (dx <= halfW + slack && dy <= halfH + slack) covered.push(cell.id);
            const distanceSq = dx * dx + dy * dy;
            if (distanceSq < nearestSq) nearestSq = distanceSq;
        }
        return { covered, buries, nearestSq };
    };
    const ringReachSq = ringReach * ringReach;

    for (let column = 0; column < columns; column += 1) {
        const x = columnX(column);
        const ys: number[] = [];
        columnYs.push(ys);

        // ① 先扫一遍：这一列"认领云"从第几排铺到第几排。
        const infos: { y: number; row: number; covered: number[]; buries: boolean; nearestSq: number }[] = [];
        let columnFirst = Number.POSITIVE_INFINITY;
        let columnLast = Number.NEGATIVE_INFINITY;
        for (let row = 0; row < rows; row += 1) {
            const y = columnY(column, row);
            const info = evaluate(x, y);
            infos.push({ y, row, ...info });
            if (info.buries || info.covered.length === 0) continue;
            if (row < columnFirst) columnFirst = row;
            if (row > columnLast) columnLast = row;
        }

        // 这一列认领云的跨度之内属于"补洞"（不许在雾里留缺口），跨度之外才由菱形半宽收口。
        for (const info of infos) {
            if (info.buries) continue;
            if (info.covered.length > 0) {
                out.push({
                    column,
                    row: info.row,
                    x,
                    y: info.y + offsetY,
                    cells: info.covered,
                    variant: variantAt(x, info.y),
                });
                ys.push(info.y);
                for (const cellId of info.covered) claimed.add(cellId);
                continue;
            }
            // 「可以稍微多几块出来」：一格都没压住、但贴着未解锁地块 ⇒ 留作装饰云。
            if (!(info.nearestSq <= ringReachSq)) continue;
            const outside = info.row < columnFirst || info.row > columnLast;
            // `|列 − 中间列| × 步长 === |x − 包围盒中心|` ⇒ 收口判据直接用 x，不必再算列号。
            if (outside && Math.abs(x - centerX) / stepX > limitOf(info.y)) continue;
            // 装饰云一样会让位：前沿那一圈大半是一格没压住、却实实在在盖在已解锁地块上的。
            out.push({
                column,
                row: info.row,
                x,
                y: info.y + offsetY,
                cells: [],
                variant: variantAt(x, info.y),
            });
            ys.push(info.y);
        }
        ys.sort((a, b) => a - b);
    }

    // 兜底：被已解锁地块围住的未解锁格，上面一条都挑不出「干净位置」⇒ 最后补一朵。
    const pocketSet = new Set(pockets);
    /** 一朵云落在 `(x, y)` 时**压进已解锁格心的最深处**（px；0 = 没压到）。 */
    const depthIntoRevealed = (x: number, y: number): number => {
        let worst = 0;
        for (const other of revealedCells) {
            const depth = Math.min(halfW - Math.abs(other.x - x), halfH - Math.abs(other.y - y));
            if (depth > worst) worst = depth;
        }
        return worst;
    };
    /** 一朵云落在 `(x, y)` 时压住的未解锁格（与上面认领同口径）。 */
    const coveredAt = (x: number, y: number): number[] => {
        const hit: number[] = [];
        for (const other of cells) {
            if (!other.hidden) continue;
            if (Math.abs(other.x - x) > halfW + TERRITORY_CLOUD_CLAIM_SLACK_PX) continue;
            if (Math.abs(other.y - y) > halfH + TERRITORY_CLOUD_CLAIM_SLACK_PX) continue;
            hit.push(other.id);
        }
        return hit;
    };
    for (const cell of cells) {
        if (!cell.hidden || claimed.has(cell.id) || pocketSet.has(cell.id)) continue;
        // 候选：格心落在哪一格点附近，就试那一格点 ±1 列 × ±1 排（共 9 个）。
        const homeColumn = Math.round((cell.x - startX) / stepX);
        let bestX = cell.x;
        let bestY = cell.y;
        let bestOver = Number.POSITIVE_INFINITY;    // 压超 KISS 多少（0 = 只擦边，可接受）
        let bestGapLoss = Number.POSITIVE_INFINITY; // 和同列邻居叠多少（0 = 没叠）
        let bestOffset = Number.POSITIVE_INFINITY;  // 离格心多远
        for (let step = -1; step <= 1; step += 1) {
            const column = homeColumn + step;
            if (column < 0 || column >= columns) continue;
            const x = columnX(column);
            if (Math.abs(x - cell.x) > halfW + 1e-6) continue;
            const shift = column % 2 === 1 ? stagger : 0;
            const homeRow = Math.round((cell.y - startY - shift) / stepY);
            for (let offsetRow = -1; offsetRow <= 1; offsetRow += 1) {
                const row = homeRow + offsetRow;
                if (row < 0 || row >= rows) continue;
                const y = columnY(column, row);
                if (Math.abs(y - cell.y) > halfH + 1e-6) continue;
                const over = touchesPreview(x, y)
                    // 碰预告格的落点一律当「压得最深」⇒ 有干净位置时绝不选它；
                    // 全都碰（这一格就在预告格边上）⇒ 这一段下面按 `FALLBACK_KISS` 直接跳过，
                    // 宁可这一格暂时没云，也不让它把那片预告地形糊掉。
                    ? Number.POSITIVE_INFINITY
                    : Math.max(0, depthIntoRevealed(x, y) - TERRITORY_CLOUD_KISS_PX);
                let gapLoss = 0;
                for (const other of columnYs[column]) {
                    const overlap = stepY - Math.abs(other - y);
                    if (overlap > gapLoss) gapLoss = overlap;
                }
                const offset = Math.abs(x - cell.x) + Math.abs(y - cell.y);
                // 字典序取最优：先看「压没压到已解锁格」（KISS 以内都算没压），再看叠不叠，最后看离格心多远。
                const better = over < bestOver - 1e-9
                    || (Math.abs(over - bestOver) <= 1e-9 && gapLoss < bestGapLoss - 1e-9)
                    || (Math.abs(over - bestOver) <= 1e-9 && Math.abs(gapLoss - bestGapLoss) <= 1e-9
                        && offset < bestOffset - 1e-9);
                if (!better) continue;
                bestOver = over;
                bestGapLoss = gapLoss;
                bestOffset = offset;
                bestX = x;
                bestY = y;
            }
        }
        // 连「最浅」都深过上限 ⇒ 这一格干脆不补（见 FALLBACK_KISS 常量）。
        if (bestOver > TERRITORY_CLOUD_FALLBACK_KISS_PX - TERRITORY_CLOUD_KISS_PX) continue;
        const hit = coveredAt(bestX, bestY);
        const fallbackColumn = Math.round((bestX - startX) / stepX);
        const fallbackRow = Math.round(
            (bestY - (startY + (fallbackColumn % 2 === 1 ? stagger : 0))) / stepY,
        );
        out.push({
            column: fallbackColumn,
            row: fallbackRow,
            x: bestX,
            y: bestY + offsetY,
            cells: hit.length > 0 ? hit : [cell.id],
            variant: variantAt(bestX, bestY),
            fallback: true,
        });
        for (const cellId of hit) claimed.add(cellId);
        claimed.add(cell.id);
        // 补进来的这朵也要占位，免得同一个空档里再插一朵。
        const home = columnYs[Math.round((bestX - startX) / stepX)];
        if (home) {
            home.push(bestY);
            home.sort((a, b) => a - b);
        }
    }
    return out;
}

/** 铺满内容层要补的虚拟云格点，包括格网内没有内容的空格。 */
export function territoryCloudFillPoints(
    rows: number,
    columns: number,
    width: number,
    height: number,
    occupied?: ReadonlySet<number>,
): ITerritoryCloudPoint[] {
    const out: ITerritoryCloudPoint[] = [];
    if (!(rows > 0) || !(columns > 0) || !(width > 0) || !(height > 0)) return out;
    const halfW = (TERRITORY_CLOUD_ART_WIDTH * TERRITORY_CLOUD_SCALE) / 2;
    const halfH = (TERRITORY_CLOUD_ART_HEIGHT * TERRITORY_CLOUD_SCALE) / 2;
    const centerCol = (columns - 1) / 2;
    const centerRow = (rows - 1) / 2;
    // 行列号范围：先按"云的包围盒要碰到矩形"反推，再多留 1 圈（多余的由下面的相交判定筛掉）。
    const columnStart = Math.floor((-width / 2 - halfW) / HEX_GRID_VIEW_COLUMN_SPACING + centerCol) - 1;
    const columnEnd = Math.ceil((width / 2 + halfW) / HEX_GRID_VIEW_COLUMN_SPACING + centerCol) + 1;
    const rowStart = Math.floor(centerRow - (height / 2 + halfH) / HEX_GRID_VIEW_ROW_SPACING) - 1;
    const rowEnd = Math.ceil(centerRow + (height / 2 + halfH) / HEX_GRID_VIEW_ROW_SPACING) + 1;
    for (let column = columnStart; column <= columnEnd; column += 1) {
        for (let row = rowStart; row <= rowEnd; row += 1) {
            // 真实云层已经盖过的格由 `sync` 那一套负责（要消散、要判解锁），这里不重复放。
            if (row >= 0 && row < rows && column >= 0 && column < columns) {
                const cellId = row * columns + column;
                if (occupied?.has(cellId)) continue;
            }
            const point = hexGridViewPoint(row, column, rows, columns);
            if (Math.abs(point.x) - halfW > width / 2) continue;
            if (Math.abs(point.y) - halfH > height / 2) continue;
            out.push({ x: point.x, y: point.y });
        }
    }
    return out;
}

/** 「被地块包围」的未解锁格（岛屿内部的小洞）。 */
export function territoryCloudPocketCells(
    rows: number,
    columns: number,
    revealed: ReadonlySet<number>,
    maxCells: number = TERRITORY_CLOUD_POCKET_MAX_CELLS,
): number[] {
    const total = rows * columns;
    if (!Number.isInteger(total) || total <= 0) return [];
    const cap = Number.isFinite(maxCells) && maxCells > 0 ? maxCells : TERRITORY_CLOUD_POCKET_MAX_CELLS;
    const exposed = new Set<number>();
    const stack: number[] = [];
    // ① 边缘的未解锁格 = 必然通到外面。
    for (let cellId = 0; cellId < total; cellId += 1) {
        if (revealed.has(cellId)) continue;
        const row = Math.floor(cellId / columns);
        const column = cellId % columns;
        if (row !== 0 && row !== rows - 1 && column !== 0 && column !== columns - 1) continue;
        exposed.add(cellId);
        stack.push(cellId);
    }
    // ② 顺着未解锁格灌，能到边缘的都算"外围雾"。
    while (stack.length) {
        const cellId = stack.pop();
        for (const neighbor of hexGridNeighborIds(cellId, rows, columns)) {
            if (revealed.has(neighbor) || exposed.has(neighbor)) continue;
            exposed.add(neighbor);
            stack.push(neighbor);
        }
    }
    // ③ 剩下的未解锁格就是洞；按连通块分组，超过封顶的整块丢掉。
    const pockets: number[] = [];
    const visited = new Set<number>();
    for (let cellId = 0; cellId < total; cellId += 1) {
        if (revealed.has(cellId) || exposed.has(cellId) || visited.has(cellId)) continue;
        const component: number[] = [];
        const queue: number[] = [cellId];
        visited.add(cellId);
        while (queue.length) {
            const id = queue.pop();
            component.push(id);
            for (const neighbor of hexGridNeighborIds(id, rows, columns)) {
                if (revealed.has(neighbor) || exposed.has(neighbor) || visited.has(neighbor)) continue;
                visited.add(neighbor);
                queue.push(neighbor);
            }
        }
        if (component.length > cap) continue;
        for (const id of component) pockets.push(id);
    }
    pockets.sort((a, b) => a - b);
    return pockets;
}

/** 要盖云的格：`sites` + `randomSites.candidateCells`（+ 起始格）。 */
export function territoryCloudCells(
    map: Pick<TerritoryMapConfig, 'sites' | 'randomSites' | 'startCellId'>,
    points: ReadonlyMap<number, HexGridPoint>,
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
