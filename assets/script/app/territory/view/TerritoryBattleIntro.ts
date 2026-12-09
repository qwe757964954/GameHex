import { easing } from 'cc';
import { sinNoise01 as coverNoise } from '../../../core/math/DeterministicNoise';
import { clamp01Finite } from '../../../core/math/Scalar';

/**
 * 进战斗 / 匹配整页过场的时间轴、姿态采样与云盖层点阵生成（纯函数）。
 *
 * 三段：out（UI 四向推出、地块缩小淡出、云收拢）→ hold（静待回包与资源）→ in（云向四周散开淡出）。
 * 盖层使用纯云体 `cloud_body_0`，避免合并图黑影在密铺时叠暗画面。
 */

export const TERRITORY_BATTLE_INTRO_OUT_SECONDS = 0.55;
export const TERRITORY_BATTLE_INTRO_IN_SECONDS = 0.45;
export const TERRITORY_BATTLE_INTRO_NAVIGATE_RATIO = 0.6;
export const TERRITORY_BATTLE_INTRO_HOLD_MAX_SECONDS = 3;
export const TERRITORY_BATTLE_INTRO_READY_MAX_SECONDS = 12;
export const TERRITORY_BATTLE_INTRO_RESTORE_FALLBACK_SECONDS = 6;
export const TERRITORY_BATTLE_INTRO_CELL_SCALE = 0.8;
export const TERRITORY_BATTLE_INTRO_UI_PUSH_RATIO = 0.9;
export const TERRITORY_BATTLE_INTRO_UI_FADE_FROM = 0.4;
export const TERRITORY_BATTLE_INTRO_COVER_SPREAD = 2.2;
export const TERRITORY_BATTLE_INTRO_COVER_ART_WIDTH = 200;
export const TERRITORY_BATTLE_INTRO_COVER_ART_HEIGHT = 240;
export const TERRITORY_BATTLE_INTRO_COVER_WIDTH = 260;
export const TERRITORY_BATTLE_INTRO_COVER_HEIGHT = 312;
export const TERRITORY_BATTLE_INTRO_COVER_SCALE_MIN = 0.9;
export const TERRITORY_BATTLE_INTRO_COVER_SCALE_MAX = 1.12;
export const TERRITORY_BATTLE_INTRO_COVER_ALPHA_MIN = 0.95;
export const TERRITORY_BATTLE_INTRO_COVER_ALPHA_MAX = 1;
export const TERRITORY_BATTLE_INTRO_COVER_GAP_X = 107;
export const TERRITORY_BATTLE_INTRO_COVER_GAP_Y = 94;
export const TERRITORY_BATTLE_INTRO_COVER_FRAME_SECONDS = 0.18;
const TERRITORY_BATTLE_INTRO_COVER_MARGIN = 160;
const TERRITORY_BATTLE_INTRO_COVER_JITTER = 0.3;
export const TERRITORY_BATTLE_INTRO_COVER_STAGGER = 0.5;

export enum TerritoryBattleIntroDir {
    Left = 'left',
    Right = 'right',
    Up = 'up',
    Down = 'down',
}

export interface ITerritoryBattleIntroTarget {
    readonly name: string;
    readonly dir: TerritoryBattleIntroDir;
}

export const TERRITORY_BATTLE_INTRO_TARGETS: readonly ITerritoryBattleIntroTarget[] = Object.freeze([
    { name: 'PlayerCard', dir: TerritoryBattleIntroDir.Left },
    { name: 'EntryBar', dir: TerritoryBattleIntroDir.Right },
    { name: 'ResBarLayer', dir: TerritoryBattleIntroDir.Right },
    { name: 'LeftList', dir: TerritoryBattleIntroDir.Left },
    { name: 'RightList', dir: TerritoryBattleIntroDir.Right },
    { name: 'OSRankEntry', dir: TerritoryBattleIntroDir.Right },
    { name: 'BeginGame', dir: TerritoryBattleIntroDir.Down },
    { name: 'BottomHud', dir: TerritoryBattleIntroDir.Down },
    { name: 'ChestBar', dir: TerritoryBattleIntroDir.Right },
    { name: 'BottomNav', dir: TerritoryBattleIntroDir.Down },
]);

