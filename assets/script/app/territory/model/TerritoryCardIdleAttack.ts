
export const TERRITORY_CARD_IDLE_SECONDS = 10;

export const TERRITORY_CARD_ATTACK_FALLBACK_SECONDS = 0.7;

export type TerritoryCardClip = 'idle' | 'attack';

export interface ITerritoryCardIdleAttackState {
    clip: TerritoryCardClip;
    elapsed: number;
}

export function createTerritoryCardIdleAttackState(): ITerritoryCardIdleAttackState {
    return { clip: 'idle', elapsed: 0 };
}

export function territoryCardAttackSecondsOf(measuredSeconds: number): number {
    return Number.isFinite(measuredSeconds) && measuredSeconds > 0
        ? measuredSeconds
        : TERRITORY_CARD_ATTACK_FALLBACK_SECONDS;
}

export function stepTerritoryCardIdleAttack(
    state: ITerritoryCardIdleAttackState,
    dt: number,
    attackSeconds: number,
): boolean {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    if (!(Number.isFinite(attackSeconds) && attackSeconds > 0)) return false;
    if (state.clip === 'idle') {
        state.elapsed += dt;
        if (state.elapsed < TERRITORY_CARD_IDLE_SECONDS) return false;
        state.clip = 'attack';
        state.elapsed = 0;
        return true;
    }
    state.elapsed += dt;
    if (state.elapsed < attackSeconds) return false;
    state.clip = 'idle';
    state.elapsed = 0;
    return true;
}
