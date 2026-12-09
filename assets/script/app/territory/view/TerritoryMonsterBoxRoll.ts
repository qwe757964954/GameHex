/** 巡逻宝箱升级摇奖纯时间轴（星星虚影呼吸 + 宝箱颤动变白）。 */
import { easing } from 'cc';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';

export const TERRITORY_MONSTER_BOX_ROLL = {
    minSeconds: 1.2,
    pulseFastSeconds: 0.4,
    pulseSlowSeconds: 2.5 / 3,
    pulseRampSeconds: 0.6,
    whitenSeconds: 1.2,
    successFreezeSeconds: 0.08,
    fadeSeconds: 0.45,
    failFadeSeconds: 0.65,
    holdSeconds: 0.15,
    shakeHz: 7,
    shakeAmplitudeX: 4,
    shakeAmplitudeY: 2,
    shakeScaleAmplitude: 0.08,
    ghostMinScale: 0.805,
    ghostMaxScale: 1.495,
    ghostMinOpacity: 35,
    ghostMaxOpacity: 170,
    /** 等待升级回包的最大时长（秒），覆盖网络写超时，防止早退/丢包导致按钮永久锁死。 */
    maxWaitSeconds: 6,
} as const;

export enum TerritoryMonsterBoxRollPhase {
    Pulsing = 'pulsing',
    Pausing = 'pausing',
    Revealing = 'revealing',
    Done = 'done',
}

export interface ITerritoryMonsterBoxRollPose {
    readonly pulse: number;
    readonly shakeX: number;
    readonly shakeY: number;
    readonly shakeScale: number;
    readonly whiten: number;
    readonly revealing: boolean;
    readonly phase: TerritoryMonsterBoxRollPhase;
    readonly finished: boolean;
}

export interface ITerritoryMonsterBoxRollInput {
    readonly elapsed: number;
    readonly success: boolean | null;
    readonly resultAt: number | null;
}

/** 累积呼吸相位：周期由 pulseFast 线性增至 pulseSlow 并闭式积分以保证连续。 */
export function monsterBoxPulsePhaseAt(t: number): number {
    if (!Number.isFinite(t) || t <= 0) return 0;
    const { pulseFastSeconds: p0, pulseSlowSeconds: p1, pulseRampSeconds: ramp } = TERRITORY_MONSTER_BOX_ROLL;
    const k = (p1 - p0) / ramp;
    const head = Math.min(t, ramp);
    const cycles = Math.log(1 + (k * head) / p0) / k;
    return cycles + Math.max(0, t - ramp) / p1;
}

/** 呼吸值 0~1：`0.5 - 0.5cos` ⇒ 起手最小，一个来回回到最小。 */
export function monsterBoxPulseAt(t: number): number {
    return easing.sineInOut(2 * monsterBoxPulsePhaseAt(t));
}

/**
 * 宝箱颤动相位（弧度）：`2π · shakeHz · t`。
 *
 * **与呼吸解耦**（不再由 `monsterBoxPulsePhaseAt` 推）：用户 11-24 晚要求「原地快速抖动」，
 * 呼吸已快 3 倍但仍是 0.4~0.83s 一个来回（1.2~2.5Hz），抖动要 7Hz 才有「震」的观感。
 * 两条时间轴各管一件事：星星慢闪、宝箱急抖。
 *
 * 脏输入（NaN / 负数）按 0 处理 ⇒ 起手必然在「归零」姿态，点下去不会跳。
 */
function flutterPhase(t: number): number {
    const safe = Number.isFinite(t) && t > 0 ? t : 0;
    return Math.PI * 2 * TERRITORY_MONSTER_BOX_ROLL.shakeHz * safe;
}

/** 水平抖动（逻辑 px）：±`shakeAmplitudeX`，起手为 0。 */
export function monsterBoxShakeXAt(t: number): number {
    return TERRITORY_MONSTER_BOX_ROLL.shakeAmplitudeX * easing.sineOut(2 * flutterPhase(t) / Math.PI);
}

