import { easing } from 'cc';

/**
 * 未解锁云的摆放、挡云间隔、云洞缩放与消散时间轴（纯函数）。
 *
 * 待机用 `cloud_body_0` 与 `cloud_shadow_0` 两张同画布图，运行时不切 rect；
 * 解锁时按四段消散：整朵膨胀、裂壳、碎块炸开上飘、淡出。
 * 遮挡采用地块轮廓外扩 15px 的反向遮罩，云洞不裁剪，仅略微缩小。
 */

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

/**
 * 消散总时长（秒）。
 *
 * 2026-11-30 第五轮：0.5 → 0.42（当时的诉求只有「快速缩小变透明」）。
 * 2026-11-30 第六轮：0.42 → **0.75**。实机看完用户的诉求是「**节奏加强、播放时间加长、快进缓出**」——
 * 0.42s 里云体几乎一帧就没，读不出"散开"的过程。
 *
 * ⚠️ 为什么不是 0.9 / 1.2：光把时长拉长会让**前段比原来还慢**（同一时刻缩得更少），
 * 用户说的"节奏加强"就落空了。所以这一版是「时长 ×1.8 + 缓出从二次加重到四次 + hold 0.14→0.06」，
 * 三条一起改，才做到「起手那一下不比原来慢、尾巴拖得更长」。
 * 上限别再往上顶：这一刻还有一条炸开环在同屏跑，云拖太久会和它脱节。
 */
export const TERRITORY_CLOUD_DISSOLVE_SECONDS = 0.75;

/**
 * 云体「原样」保持全不透明的进度比例；之后缩小与淡出**同一条进度**一起走。
 *
 * 第六轮：0.14 → **0.06**。这个比例是**相对值**，时长拉长之后不跟着降，等于把"起手等待"
 * 也一起拉长（0.14 × 0.75 = 0.105s），起手就不"快"了。
 */
export const TERRITORY_CLOUD_DISSOLVE_HOLD = 0.06;

/**
 * 云体收尾倍率 —— 云**自身**缩到这一档（不是散成碎块）。
 *
 * 第五轮之前的四段（膨胀 1.06 → 裂壳 0.84 → 碎块炸开 1.15 + 上飘）整套作废：
 * 用户要的是"云缩掉"，而"炸开"归给外面那圈以地块为圆心的扩散环（见
 * {@link TERRITORY_CLOUD_DISSOLVE_BURST_END}）。两者叠在一起会读成云先炸开又缩回来。
 */
export const TERRITORY_CLOUD_DISSOLVE_BODY_SCALE = 0.42;

/** 影子收尾倍率：云缩没了，地上的投影只会更小。 */
export const TERRITORY_CLOUD_DISSOLVE_SHADOW_SCALE = 0.3;

/** 影子提前消失的进度，到该比例时影子已全透明（云还在缩，投影先没）。 */
export const TERRITORY_CLOUD_DISSOLVE_SHADOW_GONE = 0.7;

/**
 * 炸开环的起手倍率：**约一格宽**（格面 123 ÷ 云图 200 ≈ 0.6）。
 *
 * 起手就是"地块那么大一圈"，再向外扩散 —— 这才是用户说的「**以地块为圆心**向外扩散」。
 * 别写成 0.3（第一版）：那么小的环被 200px 的云整个盖住，云没缩开之前一帧都看不见，
 * 等看得见时它已经淡了一半；也别写 1（= 整朵云宽），那会读成"云原地放大"。
 */
export const TERRITORY_CLOUD_DISSOLVE_BURST_START = 0.6;

/** 炸开环的收尾倍率（≈ 2.3 格宽 —— 扩出地块一圈才读得出"扩散"，再大就是整片云炸了）。 */
export const TERRITORY_CLOUD_DISSOLVE_BURST_END = 1.42;

/**
 * 炸开环从该进度开始淡出（比云体晚灭：云先缩没，环再散尽）。
 *
 * ⚠️ 别压到 0.2 以下（第一版就是 0.18）：环起手只有 0.3 倍、又被**叠在云体之上**，
 * 云还没缩开的那 0.1s 里它是"白环压白云"、根本看不见；等云缩开时环已经淡了一半，
 * 整段就读成"云淡了"而不是"炸开"。0.36 时环正好扩到一朵云宽、仍然全实，才看得见那圈扩散。
 */
export const TERRITORY_CLOUD_DISSOLVE_BURST_HOLD = 0.36;

/**
 * 炸开环美术的**视觉中心**相对画布中心的偏移（美术像素，向上为正）。
 *
 * `cloud_dissolve_body_*` 在 200×240 画布里只占 `y = 0…120` ⇒ 环心在画布中心之上 60px。
 * 环要"以地块为圆心"扩散，就必须每帧按当前倍率把这个偏移压回来：
 * 节点 y = 地块中心 − {@link TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y} × 当前倍率。
 * 不压的话，环越小越往下漂、越大越往上飘（缩放是绕节点原点做的）。
 */
export const TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y = 60;

/** 云与地块轮廓之间的固定间隔（地图坐标像素）。 */
export const TERRITORY_CLOUD_KEEP_OUT_PX = 15;

/**
 * 云的显示倍率（`1` = 美术原图 200×240 的 1:1）。
 *
 * 原图比一格（130×119）大一圈多，相邻格位之间**必然重叠** —— 这正是"连片云雾"的来源。
 * 别再指望靠"缩小云"来避免遮挡地块：缩到不碰脸要 0.37 倍，云会变成一颗颗孤立的小白点。
 * 遮挡由遮罩解决（{@link territoryCloudKeepOutPoints}）。
 */
export const TERRITORY_CLOUD_SCALE = 1;

/**
 * 云美术「视觉重心」相对**画布中心**的偏移（美术像素，向上为正）。
 *
 * 原图 200×240 里云体（含投影）占 `y = 0…198` ⇒ 重心在 `y = 99`，比画布中心 `120`
 * 高 **21.5px**。这个数是**美术事实**，不随显示倍率变；真正写进节点的偏移要乘倍率
 * （见 {@link territoryCloudArtOffsetY}）。
 */
const TERRITORY_CLOUD_ART_CENTER_Y = 21.5;

/**
 * 云节点相对「格面中心」的 y 偏移（地图像素）—— **必须按显示倍率算**。
 *
 * 不能写成固定值
 *
 * 重心偏移是**美术像素**，节点缩放后它在屏幕上的长度会跟着缩水：
 * 固定写 `-21.5` 时，1.0 倍正好把云压在格面上，0.6 倍就只压回 12.9px ⇒ 云整体**往下漂**
 * 8.6px（云洞缩得越小漂得越多，看起来"云跑到下面那格去了"）。
 * 乘倍率之后，任何一种倍率下云的重心都精确落在格面中心。
 *
 * @param scale 这一朵云的显示倍率（`TERRITORY_CLOUD_SCALE` 或再乘云洞倍率）。
 */
export function territoryCloudArtOffsetY(scale: number = TERRITORY_CLOUD_SCALE): number {
    const value = Number.isFinite(scale) ? scale : TERRITORY_CLOUD_SCALE;
    return -TERRITORY_CLOUD_ART_CENTER_Y * value;
}

/**
 * 1.0 倍下的 y 偏移（= `territoryCloudArtOffsetY(TERRITORY_CLOUD_SCALE)`）。
 *
 * 只给"倍率恒为 1"的调用方与用例当参照；真正摆位一律走 {@link territoryCloudArtOffsetY}。
 */
export const TERRITORY_CLOUD_ART_OFFSET_Y = territoryCloudArtOffsetY(TERRITORY_CLOUD_SCALE);

/**
 * 云体（alpha 主体，不含地面投影）的尺寸 —— 美术实测 `cloud_body_0` 的 `alpha > 40` 包围盒。
 *
 * 云洞的可用空间是按它算的：格面 + 四周 15px = `153×120`；
 * 而**整朵云**（体 + 影子）高 198，所以洞里的缩放上限由「198 × s ≤ 120」定死。
 */