export function territoryBattleIntroDirVector(dir: TerritoryBattleIntroDir): { readonly x: number; readonly y: number } {
    switch (dir) {
        case TerritoryBattleIntroDir.Left: return { x: -1, y: 0 };
        case TerritoryBattleIntroDir.Right: return { x: 1, y: 0 };
        case TerritoryBattleIntroDir.Up: return { x: 0, y: 1 };
        default: return { x: 0, y: -1 };
    }
}

export function territoryBattleIntroPushPx(width: number, height: number): number {
    if (!Number.isFinite(width) || !Number.isFinite(height)) return 0;
    if (!(width > 0) || !(height > 0)) return 0;
    return Math.max(width, height) * TERRITORY_BATTLE_INTRO_UI_PUSH_RATIO;
}

export interface ITerritoryBattleIntroFx {
    readonly uiPush: number;
    readonly uiOpacity: number;
    readonly cellScale: number;
    readonly cellOpacity: number;
    readonly coverSpread: number;
    readonly coverOpacity: number;
    readonly coverRelease: number;
    readonly done: boolean;
    readonly navigate: boolean;
}

export enum TerritoryBattleIntroPhase {
    Out = 'out',
    Hold = 'hold',
    In = 'in',
    Done = 'done',
}

export interface ITerritoryBattleIntroTimeline {
    phase: TerritoryBattleIntroPhase;
    elapsed: number;
    held: number;
    waited: number;
    navigated: boolean;
}

export interface ITerritoryBattleIntroStepResult {
    readonly fx: ITerritoryBattleIntroFx | null;
    readonly enterHold: boolean;
    readonly timedOutHold: boolean;
    readonly handover: boolean;
    readonly shouldNavigate: boolean;
    readonly timedOutReady: boolean;
    readonly finished: boolean;
}

/** 推进整页过场状态机一帧，返回本帧需要执行的副作用指令（纯状态演算）。 */
export function stepTerritoryBattleIntro(
    state: ITerritoryBattleIntroTimeline,
    dt: number,
    options: {
        readonly hasNav: boolean;
        readonly isHandover: boolean;
        readonly ready: boolean;
    },
): ITerritoryBattleIntroStepResult {
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (state.phase === TerritoryBattleIntroPhase.Out) {
        state.elapsed += step;
        const fx = territoryBattleIntroOutFx(state.elapsed);
        if (fx.done) {
            state.phase = TerritoryBattleIntroPhase.Hold;
            state.held = 0;
            return {
                fx: territoryBattleIntroHoldFx(),
                enterHold: true,
                timedOutHold: false,
                handover: false,
                shouldNavigate: false,
                timedOutReady: false,
                finished: false,
            };
        }
        return {
            fx,
            enterHold: false,
            timedOutHold: false,
            handover: false,
            shouldNavigate: false,
            timedOutReady: false,
            finished: false,
        };
    }

    if (state.phase === TerritoryBattleIntroPhase.Hold) {
        if (options.hasNav && options.isHandover) {
            state.phase = TerritoryBattleIntroPhase.Done;
            return {
                fx: null,
                enterHold: false,
                timedOutHold: false,
                handover: true,
                shouldNavigate: false,
                timedOutReady: false,
                finished: false,
            };
        }
        if (options.hasNav) {
            if (options.ready) {
                state.phase = TerritoryBattleIntroPhase.In;
                state.elapsed = 0;
            } else {
                state.waited += step;
                if (state.waited >= TERRITORY_BATTLE_INTRO_READY_MAX_SECONDS) {
                    state.phase = TerritoryBattleIntroPhase.In;
                    state.elapsed = 0;
                    return {
                        fx: null,
                        enterHold: false,
                        timedOutHold: false,
                        handover: false,
                        shouldNavigate: false,
                        timedOutReady: true,
                        finished: false,
                    };
                }
            }
            return {
                fx: null,
                enterHold: false,
                timedOutHold: false,
                handover: false,
                shouldNavigate: false,
                timedOutReady: false,
                finished: false,
            };
        }
        state.held += step;
        return {
            fx: null,
            enterHold: false,
            timedOutHold: state.held >= TERRITORY_BATTLE_INTRO_HOLD_MAX_SECONDS,
            handover: false,
            shouldNavigate: false,
            timedOutReady: false,
            finished: false,
        };
    }

    if (state.phase === TerritoryBattleIntroPhase.In) {
        state.elapsed += step;
        const fx = territoryBattleIntroInFx(state.elapsed);
        const shouldNavigate = fx.navigate && !state.navigated && options.hasNav;
        if (shouldNavigate) state.navigated = true;
        if (fx.done) state.phase = TerritoryBattleIntroPhase.Done;
        return {
            fx,
            enterHold: false,
            timedOutHold: false,
            handover: false,
            shouldNavigate,
            timedOutReady: false,
            finished: fx.done,
        };
    }

    return {
        fx: null,
        enterHold: false,
        timedOutHold: false,
        handover: false,
        shouldNavigate: false,
        timedOutReady: false,
        finished: true,
    };
}

