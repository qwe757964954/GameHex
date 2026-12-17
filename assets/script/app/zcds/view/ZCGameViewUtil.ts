import type { IZCBattlePresentationArt } from '../application/ZCBattleRuntimeContract';
import { easing, ProgressBar, SpriteFrame } from 'cc';
import {
    HEX_GRID_CONTENT_LIFT,
    HEX_GRID_FACE_HEIGHT,
    HEX_GRID_IMAGE_HEIGHT,
    HEX_GRID_IMAGE_WIDTH,
    HEX_GRID_LOGICAL_COLUMN_STEP,
    HEX_GRID_LOGICAL_ROW_STEP,
    HEX_GRID_VIEW_COLUMN_SPACING,
    HEX_GRID_VIEW_ROW_SPACING,
} from '../../../core/hex/HexGridLayout';
import { ZCBuildingType, ZCTileState } from '../model/ZCGameTypes';
import { ZCFaction, ZCOwner } from '../model/ZCMapConfig';
import { ZC_PORTAL_FLIGHT_SECONDS } from '../model/ZCBattlePresentationQueue';

export const ZC_MAP_PRESENTATION_SCALE = 1;

export function zcMapSettleScaleOf(zoomMin: number, zoomMax: number): number {
    const lo = Math.min(zoomMin, zoomMax);
    const hi = Math.max(zoomMin, zoomMax);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return ZC_MAP_PRESENTATION_SCALE;

    return Math.round(((lo + hi) / 2) * 1e6) / 1e6;
}

const ZC_HEX_COLUMN_SPACING = HEX_GRID_VIEW_COLUMN_SPACING;
const ZC_HEX_ROW_SPACING = HEX_GRID_VIEW_ROW_SPACING;

export const ZC_HEX_VIEW_WIDTH = HEX_GRID_IMAGE_WIDTH;
export const ZC_HEX_VIEW_HEIGHT = HEX_GRID_IMAGE_HEIGHT;
export const ZC_LAND_TOP_CENTER_LIFT = HEX_GRID_CONTENT_LIFT;

const ZC_MAP_SCALE_X = ZC_HEX_COLUMN_SPACING / HEX_GRID_LOGICAL_COLUMN_STEP;
const ZC_MAP_SCALE_Y = ZC_HEX_ROW_SPACING / HEX_GRID_LOGICAL_ROW_STEP;

export function mapToViewX(x: number): number { return x * ZC_MAP_SCALE_X; }
export function mapToViewY(y: number): number { return y * ZC_MAP_SCALE_Y; }

export function zcCombatEffectEntered(startedAt: number | undefined | null, now: number): boolean {
    if (typeof startedAt !== 'number' || !Number.isFinite(startedAt)) return true;
    return startedAt <= now;
}

export function portalFlightProgress(startedAt: number, now: number): number {
    return Math.max(0, Math.min(1, (now - startedAt) / ZC_PORTAL_FLIGHT_SECONDS));
}

export function portalFlightLift(progress: number): number {
    const p = Math.max(0, Math.min(1, progress));
    return 4 * p * (1 - p) * HEX_GRID_FACE_HEIGHT;
}

export function buildPlayerHomeFocus(
    map: Readonly<{
        homes?: readonly number[];
        playerHomeId: number;
        cityMode?: string;
        hexes: readonly Readonly<{ x: number; y: number }>[];
    }>,
): { x: number; y: number } | null {
    if (map.cityMode === 'select') return null;
    const homeId = (map.homes && map.homes.length > 0) ? map.homes[0] : map.playerHomeId;
    if (homeId < 0) return null;
    const home = map.hexes[homeId];
    return home ? { x: mapToViewX(home.x), y: mapToViewY(home.y) } : null;
}