export const TERRITORY_CLOUD_BODY_WIDTH = 200;
export const TERRITORY_CLOUD_BODY_HEIGHT = 120;
/** 整朵云（云体 + 地面投影）的高度 —— 美术实测 `cloud_idle_0` 包围盒 `y = 0…197`。 */
export const TERRITORY_CLOUD_FULL_HEIGHT = 198;

/**
 * 铺满层退场时长，与最后一朵真实云的消散时间相同。
 *
 * 两条时间轴等长，使边界雾与云同时散尽；不能写成消散结束后再淡出。
 * 逐朵窗口由 territoryCloudFillWaveWindow 计算，均不超过该总时长。
 *
 * ⚠️ 直接引用 {@link TERRITORY_CLOUD_DISSOLVE_SECONDS}（2026-11-30：原来写死 0.5），
 * 消散一改这条就跟着漂，不然"云散完了边界还挂着一层灰"。
 */
export const TERRITORY_CLOUD_FILL_FADE_SECONDS = TERRITORY_CLOUD_DISSOLVE_SECONDS;

/**
 * 全解锁后云雾散场的镜头分段：拉远 1.1 秒、淡出 2 秒、拉回 0.7 秒。
 *
 * 淡出时长单独定义，不并入默认退场的 0.5 秒，演出需要放慢才能看清扩散过程。
 * 总时长由 territoryCloudDollyTotalSeconds 计算。
 */
export const TERRITORY_CLOUD_DOLLY_OUT_SECONDS = 1.1;
export const TERRITORY_CLOUD_DOLLY_FADE_SECONDS = 2;
export const TERRITORY_CLOUD_DOLLY_IN_SECONDS = 0.7;

/**
 * 拉远时给地图四周留的余量（0~1）。0.94 ⇒ 最长的那一边占满 94% 视口。
 *
 * 地图包围盒量的是**格心**，最外圈地块的图还往外探半格 ——
 * {@link territoryCloudDollyFitScale} 里已经把这一格算进尺寸，这里只留"呼吸感"。
 */
export const TERRITORY_CLOUD_DOLLY_FIT_MARGIN = 0.94;

/** 演出总时长（秒）；`elapsed >= 它` 就是收工，地图必须还原。 */
export function territoryCloudDollyTotalSeconds(): number {
    return TERRITORY_CLOUD_DOLLY_OUT_SECONDS
        + TERRITORY_CLOUD_DOLLY_FADE_SECONDS
        + TERRITORY_CLOUD_DOLLY_IN_SECONDS;
}

/**
 * 演出已用时 → 镜头「拉远程度」（**0 = 初始高度，1 = 整张图入画**）。纯函数。
 *
 * 曲线：拉远用 `easeOut`（一下子抬起来再收住），拉回用 `1 - easeOut`（对称地落回去，
 * 末段慢、不会"啪"一下砸回原位）。中间那段恒为 1 —— 雾就是在这段里淡完的。
 *
 * @param seconds 已用时（秒）；`<= 0` 或 `>= 总时长` 一律 0（收工态 = 初始高度）
 */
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

/**
 * 铺满层该不该开始淡 —— **拉远到位那一刻**才起跑，否则玩家还没看清全图雾就淡一半了。
 */
export function territoryCloudDollyFadeDue(seconds: number): boolean {
    return seconds >= TERRITORY_CLOUD_DOLLY_OUT_SECONDS;
}

/**
 * 让「整张图入画」的内容层缩放（≤ 1，**只缩小不放大**）。
 *
 * 包围盒量的是格心（`layout.width/height`），最外圈地块的图还往外探**半格**
 * ⇒ 尺寸按「包围盒 + 一整格」（左右各半格）算，再乘 {@link TERRITORY_CLOUD_DOLLY_FIT_MARGIN}。
 *
 * 任一入参非法（0 / 负数 / NaN / Infinity）⇒ 返回 1（不缩放），绝不让地图塌成 0。
 * 四个都要 `Number.isFinite`：只判 `> 0` 的话 `Infinity` 视口会算出个"半倍率"，
 * 看着像正常值、实际是脏数据带进来的。
 */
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

/**
 * 铺满层退场时间轴：**已用时 → 不透明度（0~1）**。纯函数，`easeOut`（快起慢收）⇒
 * 起手一下就明显变透、尾段慢慢抹平，与消散那套同一条缓动。
 *
 * @param seconds 退场已用时（秒）；`<= 0` = 起手（全不透明）；`>= totalSeconds` = 退完（0）。
 */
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

// ============================================================
// 雾散的「扩散波」：靠近地块的先散、越远越慢
// ============================================================
//
// 消散顺序按距地块由近到远，近处先散、远处后散，形成扩散观感。
//
// 老口径是**整层一个 `UIOpacity`** ⇒ 几百朵雾同一帧起淡、同一帧淡完，屏幕上是一层灰
// 整体变薄（读"调低了透明度"，不读"雾在退"）。现在按「这一朵到最近地块的距离」逐朵错峰：
//
// ```
// 距离 0（贴着地块） ────────────────────────→ 最远
// 起淡 0 ── 0.25 × 总时长 ──────→
// 时长 0.55 × 总时长 ──────────────────────→ 0.75 × 总时长
// 淡完 0.55 × 总时长 ──────────────────────→ 1.00 × 总时长
// ```
//
// 三条同时生效（起得早、还更快）⇒ 全透明的"边界"从地块外沿一圈一圈推出去，就是那个扩散读法。
// 只做起淡延迟、时长仍相同的话，观感是"整片雾匀速变薄、只是错开了"——远的那圈并不比近的慢。

/**
 * 近端**缩短**多少（占整条时长的比例，`0~1`）：贴着地块的那朵只淡 `1 - 它`。
 *
 * 0.45 ⇒ 近端 0.55 倍、远端 1.0 倍。太小（0）只是整层一起淡，太大（>0.6）近端会"啪"一下没。
 */
export const TERRITORY_CLOUD_FILL_WAVE_SPREAD = 0.45;

/**
 * 远端**推迟**多少（占整条时长的比例，`0~1`）：最远那朵晚这么多秒才起淡。
 *
 * 0.25 ⇒ 整条时长里前 1/4 只有近处的雾在动，远处的还没开始 —— 这一"先后"才是扩散感。
 *
 * **必须小于** {@link TERRITORY_CLOUD_FILL_WAVE_SPREAD}：窗长 = 总时长 − 推迟 − 近端缺口 ×(1−波次)，
 * 推迟 ≥ 差距时窗长会随距离**变短**（远的反而淡得更快，方向就反了）。
 */
export const TERRITORY_CLOUD_FILL_WAVE_STAGGER = 0.25;

/**
 * 「这一朵雾离地块多远」→ 波次（`0` = 贴着地块、`1` = 最远的那朵）。纯函数。
 *
 * @param distance 到这朵雾**最近的地块格心**的距离（地图像素）
 * @param maxDistance 全部铺满雾里的最大距离（归一化的分母）
 *
 * 脏参数一律当 0（= 当它贴着地块、按近端速度淡）：宁可让它早散一点，也不要算出 `NaN`
 * 让某朵雾永远停在半透明上。
 */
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

/**
 * 波次 → 这一朵的淡出窗口（`[delay, delay + duration] ⊆ [0, 总时长]`）。纯函数。
 *
 * ```
 * delay = 波次 × STAGGER × 总时长
 * duration = 总时长 − delay − SPREAD × 总时长 × (1 − 波次)
 * ```
 *
 * 两端严格**收在整条时长以内**（远端 `delay + duration = 总时长`）—— 铺满层是按"整条时长走完"
 * 才 `active = false` 的，只要有一朵没淡完就被收起来，那朵就是"啪"一下没。
 *
 * @param order 波次（0~1，越界自动夹紧）
 * @param totalSeconds 整条时间轴时长；非正 / 脏值 ⇒ 退化成一帧淡完（与老口径一致）
 */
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

