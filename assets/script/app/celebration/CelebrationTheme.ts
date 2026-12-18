import { Color } from 'cc';
import { ECelebrationRankSegment } from './CelebrationTable';
import {
    OS_POWER_TEXT_STROKE,
    OS_RANK_TEXT_STROKE,
    osPowerTextColor,
    osRankTextColor,
    osTint,
} from './CelebrationArt';

function frozenColor(rgb: readonly [number, number, number]): Color {
    return Object.freeze(new Color(rgb[0], rgb[1], rgb[2], 255));
}

const RANK_TEXT_COLORS: Readonly<Record<ECelebrationRankSegment, Color>> = Object.freeze({
    [ECelebrationRankSegment.First]: frozenColor(osRankTextColor(ECelebrationRankSegment.First)),
    [ECelebrationRankSegment.SecondThird]: frozenColor(osRankTextColor(ECelebrationRankSegment.SecondThird)),
    [ECelebrationRankSegment.Other]: frozenColor(osRankTextColor(ECelebrationRankSegment.Other)),
});

export const OS_THEME_COLORS = Object.freeze({
    rankText: RANK_TEXT_COLORS,
    rankTextStroke: frozenColor(OS_RANK_TEXT_STROKE),
    powerTextReached: frozenColor(osPowerTextColor(true)),
    powerTextUnreached: frozenColor(osPowerTextColor(false)),
    powerTextStroke: frozenColor(OS_POWER_TEXT_STROKE),
    tintNormal: frozenColor(osTint(false)),
    tintGray: frozenColor(osTint(true)),
});