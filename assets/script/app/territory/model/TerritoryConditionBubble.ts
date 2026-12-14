import type { TerritoryMapConfig } from './TerritoryMapConfig';
import type { TerritoryProgress } from './TerritoryProgress';
import { territoryNodeMutedCells } from './TerritoryNodeUI';

/**
 * 锁住的地块头顶那颗「解锁条件」气泡（2026-12-11 第 186 批）。
 *
 * 需求原话：
 * > 「增加关卡预告的条件气泡提示（**不要现在的进度条了**）。68011 和 68014 的关卡预告显示
 * >  使用类似宝箱消耗的体力的气泡做提示；巡逻宝箱 1-1 的也用这个气泡做提示，展示的是
 * >  **地块 icon** 和当前需要解锁的个数（例如需要 40 个、已经解锁 30 个，剩余 10 个 ⇒ 显示 10）。
 * >  当条件气泡已达成，就只展示对号在气泡内、居中显示。巡逻宝箱 1-1 的『救救我』文字气泡互斥：
 * >  『救救我』显示 3 秒、条件气泡展示 12 秒，交替展示。」
 *
 * 三条口径（改之前先读）：
 *
 * ① **这是「同一条条件」的第二种画法**，替代了 182d 那条 `TerritoryUnlockProgress` 九宫格进度条：
 *    数据源一字不动 —— `site.unlock.requiredOpenedCellCount`（配表目标数）×
 *    `TerritoryProgress.confirmedOpenedCellCount`（服务端确认翻开的格数）。搬走的是**长相**：
 *    水滴底图里「地块 icon 在上、数字在下」。
 *
 * ② **数字一律是「还差几格」**（`required - opened`，达成 0）—— 2026-12-11 用户第二轮口径：
 *    > 「这个是需求数字，完成越多数字越小，不要绿色的进度底了」
 *    第一轮曾按站点类型分（`patrolChest` 给剩余、预告格给已翻开），本轮**合并成一种**：
 *    完成越多数字越小，两类格读起来同向。⚠️ 不要再按类型分支，也别退回「已翻开数」。
 *
 * ③ **气泡里没有进度底**：上半地块 icon、下半数字，靠数字本身表意。早先那条
 *    `frame_04_green` 竖向水线（`rate = opened / required`）已整条撤掉，连素材一起删了。
 *
 * ④ **达成（`opened >= required`）不再整条消失**：这一格的条件跨过去了，但可能还卡在别的闸
 *    （前置格没开 / 银币不够），此时气泡只画一个居中的**对号**，告诉玩家「条件已经不是拦路虎了」。
 *    真解锁 / 已占领之后两颗气泡一起收 —— 那由 {@link buildTerritoryConditionBubbles} 的判据挡掉。
 *
 * 零 `cc`：只有尺寸常量与纯函数，Node 单测直接跑；建节点全在
 * `view/TerritoryConditionBubbleView`。
 */

/** 气泡底图（米白水滴，与体力消耗气泡同一张 `frame_04`）。 */
export const TERRITORY_CONDITION_BUBBLE_FRAME_PATH = 'image/spawn-region/frame_04/spriteFrame';

/** 达成后气泡里那颗居中对号（`image/territory/icon_gou`，与锁标同目录 ⇒ 同进 auto-atlas）。 */
export const TERRITORY_CONDITION_BUBBLE_CHECK_PATH = 'image/territory/icon_gou/spriteFrame';

/** 底图自然尺寸，按原尺寸渲染，缩放会让描边发虚。 */
export const TERRITORY_CONDITION_BUBBLE_WIDTH = 77;
export const TERRITORY_CONDITION_BUBBLE_HEIGHT = 87;

/**
 * 气泡里那颗**地块 icon**（＝地皮图本身 `img_land_01` 的缩略）。
 *
 * 用户只说「展示的是地块 icon」，没给尺寸；30×30 与体力 icon（36×36）同档而略小 ——
 * 水滴上半的白区最宽只有 ~46px，再大就把描边顶出去了。
 */