/**
 * 一朵雾在「整条时间轴已用时 `seconds`」时的不透明度（`0~1`）。纯函数。
 *
 * 就是 `territoryCloudFillOpacity(seconds − delay, duration)` —— 曲线仍是同一个 `easeOut`，
 * 只是每朵自己一个窗口。`seconds < delay` 时接口天然给 1（还没轮到它）。
 */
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

/**
 * 判断通关时该散雾还是直接收掉。
 *
 * cleared 决定是否散雾，animate 表示本次是否刚通关。
 * 持久已通关的章节只直接收掉，避免进页面时重播整段演出。
 */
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

/**
 * **格面**六边形的 6 个顶点（相对格面中心，逆时针，y 向上）—— 只有"台面"，不含侧壁。
 *
 * 什么时候用它：算「云洞」那种**只看台面**的可用空间（{@link TERRITORY_CLOUD_POCKET_SCALE}）；
 * 挡云遮罩请用 {@link territoryTileOutlinePoints}（含侧壁），否则底部会贴上去。
 */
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

/**
 * 地块**可见轮廓**的 6 个顶点（相对格面中心，**逆时针**，y 向上）。
 *
 * 不是"格面六边形"，而是「格面 + 下方那截 2.5D 侧壁」—— 领地的地皮是 126×117 的立体图，
 * 侧壁在格面下方还有 {@link HEX_GRID_TILE_SIDE_HEIGHT}（26px）。只按格面算，就等于把地块
 * 当成一张薄纸，侧壁那片会被当成空地。
 *
 * 「底部的云层也要和地块有 15px 的间隙」。当时遮罩底边 = 格面底边 − 15，
 * 比**图底**还高 11px ⇒ 云压在侧壁上，看起来就是"底部 0 间隙"（上边缘却是正常的 14px，
 * 因为图顶只比格面顶多 1px）。
 *
 * 平顶蜂窝：左右各一个尖角，上下各一条平边 —— 与 `HEX_GRID_FACE_WIDTH / HEIGHT` 同源，
 * 所以"擦除区"永远与地块的真实轮廓对齐（改格子尺寸时不用改这里）。
 *
 * 侧壁怎么建模：把下面两个顶点**竖直下移**侧壁高（`x` 不变）⇒ 下边缘整段压低，
 * 两条下斜边随之变长。斜接外扩后，下斜边与底边各自精确外移 15px。
 *
 * @returns 新的数组（调用方可随意改）；点序恒为「右 → 右上 → 左上 → 左 → 左下 → 右下」。
 */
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

/**
 * 地块可见轮廓**向外平移 `inset` 像素**后的 6 个顶点（相对格面中心，逆时针，y 向上）。
 *
 * 不按顶点比例放大
 *
 * 等比放大看着等价，实际不是：格面 123×90，顶点 `(61.5, 0)` 放大后到 `(76.5, 0)`（= +15 ✓），
 * 但斜边上的顶点 `(30.75, 45)` 只往外挪了 `(7.5, 15)` —— **垂直于斜边的距离只有 ~7.5px**，
 * 于是"15px 间隔"在斜边上缩水一半，视觉上云就贴着地块的上/下边缘了。
 *
 * 这里走**斜接（miter）**：每个顶点按相邻两条边的外法线求交，
 * `p' = p + inset × (n₁ + n₂) / (1 + n₁·n₂)` ⇒ 每条边都精确外移 `inset`。
 *
 * 基准是 {@link territoryTileOutlinePoints}（格面 + 侧壁），**不是**格面 ——
 * 否则底部那 26px 侧壁会被当成空地，云贴上去（那条）。
 *
 * @param inset 外扩量（像素）；非有限值退回 {@link TERRITORY_CLOUD_KEEP_OUT_PX}，
 * 负数 / 0 按 0 处理（= 正好贴着地块轮廓）。
 * @param outline 基准轮廓；**别在运行时传**（默认就是地块轮廓）。只有离线对照图会把它换成
 * 格面轮廓，用来画"旧口径长什么样"。
 */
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

/**
 * 消散某一帧的姿态。视图照着写节点，不再做二次换算。
 *
 * 一条时间轴、两个演员（2026-11-30 第五轮）：
 * · **云体 / 影子** —— 原地（不位移）缩 + 淡，全程用待机图，不换帧；
 * · **炸开环** —— 以**地块中心**为圆心由小扩到大（`burst*` 三件套）。
 */
export interface ITerritoryCloudDissolveFrame {
    /** 云体的缩放倍率（乘在这朵云的**基础倍率**上：正常层 1.0、云洞 0.6）。 */
    readonly scale: number;
    /** 云体不透明度（`1 → 0`，视图乘 255 取整）。 */
    readonly opacity: number;
    /** 影子的缩放比例（相对基础倍率）：比云体收得更小。 */
    readonly shadowScale: number;
    /** 影子的不透明度：比云体**更早**归零（云缩没了，地上的投影先没）。 */
    readonly shadowOpacity: number;
    /**
     * 炸开环用第几帧（`0…frameCount-1`，序列 = `cloud_dissolve_body_*`）。
     *
     * 0 = 中间已经裂出洞的环（扩散前半段），1 = 几块碎屑（后半段飞散）。
     * 帧号按**总进度均分**：环先扩到云宽，再碎成块。
     */
    readonly burstIndex: number;
    /** 炸开环的缩放（`BURST_START → BURST_END`，乘在基础倍率上）。 */
    readonly burstScale: number;
    /** 炸开环的不透明度（比云体晚灭 —— 云先缩没，环再散尽）。 */
    readonly burstOpacity: number;
}

/** 缓出（快起慢收）：`x ∈ [0,1]`。"快速缩小"靠的就是前段陡。 */
/**
 * 消散用的缓出：**前段陡、后段缓**（快进缓出）。
 *
 * 第六轮从二次（`1 − (1−x)²`）换成**四次**：
 * 二次在 0.75s 里读成"匀速"；四次是「前 1/3 走完 80%、后 1/3 只再动 1%」，
 * 也就是用户要的「快进缓出」——先甩出去，再慢慢淡尽。
 */
function easeOut(x: number): number {
    return easing.quartOut(clamp01(x));
}

/**
 * 消散进度 → 这一帧的姿态；`null` = 已经散尽（该把云收掉了）。
 *
 * 2026-11-30 第五轮（用户「以地块为圆心向外扩散炸开 + 云层自身快速缩小变透明」）：
 * 一条时间轴拆成**两个演员**，各走各的曲线，互不牵制。
 *
 * | 进度 | 云体 / 影子 | 炸开环 |
 * | --- | --- | --- |
 * | `0 ~ HOLD` | 原样（1 倍、全不透明） | 停在 `BURST_START`（小环已在地块中心） |
 * | `HOLD ~ 100%` | 缩到 `BODY_SCALE` + 淡到 0 | 扩到 `BURST_END`；过 `BURST_HOLD` 开始淡 |
 *
 * 三条硬口径：
 * 1. **云体不位移、不换帧** —— 位移交给环（"炸开"的方向感在环上），换帧也交给环。
 *    云自身只做"缩 + 淡"，正是用户第 2 条。
 * 2. **环从 `BURST_START` 起步**，不是 1：一上来就整朵宽会读成"云原地放大"。
 * 3. **环比云体晚灭**（`BURST_HOLD` 之后才开始淡，收尾仍在总时长内归零）：
 *    云先缩没、环再散尽，才读得出"炸开→扩散→消失"的顺序。
 *
 * @param seconds 这一格自己的消散已用时（不含任何相位）。`<= 0` = 起手帧。
 * @param frameCount 炸开环的序列帧数（`cloud_dissolve_body_*` 的张数）。
 */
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
    // 它走**自己那条**进度（`shadowGone` 处到 1）⇒ 缩放与透明度同时收在那一刻，
    // 不会出现"影子比云体还实"的中段（用同一条线性曲线算透明度就会在中段反超）。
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

// ============================================================
// 「铺满整个背景」与「被地块包围的云洞」
// ============================================================

