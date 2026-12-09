/**
 * 章节切换转场的纯时间轴与状态步进（按进度采样）。
 */

import { easing } from 'cc';
import { clamp01Finite } from '../../../core/math/Scalar';
import {
    territoryBattleIntroInFxAt,
    territoryBattleIntroOutFxAt,
    type ITerritoryBattleIntroFx,
} from './TerritoryBattleIntro';

export const TERRITORY_CHAPTER_SWITCH_LEAD_SECONDS = 0.1;
export const TERRITORY_CHAPTER_SWITCH_COVER_SECONDS = 0.32;
export const TERRITORY_CHAPTER_SWITCH_REVEAL_SECONDS = 0.58;
export const TERRITORY_CHAPTER_SWITCH_RISE_RATIO = 0.45;
const TERRITORY_CHAPTER_SWITCH_SINK_RATIO = 0.25;
export const TERRITORY_CHAPTER_SWITCH_WAIT_MAX_SECONDS = 6;

export enum TerritoryChapterSwitchPhase {
    Lead = 'lead',
    Cover = 'cover',
    Wait = 'wait',
    Reveal = 'reveal',
    Done = 'done',
}

export interface ITerritoryChapterSwitchState {
    readonly from: number;
    readonly to: number;
    phase: TerritoryChapterSwitchPhase;
    elapsed: number;
    readonly rise: number;
    deferRender: boolean;
}

export interface ITerritoryChapterSwitchStepResult {
    readonly mapOffsetY: number | null;
    readonly coverFx: ITerritoryBattleIntroFx | null;
    readonly coverOpacity: number;
    readonly coverRelease: number;
    readonly endReason: 'rendered' | 'reverted' | 'timeout' | null;
}

/** 推进章节切换状态机一帧，复用 `TerritoryBattleIntro` 云曲线计算位移与遮罩帧参数。 */
export function stepTerritoryChapterSwitch(
    state: ITerritoryChapterSwitchState,
    dt: number,
    renderedChapterId: number,
    currentStateReady: boolean,
    currentStateChapterId: number,
): ITerritoryChapterSwitchStepResult {
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    state.elapsed += step;

    if (state.phase === TerritoryChapterSwitchPhase.Lead) {
        const progress = territoryChapterSwitchLeadProgress(state.elapsed);
        const fx = territoryBattleIntroOutFxAt(0);
        const mapOffsetY = territoryChapterSwitchSinkOffset(progress, state.rise);
        if (progress >= 1) {
            state.phase = TerritoryChapterSwitchPhase.Cover;
            state.elapsed = 0;
        }
        return { mapOffsetY, coverFx: fx, coverOpacity: 0, coverRelease: 0, endReason: null };
    }

    if (state.phase === TerritoryChapterSwitchPhase.Cover) {
        const progress = territoryChapterSwitchCoverProgress(state.elapsed);
        const fx = territoryBattleIntroOutFxAt(progress);
        const mapOffsetY = territoryChapterSwitchSinkDistance(state.rise);
        if (progress >= 1) {
            state.phase = TerritoryChapterSwitchPhase.Wait;
            state.elapsed = 0;
        }
        return { mapOffsetY, coverFx: fx, coverOpacity: fx.coverOpacity, coverRelease: 0, endReason: null };
    }

    if (state.phase === TerritoryChapterSwitchPhase.Wait) {
        if (territoryChapterSwitchReadyToReveal(renderedChapterId, state.to)) {
            state.phase = TerritoryChapterSwitchPhase.Reveal;
            state.elapsed = 0;
            return { mapOffsetY: null, coverFx: null, coverOpacity: 1, coverRelease: 0, endReason: null };
        }
        if (currentStateReady && currentStateChapterId === state.from) {
            state.phase = TerritoryChapterSwitchPhase.Done;
            return { mapOffsetY: null, coverFx: null, coverOpacity: 1, coverRelease: 0, endReason: 'reverted' };
        }
        if (state.elapsed >= TERRITORY_CHAPTER_SWITCH_WAIT_MAX_SECONDS) {
            state.phase = TerritoryChapterSwitchPhase.Done;
            return { mapOffsetY: null, coverFx: null, coverOpacity: 1, coverRelease: 0, endReason: 'timeout' };
        }
        return { mapOffsetY: null, coverFx: null, coverOpacity: 1, coverRelease: 0, endReason: null };
    }

    if (state.phase === TerritoryChapterSwitchPhase.Reveal) {
        const progress = territoryChapterSwitchRevealProgress(state.elapsed);
        const fx = territoryBattleIntroInFxAt(progress);
        const mapOffsetY = territoryChapterSwitchRevealOffset(progress, state.rise);
        const finished = progress >= 1;
        if (finished) state.phase = TerritoryChapterSwitchPhase.Done;
        return {
            mapOffsetY,
            coverFx: fx,
            coverOpacity: 1,
            coverRelease: fx.coverRelease,
            endReason: finished ? 'rendered' : null,
        };
    }

    return { mapOffsetY: null, coverFx: null, coverOpacity: 0, coverRelease: 0, endReason: 'rendered' };
}

export function territoryChapterSwitchTotalSeconds(): number {
    return TERRITORY_CHAPTER_SWITCH_LEAD_SECONDS
        + TERRITORY_CHAPTER_SWITCH_COVER_SECONDS
        + TERRITORY_CHAPTER_SWITCH_REVEAL_SECONDS;
}

export function territoryChapterSwitchCoverProgress(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    return clamp01Finite(elapsed / TERRITORY_CHAPTER_SWITCH_COVER_SECONDS);
}

export function territoryChapterSwitchLeadProgress(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    return clamp01Finite(elapsed / TERRITORY_CHAPTER_SWITCH_LEAD_SECONDS);
}

export function territoryChapterSwitchRevealProgress(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    return clamp01Finite(elapsed / TERRITORY_CHAPTER_SWITCH_REVEAL_SECONDS);
}

export function territoryChapterSwitchRise(viewportHeight: number): number {
    if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return 0;
    return viewportHeight * TERRITORY_CHAPTER_SWITCH_RISE_RATIO;
}

export function territoryChapterSwitchSinkDistance(rise: number): number {
    const value = Number.isFinite(rise) && rise > 0 ? rise : 0;
    const offset = -value * TERRITORY_CHAPTER_SWITCH_SINK_RATIO;
    return offset === 0 ? 0 : offset;
}

export function territoryChapterSwitchSinkOffset(progress: number, rise: number): number {
    const offset = territoryChapterSwitchSinkDistance(rise) * easing.quadOut(clamp01Finite(progress));
    return offset === 0 ? 0 : offset;
}

export function territoryChapterSwitchRevealOffset(progress: number, rise: number): number {
    const value = Number.isFinite(rise) && rise > 0 ? rise : 0;
    return value * (1 - easing.quadOut(clamp01Finite(progress)));
}

export function territoryChapterSwitchReadyToReveal(
    renderedChapterId: number,
    targetChapterId: number,
): boolean {
    return renderedChapterId === targetChapterId;
}

export function territoryChapterSwitchWanted(fromChapterId: number, toChapterId: number): boolean {
    return Number.isFinite(fromChapterId) && Number.isFinite(toChapterId)
        && fromChapterId > 0 && toChapterId > 0 && fromChapterId !== toChapterId;
}