/** 垂直跳动（逻辑 px，正 = 上）：倍频于水平抖动 ⇒ 走「8」字轨迹，像震不是在平移。 */
export function monsterBoxShakeYAt(t: number): number {
    return TERRITORY_MONSTER_BOX_ROLL.shakeAmplitudeY * easing.sineOut(4 * flutterPhase(t) / Math.PI);
}

/** 缩放倍率：`1 ± shakeScaleAmplitude`，与水平抖动同相、起手恰为 1。 */
export function monsterBoxShakeScaleAt(t: number): number {
    return 1 + TERRITORY_MONSTER_BOX_ROLL.shakeScaleAmplitude * easing.sineOut(2 * flutterPhase(t) / Math.PI);
}

/** 结果到达后真正开始褪白的时刻（`max(最短演满, 回包时刻)`）。 */
export function monsterBoxRollSettleStart(resultAt: number | null): number {
    if (resultAt === null || !Number.isFinite(resultAt)) return Number.POSITIVE_INFINITY;
    return Math.max(TERRITORY_MONSTER_BOX_ROLL.minSeconds, Math.max(0, resultAt));
}

/** 呼吸 + 抖动三路的「常态」姿态（还没落定时每帧的取值；落定后也用它取冻结基准）。 */
function pulsingPoseAt(t: number): { pulse: number; shakeX: number; shakeY: number; shakeScale: number } {
    return {
        pulse: monsterBoxPulseAt(t),
        shakeX: monsterBoxShakeXAt(t),
        shakeY: monsterBoxShakeYAt(t),
        shakeScale: monsterBoxShakeScaleAt(t),
    };
}

/**
 * 算一帧姿态。视图每帧调一次，只读输入、不改输入。
 *
 * - 回包没到 ⇒ 一直 `pulsing`：呼吸照常、抖动照常、白度在 `whitenSeconds` 内爬到 1 后保持；
 * - **成功** ⇒ 先 `pausing`（{@link TERRITORY_MONSTER_BOX_ROLL.successFreezeSeconds} 内
 *   姿势与白度全部定住、图不换）⇒ 再 `revealing`（换图 + 白度 1→0 缓出）；
 * - **失败** ⇒ 直接 `revealing`，但相位被**时间膨胀**拖慢（越走越慢）+ 幅度衰减 ⇒ 节奏逐渐变缓；
 * - 收尾 `holdSeconds` 后 `finished`。
 *
 * 成功 / 失败的「小区分」就是这一条：**成功是顿一下再换，失败是慢慢泄劲**。
 */