export function buildTerritoryBoundaryMasks(
    map: ReadonlyArray<Readonly<{ id: number; playable: boolean; x: number; y: number; neighbors: readonly number[] }>>,
    ownerForHex: (hexId: number) => ZCFaction,
    out?: Map<number, number>,
): ReadonlyMap<number, number> {
    const masks = out ?? new Map<number, number>();
    masks.clear();
    for (const hex of map) {
        if (!hex.playable) continue;
        const owner = ownerForHex(hex.id);
        let boundary = 0;
        let internal = 0;
        for (let edge = 0; edge < 6; edge += 1) {
            const normal = Math.PI / 3 * edge + Math.PI / 6;

            const normalCos = Math.cos(normal);
            const normalSin = Math.sin(normal);
            let adjacentId: number | null = null;
            let best = -Infinity;
            for (const id of hex.neighbors) {
                const neighbor = map[id];
                if (!neighbor || !neighbor.playable) continue;
                const dx = neighbor.x - hex.x;
                const dy = neighbor.y - hex.y;

                const alignment = (dx * normalCos + dy * normalSin)
                    / Math.max(1, Math.sqrt(dx * dx + dy * dy));
                if (alignment > best) { best = alignment; adjacentId = id; }
            }
            if (best <= 0.7) adjacentId = null;
            if (adjacentId === null) {

                boundary |= 1 << edge;
                continue;
            }
            const neighborOwner = ownerForHex(adjacentId);
            if (owner !== neighborOwner) {

                if (owner !== 'neutral') boundary |= 1 << edge;
            } else if (hex.id < adjacentId) {

                if (owner === 'neutral') boundary |= 1 << edge;
                else internal |= 1 << edge;
            }
        }
        masks.set(hex.id, boundary | (internal << 8));
    }
    return masks;
}

export const HEALTH_BAR_VISIBLE_SECONDS = 3;

export function isHealthBarVisible(lastDamagedAt: number | null, now: number): boolean {
    if (lastDamagedAt === null || !Number.isFinite(lastDamagedAt) || !Number.isFinite(now)) return false;
    return now - lastDamagedAt < HEALTH_BAR_VISIBLE_SECONDS;
}

export function pickHealthBarFill(
    owner: ZCFaction,
    player: SpriteFrame,
    enemy: SpriteFrame,
    enemy2: SpriteFrame,
    enemy3: SpriteFrame,
): SpriteFrame {
    switch (owner) {
        case ZCOwner.Player: return player;
        case ZCOwner.Enemy2: return enemy2;
        case ZCOwner.Enemy3: return enemy3;
        default: return enemy;
    }
}

export function healthBarRatio(hp: number, maxHp: number): number {
    if (!Number.isFinite(maxHp) || maxHp <= 0) return 0;
    if (!Number.isFinite(hp)) return 0;
    return Math.max(0, Math.min(1, hp / maxHp));
}

export function updateHealthBar(bar: ProgressBar | null, hp: number, maxHp: number, fill: SpriteFrame): void {
    if (!bar) return;
    const valid = Number.isFinite(maxHp) && maxHp > 0;
    bar.node.active = valid;
    bar.progress = healthBarRatio(hp, maxHp);
    if (bar.barSprite) bar.barSprite.spriteFrame = fill;
}

export const HEALTH_BAR_DAMAGE_TRAIL_SECONDS = 0.13;

export function healthBarDamageTrailScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 1;
    if (elapsed >= HEALTH_BAR_DAMAGE_TRAIL_SECONDS) return 0;
    const progress = elapsed / HEALTH_BAR_DAMAGE_TRAIL_SECONDS;
    return 1 - easing.smooth(progress);
}

export function healthBarDamageTrailWidth(
    totalLength: number,
    progress: number,
    fromProgress: number,
    elapsed: number,
): number {
    if (!Number.isFinite(totalLength) || totalLength <= 0) return 0;

    if (!Number.isFinite(progress)) return 0;
    const to = Math.max(0, Math.min(1, progress));
    const from = Number.isFinite(fromProgress) ? Math.max(0, Math.min(1, fromProgress)) : 0;
    const span = from - to;
    if (span <= 0) return 0;
    return totalLength * span * healthBarDamageTrailScale(elapsed);
}

export const POP_FROM_SCALE = 0.2;

export const BUILDING_POP_FROM_SCALE = 0.15;

export const POP_PEAK_SCALE = 1.2;

export const POP_DIP_SCALE = 0.92;

export const POP_PEAK_AT = 0.5;

export const POP_DIP_AT = 0.82;

