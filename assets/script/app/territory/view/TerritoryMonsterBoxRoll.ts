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

export function monsterBoxPulsePhaseAt(t: number): number {
    if (!Number.isFinite(t) || t <= 0) return 0;
    const { pulseFastSeconds: p0, pulseSlowSeconds: p1, pulseRampSeconds: ramp } = TERRITORY_MONSTER_BOX_ROLL;
    const k = (p1 - p0) / ramp;
    const head = Math.min(t, ramp);
    const cycles = Math.log(1 + (k * head) / p0) / k;
    return cycles + Math.max(0, t - ramp) / p1;
}

export function monsterBoxPulseAt(t: number): number {
    return easing.sineInOut(2 * monsterBoxPulsePhaseAt(t));
}

function flutterPhase(t: number): number {
    const safe = Number.isFinite(t) && t > 0 ? t : 0;
    return Math.PI * 2 * TERRITORY_MONSTER_BOX_ROLL.shakeHz * safe;
}

export function monsterBoxShakeXAt(t: number): number {
    return TERRITORY_MONSTER_BOX_ROLL.shakeAmplitudeX * easing.sineOut(2 * flutterPhase(t) / Math.PI);
}

export function monsterBoxShakeYAt(t: number): number {
    return TERRITORY_MONSTER_BOX_ROLL.shakeAmplitudeY * easing.sineOut(4 * flutterPhase(t) / Math.PI);
}

export function monsterBoxShakeScaleAt(t: number): number {
    return 1 + TERRITORY_MONSTER_BOX_ROLL.shakeScaleAmplitude * easing.sineOut(2 * flutterPhase(t) / Math.PI);
}

export function monsterBoxRollSettleStart(resultAt: number | null): number {
    if (resultAt === null || !Number.isFinite(resultAt)) return Number.POSITIVE_INFINITY;
    return Math.max(TERRITORY_MONSTER_BOX_ROLL.minSeconds, Math.max(0, resultAt));
}

function pulsingPoseAt(t: number): { pulse: number; shakeX: number; shakeY: number; shakeScale: number } {
    return {
        pulse: monsterBoxPulseAt(t),
        shakeX: monsterBoxShakeXAt(t),
        shakeY: monsterBoxShakeYAt(t),
        shakeScale: monsterBoxShakeScaleAt(t),
    };
}

export function monsterBoxRollPose(input: ITerritoryMonsterBoxRollInput): ITerritoryMonsterBoxRollPose {
    const elapsed = Number.isFinite(input.elapsed) ? Math.max(0, input.elapsed) : 0;
    const { whitenSeconds, fadeSeconds, successFreezeSeconds, failFadeSeconds, holdSeconds } = TERRITORY_MONSTER_BOX_ROLL;

    const pulsingWhiten = clamp01(elapsed / whitenSeconds);
    const settleStart = monsterBoxRollSettleStart(input.resultAt);

    if (input.success === null || !Number.isFinite(settleStart) || elapsed < settleStart) {
        return { ...pulsingPoseAt(elapsed), whiten: pulsingWhiten, revealing: false, phase: TerritoryMonsterBoxRollPhase.Pulsing, finished: false };
    }

    const success = input.success === true;
    const freeze = success ? successFreezeSeconds : 0;
    const fade = success ? fadeSeconds : failFadeSeconds;
    const frozen = pulsingPoseAt(settleStart);
    const fadeStart = settleStart + freeze;
    const fadeEnd = fadeStart + fade;
    const endAt = fadeEnd + holdSeconds;

    if (elapsed < fadeStart) {
        return { ...frozen, whiten: 1, revealing: false, phase: TerritoryMonsterBoxRollPhase.Pausing, finished: false };
    }

    if (elapsed < fadeEnd) {
        const k = clamp01((elapsed - fadeStart) / fade);
        const release = 1 - easing.smooth(clamp01(k));
        if (success) {
            return {
                pulse: frozen.pulse * release,
                shakeX: frozen.shakeX * release,
                shakeY: frozen.shakeY * release,
                shakeScale: 1 + (frozen.shakeScale - 1) * release,
                whiten: release,
                revealing: true,
                phase: TerritoryMonsterBoxRollPhase.Revealing,
                finished: false,
            };
        }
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