/**
 * 云图的**名义**尺寸（美术原图 200×240）。
 *
 * 只用来算「铺满背景需要多少格点」的范围，**不参与摆放**：真正写进节点的尺寸由
 * `Sprite.sizeMode = RAW` 跟帧走。改美术尺寸时这两个数与 `TERRITORY_CLOUD_ART_OFFSET_Y` 要一起复核。
 */
export const TERRITORY_CLOUD_ART_WIDTH = 200;
export const TERRITORY_CLOUD_ART_HEIGHT = 240;

// ============================================================
// 这里**没有**任何"切片换算"，别再加回来
// ============================================================
//
// 三版在这一段放了 `TERRITORY_CLOUD_BODY_BAND` / `TERRITORY_CLOUD_SHADOW_BAND` 与
// `territoryCloudBandRect()`：把同一张 `cloud_idle_0` 按行切成"云体"和"影子"两刀，运行时
// `new SpriteFrame()` 拼 `rect + originalSize + offset`。
//
// 实机结果（截图）：影子压到了云体上，整片云变成灰石头色
// （奶油色 `(237,237,225)` 被 22% 黑压成 `(185,185,176)`）。
//
// Cocos 3.x 的 `SpriteFrame.rect` 是**自上而下**的（`_calculateUV` 把 `rect.y` 直接当 top 用），
// 而当时按「纹理原点在左下」推 `y = H - bottom` ⇒ 体 / 影两条**整体互换**，影子内容被摆到
// 画布上方 +60px，正好糊在云体上。
//
// 现在改由 `tools/split_cloud_layers.py` **离线**拆成两张同画布 PNG
// （`cloud_body_N` / `cloud_shadow_N`，像素互斥、叠起来严格等于原图）。运行时只做
// 「两个 Sprite 写同一个 `setPosition`，影子分组是层里第 0 个孩子」——
// 一个 rect、一个 offset、一个 originalSize 都不用算，这类方向错误没有第二次机会。

/**
 * 云洞内云朵额外的缩小倍率，乘在 TERRITORY_CLOUD_SCALE 上。
 *
 * 按整朵云 200×198 与洞内可用区 153×120 取交集，高度先到上限，故取 0.60。
 * 再小会失去“被雾覆盖”的观感。
 */
export const TERRITORY_CLOUD_POCKET_SCALE = 0.6;

/**
 * 被地块包围的云洞最多按几格处理。
 *
 * 未探索区域整体连通到边缘时不应抬到 UI 之上，超过上限按普通未解锁区处理。
 */
export const TERRITORY_CLOUD_POCKET_MAX_CELLS = 8;

/**
 * 云与云的**横向重叠**下限（逻辑 px）。
 *
 * 用户 2026-11-27 第四轮：「白云之前的排版需要紧密一点，允许轻微的重叠」。
 *
 * 🔴 为什么上一轮明明留的是 1~3px 缝、看着却像几十 px：
 * `cloud_body_0` 是 **200×120 的包围盒**，但真正"实"的只有中间一段 —— 逐列不透明像素数
 * 是 `x=0:0 / x=50:72 / x=100:119 / x=150:71 / x=199:0`（每列满高 120），
 * 也就是**视觉主体只有 ~140 宽，两侧各 ~30px 是渐薄的云边**。
 * 两朵几何上"刚好相接"时，视觉缝 = 两边薄边之和 ≈ **65px** —— 就是截图里那道缝。
 *
 * ⇒ 步长改成 `云宽 − 重叠`，让薄边互相叠上。取 **70~82px**（步长 118~130）：
 * 用户 2026-11-27 第四轮追加「需要改成几乎就连成一片」—— 两侧薄边（各 ~30px）叠满之后
 * 视觉主体之间只剩 `步长 − 123 ≈ 0~7px` 的浅沟，看着就是一整片雾，但仍读得出起伏。
 * ⚠️ 上界别超过 ~100（步长 < 100 = 按格距叠）：那是第一轮"叠成一整片白"的老 bug。
 */
export const TERRITORY_CLOUD_SLOT_OVERLAP_MIN = 70;

/**
 * 云与云的**横向重叠**上限（逻辑 px）。见 {@link TERRITORY_CLOUD_SLOT_OVERLAP_MIN}。
 *
 * 现在是**上限**而不是伪随机区间的右端：实际值取 {@link TERRITORY_CLOUD_SLOT_OVERLAP}，
 * 这一对只当"别跑出去"的护栏（用例按它断言）。
 */
export const TERRITORY_CLOUD_SLOT_OVERLAP_MAX = 82;

/**
 * 云与云的**横向重叠**（逻辑 px，**全片同一个值**）。
 *
 * 2026-12-01 第八轮（用户：「云的排列方式是凑成一个贴合整齐的行列，最终形成小菱形」）：
 * 横向原来每列在 `[MIN, MAX]` 里伪随机 ⇒ 列距 118~130 忽宽忽窄，云排出来是"错缝"的；
 * 现在取区间中值 76（步长恒 118），所有排共用同一个相位 ⇒ 每列 x 完全相等，上下成竖列。
 * 云体大小与重叠量都没变（76 仍在 `[70, 82]` 里），只是不再抖。
 */
export const TERRITORY_CLOUD_SLOT_OVERLAP = 76;

/**
 * 行与行的**纵向重叠**下限（逻辑 px）。
 *
 * 云体上厚下薄（每 10 行的不透明列数是 `y=0:7 / y=40:158 / y=70:184 / y=110:53`），
 * 上下两排之间那道"薄边对薄边"的缝，只能靠**行距**或者**交错**吃掉。
 *
 * 🔴 2026-12-01 第九轮之后这里分成两个时代，别再拿老数字套：
 *
 * | 时代 | 补缝靠什么 | 纵向重叠 | 行距 |
 * | --- | --- | --- | --- |
 * | 第六~八轮（无交错） | **只能靠叠** | 44~50（实测 34/46 时最宽竖缝 19px） | 70~76 |
 * | **第九轮起（隔列上移半行）** | **交错** | **8~24（现行 16）** | **96~112（现行 104）** |
 *
 * 交错之后邻列的云正好坐进"上下两朵之间那道横缝"，重叠就不再是补缝的唯一手段 ——
 * 于是可以把叠压还给美术：16px 只是两个圆角尖端搭一下，读作**底顶相接**、不再是"一朵盖住另一朵"。
 * 扫过一遍参数（`tools/preview_cloud_lattice.py`）：交错 0.5 时纵向重叠 ≥16 就 0% 露底图；
 * 不交错的话每一档都漏（连 47 那档都还有 2.29%）—— 这正是老口径被迫"叠四成"的原因。
 */
export const TERRITORY_CLOUD_ROW_OVERLAP_MIN = 8;

/** 行与行的**纵向重叠**上限（逻辑 px）。见 {@link TERRITORY_CLOUD_ROW_OVERLAP_MIN}。 */
export const TERRITORY_CLOUD_ROW_OVERLAP_MAX = 24;

/**
 * 行与行的**纵向重叠**（逻辑 px，**全片同一个值**）。
 *
 * 取 16：云体 120 ⇒ 行距 104，上下两朵只让圆角尖搭 16px（≈ 云高的 13%），肉眼就是"底顶相接"。
 * 与 {@link TERRITORY_CLOUD_SLOT_OVERLAP} 不同，这个值**必须**和
 * {@link TERRITORY_CLOUD_COLUMN_STAGGER} 配套看：单看它会把缝露出来，靠交错才封得住。
 */
export const TERRITORY_CLOUD_ROW_OVERLAP = 16;

/**
 * 菱形收口时允许装饰云比「地块实际需要的宽度」多出的**列数**。
 *
 * 装饰云（`covered === 0`、只当边缘那圈）在菱形里必须留一格余量：收成"恰好等于地块宽度"
 * 的话，中段那圈装饰云会被整排裁掉，外轮廓就又变回地块自己的锯齿了。
 * 取 1（= 一格步长 ≈ 118px）刚好够把"塌进去的一级台阶"补平，再多就成了一圈白边。
 */
export const TERRITORY_CLOUD_DIAMOND_RING_COLUMNS = 1;