export function elasticPopScale(t: number, from: number = POP_FROM_SCALE): number {
    const k = t < 0 ? 0 : (t > 1 ? 1 : t);
    if (k < POP_PEAK_AT) {
        const eased = easing.cubicOut(k / POP_PEAK_AT);
        return from + (POP_PEAK_SCALE - from) * eased;
    }
    if (k < POP_DIP_AT) {
        const u = (k - POP_PEAK_AT) / (POP_DIP_AT - POP_PEAK_AT);
        const eased = easing.quadInOut(u);
        return POP_PEAK_SCALE + (POP_DIP_SCALE - POP_PEAK_SCALE) * eased;
    }
    const u = (k - POP_DIP_AT) / (1 - POP_DIP_AT);
    const eased = easing.quadOut(u);
    return POP_DIP_SCALE + (1 - POP_DIP_SCALE) * eased;
}

export const DEVELOPABLE_SPAWN_FROM_SCALE = 0.6;

const DEVELOPABLE_SPAWN_FADE_END = 0.55;

export function developableSpawnOpacity(progress: number): number {
    const t = progress < 0 ? 0 : (progress > 1 ? 1 : progress);
    return t >= DEVELOPABLE_SPAWN_FADE_END ? 1 : t / DEVELOPABLE_SPAWN_FADE_END;
}

export const FLOAT_TEXT_ENTRANCE_PROGRESS = 0.45;

export function floatTextEntrance(progress: number, entranceProgress: number = FLOAT_TEXT_ENTRANCE_PROGRESS): number {

    const span = entranceProgress > 0 ? entranceProgress : 1e-6;
    const k = progress <= 0 ? 0 : (progress >= span ? 1 : progress / span);
    return easing.cubicOut(k);
}

export function floatTextFade(progress: number, entranceProgress: number = FLOAT_TEXT_ENTRANCE_PROGRESS): number {
    const start = entranceProgress < 0 ? 0 : (entranceProgress > 1 ? 1 : entranceProgress);
    if (progress <= start) return 1;
    const span = 1 - start;
    if (span <= 0) return 0;
    return Math.max(0, 1 - (progress - start) / span);
}

export function floatTextDrift(progress: number, entranceProgress: number = FLOAT_TEXT_ENTRANCE_PROGRESS): number {
    const start = entranceProgress < 0 ? 0 : (entranceProgress > 1 ? 1 : entranceProgress);
    if (progress <= start) return 0;
    const span = 1 - start;
    if (span <= 0) return 0;
    const u = Math.min(1, (progress - start) / span);
    return easing.quadOut(u);
}

export const FLOAT_TEXT_DRIFT_DISTANCE = 7;

const FLOAT_TEXT_GOLD_DROP_PX = 18;

export const FLOAT_TEXT_GOLD_DROP_SPAN = 0.3;

export const FLOAT_TEXT_GOLD_HOLD_SPAN = 0.15;

export const FLOAT_TEXT_GOLD_POP = 1.18;

export interface IFloatTextGoldFrame {

    readonly drop: number;
    readonly scale: number;
    readonly fade: number;

    readonly spin: number;
}

export function floatTextGoldDrop(progress: number): IFloatTextGoldFrame {
    const p = progress <= 0 ? 0 : progress >= 1 ? 1 : (Number.isFinite(progress) ? progress : 1);
    const dropSpan = FLOAT_TEXT_GOLD_DROP_SPAN > 0 ? FLOAT_TEXT_GOLD_DROP_SPAN : 1e-6;
    const holdSpan = FLOAT_TEXT_GOLD_HOLD_SPAN > 0 ? FLOAT_TEXT_GOLD_HOLD_SPAN : 0;
    const holdEnd = Math.min(1, dropSpan + holdSpan);
    if (p <= dropSpan) {
        const k = p / dropSpan;
        const fall = easing.quadIn(k);
        return {
            drop: FLOAT_TEXT_GOLD_DROP_PX * (1 - fall),
            scale: FLOAT_TEXT_GOLD_POP + (1 - FLOAT_TEXT_GOLD_POP) * fall,
            fade: 1,
            spin: k,
        };
    }
    if (p <= holdEnd) return { drop: 0, scale: 1, fade: 1, spin: 1 };
    const k = holdEnd >= 1 ? 1 : (p - holdEnd) / (1 - holdEnd);
    const shrink = easing.quadIn(k);
    return { drop: 0, scale: Math.max(0, 1 - shrink), fade: Math.max(0, 1 - shrink), spin: 1 };
}