export function territoryBattleIntroOutProgress(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    return clamp01Finite(elapsed / TERRITORY_BATTLE_INTRO_OUT_SECONDS);
}

export function territoryBattleIntroOutFxAt(progress: number): ITerritoryBattleIntroFx {
    const p = clamp01Finite(progress);
    const fadeFrom = clamp01Finite(TERRITORY_BATTLE_INTRO_UI_FADE_FROM);
    const coverSpan = TERRITORY_BATTLE_INTRO_COVER_SPREAD - 1;
    const cellSpan = 1 - TERRITORY_BATTLE_INTRO_CELL_SCALE;
    return {
        uiPush: easing.quadIn(p),
        uiOpacity: p <= fadeFrom ? 1 : 1 - clamp01Finite((p - fadeFrom) / (1 - fadeFrom)),
        cellScale: 1 - cellSpan * easing.quadOut(p),
        cellOpacity: 1 - easing.quadIn(p),
        coverSpread: TERRITORY_BATTLE_INTRO_COVER_SPREAD - coverSpan * easing.quadOut(p),
        coverOpacity: easing.quadOut(p),
        coverRelease: 0,
        done: p >= 1,
        navigate: false,
    };
}

export function territoryBattleIntroOutFx(elapsed: number): ITerritoryBattleIntroFx {
    return territoryBattleIntroOutFxAt(territoryBattleIntroOutProgress(elapsed));
}

export function territoryBattleIntroHoldFx(): ITerritoryBattleIntroFx {
    return { ...territoryBattleIntroOutFxAt(1), done: false };
}

export function territoryBattleIntroInProgress(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    return clamp01Finite(elapsed / TERRITORY_BATTLE_INTRO_IN_SECONDS);
}

export function territoryBattleIntroInFxAt(progress: number): ITerritoryBattleIntroFx {
    const p = clamp01Finite(progress);
    const eased = easing.quadIn(p);
    const coverSpan = TERRITORY_BATTLE_INTRO_COVER_SPREAD - 1;
    const ratio = clamp01Finite(TERRITORY_BATTLE_INTRO_NAVIGATE_RATIO);
    return {
        uiPush: 1,
        uiOpacity: 0,
        cellScale: TERRITORY_BATTLE_INTRO_CELL_SCALE,
        cellOpacity: 0,
        coverSpread: 1 + coverSpan * eased,
        coverOpacity: 1,
        coverRelease: p,
        done: p >= 1,
        navigate: p >= ratio,
    };
}

export function territoryBattleIntroInFx(elapsed: number): ITerritoryBattleIntroFx {
    return territoryBattleIntroInFxAt(territoryBattleIntroInProgress(elapsed));
}