export function monsterBoxRollPose(input: ITerritoryMonsterBoxRollInput): ITerritoryMonsterBoxRollPose {
    const elapsed = Number.isFinite(input.elapsed) ? Math.max(0, input.elapsed) : 0;
    const { whitenSeconds, fadeSeconds, successFreezeSeconds, failFadeSeconds, holdSeconds } = TERRITORY_MONSTER_BOX_ROLL;

    const pulsingWhiten = clamp01(elapsed / whitenSeconds);
    const settleStart = monsterBoxRollSettleStart(input.resultAt);

    // 结果没到（或比最短演满更晚）：呼吸 / 抖动不停、白度到顶后保持
    if (input.success === null || !Number.isFinite(settleStart) || elapsed < settleStart) {
        return { ...pulsingPoseAt(elapsed), whiten: pulsingWhiten, revealing: false, phase: TerritoryMonsterBoxRollPhase.Pulsing, finished: false };
    }

    const success = input.success === true;
    // 成功先顿住（白到顶、图不换），顿完才开始变化；失败没有这一拍
    const freeze = success ? successFreezeSeconds : 0;
    const fade = success ? fadeSeconds : failFadeSeconds;
    const frozen = pulsingPoseAt(settleStart);
    const fadeStart = settleStart + freeze;
    const fadeEnd = fadeStart + fade;
    const endAt = fadeEnd + holdSeconds;

    // ① 成功专属：最白 + 姿势冻结，`revealing` 仍为 false（这一拍绝不换图）
    if (elapsed < fadeStart) {
        return { ...frozen, whiten: 1, revealing: false, phase: TerritoryMonsterBoxRollPhase.Pausing, finished: false };
    }

    // ② 变化段
    if (elapsed < fadeEnd) {
        const k = clamp01((elapsed - fadeStart) / fade);
        // 1 → 0 的缓出：越接近结束退得越慢（白光「散开」而不是「被人关掉」）
        const release = 1 - easing.smooth(clamp01(k));
        if (success) {
            return {
                pulse: frozen.pulse * release,
                shakeX: frozen.shakeX * release,
                shakeY: frozen.shakeY * release,
                // 缩放要收敛到 1 而不是 0：`1 + (S - 1) · release`
                shakeScale: 1 + (frozen.shakeScale - 1) * release,
                whiten: release,
                revealing: true,
                phase: TerritoryMonsterBoxRollPhase.Revealing,
                finished: false,
            };
        }
        // 失败：时间膨胀 `x → x - x²/(2·fade)`（速度 ∝ 1 - x/fade，末速为 0）⇒ 相位越走越慢，
        // 再叠上幅度衰减 ⇒ 看着像陀螺泄劲，而不是「被人一把按停」。
        const x = elapsed - settleStart;
        const slow = pulsingPoseAt(settleStart + x - (x * x) / (2 * fade));
        return {
            pulse: slow.pulse * release,
            shakeX: slow.shakeX * release,
            shakeY: slow.shakeY * release,
            shakeScale: 1 + (slow.shakeScale - 1) * release,
            whiten: release,
            revealing: false,
            phase: TerritoryMonsterBoxRollPhase.Revealing,
            finished: false,
        };
    }

    // ③ 收尾：三路归零、白度到 0；成功保持「已换图」态直到演完
    return {
        pulse: 0,
        shakeX: 0,
        shakeY: 0,
        shakeScale: 1,
        whiten: 0,
        revealing: success,
        phase: elapsed >= endAt ? TerritoryMonsterBoxRollPhase.Done : TerritoryMonsterBoxRollPhase.Revealing,
        finished: elapsed >= endAt,
    };
}

/** 升级成功宝箱弹跳纯时间轴（总时长 0.52s，相对常态缩放的乘数，不依赖 tween）。 */
export const TERRITORY_MONSTER_BOX_BOUNCE_SECONDS = 0.52;

export function monsterBoxSuccessBounceScaleAt(elapsed: number): { readonly x: number; readonly y: number; readonly finished: boolean } {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return { x: 1, y: 1, finished: false };
    if (elapsed < 0.1) {
        const t = easing.quadOut(clamp01(elapsed / 0.1));
        return { x: 1 + (0.92 - 1) * t, y: 1 + (0.88 - 1) * t, finished: false };
    }
    if (elapsed < 0.28) {
        const t = easing.backOut(clamp01((elapsed - 0.1) / 0.18));
        return { x: 0.92 + (1.18 - 0.92) * t, y: 0.88 + (1.22 - 0.88) * t, finished: false };
    }
    if (elapsed < 0.42) {
        const t = easing.quadInOut(clamp01((elapsed - 0.28) / 0.14));
        return { x: 1.18 + (0.98 - 1.18) * t, y: 1.22 + (0.98 - 1.22) * t, finished: false };
    }
    if (elapsed < TERRITORY_MONSTER_BOX_BOUNCE_SECONDS) {
        const t = easing.sineOut(clamp01((elapsed - 0.42) / 0.1));
        return { x: 0.98 + (1 - 0.98) * t, y: 0.98 + (1 - 0.98) * t, finished: false };
    }
    return { x: 1, y: 1, finished: true };
}
