import { easing } from 'cc';
import { TERRITORY_SILVER_RES_ID, TERRITORY_STAMINA_RES_ID } from '../model/TerritoryIdleReward';
import { clamp01 } from '../../../core/math/Scalar';

/** 领地资源点与挂机奖励的表现分流。 */
export const TERRITORY_WALLET_RES_IDS: readonly number[] = Object.freeze([
    TERRITORY_SILVER_RES_ID,
    TERRITORY_STAMINA_RES_ID,
]);

/** 转出真源：飘字要按 id 选图标（银币 / 体力各一张图），别在调用方再抄一份 7 / 9。 */
export { TERRITORY_SILVER_RES_ID, TERRITORY_STAMINA_RES_ID };

/** 一条奖励的最小形状：两种来源（`ITerritoryGrantedReward` / `TerritoryIdleRewardGain`）都满足。 */
export interface ITerritoryRewardEntry {
    readonly resId: number;
    readonly amount: number;
}

export interface ITerritoryRewardSplit<T> {
    /** resId 7 / 9 ⇒ 走飘字。 */
    readonly gains: readonly T[];
    /** 其余 ⇒ 走奖励弹窗。 */
    readonly popup: readonly T[];
}

/** 这条奖励是不是「直接进钱包」的资源（进钱包才用飘字替代弹窗）。 */
export function isTerritoryWalletResId(resId: unknown): boolean {
    const id = Number(resId);
    if (!Number.isFinite(id)) return false;
    return TERRITORY_WALLET_RES_IDS.includes(id);
}

/** resId 映射到顶部资源栏对应字段 key（仅作表现落点，不参与发奖判断）。 */
export const TERRITORY_WALLET_RES_KEY: Readonly<Record<number, string>> = Object.freeze({
    [TERRITORY_SILVER_RES_ID]: 'gold',
    [TERRITORY_STAMINA_RES_ID]: 'end',
});

/** `resId` 对应的资源栏 key；不是银币 / 体力（或脏值）⇒ `null`。 */
export function territoryWalletResKeyOf(resId: unknown): string | null {
    const id = Number(resId);
    if (!Number.isFinite(id)) return null;
    return TERRITORY_WALLET_RES_KEY[id] ?? null;
}

/** 按 resId 将奖励分流为「飘字」与「弹窗」两组，保持原有顺序。 */
export function splitTerritoryRewards<T extends ITerritoryRewardEntry>(
    rewards: readonly T[],
): ITerritoryRewardSplit<T> {
    const gains: T[] = [];
    const popup: T[] = [];
    for (const reward of rewards ?? []) {
        if (reward && isTerritoryWalletResId(reward.resId)) gains.push(reward);
        else popup.push(reward);
    }
    return { gains, popup };
}

// ── 升起曲线（纯函数采样 —— 与 `TerritoryHexFlip` 同一套路） ──

/** 一条飘字的总时长（秒）。 */
export const TERRITORY_GAIN_SECONDS = 1.15;
/** 整条飘字期间向上飘多少像素。 */
export const TERRITORY_GAIN_RISE_PX = 96;
/** 入场段（缩放弹出 + 大部分位移）占整条时长的比例；之后是淡出段。 */
export const TERRITORY_GAIN_ENTRANCE_RATIO = 0.32;
/** 入场段末尾的峰值缩放（>1 才看得见"弹一下"）。 */
export const TERRITORY_GAIN_POP_SCALE = 1.18;
/** 入场段的起始缩放。 */
export const TERRITORY_GAIN_FROM_SCALE = 0.6;
/** 同一格同时飘多条（银币 + 体力）时的纵向间距。 */
export const TERRITORY_GAIN_STACK_GAP_PX = 40;
/** 飘字起点相对喷发原点（= 格心，见 `territoryBurstParticle` 的说明）的抬升。 */
export const TERRITORY_GAIN_START_LIFT_PX = 40;

/** 合成读数**（随机格：统一图标 + 数量之和）在 {@link TERRITORY_GAIN_START_LIFT_PX} 之上 */
export const TERRITORY_GAIN_READOUT_EXTRA_LIFT_PX = 30;

/** 合成读数**的起点抬升（= `TERRITORY_GAIN_START_LIFT_PX + EXTRA`，恒 70）。 */
export const TERRITORY_GAIN_READOUT_LIFT_PX =
    TERRITORY_GAIN_START_LIFT_PX + TERRITORY_GAIN_READOUT_EXTRA_LIFT_PX;

/** 图标与数字之间的间隙（px）。prefab 里的样张（`+100`）也是按这个值摆的。 */
export const TERRITORY_GAIN_ICON_TEXT_GAP_PX = 6;