export const TERRITORY_CONDITION_BUBBLE_ICON_SIZE = 30;

/**
 * icon / 数字 / 对号在气泡里的纵向落点（气泡中心为 0）。
 *
 * 没有进度水线之后，这一对就是**居中的整块**：icon 占 `+5 ~ +35`、数字占 `-26 ~ +2`，
 * 整体 `-26 ~ +35`、中心 `+4.5`，正对水滴圆肚子（87 高的底图去掉底部尾巴后，
 * 圆肚子中心约在 `+5`）。要挪整块只改这两个数，别单独挪其中一个（会立刻不对称）。
 * 对号取 `+2`（圆肚子里居中，不含尾巴）。
 */
export const TERRITORY_CONDITION_BUBBLE_ICON_Y = 20;
export const TERRITORY_CONDITION_BUBBLE_VALUE_Y = -12;
export const TERRITORY_CONDITION_BUBBLE_CHECK_Y = 2;

/**
 * 模型 / 角色 prefab 里**可选的**「气泡锚点」空节点名（局部 `y` = 可见顶）。
 *
 * BOSS 守卫从 2026-12-08 就在用这个名字（`TerritoryBossGuardView.measureTop`），
 * 条件气泡 / 「救救我」现在也认它 ⇒ 美术把空节点挂在模型任意位置（叶子尖、帽子、
 * 坐骑背），气泡就贴那儿，换模型不用改代码、也不用再来找一个写死的高度。
 *
 * 没有锚点就走实测：骨架读 artboard（`bossGuardVisibleTop`）、精灵读帧的可见高。
 */
export const TERRITORY_MODEL_BUBBLE_ANCHOR = 'bubbleAnchor';

/**
 * 模型可见顶与气泡**底边**之间的空隙（地图像素）。
 *
 * 用户口径（2026-12-11 第 186c 批）：「气泡的位置应该在模型的上方，间隔 2px，
 * 适配每个模型的高度」—— 2 与 BOSS 关卡气泡的 `TERRITORY_BOSS_BUBBLE_GAP_PX` 同档。
 */
export const TERRITORY_CONDITION_BUBBLE_MODEL_GAP_PX = 2;

/**
 * 气泡中心相对**格面中心**（`layout.points` 的原始 `y`）的高度（地图像素）
 * ＝ 模型可见顶 + 空隙 + 气泡半高。
 *
 * 🔴 **量纲只有一个**：`modelTop` 必须已经是「相对 `layout.points`」的口径
 * （＝ `cellCenter(point)` 那个点，站点模型就画在那儿）。站点 / BOSS 视图量出来的是
 * 「相对格心」的，得由 `TerritoryMapView.cellModelTop` 补
 * `HEX_GRID_CONTENT_LIFT`（角色 / 卡牌视图自己补了）——
 * 少补这一笔就是「气泡压在宝箱顶上一截」（2026-12-11 第 186h 批用户截图：
 * `territory_monsterBox_L*` 系列恒低 12.5px，其余三档因为自己带了抬升而看着正常）。
 *
 * `modelTop` 由**站点视图实测**（`TerritoryStationView.modelTopOffset()`：BOSS 走骨架 artboard、
 * 预告格走虚影帧、普通建筑 / 宝箱走自身 `Icon` 帧的可见高），所以每格跟着自己的模型高度走，
 * 不再写死一个「84 × 0.82 / 2」的半高（那样宝箱、BOSS、建筑全被放在同一条线上，
 * 表现为有的压顶、有的悬空 —— 12-11 用户截图就是这个）。
 *
 * 拿不到模型顶（纯锁格、`modelTop = null`）时按 0 算：气泡贴格面中心 + 2 + 半高，
 * 宁可贴近格面也不要凭空飘 40px（`setPosition(NaN)` 更糟：节点整块消失且零报错）。
 */
export function territoryConditionBubbleLiftOf(modelTop: number | null | undefined): number {
    const top = Number.isFinite(modelTop as number) ? Math.max(0, modelTop as number) : 0;
    return top + TERRITORY_CONDITION_BUBBLE_MODEL_GAP_PX + TERRITORY_CONDITION_BUBBLE_HEIGHT / 2;
}