export const FLOAT_TEXT_GOLD_RISE_PX = 50;

const FLOAT_TEXT_GOLD_RISE_SPAN = 0.7;

export const FLOAT_TEXT_GOLD_FADE_START = 0.3;

export const FLOAT_TEXT_GOLD_INCOME_TOP_PX = 43;

export interface IFloatTextGoldRiseFrame {

    readonly rise: number;

    readonly fade: number;
}

export function floatTextGoldRise(progress: number): IFloatTextGoldRiseFrame {
    const p = progress <= 0 ? 0 : progress >= 1 ? 1 : (Number.isFinite(progress) ? progress : 1);
    const riseSpan = FLOAT_TEXT_GOLD_RISE_SPAN > 0 ? Math.min(1, FLOAT_TEXT_GOLD_RISE_SPAN) : 1;
    const k = Math.min(1, p / riseSpan);
    const rise = FLOAT_TEXT_GOLD_RISE_PX * easing.quadOut(k);
    const fadeStart = Math.min(1, Math.max(0, FLOAT_TEXT_GOLD_FADE_START));
    const fadeSpan = 1 - fadeStart;
    const u = fadeSpan <= 0 ? 1 : Math.min(1, Math.max(0, (p - fadeStart) / fadeSpan));
    return { rise, fade: Math.max(0, 1 - u * u) };
}

export {
    BUILDING_SHAKE_STRETCH,
    SPAWN_SHAKE_PHASE_SECONDS,
    SPAWN_SHAKE_STRETCH,
    SPAWN_SHAKE_TOTAL_SECONDS,
    spawnShakePulse,
    spawnShakeScaleX,
    spawnShakeScaleY,
} from '../../../core/hex/ShakePresentation';

export const SPAWN_BASE_CONFIRM_ROW_OFFSET = 2;

export function spawnBaseConfirmOffsetY(): number {
    return -SPAWN_BASE_CONFIRM_ROW_OFFSET * HEX_GRID_VIEW_ROW_SPACING;
}

export function spawnBaseConfirmPoint(base: { x: number; y: number }): { x: number; y: number } {
    return { x: base.x, y: base.y + spawnBaseConfirmOffsetY() };
}

export const ZC_NEUTRAL_HINT_CYCLE_SECONDS = 1.6;

export const ZC_NEUTRAL_HINT_MIN_ALPHA = 0.35;

export const ZC_NEUTRAL_HINT_PULSE_RISE_RATIO = 0.35;

export const ZC_NEUTRAL_HINT_PULSE_MAX_MIX = 0.55;

export const ZC_NEUTRAL_HINT_PULSE_WIDTH = 2;

export function zcNeutralHintPulse(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    const phase = (elapsed % ZC_NEUTRAL_HINT_CYCLE_SECONDS) / ZC_NEUTRAL_HINT_CYCLE_SECONDS;
    const fall = 1 - ZC_NEUTRAL_HINT_PULSE_RISE_RATIO;
    const u = phase < fall
        ? 1 - phase / fall
        : (phase - fall) / ZC_NEUTRAL_HINT_PULSE_RISE_RATIO;
    return u * u * (3 - 2 * u);
}

export function zcNeutralHintAlpha(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    return ZC_NEUTRAL_HINT_MIN_ALPHA
        + (1 - ZC_NEUTRAL_HINT_MIN_ALPHA) * zcNeutralHintPulse(elapsed);
}

export const ZC_MOWER_RUMBLE_HZ = 9;

export const ZC_MOWER_RUMBLE_STRETCH = 0.06;

export const ZC_MOWER_RUMBLE_SETTLE_SECONDS = 0.8;

export const ZC_MOWER_RUMBLE_SUSTAIN = 0.45;

