import type { ZCDefenceWaveProgress } from '../model/ZCGameModel';

export const ZC_BOSS_WARNING_ANIMATION = 'ddz_jinggao_ani';

export const ZC_BOSS_WARNING_CENTER_OFFSET_Y = 0;

export const ZC_BOSS_WARNING_FALLBACK_SECONDS = 3;

export function zcShouldPlayBossWarning(
    progress: Pick<ZCDefenceWaveProgress, 'currentWaveId' | 'currentWaveIsBoss'> | null | undefined,
    playedWaveId: number | null,
): boolean {
    if (!progress || progress.currentWaveIsBoss !== true) return false;
    const waveId = progress.currentWaveId;
    if (typeof waveId !== 'number' || !Number.isFinite(waveId)) return false;
    return waveId !== playedWaveId;
}