/** 这一拍该挂条件气泡的一格。 */
export interface ITerritoryConditionBubble {
    readonly cellId: number;
    /** 已翻开的地块数（`TerritoryProgress.confirmedOpenedCellCount`）。 */
    readonly opened: number;
    /** 配表要求的目标数（`site.unlock.requiredOpenedCellCount`）。 */
    readonly required: number;
    /** 还差几格（`max(0, required - opened)`）—— 也就是气泡里那个数字。 */
    readonly remaining: number;
    /** 条件已达成 ⇒ 气泡里只画对号。 */
    readonly done: boolean;
    /** 气泡里那个数字：**恒为剩余数**（完成越多越小，见文件头 ②）。 */
    readonly value: number;
}

/**
 * 气泡里那个数字：**恒为「还差几格」**（`required - opened`，夹到 ≥ 0）。
 *
 * 2026-12-11 用户第二轮口径：「这个是需求数字，完成越多数字越小」—— 两类格（巡逻宝箱 /
 * 预告格）统一，不再按站点类型分支。达成时给 0（视图此时只画对号，数字被收掉）。
 */
export function territoryConditionBubbleRemaining(opened: number, required: number): number {
    const openedCount = Math.max(0, Math.floor(Number(opened) || 0));
    const requiredCount = Math.max(0, Math.floor(Number(required) || 0));
    return Math.max(0, requiredCount - openedCount);
}

/**
 * 这一拍要挂哪几颗条件气泡。
 *
 * 四条判据缺一不可（与 182d 那条进度条**同一套**，只是不再排除「已凑够」）：
 * ① 配了 `requiredOpenedCellCount`（没配 = 这一格没有累计条件）；
 * ② 这一格是**节点承载格**（不在 `territoryNodeMutedCells` 里）：一片巡逻区 4 格只挂一颗；
 * ③ 这一格**还没解锁、也还没被占领** —— 解锁之后条件已经跨过去，气泡会跟锁标一起消失；
 * ④ 跟着揭示走（`revealedCells`，不传 = 按「都露出」处理）：还压在云底下的格不提前透进度。
 *
 * 达成（`opened >= required`）仍然保留，`done = true` 交给视图画对号。
 */
export function buildTerritoryConditionBubbles(
    map: Pick<TerritoryMapConfig, 'sites'> | null | undefined,
    progress: Pick<TerritoryProgress, 'isCellUnlocked' | 'isOwned'> | null | undefined,
    openedCellCount: number,
    revealedCells?: readonly number[] | null,
): ITerritoryConditionBubble[] {
    if (!map || !progress) return [];
    const opened = Math.max(0, Math.floor(Number(openedCellCount) || 0));
    const muted = territoryNodeMutedCells(map.sites);
    const out: ITerritoryConditionBubble[] = [];
    for (const site of map.sites) {
        const required = site.unlock.requiredOpenedCellCount;
        if (required === undefined || required <= 0) continue;
        if (muted.has(site.cellId)) continue;
        if (progress.isCellUnlocked(site.cellId) || progress.isOwned(site.cellId)) continue;
        if (revealedCells && !revealedCells.includes(site.cellId)) continue;
        const remaining = territoryConditionBubbleRemaining(opened, required);
        out.push(Object.freeze({
            cellId: site.cellId,
            opened,
            required,
            remaining,
            done: opened >= required,
            value: remaining,
        }));
    }
    out.sort((a, b) => a.cellId - b.cellId);
    return out;
}

// ── 「救救我」与条件气泡的交替（巡逻宝箱 1-1）─────────────────────────

/** 「救救我」露脸的秒数（用户口径 3 秒）。 */
export const TERRITORY_RESCUE_BUBBLE_SECONDS = 3;

/** 条件气泡露脸的秒数（用户口径 12 秒）。 */
export const TERRITORY_CONDITION_BUBBLE_SECONDS = 12;

