import { hashNoise01 as burstNoise } from '../../../core/math/DeterministicNoise';
import { cubicOut } from '../../../core/math/Easing';
import { clamp01 } from '../../../core/math/Scalar';

/**
 * 对局棋盘中立资源奖励的格心粒子抛物线与数字弹出备用曲线（纯函数，不依赖引擎类型）。
 * 物理运动采用与蜂窝地形匹配的抛物线参数，并以 startedAt 为时间基线计算确定性状态，同时使用哈希取代随机数以保证同场回放可复现。
 */

/** 单次喷发生成的粒子数量上限。 */
export const ZC_NEUTRAL_BURST_COUNT = 12;

/** 喷发倒圆锥相对屏幕竖直轴的半顶角上限（度），同时作为粒子横向包络与轨迹校验基准。 */
export const ZC_NEUTRAL_BURST_HALF_ANGLE_DEG = 26;

/** 初速度（px/s）。*/
const ZC_NEUTRAL_BURST_SPEED = 650;

/** 初速度随机抖动比例（正负 12%），避免全部粒子轨线重合。 */
const ZC_NEUTRAL_BURST_SPEED_JITTER = 0.12;

/** 粒子重力加速度（每秒每秒像素）。 */
export const ZC_NEUTRAL_BURST_GRAVITY = 1500;

/**
 * 相邻两枚粒子的错峰发射间隔（秒），使 12 枚粒子依次出发而不挤在同一帧生成。
 */
const ZC_NEUTRAL_BURST_STAGGER_SECONDS = 0.025;

/** 单枚粒子的存活时长基准（秒）。*/
const ZC_NEUTRAL_BURST_LIFE_SECONDS = 1.1;

/** 粒子存活时长的随机抖动幅度（正负 15%）。 */
const ZC_NEUTRAL_BURST_LIFE_JITTER = 0.15;

/** 生命末段淡出时长（秒）——没落回地面的那几枚走这条。*/
const ZC_NEUTRAL_BURST_FADE_SECONDS = 0.25;

/** 落回地块表面后的快速淡出时长（秒）：从这一刻起 `offsetY` 冻在 0，不穿模。*/
export const ZC_NEUTRAL_BURST_SURFACE_FADE_SECONDS = 0.12;

/** 粒子基础缩放基准及随机幅度范围（最终在 0.8 到 1.2 倍之间）。 */
const ZC_NEUTRAL_BURST_BASE_SCALE = 1;
const ZC_NEUTRAL_BURST_SCALE_JITTER = 0.2;

/** 翻面频率区间（次/秒）：每枚落在这个区间里的随机值，12 枚不会同步翻。*/
const ZC_NEUTRAL_BURST_FLIP_MIN_HZ = 2;
const ZC_NEUTRAL_BURST_FLIP_MAX_HZ = 4;

/** 「+N」读数起点相对喷发原点的抬升（像素）—— 需求原话「上方间隔 40px」。*/
const ZC_NEUTRAL_BURST_LABEL_LIFT_PX = 40;

/** 「+N」在这 40px 之上再往上飘的距离（像素，与领地读数同值）。*/
const ZC_NEUTRAL_BURST_LABEL_RISE_PX = 96;

/** 「+N」读数的总时长（秒）。*/
export const ZC_NEUTRAL_BURST_LABEL_SECONDS = 1.15;

/** 数量飘字入场弹出段在总生命周期中的占比，该阶段从 0.6 倍放大至 1.18 倍后回落并淡出。 */
const ZC_NEUTRAL_BURST_LABEL_ENTRANCE_RATIO = 0.32;
const ZC_NEUTRAL_BURST_LABEL_POP_SCALE = 1.18;
const ZC_NEUTRAL_BURST_LABEL_FROM_SCALE = 0.6;

/**
 * 基于种子与下标生成的确定性哈希（返回 0 到 1 区间），用于回放一致的粒子形态抖动。
 */
/** 同一 `(seed, index, salt)` 的确定性噪声由 `core/math/DeterministicNoise` 提供。 */