/**
 * **隔列上下错开**的量（占一个行距的比例）。0 = 不交错，0.5 = 错开半个行距。
 *
 * 2026-12-01 第九轮（用户：「蓝色两列的云应该上移 35px，填充红色列的云的间隙……才能形成图例里的
 * 棱形」）：上一轮把相位统一之后，所有排的 x 对齐了，但**相邻两列也完全对齐** ⇒ 四朵云围出来的
 * 那块缝隙是一串居中的菱形小洞（截图里透出橙土的点）。把奇数列整体上移半个行距，那一排洞正好被
 * 邻列的云盖住，整片读成棱形格（砖缝）。
 *
 * 现值 0.5 ⇒ `上移 36.5px`（行距 73 的一半）。⚠️ 一旦改了 {@link TERRITORY_CLOUD_ROW_OVERLAP}，
 * 这里跟着变 —— 它是**比例**不是像素，就是为了不让两个数打架。
 */
export const TERRITORY_CLOUD_COLUMN_STAGGER = 0.5;

/**
 * 云体边缘允许压过**已解锁**地块格心的最大深度（逻辑 px）。
 *
 * 用户 2026-11-27 第三轮：「允许云块有轻微的遮挡，不用再做切割」；
 * 第四轮再强调：「白云以及白云的影子可以覆盖在地块上，轻微重叠，不用再做剪切」
 * ⇒ 从 8 放宽到 16：相邻一列本来就是 7.75px 的擦边，现在再多探进去一点
 * （这一格露出约 `1 − (46 + 16) / 92` ≈ 32%），读起来就是"云边搭在地块上"，
 * 但还远不到"把已解锁地块盖住"。
 *
 * 云体 200 宽、格距只有 92.25 ⇒ 半朵云（100）一开始就比半个格距（46.125）宽，
 * 只要相邻那格解锁了，「整朵云压到格心」就**必然**成立。所以不能再拿整朵云当判据，
 * 否则凡是贴着已解锁区的云全被否掉，位置空出来 —— 而兜底云压过去还是同样的 7.75px，
 * 等于白白把整齐的平铺打散（视觉上更乱）。
 */
export const TERRITORY_CLOUD_KISS_PX = 16;

/**
 * 认领判据的宽容量（逻辑 px）：格心离云体边缘这么近，也算"这格已经被云盖住了"。
 *
 * 云排距（`120 − 重叠`）与格行距（90）不同步 ⇒ 总有某一排格心掉在"两排云的接缝"上，
 * 一朵云都没认领到。但那排格**视觉上 99% 是被盖住的**（接缝只有几 px），此时再补一朵
 * 兜底云才是真难看（兜底云落在格心上，会同时压住左右上下的云）。所以认领时放宽 2px。
 *
 * ⚠️ 只放宽"认领"（决定要不要兜底），**不放宽**"否决"（{@link TERRITORY_CLOUD_KISS_PX}）。
 */
export const TERRITORY_CLOUD_CLAIM_SLACK_PX = 2;

/**
 * 兜底云允许压进已解锁格心的**上限**（px）；超过就不补这一朵。
 *
 * 兜底云是最后的补丁（云洞、被围住的单格），位置没有自由度 ⇒ 放宽到 24px：
 * 蜂窝格斜邻差 45px、云高 120 ⇒ 兜底云必然把斜邻那格压进去 `60 − 45 = 15px`，得让它过；
 * 第四轮用户又明说「可以覆盖在地块上，轻微重叠」⇒ 再给一点余量，别为躲地块留缝。
 * 但再深就不行了 —— 平铺层是等距格（{@link TERRITORY_CLOUD_SLOT_OVERLAP}），
 * 位置由格点决定、兜底没有；一旦压到 39px 那种（已解锁格被盖掉九成）就是用户最初抱怨的那个 bug。
 */
export const TERRITORY_CLOUD_FALLBACK_KISS_PX = 24;

// ============================================================
// 压在已解锁地块上的云块要「让位」—— 换成缺一侧的变体图
// ============================================================
//
// 2026-12-01 第 87 批（用户口径）：云和**已解锁 / 待银币激活**的地块重叠、且盖住地块面积
// **≥ 门槛**（第 87 批是 50%，2026-12-04 第 115 批降到 25%，见 `TERRITORY_CLOUD_BLOCK_COVER_RATIO`）
// 时，按重叠落在**地块的哪一侧**换一张 `cloud_idle_*`：
//
// | 重叠侧（相对地块中心） | 换 | 变体实际缺哪边 | 读法 |
// | --- | --- | --- | --- |
// | 上（云压在地块上半） | `cloud_idle_2` | 缺下 | 云的下瓣压着地块 ⇒ 吃掉下瓣 |
// | 右 | `cloud_idle_3` | 缺左 | 云的左瓣压着 ⇒ 吃左瓣 |
// | 下 | `cloud_idle_1` | 缺上 | 云的上瓣压着 ⇒ 吃上瓣 |
// | 左 | `cloud_idle_4` | 缺右 | 云的右瓣压着 ⇒ 吃右瓣 |
//
// 四条都是「**吃掉压着地块的那一瓣**」，所以表里是**反侧**，不是同侧 —— 别按直觉改成
// 上→1 再"修一遍"。美术实测（`cloud_idle_*` 相对 `cloud_idle_0` 的丢失像素质心）：
// `_1` 质心 y=35（缺上）、`_2` y=89（缺下）、`_3` x=52（缺左）、`_4` x=153（缺右）。
//
// 🔴 2026-12-04 第 116 批：上面这张表**只当兜底**了。用户截图里一朵云骑在地块右下，
//    方位口径算出来是「下」⇒ `cloud_idle_1`（只削 16 行），地块照旧被压一大片；
//    而同一朵换 `cloud_idle_3`（削左侧 51 列）露出来的地块是它的三倍。
//    根因是**四张图削得不一样多**（上下各 ~1/8 高、左右各 ~1/4 宽，见
//    `TERRITORY_CLOUD_VARIANT_CULL_EDGE`）⇒ "方向对" ≠ "露得够"。
//    现在改按「换完以后压住的地块最少」挑（{@link territoryCloudBestVariant}），
//    这张表留着处理"怎么削都只露十几像素"的退化情形（云把地块整块包住）。
//
// ⚠️ `cloud_idle_*` 是**云体+影子的合并图**（`cloud_idle_0` 与 `shadow over body`
//    逐像素相同，差异 0），所以换变体那一朵**必须收掉独立影子节点**，否则双层影。
//    变体图里影子那一段（y ≥ 150）是完整的，被吃掉的只有云体上的一瓣。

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
    ['top', 'right', 'bottom', 'left'];

/**
 * 四张让位变体各自**从哪一边、削掉多厚**（美术实测 `cloud_body_N` 相对 `cloud_body_0`
 * 的 `alpha > 40` 包围盒；单位是 200×120 云体里的美术像素，判定时按显示倍率折算）。
 *
 * | 变体 | 缺哪边 | 削掉多少 | 相对云体 |
 * | :-- | :-- | :-- | :-- |
 * | 1 | 上 | 16 行（全宽） | 高 13% |
 * | 2 | 下 | 15 行（全宽） | 高 12.5% |
 * | 3 | 左 | 51 列（全高） | 宽 25.5% |
 * | 4 | 右 | 53 列（全高） | 宽 26.5% |
 *
 * 🔴 这就是 2026-12-04 第 116 批的**根因数据**：四个方向削得**不一样多**（上下各 ~1/8，
 * 左右各 ~1/4）。所以"按压着的那一侧挑变体"只保证**方向对**，不保证**露得够** ——
 * 一朵压在地块右下角的云，选"缺上"只让开 16px 高的一条，玩家看到的还是"云压在地块上"。
 */
export const TERRITORY_CLOUD_VARIANT_CULL_EDGE = {
    1: { side: 'top', thickness: 16 },
    2: { side: 'bottom', thickness: 15 },
    3: { side: 'left', thickness: 51 },
    4: { side: 'right', thickness: 53 },
} as const;