/** 两颗气泡的展示时长。表里没配时就用这一份（与 `monsterBoxRescue` 的两列默认值同源）。 */
export interface ITerritoryBubbleAlternation {
    readonly rescueSeconds: number;
    readonly conditionSeconds: number;
}

export const TERRITORY_BUBBLE_ALTERNATION_FALLBACK: ITerritoryBubbleAlternation = Object.freeze({
    rescueSeconds: TERRITORY_RESCUE_BUBBLE_SECONDS,
    conditionSeconds: TERRITORY_CONDITION_BUBBLE_SECONDS,
});

/** 把表里读到的两个秒数夹成可用值：非正 / 非有限一律退回默认（别让配错把气泡卡死）。 */
export function territoryBubbleAlternationOf(
    rescueSeconds: unknown,
    conditionSeconds: unknown,
): ITerritoryBubbleAlternation {
    const rescue = Number(rescueSeconds);
    const condition = Number(conditionSeconds);
    return Object.freeze({
        rescueSeconds: Number.isFinite(rescue) && rescue > 0 ? rescue : TERRITORY_RESCUE_BUBBLE_SECONDS,
        conditionSeconds: Number.isFinite(condition) && condition > 0 ? condition : TERRITORY_CONDITION_BUBBLE_SECONDS,
    });
}

/**
 * 交替相位：一个周期 = 救救我 + 条件气泡。
 *
 * 从 **0 秒起先播「救救我」**（3 秒），再切条件气泡（12 秒），循环 ——
 * 玩家第一眼看到的是「箱子里有人」，随后才是「还差几格」，与需求顺序一致。
 */
export function territoryBubbleShowsRescue(elapsed: number, alternation: ITerritoryBubbleAlternation): boolean {
    const rescueSeconds = alternation.rescueSeconds > 0 ? alternation.rescueSeconds : TERRITORY_RESCUE_BUBBLE_SECONDS;
    const conditionSeconds = alternation.conditionSeconds > 0
        ? alternation.conditionSeconds : TERRITORY_CONDITION_BUBBLE_SECONDS;
    const cycle = rescueSeconds + conditionSeconds;
    const time = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    return time % cycle < rescueSeconds;
}

// ── 解锁一格 ⇒ 地块小图标飞进气泡 + 数字跳动（2026-12-11 第 186d 批）─────────

/**
 * 用户口径（2026-12-11 第四轮）：
 * > 「激活地块后，地块小图标（类似卡牌碎片图标大小，可以小一点）飞到气泡上，数字跳动变化」
 *
 * 「激活地块」= 花银币**解锁**成功那一拍（`isCellUnlocked` 才变 true）。这一刻
 * `confirmedOpenedCellCount` +1 ⇒ 场上每颗条件气泡的「还差几格」都 -1。
 * 于是补一段因果表现：从那格飞一枚**地块 icon** 到每颗气泡上，落地才改数字（滚动跳变）。
 *
 * 为什么不是"点击那一拍就飞"：解锁是**服务端回包后**才记账的，数据更新与格子换态同一拍；
 * 点下去就飞会在请求失败 / 被抢时对着没解锁的格子演戏。
 */

/**
 * 飞行那枚地块小图标的边长（地图像素）。
 *
 * 用户说「类似卡牌碎片图标大小，可以小一点」—— 气泡里的固定 icon 是 30，这枚取 24：
 * 比气泡内那枚小一号，读作"从地块里飞出来的那一块"，落进气泡后换成气泡自己的 30。
 */
export const TERRITORY_CONDITION_FLIGHT_ICON_SIZE = 24;

/**
 * 飞行速度（地图像素 / 秒）。
 *
 * 用户口径（2026-12-11 第 186e 批）：「飞行速度约为 100px」—— 按**距离**定时长，
 * 不再固定 0.36s：近的两格慢悠悠、远的两格不会一闪而过，读数才是恒定的 100px/s。
 */
export const TERRITORY_CONDITION_FLIGHT_SPEED_PX = 100;

