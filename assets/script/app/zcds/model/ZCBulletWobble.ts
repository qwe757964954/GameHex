export enum ZCBulletWobbleAxis {
    X = 'x',
    Y = 'y',
}

export interface IZCBulletWobble {
    readonly axis: ZCBulletWobbleAxis;

    readonly amount: number;

    readonly periodSeconds: number;
}

const ZC_BULLET_WOBBLE_FRAME_COUNT = 4;

export function zcBulletWobbleScale(
    wobble: IZCBulletWobble | null | undefined,
    elapsedSeconds: number,
): number {
    if (!wobble) return 1;
    const amount = wobble.amount;
    const period = wobble.periodSeconds;
    if (!Number.isFinite(amount) || amount <= 0) return 1;
    if (!Number.isFinite(period) || period <= 0) return 1;
    const elapsed = Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0;

    const phase = ((elapsed % period) + period) % period / period;
    const segments = ZC_BULLET_WOBBLE_FRAME_COUNT - 1;
    const scaled = phase * segments;
    const index = Math.min(segments - 1, Math.floor(scaled));
    const fraction = scaled - index;
    const from = wobbleFrameValue(amount, index);
    const to = wobbleFrameValue(amount, index + 1);
    return from + (to - from) * fraction;
}

function wobbleFrameValue(amount: number, index: number): number {
    switch (index) {
        case 1: return 1 + amount;
        case 2: return 1 - amount;
        default: return 1;
    }
}

export function zcBulletWobbleScaleXY(
    wobble: IZCBulletWobble | null | undefined,
    elapsedSeconds: number,
): readonly [number, number] {
    const scale = zcBulletWobbleScale(wobble, elapsedSeconds);
    if (scale === 1) return [1, 1];
    return wobble?.axis === ZCBulletWobbleAxis.X ? [scale, 1] : [1, scale];
}
