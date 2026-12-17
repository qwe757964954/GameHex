export interface IZCombatEffectSlideInput {
    readonly toX: number;
    readonly toY: number;
    readonly slideFromX?: number;
    readonly slideFromY?: number;
    readonly slideStartAt?: number;
    readonly slideSeconds?: number;
    readonly startedAt: number;
}

export function zcCombatEffectSlidePoint(
    event: Readonly<IZCombatEffectSlideInput>,
    now: number,
): { x: number; y: number } {
    const seconds = event.slideSeconds ?? 0;
    const fromX = event.slideFromX;
    const fromY = event.slideFromY;
    if (!(seconds > 0) || fromX === undefined || fromY === undefined) {
        return { x: event.toX, y: event.toY };
    }
    const startAt = event.slideStartAt ?? event.startedAt;
    const elapsed = now - startAt;

    const ratio = elapsed <= 0 ? 0 : elapsed >= seconds ? 1 : elapsed / seconds;
    return {
        x: fromX + (event.toX - fromX) * ratio,
        y: fromY + (event.toY - fromY) * ratio,
    };
}