/** 单枚飞行时长的兜底（秒）：调用方拿不到距离（同一格）时用它。 */
export const TERRITORY_CONDITION_FLIGHT_SECONDS = 0.36;

/**
 * 时长上下夹。
 *
 * 上限按「一格」定：格面 123×90（`HEX_GRID_FACE_WIDTH/HEIGHT`），相邻格心距 90~123px ⇒
 * 0.9~1.2s，正好是玩家想要的那档速度感；跨半张图（>160px）才让它"超速"，别真飞成两秒
 * —— 飞行期间玩家什么都点不了，等落地才改数字。
 */
export const TERRITORY_CONDITION_FLIGHT_MIN_SECONDS = 0.16;
export const TERRITORY_CONDITION_FLIGHT_MAX_SECONDS = 1.6;

/** 二次贝塞尔控制点的拱高系数（乘 |dy|）：往斜上方兜一下，别直愣愣地穿过多颗地块。 */
export const TERRITORY_CONDITION_FLIGHT_ARC_RATIO = 0.5;

/** 拖尾段数：每段一个渐窄的白色三角（最后一段收成尖），沿贝塞尔曲线贴成一条尾巴。 */
export const TERRITORY_CONDITION_TRAIL_SEGMENTS = 3;

/** 拖尾覆盖的进度窗口（乘 0→1 的贝塞尔参数）：窗口越大尾巴越长。 */
export const TERRITORY_CONDITION_TRAIL_SPAN = 0.16;

/** 拖尾根部的半宽（地图像素），往尾端线性收到 0。 */
export const TERRITORY_CONDITION_TRAIL_ROOT_HALF_WIDTH = 7;

/** 拖尾根部与粒子中心之间的空隙：别把白三角糊在图标脸上。 */
export const TERRITORY_CONDITION_TRAIL_GAP_PX = 8;

/** 拖尾根部的不透明度（尾端按段衰减，最后一截几乎透明）。 */
export const TERRITORY_CONDITION_TRAIL_ALPHA = 0.9;

/** 落地时气泡「受击抖动」的时长（秒）。 */
export const TERRITORY_CONDITION_HIT_SECONDS = 0.24;

/** 受击抖动的最大位移（地图像素），按二次衰减。 */
export const TERRITORY_CONDITION_HIT_AMPLITUDE_PX = 3.5;

/** 落地后数字滚动到新值的时长（秒）。 */
export const TERRITORY_CONDITION_TICK_SECONDS = 0.26;

/** 数字滚动时那一弹的最大放大比例（相对基准 1）。 */
export const TERRITORY_CONDITION_TICK_POP_SCALE = 0.22;

/**
 * 「解锁 → 气泡补图标」的有效观察窗（毫秒）。
 *
 * 解锁回包到页面重渲染之间会隔几帧（写盘 + 钱包刷新 + 状态派发），所以 MapView 记下
 * **刚解锁的格**后不是当帧就扔，而是留一小会儿；条件气泡在**数字真的变小**的那一拍才消费它。
 * 超时没消费（玩家没挂任何条件气泡 / 这颗气泡连同格子一起消失了）就丢掉，免得很久以后
 * 点开别的东西时凭空飞一枚。
 */
export const TERRITORY_UNLOCK_FLIGHT_WINDOW_MS = 800;

export interface ITerritoryConditionFlightFrame {
    /** 0→1 的贝塞尔进度（已 quadOut，落地前沿最慢）。 */
    readonly progress: number;
    /** 控制点拱高系数，逐帧略降 ⇒ 尾段贴着目标落下。 */
    readonly arcRatio: number;
    /** 图标缩放：出场 0.62 → 0.16 比例时长到 1。 */
    readonly scale: number;
    /** 0→1；落地前 14% 快速淡出。 */
    readonly opacity: number;
}

/** {@link ITerritoryConditionFlightFrame} 的**可写**版本：视图逐帧复用，不在 `update` 里 new。 */
export interface ITerritoryConditionFlightFxSink {
    progress: number;
    arcRatio: number;
    scale: number;
    opacity: number;
}

