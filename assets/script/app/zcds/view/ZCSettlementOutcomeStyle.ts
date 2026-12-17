import { ZCGameStatus } from '../model/ZCGameTypes';

export const ZC_OUTCOME_EFFECT_CENTER_OFFSET_Y = 0;

export const ZC_OUTCOME_WIN_ANIMATION = 'ddz_sgfc_sl_ani';
export const ZC_OUTCOME_LOSE_ANIMATION = 'ddz_sgfc_sb_ani';

export function zcOutcomeAnimationOf(status: string | null | undefined): string {
    if (status === ZCGameStatus.Victory) return ZC_OUTCOME_WIN_ANIMATION;
    if (status === ZCGameStatus.Defeat) return ZC_OUTCOME_LOSE_ANIMATION;
    return '';
}

export function zcOutcomeEffectSeconds(sweepSeconds: number): number {
    return Number.isFinite(sweepSeconds) && sweepSeconds > 0 ? sweepSeconds : 0;
}