export function zcMowerRumbleStretch(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    const settle = Math.min(1, elapsed / ZC_MOWER_RUMBLE_SETTLE_SECONDS);
    const amplitude = ZC_MOWER_RUMBLE_STRETCH
        * (ZC_MOWER_RUMBLE_SUSTAIN + (1 - ZC_MOWER_RUMBLE_SUSTAIN) * (1 - settle));
    return amplitude * Math.sin(elapsed * Math.PI * 2 * ZC_MOWER_RUMBLE_HZ);
}

export const ZC_MOWER_SMOKE_FPS = 10;

export const ZC_MOWER_SMOKE_FRAME_COUNT = 8;

export const ZC_MOWER_IDLE_PLAY_SECONDS = 3;

export const ZC_MOWER_IDLE_COOLDOWN_SECONDS = 12;

export const ZC_MOWER_IDLE_PERIOD_SECONDS = ZC_MOWER_IDLE_PLAY_SECONDS + ZC_MOWER_IDLE_COOLDOWN_SECONDS;

export function zcMowerIdlePlayElapsed(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return -1;
    const phase = elapsed % ZC_MOWER_IDLE_PERIOD_SECONDS;
    return phase < ZC_MOWER_IDLE_PLAY_SECONDS ? phase : -1;
}

export function zcMowerSmokeFrameIndex(elapsed: number, frameCount = ZC_MOWER_SMOKE_FRAME_COUNT): number {
    const count = Math.floor(frameCount);
    if (!(count > 0)) return 0;
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    return Math.floor(elapsed * ZC_MOWER_SMOKE_FPS) % count;
}

export function zcMowerSmokeAngle(directionX: number, directionY: number, flip: number): number {
    if (!Number.isFinite(directionX) || !Number.isFinite(directionY)) return 0;
    if (directionX === 0 && directionY === 0) return 0;
    const toward = Math.atan2(directionY, directionX) * 180 / Math.PI + 90;

    const degrees = ((toward + 180) % 360 + 360) % 360 - 180;
    return flip < 0 ? -degrees : degrees;
}

export const ZC_HINT_GLOW_RING_ALPHAS: readonly number[] = Object.freeze([0.08, 0.11, 0.15, 0.2]);

export const ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS = 1.2;

export const ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA = 0.35;

export function zcClaimableTileHighlightAlpha(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    const phase = (elapsed % ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS)
        / ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS;
    return ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA
        + (1 - ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA) * (0.5 + 0.5 * Math.cos(2 * Math.PI * phase));
}

export interface ZCClaimableTileFacts {
    readonly owner: ZCFaction;
    readonly state: ZCTileState;
    readonly building: ZCBuildingType;
    readonly developmentResolved: boolean;
    readonly neutralResourceId?: number | null;
}

export function zcIsClaimableTile(playable: boolean, facts: ZCClaimableTileFacts): boolean {
    if (!playable) return false;
    if (facts.owner !== 'neutral') return false;
    if (facts.neutralResourceId) return false;
    if (facts.building !== ZCBuildingType.None) return false;
    if (facts.developmentResolved) return false;
    return facts.state !== ZCTileState.Ruins;
}

export const ZC_VICTORY_SWEEP_STEP_SECONDS = 0.06;

export const ZC_VICTORY_SWEEP_REVERT_STEP_SECONDS = 0.06;

export const ZC_VICTORY_SWEEP_REVERT_LEAD_ROWS = 2;

export const ZC_VICTORY_SWEEP_SHIMMER_CYCLE_SECONDS = 0.15;

export const ZC_VICTORY_SWEEP_SHIMMER_MAX = 0.5;

export const ZC_VICTORY_SWEEP_SHIMMER_ROW_PHASE = 1 / 3;

export const ZC_VICTORY_SWEEP_SHIMMER_STEPS = 16;

export const ZC_VICTORY_SWEEP_PULSE_LEAD_ROWS = 2;

export const ZC_VICTORY_SWEEP_PULSE_STEP_SECONDS = 0.06;

export const ZC_VICTORY_SWEEP_PULSE_BAND_ROWS = 1;

export const ZC_VICTORY_SWEEP_PULSE_LEVELS = 4;

export interface ZCVictorySweepPlan {

    steps: ReadonlyMap<number, number>;

    stepCount: number;
}

