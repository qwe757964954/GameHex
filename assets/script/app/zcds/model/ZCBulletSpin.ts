export interface IZCBulletSpin {

    readonly turnsPerSecond: number;
}

const ZC_BULLET_SPIN_DEGREES_PER_TURN = 360;

export function zcBulletSpinDegrees(
    spin: IZCBulletSpin | null | undefined,
    elapsedSeconds: number,
): number {
    if (!spin) return 0;
    const turns = spin.turnsPerSecond;
    if (!Number.isFinite(turns) || turns <= 0) return 0;
    const seconds = Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? elapsedSeconds : 0;
    const degrees = -ZC_BULLET_SPIN_DEGREES_PER_TURN * turns * seconds;
    return Number.isFinite(degrees) ? degrees : 0;
}

export function zcBulletSpinTurns(spin: IZCBulletSpin | null | undefined, elapsedSeconds: number): number {
    if (!spin) return 0;
    const turns = spin.turnsPerSecond;
    if (!Number.isFinite(turns) || turns <= 0) return 0;
    const seconds = Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? elapsedSeconds : 0;
    const value = turns * seconds;
    return Number.isFinite(value) ? value : 0;
}