/** {@link territoryGainContentX} 的结果：两个子节点的 `x`（相对飘字节点原点）。 */
export interface ITerritoryGainContentX {
    readonly iconX: number;
    readonly textX: number;
}

/** 把「图标 + 数字」整组按中心摆正：组中心恒在 `0`。 */
export function territoryGainContentX(
    iconWidth: number,
    textWidth: number,
    iconAnchorX = 0.5,
    textAnchorX = 0,
): ITerritoryGainContentX | null {
    // `Number.isFinite` 一并挡掉 NaN / ±Infinity：只要不是有限正数就当"没读到"。
    if (!(Number.isFinite(iconWidth) && iconWidth > 0)) return null;
    if (!(Number.isFinite(textWidth) && textWidth > 0)) return null;
    const left = -(iconWidth + TERRITORY_GAIN_ICON_TEXT_GAP_PX + textWidth) / 2;
    return {
        iconX: left + iconWidth * iconAnchorX,
        textX: left + iconWidth + TERRITORY_GAIN_ICON_TEXT_GAP_PX + textWidth * textAnchorX,
    };
}

export interface ITerritoryGainFx {
    /** 相对起点的纵向位移（像素，向上为正）。 */
    readonly offsetY: number;
    readonly scale: number;
    /** 0 → 1（淡出用）。 */
    readonly opacity: number;
}

function easeOutCubicClamped(t: number): number {
    return easing.cubicOut(clamp01(t));
}

/** 播到第 `elapsed` 秒时的表现参数；`null` = 已播完（该回收了）。 */
export function territoryGainFx(elapsed: number): ITerritoryGainFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_GAIN_SECONDS) return null;
    const progress = elapsed / TERRITORY_GAIN_SECONDS;
    const offsetY = TERRITORY_GAIN_RISE_PX * easeOutCubicClamped(progress);
    if (progress < TERRITORY_GAIN_ENTRANCE_RATIO) {
        const entrance = easeOutCubicClamped(progress / TERRITORY_GAIN_ENTRANCE_RATIO);
        const scale = TERRITORY_GAIN_FROM_SCALE
            + (TERRITORY_GAIN_POP_SCALE - TERRITORY_GAIN_FROM_SCALE) * entrance;
        return { offsetY, scale, opacity: 1 };
    }
    const fade = (progress - TERRITORY_GAIN_ENTRANCE_RATIO) / (1 - TERRITORY_GAIN_ENTRANCE_RATIO);
    const scale = TERRITORY_GAIN_POP_SCALE
        + (1 - TERRITORY_GAIN_POP_SCALE) * easeOutCubicClamped(fade);
    return { offsetY, scale, opacity: 1 - easing.quadIn(fade) };
}

// ── 喷发曲线（纯函数采样 —— 与上面那条升起曲线同一套路） ──

/** 一次喷发吐出多少个图标（需求口径：12；**满喷**的上限，实际个数按奖励量分级）。 */
export const TERRITORY_GAIN_BURST_COUNT = 12;

/** 粒子数按奖励总量分级 */
export const TERRITORY_GAIN_BURST_COUNT_SPARSE = 5;
export const TERRITORY_GAIN_BURST_COUNT_MEDIUM = 9;
/** 稀疏档的上界（不含）：总量 `< 50` ⇒ 稀疏。 */
export const TERRITORY_GAIN_BURST_SPARSE_BELOW = 50;
/** 中档的上界（含）：总量 `> 200` ⇒ 满喷。 */
export const TERRITORY_GAIN_BURST_DENSE_ABOVE = 200;

/** 奖励总量 → 喷发粒子数（见上面那张表）。 */
export function territoryBurstCountForTotal(total: number): number {
    if (!Number.isFinite(total) || total < TERRITORY_GAIN_BURST_SPARSE_BELOW) {
        return TERRITORY_GAIN_BURST_COUNT_SPARSE;
    }
    if (total <= TERRITORY_GAIN_BURST_DENSE_ABOVE) return TERRITORY_GAIN_BURST_COUNT_MEDIUM;
    return TERRITORY_GAIN_BURST_COUNT;
}

/** 倒锥的半顶角（度）：出射方向与屏幕竖直轴的夹角上限（默认 26°）。 */
export const TERRITORY_GAIN_BURST_HALF_ANGLE_DEG = 26;

/** 初速度（px/s）。 */
export const TERRITORY_GAIN_BURST_SPEED = 650;

/** 初速度的随机幅度（±12%）—— 不加抖动的话 12 条轨迹会叠成一束。 */
export const TERRITORY_GAIN_BURST_SPEED_JITTER = 0.12;

/** 重力加速度（px/s²）：抛物线靠它把粒子拉回来。 */
export const TERRITORY_GAIN_BURST_GRAVITY = 1500;