export function buildVictorySweepPlan(
    map: ReadonlyArray<Readonly<{ id: number; row: number; x: number; playable: boolean }>>,
    winner: ZCOwner,
): ZCVictorySweepPlan {
    const playable = map.filter((hex) => hex.playable);
    if (!playable.length) return { steps: new Map(), stepCount: 0 };
    const rows = playable.map((hex) => hex.row);
    const minRow = Math.min(...rows);
    const maxRow = Math.max(...rows);

    const layerOf = (row: number): number => (winner === ZCOwner.Player ? maxRow - row : row - minRow);

    const layerSet = new Set(playable.map((hex) => layerOf(hex.row)));
    const layerList = Array.from(layerSet).sort((a, b) => a - b);
    const stepByLayer = new Map<number, number>();
    layerList.forEach((layer, index) => stepByLayer.set(layer, index));
    const steps = new Map<number, number>();
    for (const hex of playable) steps.set(hex.id, stepByLayer.get(layerOf(hex.row)));
    return { steps, stepCount: layerList.length };
}

export function victorySweepLitStep(elapsed: number, stepCount: number): number {
    if (!(stepCount > 0)) return -1;
    const index = Math.floor(Math.max(0, elapsed) / ZC_VICTORY_SWEEP_STEP_SECONDS);
    return Math.min(stepCount - 1, index);
}

export function victorySweepFillSeconds(stepCount: number): number {
    return stepCount > 0 ? stepCount * ZC_VICTORY_SWEEP_STEP_SECONDS : 0;
}

export function victorySweepRevertStartSeconds(stepCount: number): number {
    if (!(stepCount > 0)) return 0;
    const lead = ZC_VICTORY_SWEEP_REVERT_LEAD_ROWS * ZC_VICTORY_SWEEP_STEP_SECONDS;
    return Math.min(victorySweepFillSeconds(stepCount), lead);
}

export function victorySweepRevertCursor(elapsed: number, stepCount: number): number {
    if (!(stepCount > 0)) return -1;
    const start = victorySweepRevertStartSeconds(stepCount);
    if (elapsed < start) return -1;
    return Math.min(stepCount, (elapsed - start) / ZC_VICTORY_SWEEP_REVERT_STEP_SECONDS);
}

export function victorySweepRevertMix(cursor: number, step: number): number {
    if (!(cursor > 0)) return 0;
    const local = cursor - step;
    if (local <= 0) return 0;
    return local >= 1 ? 1 : local;
}

export function victorySweepRevertEndSeconds(stepCount: number): number {
    if (!(stepCount > 0)) return 0;
    return victorySweepRevertStartSeconds(stepCount)
        + stepCount * ZC_VICTORY_SWEEP_REVERT_STEP_SECONDS;
}

export function victorySweepPulseSeconds(stepCount: number): number {
    if (!(stepCount > 0)) return 0;
    return Math.max(0, stepCount - 1 + ZC_VICTORY_SWEEP_PULSE_BAND_ROWS)
        * ZC_VICTORY_SWEEP_PULSE_STEP_SECONDS;
}

export function victorySweepPulseStartSeconds(stepCount: number): number {
    if (!(stepCount > 0)) return 0;
    const lead = ZC_VICTORY_SWEEP_PULSE_LEAD_ROWS * ZC_VICTORY_SWEEP_STEP_SECONDS;
    return Math.min(victorySweepFillSeconds(stepCount), lead);
}

export function victorySweepDuration(stepCount: number): number {
    if (!(stepCount > 0)) return 0;

    return Math.max(
        victorySweepRevertEndSeconds(stepCount),
        victorySweepPulseStartSeconds(stepCount) + victorySweepPulseSeconds(stepCount),
    );
}

export function victorySweepPulseCursor(elapsed: number, stepCount: number): number {
    if (!(stepCount > 0)) return -1;
    const start = victorySweepPulseStartSeconds(stepCount);
    if (elapsed < start) return -1;
    return (elapsed - start) / ZC_VICTORY_SWEEP_PULSE_STEP_SECONDS;
}