/**
 * 「换一个方向削」值不值得：削掉的这条边**必须至少盖住地块面积的这个比例**。
 *
 * 0.15 的来历：云几乎把地块整块包住时（覆盖 ≈ 100%），削哪条边都只能让开十几像素
 * （左右各只切进地块 12~15px），这时把云横着切掉一半、地块只多露一条边，读起来更像
 * "云被啃了"而不是"云让开了"。这种情况下按**方位**削（形状最自然）比"多露 15%"重要。
 *
 * 反过来，云只压在边角（覆盖 25%~60%）时，换向一次就能让开一大块 —— 那时才换。
 * 别为了"更激进"把这里调到 0：会让所有让位云都变成横向半朵。
 */
export const TERRITORY_CLOUD_VARIANT_SWITCH_MIN_RATIO = 0.15;

/**
 * 「压住了」的面积门槛：盖住**地块面积**的这个比例就算（含等于）。
 *
 * ## 2026-12-04 第 115 批：0.5 → **0.25**
 *
 * 用户截图：一朵**完整**的云（200×120 的整朵，左右两条薄边都在）骑在已解锁地块的下半，
 * 盖住约三分之一 —— 按 50% 的门槛不换图，于是它和隔壁那些已经换成 `cloud_idle_*` 的
 * 半朵云并排，读起来像"这朵云漏了、没让位"。原话：
 * 「这个云是因为和地块的重叠面积没有达到覆盖的标准，所以没有替换成对应的 idle 云图片」。
 *
 * 50% 这个数是第 87 批按「遮住一半以上」定的，当时没考虑**压在边上的那一圈**：
 * 云体 200×120、格距 92.25 ⇒ 贴边幸存下来的云有一大半落在 25%~50% 这一档，全都不换图。
 *
 * ## 为什么敢降到 0.25（不是"更激进 = 更危险"）
 *
 * 变体图吃掉的**永远是压着地块的那一瓣**（表是反侧，见
 * {@link TERRITORY_CLOUD_BLOCK_VARIANT_BY_SIDE}）⇒ 削掉的那块本来就在地块上面，
 * **不会在雾里挖出洞**（露出来的只会是地块）。所以门槛放低只是"让云早一点停止压地块"，
 * 不会把整片雾打薄。
 *
 * ## 实测（`tools/preview_cloud_variant_dump.ts` 的场景，69 朵云 / 32 已解锁）
 *
 * | 门槛 | 换图朵数 |
 * | :-- | :-- |
 * | 0.50（旧） | 7 |
 * | 0.35 | 9 |
 * | **0.25（现行）** | **9**（另外还有 0.226 / 0.222 两朵留到 0.20 才换） |
 * | 0.20 | 11 |
 * | 0.10 | 14 |
 *
 * 旧的 0.50 留下 9 朵"压在已解锁地块上却仍是整朵"的云，比例从 0.434 一路到 0.019 ——
 * 前两朵（0.434 / 0.350）肉眼就是一整朵云骑在地块上。
 *
 * 改小 ⇒ 更多云换图；改大 ⇒ 只有正压着的才换。**别降到 0.1 以下**：
 * 那时连"擦一下地块角"的云都换半朵，前沿会变成一圈尖尖的半云。
 */
export const TERRITORY_CLOUD_BLOCK_COVER_RATIO = 0.25;

/**
 * 一朵云 `(x, y)`（节点坐标系，**未加** {@link territoryCloudArtOffsetY}）的可视矩形
 * 与一块已解锁地块的重叠，会换哪张变体图。
 *
 * 口径三条，缺一条就会和用户截图对不上：
 *
 * ① **面积用矩形**：云 = `TERRITORY_CLOUD_BODY_WIDTH/HEIGHT × scale` 的矩形，地块 =
 *    `HEX_GRID_FACE_WIDTH/HEIGHT` 的矩形。地块其实是压扁六边形，按矩形算会多算约 8%
 *    （四角）；门槛是策划旋钮（现 `TERRITORY_CLOUD_BLOCK_COVER_RATIO`），这点误差不值得引入多边形裁剪。
 * ② **重叠侧按「地块中心」劈四刀**：`x = cell.x` / `y = cell.y` 两条线把重叠矩形切成
 *    上/下/左/右四块。四块的**理论最大值都是半个地块面积**（上+下 = 左+右 = 整块）
 *    ⇒ 直接比原始面积就等于比"比例"，这就是用户说的「4 个位置的面积相等」。
 * ③ **多侧并列**：严格大于才换边 ⇒ 天然是 上 → 右 → 下 → 左 的优先级
 *    （云正对地块中心时四块相等 ⇒ 判上，与用户口径一致）。
 *
 * @param cloud  云的中心与可视矩形尺寸（已含 scale）
 * @param revealed 已解锁 / 待激活的地块格心（升序；并列时**靠前的赢**）
 * @returns 0 = 不用换；1..4 = `cloud_idle_1..4`
 */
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
        // 以**地块中心**为界劈四块；四块的理论上限都是半个地块面积 ⇒ 直接比面积。
        // 选边按 `TERRITORY_CLOUD_COVER_SIDE_PRIORITY` 的顺序扫，严格大于才换 ⇒ 并列时靠前的赢。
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
    // 2026-12-04 第 116 批：方位只决定**兜底**（四张都露不出东西时用它），
    // 真正挑哪张看「换完以后能露出多少地块」—— 四张的削减量不对称，见
    // `TERRITORY_CLOUD_VARIANT_CULL_EDGE`。
    return territoryCloudBestVariant(cloud, bestCell, tileW, tileH,
        TERRITORY_CLOUD_BLOCK_VARIANT_BY_SIDE[bestSide]);
}

/**
 * 一张变体换上去以后，**能被它削掉的、落在地块上的**面积（地图像素²）。
 *
 * 变体缺的那条边是整条（全宽或全高），所以缺口矩形 = 云矩形上的一条边带；
 * 与地块矩形求交 ⇒ 这块云"让开"了多少。这个值就是换这张图的实际收益：
 * 落在**雾里**的部分不算收益（那只是把雾削薄），落在**地块**上的才算。
 */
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

/**
 * 在四张变体里挑**换完以后压住地块最少**的那张（严格大于才换 ⇒ 并列保留兜底）。
 *
 * `fallback` 是按方位算出来的那张（{@link TERRITORY_CLOUD_BLOCK_VARIANT_BY_SIDE}）：
 * 四张都露不出东西（云只用一个角搭在地块上）时，仍然按方位削 —— 那是"形状最自然"的一张。
 *
 * 换向（削另一条边）要过 {@link TERRITORY_CLOUD_VARIANT_SWITCH_MIN_RATIO}：云几乎
 * 把地块整块包住时（`ratio ≈ 1`），削哪条边都只能让开十几像素，此时**保留方位兜底**
 * 比"把云横着切掉一半"好看；只有换向真能让地块多露一大块时才换。
 */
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

/**
 * 「压在已解锁地块上」判定要用的格心（**升序**）。
 *
 * 两个来源，优先级不同：
 * · 页面注入了**全量格网**（`revealPoints`）⇒ 以它为准。`chapter_02` 起「预告关卡」披露的是
 *   整关 footprint，那些格**画成了地块却不在 `cloudCells` 里**，云一样盖得到；
 *   只用云格算，那半张图的云会一片都不让位。
 * · 没注入（老调用点 / 用例）⇒ 退回云格自己。
 */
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

/**
 * 一朵云块（平铺结果）。
 *
 * `x / y` 是**节点坐标**（已含 {@link territoryCloudArtOffsetY} 的重心偏移），
 * 视图直接 `setPosition` 即可。云体与影子**共用同一个坐标**：影子在原画布里就画在
 * 云体正下方（`cloud_shadow_0` 的 alpha 包围盒是 `y = 101..198`，云体是 `0..120`），
 * 所以「一朵白云 ↔ 一个影子、间隔固定」由美术图本身保证（用户 2026-11-27 第 5 条）。
 */