function easeOutCubicClamped(t: number): number {
    return cubicOut(clamp01(t));
}

/** 单枚粒子的出射参数（一次喷发内恒定，逐帧只需要时间）。*/
export interface IZCNeutralBurstLaunch {
    /** 粒子出射相对竖直向上轴的偏角（弧度，右正左负，绝对值不超过半顶角）。 */
    readonly phi: number;
    /** 粒子初速度（每秒像素，已含速度抖动）。 */
    readonly speed: number;
    /** 初速度的横向分量（px/s）。*/
    readonly vx: number;
    /** 初速度的纵向分量（px/s，向上为正）。*/
    readonly vy: number;
    /** 基础缩放（`1` = icon 设计边长）；翻面只在这上面给 `y` 乘余弦。*/
    readonly baseScale: number;
    /** 翻面频率（次/秒，2~4）。*/
    readonly flipHz: number;
    /** 粒子翻面动画的初始相位（弧度，0 到 2 倍圆周率），使各粒子不同步翻面。 */
    readonly phase: number;
    /** 单枚粒子存活总时长（秒，含时长抖动）。 */
    readonly life: number;
}

/**
 * 生成第 index 枚粒子的确定性出射参数；下标越界或非整数时返回 null。
 */
export function zcNeutralBurstLaunch(
    seed: number,
    index: number,
    count: number = ZC_NEUTRAL_BURST_COUNT,
): IZCNeutralBurstLaunch | null {
    if (!Number.isInteger(index) || index < 0 || index >= count) return null;
    const halfAngle = (ZC_NEUTRAL_BURST_HALF_ANGLE_DEG * Math.PI) / 180;
    // 需求原式：`phi = random(-1, 1) * coneHalfAngle`
    const phi = (burstNoise(seed, index, 0) * 2 - 1) * halfAngle;
    const speed = ZC_NEUTRAL_BURST_SPEED
        * (1 + (burstNoise(seed, index, 1) * 2 - 1) * ZC_NEUTRAL_BURST_SPEED_JITTER);
    return {
        phi,
        speed,
        vx: speed * Math.sin(phi),
        vy: speed * Math.cos(phi),
        baseScale: ZC_NEUTRAL_BURST_BASE_SCALE
            * (1 + (burstNoise(seed, index, 2) * 2 - 1) * ZC_NEUTRAL_BURST_SCALE_JITTER),
        flipHz: ZC_NEUTRAL_BURST_FLIP_MIN_HZ
            + burstNoise(seed, index, 3) * (ZC_NEUTRAL_BURST_FLIP_MAX_HZ - ZC_NEUTRAL_BURST_FLIP_MIN_HZ),
        phase: burstNoise(seed, index, 4) * Math.PI * 2,
        life: ZC_NEUTRAL_BURST_LIFE_SECONDS
            * (1 + (burstNoise(seed, index, 5) * 2 - 1) * ZC_NEUTRAL_BURST_LIFE_JITTER),
    };
}

/** 单枚粒子在某一时刻的表现参数（全部相对喷发原点）。*/
export interface IZCNeutralBurstParticle {
    /** 相对喷发原点的横向偏移（像素）。*/
    readonly offsetX: number;
    /** 相对喷发原点的纵向偏移（像素，向上为正；落回台面后恒 0）。*/
    readonly offsetY: number;
    /** 横向缩放（恒等于基础缩放 —— 翻面不许影响宽度）。*/
    readonly scaleX: number;
    /** 粒子当前纵向缩放值，随余弦翻面周期变化并在负半周期呈背面效果。 */
    readonly scaleY: number;
    /** 粒子当前透明度（0 到 1）。 */
    readonly opacity: number;
}

/**
 * 计算第 index 枚粒子在喷发经过 elapsed 秒后的瞬时表现状态；未开始或已结束返回 null。
 * 轨迹在重力作用下沿抛物线上升并回落，在先触发的「落回台面淡出」或「生命周期结束淡出」时刻开始消退，避免穿模。
 */