/** 相邻两颗粒子的出发间隔（秒）。 */
export const TERRITORY_GAIN_BURST_STAGGER_SECONDS = 0.025;

/** 单颗粒子的存活时长基准（秒）。 */
export const TERRITORY_GAIN_BURST_LIFE_SECONDS = 1.1;

/** 存活时长的随机幅度（±15%）。 */
export const TERRITORY_GAIN_BURST_LIFE_JITTER = 0.15;

/** 生命末段淡出时长（秒）——没落回地面的那几颗走这条。 */
export const TERRITORY_GAIN_BURST_FADE_SECONDS = 0.25;

/** 落回地块表面后的快速淡出时长（秒）。 */
export const TERRITORY_GAIN_BURST_SURFACE_FADE_SECONDS = 0.12;

/** 基础缩放的基准值（`1` = icon 的设计边长）与随机幅度 ⇒ 实际 0.8 ~ 1.2。 */
const TERRITORY_GAIN_BURST_BASE_SCALE = 1;
export const TERRITORY_GAIN_BURST_SCALE_JITTER = 0.2;

/** 「由小变大」的膨大时长（秒）——需求 */
export const TERRITORY_GAIN_BURST_GROW_SECONDS = 0.18;

/** 出生那一帧的缩放系数（相对 `baseScale`）。 */
export const TERRITORY_GAIN_BURST_GROW_START_SCALE = 0.15;

/** 自转速度区间（圈/秒）：每颗取区间内的随机值，12 颗不会同步转。 */
export const TERRITORY_GAIN_BURST_SPIN_MIN_HZ = 0.6;
export const TERRITORY_GAIN_BURST_SPIN_MAX_HZ = 1.1;

/** 整次喷发的上限时长（秒）= 最后一颗的出发时刻 + 它可能达到的最长生命。 */
export const TERRITORY_GAIN_BURST_TOTAL_SECONDS = (TERRITORY_GAIN_BURST_COUNT - 1) * TERRITORY_GAIN_BURST_STAGGER_SECONDS
    + TERRITORY_GAIN_BURST_LIFE_SECONDS * (1 + TERRITORY_GAIN_BURST_LIFE_JITTER);

/** 按**本次粒子数**算整喷上限（粒子少 ⇒ 错峰铺开的尾巴也短）。 */
export function territoryBurstTotalSeconds(count: number = TERRITORY_GAIN_BURST_COUNT): number {
    const safe = Number.isFinite(count) ? Math.max(1, Math.floor(count)) : TERRITORY_GAIN_BURST_COUNT;
    return (safe - 1) * TERRITORY_GAIN_BURST_STAGGER_SECONDS
        + TERRITORY_GAIN_BURST_LIFE_SECONDS * (1 + TERRITORY_GAIN_BURST_LIFE_JITTER);
}

/** 确定性哈希 → `[0, 1)`：给「同一 index 每次喷发长得不一样」的抖动取值用。 */
function burstNoise(seed: number, index: number, salt: number): number {
    let h = Math.imul(seed | 0, 0x27d4eb2d)
        ^ Math.imul(index + 1, 0x9e3779b1)
        ^ Math.imul(salt + 1, 0x85ebca6b);
    h = (h ^ (h >>> 15)) | 0;
    h = Math.imul(h, 0x2545f491);
    h = (h ^ (h >>> 13)) | 0;
    return (h >>> 0) / 4294967296;
}

/** 单颗粒子的**出射参数**（一次喷发内恒定，逐帧只需要时间）。 */
export interface ITerritoryBurstLaunch {
    /** 出射方向相对屏幕竖直轴的偏角（弧度，右正左负），`|phi| ≤ 半顶角`。 */
    readonly phi: number;
    /** 初速度（px/s，含 ±12% 抖动）。 */
    readonly speed: number;
    /** 初速度的横向分量（px/s）。 */
    readonly vx: number;
    /** 初速度的纵向分量（px/s，向上为正）。 */
    readonly vy: number;
    /** 基础缩放（`1` = icon 设计边长）；「由小变大」在这个值上乘生长系数。 */
    readonly baseScale: number;
    /** 自转速度（**圈/秒**，0.6~1.1）。 */
    readonly spinHz: number;
    /** 自转初始相位（弧度，0~2π）—— 每颗不同，避免 12 颗同步转。 */
    readonly phase: number;
    /** 这一颗的存活时长（秒，1.1 ±15%）。 */
    readonly life: number;
}