export interface ITerritoryCloudSlot {
    /** 平铺列号（与 {@link row} 组成稳定 key，供视图差量复用节点；同格重复时由视图加序号）。 */
    readonly column: number;
    /** 平铺排号。 */
    readonly row: number;
    readonly x: number;
    readonly y: number;
    /** 这一朵压住的**未解锁**格（升序）。空数组 = 未解锁区边缘「多出来的那一朵」。 */
    readonly cells: readonly number[];
    /**
     * 该换成哪张变体图：`0` = 完整云体（`cloud_body_0` + 独立影子），`1..4` = `cloud_idle_1..4`。
     *
     * 判据是「压住已解锁地块 ≥ `TERRITORY_CLOUD_BLOCK_COVER_RATIO`（现 25%）时换一张」，
     * 具体哪张看**换完以后能露出多少**（不是"压在哪一侧就削哪一侧"，见
     * {@link territoryCloudBlockVariant} / {@link TERRITORY_CLOUD_VARIANT_CULL_EDGE}）；
     * 非 0 时视图**必须**收掉那颗独立影子（变体图自带影子）。
     */
    readonly variant: number;
    /**
     * 是不是兜底云（平铺挑不出干净位置、最后补的那一朵）。
     *
     * 兜底云没有位置自由度 ⇒ 允许比平铺多压一点已解锁格（见 {@link TERRITORY_CLOUD_FALLBACK_KISS_PX}）；
     * 用例要能分开断言这两档，所以标出来（渲染那边不看这个字段）。
     */
    readonly fallback?: boolean;
}

/**
 * 云块平铺：**只铺未解锁的地块**（+ 贴着地块的那一圈装饰云），白云之间**轻微重叠**。
 *
 * 用户口径（2026-11-27 第三轮 + 第四轮）
 *
 * 1. **锚在"地块"上，不是整张格网**：`points` 只传**有内容的地块格心**（`cloudCells`），
 *    不传 `layout.points`。格网里没有地块的空位（章节图 20×20 里 400 格只有 ~117 格有内容）
 *    就**不该有云** —— 用户截图红框：「这里应该是空的，云层底下没有未解锁的地块」。
 *    贴近地块的那一圈保留做装饰（截图蓝框：「和地块的间距很近，所以保留做装饰」）。
 * 2. **不切割**：压到**已解锁地块**的整朵直接不要（`buries`）。云体是 200×120、
 *    格距只有 92.25×90 ⇒ 单看你"压住没压住格心"是压不住的（半朵云就比半个格距宽）。
 *    第四轮用户明说「白云以及白云的影子可以覆盖在地块上，轻微重叠，不用再做剪切」
 *    ⇒ 判据放宽成"越过格心 ≤ {@link TERRITORY_CLOUD_KISS_PX}（16px）"
 *    （这一格还露出三成多，读作"云边搭在地块上"）；有了这条，云层**不需要反向遮罩去裁形**。
 * 3. **等距格 + 菱形收口 + 隔列上移半行**（2026-12-01 第八/九轮，见下）：全片共用一组步长与
 *    同一个相位，横竖各自对齐；奇数列再整体上移半个行距（`COLUMN_STAGGER`）把四朵云围出来的
 *    小洞填掉；外轮廓那圈装饰云按"离中心的高度"线性收窄，整片读成一个规则菱形。
 * 4. **一格里也要有云**：上面两条会把"被已解锁地块围住的单格"全部否掉 ⇒ 最后补一趟兜底
 *    （没人认领的未解锁格，在最近的排里挑"压已解锁最浅"的位置补一朵；深过
 *    {@link TERRITORY_CLOUD_FALLBACK_KISS_PX} 就干脆不补）。云洞格交给顶层云洞层，不补。
 *
 * 为什么不再用格点密铺
 *
 * 老的「一格一朵 + 铺满整块内容层」用的是蜂窝格距（横 92.25 / 纵 90），而云体是 200×120
 * ⇒ 相邻白云按**格距**叠 100px+，叠成一整片白色，读不出"一朵一朵浮在地块上"。
 * 现在步长是「云体 − 76px」（横向 ⇒ 列距 124）/「云体高 − 16px」（纵向 ⇒ 行距 104，第九轮起）：
 * 纵向不再靠"叠四成"补缝（改由隔列上移半行接管），所以上下两朵只搭 16px、读作**底顶相接**。
 * ⚠️ 别把步长调成"按格距"那一档，那就是老 bug。
 *
 * 🔴 为什么"看着有缝、量着只有 1~3px"：`cloud_body_0` 的 200×120 是**包围盒**，
 * 视觉主体只有中间 ~140 宽（逐列不透明像素 `x=0:0 → x=100:119 → x=199:0`）⇒
 * 两朵几何相接时视觉缝 ≈ 两倍薄边 ≈ 65px。重叠量就是拿来补这一截的。
 *
 * 第八轮为什么把"错缝"改成"对齐"
 *
 * 用户 2026-12-01：「云的排列方式是凑成一个贴合整齐的行列，最终形成小菱形」。
 * 老铺法是**每排另摇一个相位**、再在 16 个相位里挑"漏格最少"的那个 —— 每排的首朵 x 都不同，
 * 列与列错开半朵，轮廓就是锯齿。现在：
 *
 * · **相位全片统一**（`startX` 只由包围盒中心与列数算，横向整片居中）⇒ 每列 x 完全相等；
 * · **步长恒定**（{@link TERRITORY_CLOUD_SLOT_OVERLAP} / {@link TERRITORY_CLOUD_ROW_OVERLAP}）
 *   ⇒ 相邻两朵的间距处处相同；
 * · 漏格不靠"试相位"解决了：步长 124 < 云宽 200、行距 104 < 云高 120 ⇒ 任何格心都必然落进
 *   某一朵的覆盖范围（`halfW + slack = 102 > 124 / 2`），一个相位就够，**不必再择优**；
 * · 外轮廓按菱形收口：`limitOf(y)` = 中段最宽、往上下两端线性收到 0，
 *   `covered === 0` 的装饰云只许落在里面（认领未解锁格的那朵**不受限** —— 菱形不能拿漏格换）。
 *
 * 第九轮为什么"隔列上移半个行距"
 *
 * 用户 2026-12-01：「蓝色两列的云应该上移 35px，填充红色列的云的间隙，同列相邻的两个云底部和
 * 顶部相接，不能互相遮挡，才能形成图例里的棱形」。
 * 相位统一之后相邻两列也完全对齐 ⇒ 四朵云围出来的缝是一串居中的菱形小洞（透出底图），
 * 而且同列上下还叠着 47px。两件事**必须成对改**：奇数列上移半个行距（52px）填掉小洞，
 * 同时把纵向重叠收到 16px 让叠压让位给"交错补缝" —— 只加交错、云还是叠成一团；
 * 只放行距、又到处漏（参数表见 {@link TERRITORY_CLOUD_ROW_OVERLAP_MIN}）。
 *
 * 格点锚在**整批地块**的包围盒上，不是"未解锁那一片"
 *
 * 锚点跟着未解锁区走的话，每解锁一格包围盒就变一次，所有云会整体漂移一下。
 * 锚在全部地块上，云的位置在整个章节里是稳定的。
 *
 * @param points **地块**格心（`cloudCells` 的 `{cellId,x,y}`；`y` 是格根坐标）
 * @param revealed 已揭示（= 已解锁）的格
 * @param scale 云体显示倍率
 * @param pockets 云洞格（由页面顶层那层代班，这里不补兜底云）
 * @param revealPoints **全量格网**格心（`layout.points`）。只给「压住已解锁地块 ⇒ 换变体图」
 *   这一条用：预告 footprint 那些格画成地块却不在 `points` 里，只用云格算会让它们盖不到
 *   判定里（见 {@link revealedCoverCells}）。省掉就退回云格口径。
 * @returns 覆盖未解锁地块的云块（顺序确定：先列后排，兜底云排在最后）
 */