/**
 * 飞行在 `elapsed` 秒时的帧；`false` = 还没出发 / 已落地（`out` 不可用）。
 *
 * `elapsed < 0` 是"还没轮到"（本批已不再错峰，保留这个分支是为了调用方传负值时
 * 不画出第一帧），`seconds` 逐枚不同 —— 按距离算出来的，见
 * {@link territoryConditionFlightSecondsOf}。
 */
export function writeTerritoryConditionFlightFx(
    elapsed: number,
    out: ITerritoryConditionFlightFxSink,
    seconds: number = TERRITORY_CONDITION_FLIGHT_SECONDS,
): boolean {
    const total = Number.isFinite(seconds) && seconds > 0 ? seconds : TERRITORY_CONDITION_FLIGHT_SECONDS;
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= total) return false;
    const k = elapsed / total;
    out.progress = 1 - (1 - k) * (1 - k);
    out.arcRatio = TERRITORY_CONDITION_FLIGHT_ARC_RATIO * (1 - k * 0.3);
    out.scale = 0.62 + 0.38 * Math.min(1, k / 0.16);
    out.opacity = k > 0.86 ? Math.max(0, (1 - k) / 0.14) : 1;
    return true;
}

/** {@link ITerritoryConditionFlightFxSink} 的一次性读取版（测试用；视图走零分配那份）。 */
export function territoryConditionFlightFx(elapsed: number): ITerritoryConditionFlightFrame | null {
    const frame: ITerritoryConditionFlightFxSink = { progress: 0, arcRatio: 0, scale: 0, opacity: 0 };
    return writeTerritoryConditionFlightFx(elapsed, frame) ? frame : null;
}

/**
 * 数字滚动到新值时该显示哪一档：`from` → `to` 的整数插值（quadOut）。
 *
 * 差 1 时是「2 → 1」这种干脆的跳变；差得多（服务端一次补好几种格）也不会只跳一下，
 * 而是从旧数滚到新数 —— 两种读数都成立。
 */
export function territoryConditionTickValue(from: number, to: number, elapsed: number): number {
    const start = Math.max(0, Math.round(Number(from) || 0));
    const end = Math.max(0, Math.round(Number(to) || 0));
    if (!Number.isFinite(elapsed) || elapsed <= 0) return start;
    if (elapsed >= TERRITORY_CONDITION_TICK_SECONDS) return end;
    const k = elapsed / TERRITORY_CONDITION_TICK_SECONDS;
    const eased = 1 - (1 - k) * (1 - k);
    return Math.round(start + (end - start) * eased);
}

/**
 * 数字滚动期间的缩放：单峰弹一下（`1 → 1.22 → 1`）。
 *
 * 只动 `Value` 那个节点的 scale，气泡底图与地块 icon 不动 —— 底图带描边，缩放会发虚。
 */
export function territoryConditionTickScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed >= TERRITORY_CONDITION_TICK_SECONDS) return 1;
    const k = elapsed / TERRITORY_CONDITION_TICK_SECONDS;
    return 1 + TERRITORY_CONDITION_TICK_POP_SCALE * Math.sin(Math.PI * k);
}

/**
 * 这一枚飞多久（秒）：恒速 {@link TERRITORY_CONDITION_FLIGHT_SPEED_PX}。
 *
 * 用户口径（第 186e 批）「飞行速度约为 100px」—— 所以时长**跟距离走**，不写死。
 * 距离取起终点的直线距离（弧线略长一点，读起来仍在 100px/s 附近）。
 */
export function territoryConditionFlightSecondsOf(distance: number): number {
    const length = Number.isFinite(distance) ? Math.abs(distance as number) : 0;
    if (length <= 1e-3) return TERRITORY_CONDITION_FLIGHT_SECONDS;
    const seconds = length / TERRITORY_CONDITION_FLIGHT_SPEED_PX;
    return Math.max(TERRITORY_CONDITION_FLIGHT_MIN_SECONDS,
        Math.min(TERRITORY_CONDITION_FLIGHT_MAX_SECONDS, seconds));
}

