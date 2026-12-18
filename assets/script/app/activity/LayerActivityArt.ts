import { ActivityBoxPhase } from './LayerActivityTable';

export const ACTIVITY_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    btnGreen: 'act_btn_green',
    btnGray: 'act_btn_gray',
    btnBlue: 'act_btn_blue',
    boxTaken: 'act_box_taken',
    boxClaimable: 'act_box_claimable',
    boxLocked: 'act_box_locked',
});

export function boxArtKey(phase: ActivityBoxPhase): string {
    if (phase === ActivityBoxPhase.Taken) return 'boxTaken';
    return phase === ActivityBoxPhase.Claimable ? 'boxClaimable' : 'boxLocked';
}

export function buttonArtKey(tone: 'green' | 'blue' | 'gray'): string {
    if (tone === 'green') return 'btnGreen';
    if (tone === 'blue') return 'btnBlue';
    return 'btnGray';
}