export function territoryCloudSlots(
    points: ReadonlyMap<number, ITerritoryCloudPoint> | null | undefined,
    revealed: ReadonlySet<number>,
    scale: number = TERRITORY_CLOUD_SCALE,
    pockets: readonly number[] = [],
    revealPoints: ReadonlyMap<number, ITerritoryCloudPoint> | null | undefined = null,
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
    // 「压在已解锁地块上 ⇒ 换变体图」用**更宽**的那一份：页面注入了全量格网时连
    // 预告 footprint 一起算（见 `revealedCoverCells`）。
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
    // 正好被邻列的云盖住 ⇒ 四朵云围出来的洞消失，整片读成棱形格。
    const stagger = stepY * TERRITORY_CLOUD_COLUMN_STAGGER;
    const columns = Math.max(1, Math.ceil(spanX / stepX) + 1);
    // 奇数列整体上移半个行距 ⇒ 顶部要多留一排，否则上移那列铺不到最上面。
    const rows = Math.max(1, Math.ceil(spanY / stepY) + 1 + (stagger > 0 ? 1 : 0));
    const offsetY = territoryCloudArtOffsetY(s);
    // 边缘那朵的判据：中心离最近未解锁格不超过一朵宽的 0.75。
    const ringReach = tileW * 0.75;
    const slack = TERRITORY_CLOUD_CLAIM_SLACK_PX;

    // 🔴 相位**全片唯一**（第八轮）：横向整片居中 ⇒ 每列 x 完全相等、上下成竖列。
    //    老铺法是每排另摇一个相位、再在 16 个相位里挑「漏格最少」的 —— 每排首朵 x 都不同，
    //    列与列错开半朵，轮廓就是用户截图里那道锯齿。现在不用挑了：步长 118 < 云宽 200
    //    （`半朵 + slack` = 102 已经比半步 59 宽）⇒ 任何格心都必然落进某一朵的覆盖范围。
    const startX = centerX - ((columns - 1) * stepX) / 2;
    // 纵向沿用老锚点（最下一排压在包围盒外半个云高）：兜底云落点与用例都按它对齐。
    const startY = centerY - spanY / 2 + halfH;
    const columnX = (column: number): number => startX + column * stepX;
    /** 第 `column` 列第 `row` 排的云中心 y —— **奇数列整体上移 `stagger`**。 */
    const columnY = (column: number, row: number): number =>
        startY + row * stepY + (column % 2 === 1 ? stagger : 0);

    // ① 菱形收口的最宽半宽：未解锁格真正需要铺到第几列。
    //    于是「地块本身是菱形」的章（`chapter_01`）边缘被抹直，「不规则的一坨」的章
    //    （`chapter_04`）被补成外接菱形，两种都读成一个规整菱形。
    //    ⚠️ 只夹**装饰云**（`covered === 0`）—— 认领未解锁格的那朵永远照铺，菱形不能拿漏格换。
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
    /**
     * 这一朵要不要换成「缺一侧」的变体图。
     *
     * 只在**已解锁格**上判：未解锁格本来就该被云盖住，换图等于把雾打薄。
     * `y` 传**模型坐标**（未加 `offsetY`）—— 与 `evaluate` 那份半宽半高同一套口径。
     */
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
        // 两条口径分开算（2026-11-27 第三轮第 1 条）：
        //   ① 认领（`covered`）按**整朵云 + 2px 宽容量**算 —— 格被视觉上盖住就别再兜底重盖
        //      （缝扫过一排格心时会留下「没人认领」的假洞，见 CLAIM_SLACK 常量）；
        //   ② 否决（`buries`）只看**擦边深度** —— 云体越过已解锁格心超过 KISS 才算压住。
        // 合并成一条的话，紧贴已解锁区的整列云都会因为「邻格擦边」被否掉（见 KISS 常量）。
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

        // ② 再决定收哪几朵：
        //    · 压着未解锁格 ⇒ 一定收（收口不能拿漏格换）；
        //    · 一格都没压住 ⇒ 只有当它「贴着未解锁格」且**不是往外多出一截**时才收 ——
        //      这一列认领云的跨度之内属于"补洞"（不许在雾里留缺口），跨度之外才由菱形半宽收口。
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
            // ⚠️ 老铺法在这里还摇一次噪声稀疏（`slotNoise > 0.35`）—— 那正是边缘锯齿的来源。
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
    // 云洞格由页面顶层那层代班（见 `attachPocket`），这里不重复盖。
    //
    // 落点**回到格点上**（不是格心）：格心 y 和格点 y 差着几十 px，单开一朵会让它和邻居都错开，
    // 四周留 13~35px 的空洞 —— 读起来像「掉了一块」。落在最近那个格点上，它就是这一列正常的一朵。
    // 补进来的这朵**跟着平铺的紧密度走**：同列最多允许叠到和平铺一样的 `stepY`。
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
        //   ① 压得住这格（`|Δx| ≤ 半朵云`、`|Δy| ≤ 半朵云高`）；
        //   ② 别比平铺叠得更狠（同列相邻两朵隔 ≥ `stepY` 都算正常）；
        //   ③ 压进已解锁格**最浅** —— 边界那一朵以前会压进去 56px，就是没算这条。
        // 三条冲突时按 ③ → ② → ① 让步：宁可让这朵云和邻居贴一下，也不能扣在已解锁地块上。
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
                const over = Math.max(0, depthIntoRevealed(x, y) - TERRITORY_CLOUD_KISS_PX);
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

/**
 * 铺满内容层要补的虚拟云格点，包括格网内没有内容的空格。
 *
 * ⚠️ 2026-11-27 起**地图云层不再用它**（改成 {@link territoryCloudSlots} 的平铺）。
 * 只剩「底部补云带」还在用：那一截是屏幕底、`MapViewport` 遮罩之外，与"只铺未解锁区"
 * 无关（引导收起底栏时用来盖住裸底图）。
 *
 * @param width 内容层宽
 * @param height 内容层高
 * @param occupied 真实云层已覆盖的格
 * @returns 与内容层矩形相交的云点
 */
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

/**
 * 「被地块包围」的未解锁格（岛屿内部的小洞）。
 *
 * 判据：未解锁格彼此连通（六邻），且**这一块碰不到地图边缘** —— 只要有一条未解锁路径通到
 * 边界，这块就是"外围雾"，不是洞。实现是反过来做的：从边缘的未解锁格灌一遍，剩下的就是洞。
 *
 * 封顶 `maxCells`（见 `TERRITORY_CLOUD_POCKET_MAX_CELLS`）：超过就整块放弃，
 * 免得"开局半张图未探索"被当成一个巨洞搬到 UI 之上。
 *
 * 三版口径：洞里的云**不再裁剪**（`territoryCloudPocketPatchPoints` 已整条删除）——
 * 原来按「洞格 + 六邻」铺 7 朵、再用"洞外扩 15px"的正像遮罩裁形，实机看是**一块白色六边形**，
 * 完全不像云。现在每格只放一朵、缩到 `TERRITORY_CLOUD_POCKET_SCALE`，保留"此处未解锁"的
 * 象征意义即可（第三轮：「不裁剪，只需要减少云朵数量，或者轻微缩小云朵的size」）。
 *
 * @returns 升序的 cellId 列表（可复现，便于用例直接比数组）
 */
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

/**
 * 要盖云的格：`sites` + `randomSites.candidateCells`（+ 起始格）。
 *
 * 口径（*「地图编辑器那都没有随机格子，就不要云了，配置没有的地方」*）：
 * 云不再"整张图铺满"，只有**配了内容的格位**盖云 —— 空白格位没有内容、也就永远不会解锁，
 * 盖上去的云永远散不掉，纯噪声。
 *
 * 每朵云只有格号与格心坐标（坐标 = 布局点，**未加 `HEX_GRID_CONTENT_LIFT`**，
 * 视图侧在 `sync` 里统一加）；`points` 缺该格时跳过（防御：布局永远与地图同源）。
 * 结果**去重 + 按 cellId 升序**（可复现；视图遍历顺序 = 渲染顺序）。
 */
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