export function victorySweepPulseMix(cursor: number, step: number): number {

    if (!(cursor >= 0)) return 0;
    const distance = Math.abs(cursor - step);
    if (distance >= ZC_VICTORY_SWEEP_PULSE_BAND_ROWS) return 0;
    return 1 - distance / ZC_VICTORY_SWEEP_PULSE_BAND_ROWS;
}

export function victorySweepPulseLevel(mix: number): number {
    if (!(mix > 0)) return 0;
    const clamped = mix >= 1 ? 1 : mix;

    return Math.min(ZC_VICTORY_SWEEP_PULSE_LEVELS, Math.round(clamped * ZC_VICTORY_SWEEP_PULSE_LEVELS));
}

export function victorySweepShimmer(elapsed: number, step: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    const phase = elapsed / ZC_VICTORY_SWEEP_SHIMMER_CYCLE_SECONDS
        + step * ZC_VICTORY_SWEEP_SHIMMER_ROW_PHASE;
    const wrapped = phase - Math.floor(phase);
    const triangle = wrapped < 0.5 ? wrapped * 2 : (1 - wrapped) * 2;
    return triangle * ZC_VICTORY_SWEEP_SHIMMER_MAX;
}

export function victorySweepShimmerTick(elapsed: number): number {
    if (!(elapsed > 0)) return 0;
    return Math.floor(elapsed / ZC_VICTORY_SWEEP_SHIMMER_CYCLE_SECONDS * ZC_VICTORY_SWEEP_SHIMMER_STEPS);
}

export const ZC_CLAIM_WAVE_SECONDS = 1.0;

export const ZC_CLAIM_WAVE_FADE_SECONDS = 0.1;

export const ZC_CLAIM_WAVE_ACCEL_POWER = 0.65;

export function territoryTintOwner(
    owner: ZCFaction,
    canDevelop: boolean,
    unlockOwner: ZCFaction | null = null,
): ZCFaction {
    if (owner !== 'neutral') return owner;
    if (unlockOwner !== null && unlockOwner !== 'neutral') return unlockOwner;
    return canDevelop ? ZCOwner.Player : owner;
}

export interface ZCClaimWaveEntry {

    readonly fromOwner: ZCFaction;

    readonly toOwner: ZCFaction;

    readonly startSeconds: number;
}

export interface ZCClaimWaveCallbacks {

    ownerOf: (hexId: number) => ZCFaction;

    sectionOwnerOf: (hexId: number) => ZCFaction;

    tintOwnerOf?: (hexId: number) => ZCFaction;
}

export interface ZCClaimWavePlan {

    readonly entries: ReadonlyMap<number, ZCClaimWaveEntry>;
}

export function buildClaimWavePlan(
    map: ReadonlyArray<Readonly<{
        id: number; x: number; y: number; neighbors: readonly number[]; playable?: boolean;
    }>>,
    homes: readonly number[],
    callbacks: ZCClaimWaveCallbacks,
): ZCClaimWavePlan {
    const entries = new Map<number, ZCClaimWaveEntry>();
    const claimed = new Set<number>();
    const { ownerOf, sectionOwnerOf } = callbacks;
    const tintOwnerOf = callbacks.tintOwnerOf ?? ownerOf;
    const angleOf = (origin: Readonly<{ x: number; y: number }>, hex: Readonly<{ x: number; y: number }>): number =>
        Math.atan2(hex.y - origin.y, hex.x - origin.x);
    for (const home of homes) {
        const origin = Number.isInteger(home) && home >= 0 ? map[home] : undefined;
        if (!origin) continue;
        const owner = ownerOf(home);
        if (owner === 'neutral') continue;

        const distance = new Map<number, number>([[home, 0]]);
        const queue: number[] = [home];
        for (let head = 0; head < queue.length; head += 1) {
            const current = queue[head];
            const next = (distance.get(current) ?? 0) + 1;
            const currentHex = map[current];
            const neighbors = currentHex ? currentHex.neighbors : null;
            if (neighbors) {
                for (const neighborId of neighbors) {
                    if (distance.has(neighborId)) continue;
                    distance.set(neighborId, next);
                    queue.push(neighborId);
                }
            }
        }
        const mine = queue
            .filter((hexId) => {
                const hex = map[hexId];

                if (!hex || hex.playable === false) return false;
                if (claimed.has(hexId)) return false;

                if (ownerOf(hexId) !== 'neutral') return false;

                return sectionOwnerOf(hexId) === owner;
            })
            .sort((a, b) => {
                const delta = (distance.get(a) ?? 0) - (distance.get(b) ?? 0);
                return delta !== 0 ? delta : angleOf(origin, map[a]) - angleOf(origin, map[b]);
            });
        const lastRank = mine.length - 1;
        mine.forEach((hexId, rank) => {
            claimed.add(hexId);
            const ratio = lastRank > 0 ? rank / lastRank : 0;
            entries.set(hexId, {
                fromOwner: sectionOwnerOf(hexId),
                toOwner: tintOwnerOf(hexId),
                startSeconds: ZC_CLAIM_WAVE_SECONDS * Math.pow(ratio, ZC_CLAIM_WAVE_ACCEL_POWER),
            });
        });
    }
    return { entries };
}