/** 第 `index` 颗粒子的出射参数（确定性：同一 `(seed, index)` 恒等）。 */
export function territoryBurstLaunch(
    seed: number,
    index: number,
    count: number = TERRITORY_GAIN_BURST_COUNT,
): ITerritoryBurstLaunch | null {
    if (!Number.isInteger(index) || index < 0 || index >= count) return null;
    const halfAngle = (TERRITORY_GAIN_BURST_HALF_ANGLE_DEG * Math.PI) / 180;
    // 需求原式：`phi = random(-1, 1) * coneHalfAngle`
    const phi = (burstNoise(seed, index, 0) * 2 - 1) * halfAngle;
    // 需求原文：初速带 ±12% 随机量，避免轨迹雷同。
    const speed = TERRITORY_GAIN_BURST_SPEED
        * (1 + (burstNoise(seed, index, 1) * 2 - 1) * TERRITORY_GAIN_BURST_SPEED_JITTER);
    return {
        phi,
        speed,
        vx: speed * Math.sin(phi),
        vy: speed * Math.cos(phi),
        baseScale: TERRITORY_GAIN_BURST_BASE_SCALE
            * (1 + (burstNoise(seed, index, 2) * 2 - 1) * TERRITORY_GAIN_BURST_SCALE_JITTER),
        spinHz: TERRITORY_GAIN_BURST_SPIN_MIN_HZ
            + burstNoise(seed, index, 3) * (TERRITORY_GAIN_BURST_SPIN_MAX_HZ - TERRITORY_GAIN_BURST_SPIN_MIN_HZ),
        phase: burstNoise(seed, index, 4) * Math.PI * 2,
        life: TERRITORY_GAIN_BURST_LIFE_SECONDS
            * (1 + (burstNoise(seed, index, 5) * 2 - 1) * TERRITORY_GAIN_BURST_LIFE_JITTER),
    };
}

/** 单颗粒子在某一时刻的表现参数（全部**相对喷发原点**）。 */
export interface ITerritoryBurstParticle {
    /** 相对喷发原点的横向偏移（像素）。 */
    readonly offsetX: number;
    /** 相对喷发原点的纵向偏移（像素，向上为正；落回台面后恒 0）。 */
    readonly offsetY: number;
    /** 等比缩放（横纵同一个值）。 */
    readonly scale: number;
    /** 平面自转角度（度，可超过 360）. 持续累加，不归零 —— 归零会在回转点卡一帧。 */
    readonly rotation: number;
    /** 0 → 1（每颗粒子各自淡出）。 */
    readonly opacity: number;
}

/** 计算第 index 颗粒子在 elapsed 秒时的表现参数，未出现或已消失时返回 null。 */
export function territoryBurstParticle(
    seed: number,
    index: number,
    elapsed: number,
    count: number = TERRITORY_GAIN_BURST_COUNT,
): ITerritoryBurstParticle | null {
    if (!Number.isFinite(elapsed) || elapsed < 0) return null;
    const launch = territoryBurstLaunch(seed, index, count);
    if (!launch) return null;

    const local = elapsed - index * TERRITORY_GAIN_BURST_STAGGER_SECONDS;
    if (local < 0) return null;

    const gravity = TERRITORY_GAIN_BURST_GRAVITY;
    const surfaceTime = (2 * launch.vy) / gravity;
    const reachesSurface = surfaceTime < launch.life;
    const fadeStart = reachesSurface ? surfaceTime : launch.life - TERRITORY_GAIN_BURST_FADE_SECONDS;
    const endTime = reachesSurface ? surfaceTime + TERRITORY_GAIN_BURST_SURFACE_FADE_SECONDS : launch.life;
    if (local >= endTime) return null;

    // 落地之后位置冻住（`flightTime` 夹到落点那一刻）：只淡出、不再横滑
    const flightTime = Math.min(local, surfaceTime);
    const rawY = launch.vy * flightTime - 0.5 * gravity * flightTime * flightTime;
    const span = Math.max(1e-6, endTime - fadeStart);
    const opacity = local <= fadeStart ? 1 : 1 - (local - fadeStart) / span;
    // 需求 由小变大（去掉旧版的余弦翻面）+ 持续自转。
    const growProgress = Math.min(1, local / TERRITORY_GAIN_BURST_GROW_SECONDS);
    const growEased = easing.cubicOut(growProgress);
    const grow = TERRITORY_GAIN_BURST_GROW_START_SCALE
        + (1 - TERRITORY_GAIN_BURST_GROW_START_SCALE) * growEased;
    return {
        offsetX: launch.vx * flightTime,
        // 落地那一刻起 y 就恒为 0：宁可「趴在表面淡出」，也不能往下穿进地块。
        offsetY: Math.max(0, rawY),
        scale: launch.baseScale * grow,
        // 相位（弧度）换算成度：视图直接写 `node.angle`。
        rotation: launch.spinHz * 360 * local + (launch.phase * 180) / Math.PI,
        opacity: Math.max(0, Math.min(1, opacity)),
    };
}
