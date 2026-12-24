import { COMMON_ART_ROOT, MONTHCARD_ART_ROOT, spriteFramePath } from '../ArtPaths';
import { resIconRoot } from '../common/ResTypes';
import { MONTH_CARD_TYPE_PREMIUM } from './MonthCardGiftTable';

export const MONTHCARD_ART = {
    panelBg: 'bg',
    bgNormal: 'yueka_bg_normal',
    bgRich: 'yueka_bg_rich',
    dayRewardBg: 'day_reward_bg',
    gainBubble: 'gain_bubble',
    dotNormal: 'priv_dot_normal',
    dotRich: 'priv_dot_rich',
    boughtTag: 'bought_tag',
    btnBase: 'btn_base',
    btnClaim: 'btn_icon_claim',
    btnTaken: 'btn_icon_taken',
} as const;

export const MONTHCARD_FRAME_NAMES: readonly string[] = Object.freeze([
    MONTHCARD_ART.bgNormal,
    MONTHCARD_ART.bgRich,
    MONTHCARD_ART.dotNormal,
    MONTHCARD_ART.dotRich,
]);

export function backgroundArtForType(type: number): string {
    return type === MONTH_CARD_TYPE_PREMIUM ? MONTHCARD_ART.bgRich : MONTHCARD_ART.bgNormal;
}

export function dotArtForType(type: number): string {
    return type === MONTH_CARD_TYPE_PREMIUM ? MONTHCARD_ART.dotRich : MONTHCARD_ART.dotNormal;
}

const MONTHCARD_SHARED_ART: Readonly<Record<string, { root: string; name: string }>> = Object.freeze({
    [MONTHCARD_ART.btnBase]: { root: COMMON_ART_ROOT, name: 'ui/button/btn_secondary_green' },
    [MONTHCARD_ART.btnClaim]: { root: COMMON_ART_ROOT, name: 'ui/button/btn_primary_yellow' },
    [MONTHCARD_ART.btnTaken]: { root: COMMON_ART_ROOT, name: 'ui/button/btn_secondary_green' },
});

export function monthCardArtRef(name: string): { root: string; name: string } {
    return MONTHCARD_SHARED_ART[name] ?? { root: MONTHCARD_ART_ROOT, name };
}

export function currencyRewardFramePath(iconArt: string): string {
    return iconArt.length > 0 ? spriteFramePath(resIconRoot(iconArt), iconArt) : '';
}

export const MONTHCARD_ENTRY_PREFAB_PATH = 'ui/MonthCardGift/MonthCardGiftEntry';
