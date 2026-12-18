export const MATCH_REVEAL_GAP_MIN_SECONDS = 0.15;

export const MATCH_REVEAL_GAP_MAX_SECONDS = 0.5;

export const MATCH_MATCHED_STAY_SECONDS = 1.4;

export const MATCH_REVEAL_POP_SCALE = 0.92;

export const MATCH_REVEAL_POP_SECONDS = 0.12;

function unit(value: number): number {
    if (!Number.isFinite(value)) return 0;
    if (value <= 0) return 0;
    return value >= 1 ? 1 : value;
}

export function matchRevealDelays(count: number, random: () => number = Math.random): number[] {
    const numeric = Number(count);
    const total = Number.isFinite(numeric) ? Math.max(0, Math.floor(numeric)) : 0;
    const delays: number[] = [];
    let at = 0;
    for (let index = 0; index < total; index += 1) {
        if (index > 0) {
            const span = MATCH_REVEAL_GAP_MAX_SECONDS - MATCH_REVEAL_GAP_MIN_SECONDS;
            at += MATCH_REVEAL_GAP_MIN_SECONDS + unit(random()) * span;
        }
        delays.push(Math.round(at * 1000) / 1000);
    }
    return delays;
}

export function matchRevealTotalSeconds(count: number): number {
    const delays = matchRevealDelays(count, () => 1);
    return delays.length ? delays[delays.length - 1] : 0;
}