export function zcNeutralBurstParticle(
    seed: number,
    index: number,
    elapsed: number,
    count: number = ZC_NEUTRAL_BURST_COUNT,
): IZCNeutralBurstParticle | null {
    if (!Number.isFinite(elapsed) || elapsed < 0) return null;
    const launch = zcNeutralBurstLaunch(seed, index, count);
    if (!launch) return null;

    const local = elapsed - index * ZC_NEUTRAL_BURST_STAGGER_SECONDS;
    if (local < 0) return null;

    const gravity = ZC_NEUTRAL_BURST_GRAVITY;
    const surfaceTime = (2 * launch.vy) / gravity;
    const reachesSurface = surfaceTime < launch.life;
    const fadeStart = reachesSurface ? surfaceTime : launch.life - ZC_NEUTRAL_BURST_FADE_SECONDS;
    const endTime = reachesSurface ? surfaceTime + ZC_NEUTRAL_BURST_SURFACE_FADE_SECONDS : launch.life;
    if (local >= endTime) return null;

    // 落地之后位置冻住（`flightTime` 夹到落点那一刻）：只淡出、不再横滑。
    const flightTime = Math.min(local, surfaceTime);
    const rawY = launch.vy * flightTime - 0.5 * gravity * flightTime * flightTime;
    const span = Math.max(1e-6, endTime - fadeStart);
    const opacity = local <= fadeStart ? 1 : 1 - (local - fadeStart) / span;
    // 翻面只周期性缩放纵轴，横轴维持基础缩放值。
    const flip = launch.flipHz * Math.PI * 2 * local + launch.phase;
    return {
        offsetX: launch.vx * flightTime,
        offsetY: Math.max(0, rawY),
        scaleX: launch.baseScale,
        scaleY: launch.baseScale * Math.cos(flip),
        opacity: Math.max(0, Math.min(1, opacity)),
    };
}

/** 「+N」读数在某一时刻的表现参数（相对「原点上方 40px」那个起点）。*/
export interface IZCNeutralBurstLabel {
    /** 相对读数起点的纵向位移（像素，向上为正）。*/
    readonly offsetY: number;
    readonly scale: number;
    /** 飘字透明度（0 到 1）。 */
    readonly opacity: number;
}

/**
 * 计算资源增益数值飘字在经过 elapsed 秒后的瞬时位置、缩放与透明度，播完返回 null。
 * 与粒子发射同时起播，采用先快后慢的抬升位移配合先弹后落并淡出的缩放曲线。
 */
export function zcNeutralBurstLabelFrame(elapsed: number): IZCNeutralBurstLabel | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= ZC_NEUTRAL_BURST_LABEL_SECONDS) return null;
    const progress = elapsed / ZC_NEUTRAL_BURST_LABEL_SECONDS;
    const offsetY = ZC_NEUTRAL_BURST_LABEL_RISE_PX * easeOutCubicClamped(progress);
    if (progress < ZC_NEUTRAL_BURST_LABEL_ENTRANCE_RATIO) {
        const entrance = easeOutCubicClamped(progress / ZC_NEUTRAL_BURST_LABEL_ENTRANCE_RATIO);
        const scale = ZC_NEUTRAL_BURST_LABEL_FROM_SCALE
            + (ZC_NEUTRAL_BURST_LABEL_POP_SCALE - ZC_NEUTRAL_BURST_LABEL_FROM_SCALE) * entrance;
        return { offsetY, scale, opacity: 1 };
    }
    const fade = (progress - ZC_NEUTRAL_BURST_LABEL_ENTRANCE_RATIO) / (1 - ZC_NEUTRAL_BURST_LABEL_ENTRANCE_RATIO);
    const scale = ZC_NEUTRAL_BURST_LABEL_POP_SCALE
        + (1 - ZC_NEUTRAL_BURST_LABEL_POP_SCALE) * easeOutCubicClamped(fade);
    return { offsetY, scale, opacity: 1 - fade * fade };
}