export function claimWaveProgress(now: number, startSeconds: number, startedAt: number): number {
    const raw = (now - startedAt - startSeconds) / ZC_CLAIM_WAVE_FADE_SECONDS;
    return raw <= 0 ? 0 : (raw >= 1 ? 1 : raw);
}

export interface ZCDecorPlacement {
    id: number | string;
    art: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    flipX?: boolean;
    flipY?: boolean;
}

export interface ZCMapFreeDecorLike {
    id?: string | number;
    art: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    flipX?: boolean;
    flipY?: boolean;
}

export function buildDecorPlacements(
    freeDecor: ReadonlyArray<ZCMapFreeDecorLike> | null | undefined,
    measure: (art: string) => Readonly<{ width: number; height: number }> | null,
): ZCDecorPlacement[] {
    const placements: ZCDecorPlacement[] = [];
    if (!freeDecor) return placements;
    for (let index = 0; index < freeDecor.length; index++) {
        const item = freeDecor[index];
        if (!item || typeof item.art !== 'string' || !item.art.trim()) continue;
        if (!Number.isFinite(item.x) || !Number.isFinite(item.y)
            || !(item.width > 0) || !Number.isFinite(item.width)
            || !(item.height > 0) || !Number.isFinite(item.height)) continue;
        if (item.rotation !== undefined && !Number.isFinite(item.rotation)) continue;
        const art = item.art.trim();
        const size = measure(art);
        if (!size || !(size.width > 0) || !(size.height > 0)) continue;
        placements.push({
            id: `free-${item.id ?? index}`,
            art,
            x: item.x,
            y: item.y,
            width: item.width,
            height: item.height,
            rotation: item.rotation ?? 0,
            flipX: item.flipX === true,
            flipY: item.flipY === true,
        });
    }
    placements.sort((a, b) => b.y - a.y || a.x - b.x);
    return placements;
}

export const ZC_TAMED_SPAWN_FX_SCALE = 1.3;

export const ZC_TAMED_SPAWN_GROW_FROM = 0.1;

export const ZC_TAMED_SPAWN_GROW_SECONDS = 0.45;

export function zcTamedSpawnGrowScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return ZC_TAMED_SPAWN_GROW_FROM;
    if (elapsed >= ZC_TAMED_SPAWN_GROW_SECONDS) return 1;
    const t = elapsed / ZC_TAMED_SPAWN_GROW_SECONDS;
    const eased = easing.quadOut(t);
    return ZC_TAMED_SPAWN_GROW_FROM + (1 - ZC_TAMED_SPAWN_GROW_FROM) * eased;
}

export function zcBuildingArt(art: IZCBattlePresentationArt, cardId: string | null, building: string, towerId?: number): SpriteFrame | null {
    const configured = cardId ? art.buildingFramesByCardId.get(cardId) : null;
    if (configured) return configured;
    if (building === ZCBuildingType.Tower && towerId) return art.buildingFrames.get(`tower-${towerId}`) ?? null;

    if (building === ZCBuildingType.Hq) return art.hqFrame ?? art.buildingFrames.get('hq-base') ?? null;
    if (building === ZCBuildingType.Barracks) return art.buildingFrames.get('barracks-default') ?? null;
    return null;
}