/**
 * 第 `bubbleIndex` 颗气泡该从哪个「刚激活格」起飞（用户口径：多个气泡 ⇒ 复制多个粒子，
 * **分别**飞向不同气泡 ⇒ 起点按序号轮转，别全挤在同一格上）。
 *
 * @returns `-1` = 没有可用起点（调用方不飞）。
 */
export function territoryConditionFlightOriginIndex(bubbleIndex: number, originCount: number): number {
    const count = Math.floor(Number(originCount) || 0);
    if (count <= 0) return -1;
    const index = Math.floor(Number(bubbleIndex) || 0);
    // 负数取模在 JS 里仍是负的，这里夹一下；`bubbleIndex` 只会 ≥ 0，但不留坑。
    const slot = ((index % count) + count) % count;
    return slot;
}

/** 与 `StationBadgeLayer` 同一个坐标系的点。 */
export interface ITerritoryConditionFlightPoint {
    x: number;
    y: number;
}

/**
 * 一枚飞行的**静态几何**：起点、控制点、终点（徽标层坐标）。
 *
 * 视图把它存在槽位上逐帧复用（只改 `controlY`），所以是可变对象 —— 别在外面共享。
 */
export interface ITerritoryConditionFlightPath {
    startX: number;
    startY: number;
    controlX: number;
    controlY: number;
    targetX: number;
    targetY: number;
}

/** 二次贝塞尔在 `progress` 处的点（与 `TerritoryHeroFlight` 同一条式子）。 */
export function writeTerritoryConditionFlightPoint(
    progress: number,
    path: ITerritoryConditionFlightPath,
    out: ITerritoryConditionFlightPoint,
): void {
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress as number)) : 0;
    const a = 1 - p;
    const aa = a * a;
    const ap2 = 2 * a * p;
    const pp = p * p;
    out.x = aa * path.startX + ap2 * path.controlX + pp * path.targetX;
    out.y = aa * path.startY + ap2 * path.controlY + pp * path.targetY;
}

/** 拖尾的一段（一个渐窄的白色三角／四边形）。 */
export interface ITerritoryConditionTrailQuad {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    cx: number;
    cy: number;
    dx: number;
    dy: number;
    alpha: number;
}

/** 逐段采样用的暂存（模块级复用：`step` 里绝不 new）。 */
const TRAIL_SAMPLE_X = new Float32Array(TERRITORY_CONDITION_TRAIL_SEGMENTS + 1);
const TRAIL_SAMPLE_Y = new Float32Array(TERRITORY_CONDITION_TRAIL_SEGMENTS + 1);
const TRAIL_SAMPLE_POINT: ITerritoryConditionFlightPoint = { x: 0, y: 0 };

/**
 * 这一帧的白色三角拖尾（沿**贝塞尔轨迹**往回采样，不是直线段）。
 *
 * 采样窗口 `[progress - span, progress]`：早、中段随进度滑动；起步阶段把窗口按
 * 已有进度收缩（否则所有采样点挤在起点上，切线是 0 ⇒ 拖尾瞬间变 NaN 消失）。
 *
 * @param out 预分配的段数组（长度 ≥ {@link TERRITORY_CONDITION_TRAIL_SEGMENTS}）。
 * @returns 真正写了几段；`0` = 这一帧不画（刚起步 / 已落地 / 蓝图上没有长度）。
 */