export interface ITerritoryBattleIntroCover {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly alpha: number;
    readonly delay: number;
    readonly flip: boolean;
    readonly frame: number;
}

export function territoryBattleIntroCoverPuffs(
    width: number,
    height: number,
    gapX: number = TERRITORY_BATTLE_INTRO_COVER_GAP_X,
    gapY: number = TERRITORY_BATTLE_INTRO_COVER_GAP_Y,
    margin: number = TERRITORY_BATTLE_INTRO_COVER_MARGIN,
): ITerritoryBattleIntroCover[] {
    const out: ITerritoryBattleIntroCover[] = [];
    if (!Number.isFinite(width) || !Number.isFinite(height)) return out;
    if (!(width > 0) || !(height > 0)) return out;
    const stepX = Number.isFinite(gapX) && gapX > 0 ? gapX : TERRITORY_BATTLE_INTRO_COVER_GAP_X;
    const stepY = Number.isFinite(gapY) && gapY > 0 ? gapY : TERRITORY_BATTLE_INTRO_COVER_GAP_Y;
    const pad = Number.isFinite(margin) && margin > 0 ? margin : TERRITORY_BATTLE_INTRO_COVER_MARGIN;
    const halfWidth = width / 2 + pad;
    const halfHeight = height / 2 + pad;
    const columns = Math.ceil((halfWidth * 2) / stepX) + 1;
    const rows = Math.ceil((halfHeight * 2) / stepY) + 1;
    const startX = -((columns - 1) * stepX) / 2;
    const startY = -((rows - 1) * stepY) / 2;
    const scaleSpan = TERRITORY_BATTLE_INTRO_COVER_SCALE_MAX - TERRITORY_BATTLE_INTRO_COVER_SCALE_MIN;
    const alphaSpan = TERRITORY_BATTLE_INTRO_COVER_ALPHA_MAX - TERRITORY_BATTLE_INTRO_COVER_ALPHA_MIN;
    const jitterSpan = TERRITORY_BATTLE_INTRO_COVER_JITTER;
    for (let row = 0; row < rows; row += 1) {
        const rowShift = (row % 2) * stepX * 0.5;
        for (let column = 0; column < columns; column += 1) {
            out.push({
                x: startX + column * stepX + rowShift
                    + (coverNoise(row * 3 + 1, column * 5 + 2) - 0.5) * stepX * jitterSpan,
                y: startY + row * stepY
                    + (coverNoise(column * 7 + 3, row * 11 + 4) - 0.5) * stepY * jitterSpan,
                scale: TERRITORY_BATTLE_INTRO_COVER_SCALE_MIN
                    + scaleSpan * coverNoise(row + 17, column + 23),
                alpha: TERRITORY_BATTLE_INTRO_COVER_ALPHA_MIN
                    + alphaSpan * coverNoise(column + 31, row + 37),
                delay: TERRITORY_BATTLE_INTRO_COVER_STAGGER * coverNoise(row + 41, column + 43),
                flip: coverNoise(row + 59, column + 61) > 0.5,
                frame: Math.floor(coverNoise(column + 67, row + 71) * 5),
            });
        }
    }
    return out;
}

export function territoryBattleIntroCoverAlpha(cover: ITerritoryBattleIntroCover, release: number): number {
    if (!cover) return 0;
    const base = Number.isFinite(cover.alpha) ? clamp01Finite(cover.alpha) : 0;
    if (!Number.isFinite(release) || release <= 0) return base;
    const delay = Number.isFinite(cover.delay) ? clamp01Finite(cover.delay) : 0;
    const local = delay >= 1 ? 1 : clamp01Finite((release - delay) / (1 - delay));
    return base * (1 - easing.quadIn(local));
}

export function territoryBattleIntroCoverFrameStep(clock: number): number {
    if (!Number.isFinite(clock) || clock <= 0) return 0;
    return Math.floor(clock / TERRITORY_BATTLE_INTRO_COVER_FRAME_SECONDS);
}