export function writeTerritoryConditionTrailQuads(
    path: ITerritoryConditionFlightPath,
    progress: number,
    opacity: number,
    out: ITerritoryConditionTrailQuad[],
): number {
    const segments = TERRITORY_CONDITION_TRAIL_SEGMENTS;
    if (out.length < segments) return 0;
    const alphaBase = Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 0;
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
    if (alphaBase <= 0.004) return 0;
    const span = Math.min(TERRITORY_CONDITION_TRAIL_SPAN, p);
    if (span <= 1e-4) return 0;
    for (let i = 0; i <= segments; i += 1) {
        writeTerritoryConditionFlightPoint(p - span * (i / segments), path, TRAIL_SAMPLE_POINT);
        TRAIL_SAMPLE_X[i] = TRAIL_SAMPLE_POINT.x;
        TRAIL_SAMPLE_Y[i] = TRAIL_SAMPLE_POINT.y;
    }
    // 根部沿切线后退一小段，别把白三角糊在粒子中心上。
    let dx = TRAIL_SAMPLE_X[0] - TRAIL_SAMPLE_X[1];
    let dy = TRAIL_SAMPLE_Y[0] - TRAIL_SAMPLE_Y[1];
    const headLength = Math.hypot(dx, dy);
    if (!(headLength > 1e-4)) return 0;
    const gap = Math.min(TERRITORY_CONDITION_TRAIL_GAP_PX, headLength * 0.9);
    TRAIL_SAMPLE_X[0] -= (dx / headLength) * gap;
    TRAIL_SAMPLE_Y[0] -= (dy / headLength) * gap;

    let count = 0;
    for (let i = 0; i < segments; i += 1) {
        const x0 = TRAIL_SAMPLE_X[i];
        const y0 = TRAIL_SAMPLE_Y[i];
        const x1 = TRAIL_SAMPLE_X[i + 1];
        const y1 = TRAIL_SAMPLE_Y[i + 1];
        let tx = x0 - x1;
        let ty = y0 - y1;
        const length = Math.hypot(tx, ty);
        if (!(length > 1e-4)) continue;
        tx /= length;
        ty /= length;
        const nx = -ty;
        const ny = tx;
        const w0 = TERRITORY_CONDITION_TRAIL_ROOT_HALF_WIDTH * (1 - i / segments);
        const w1 = TERRITORY_CONDITION_TRAIL_ROOT_HALF_WIDTH * (1 - (i + 1) / segments);
        const alpha = TERRITORY_CONDITION_TRAIL_ALPHA * (1 - (i + 0.5) / segments) * alphaBase;
        const quad = out[i] ?? (out[i] = { ax: 0, ay: 0, bx: 0, by: 0, cx: 0, cy: 0, dx: 0, dy: 0, alpha: 0 });
        quad.ax = x0 + nx * w0;
        quad.ay = y0 + ny * w0;
        quad.bx = x1 + nx * w1;
        quad.by = y1 + ny * w1;
        quad.cx = x1 - nx * w1;
        quad.cy = y1 - ny * w1;
        quad.dx = x0 - nx * w0;
        quad.dy = y0 - ny * w0;
        quad.alpha = Math.max(0, Math.min(1, alpha));
        count = i + 1;
    }
    return count;
}

/** 气泡受击抖动的一帧位移。 */
export interface ITerritoryConditionHitOffset {
    x: number;
    y: number;
}

/** 受击抖动来回几趟（横向 2 趟、纵向 3 趟 ⇒ 像被撞了一下在颤）。 */
const TERRITORY_CONDITION_HIT_WAVES = 2;

/**
 * 落地那一刻气泡的「受击抖动」：位移按二次衰减、横向为主。
 *
 * 写进 `out` 并返回 `true`；`false` = 已经停下（调用方把位移复位成 0）。
 * 只动**位移**不动缩放：底图带描边，缩放会发虚（数字的那一弹另有 `tickScale`）。
 */
export function writeTerritoryConditionHitOffset(
    elapsed: number,
    out: ITerritoryConditionHitOffset,
): boolean {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_CONDITION_HIT_SECONDS) return false;
    const k = elapsed / TERRITORY_CONDITION_HIT_SECONDS;
    const decay = (1 - k) * (1 - k);
    const phase = k * Math.PI * 2 * TERRITORY_CONDITION_HIT_WAVES;
    out.x = Math.sin(phase) * TERRITORY_CONDITION_HIT_AMPLITUDE_PX * decay;
    out.y = Math.sin(phase * 1.5) * TERRITORY_CONDITION_HIT_AMPLITUDE_PX * 0.5 * decay;
    return true;
}
