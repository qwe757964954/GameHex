import { ZCCombatEventType } from './ZCCombatCatalog';
import { ZCCombatAudioCue, type ZCSnapshot } from './ZCGameTypes';
import type { ZCOwner } from './ZCMapConfig';
import {
    ZC_EFFECT_PATHS,
    ZC_SKILL_RANGE_RING_UNITS,
    zcRangeRingEnabledForUnit,
    zcRangeRingPathsForUnit,
} from './ZCEffectCatalog';
import { ZC_EFFECT_SCALE } from './ZCEffectTuning';

export const ZC_SKILL_RANGE_RING_PREFAB_PATH = ZC_EFFECT_PATHS.skillRangeRing;

export const ZC_SKILL_RANGE_RING_REFERENCE_RADIUS = ZC_EFFECT_SCALE.rangeRingReferenceRadius;

export { ZC_SKILL_RANGE_RING_UNITS, zcRangeRingEnabledForUnit, zcRangeRingPathsForUnit };

export function zcSkillRangeRingScale(logicRadius: number): number {
    if (!Number.isFinite(logicRadius) || logicRadius <= 0) return 1;
    const screenRadius = logicRadius * ZC_EFFECT_SCALE.screenPxPerLogic;
    const scale = screenRadius / ZC_SKILL_RANGE_RING_REFERENCE_RADIUS;
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

const ZC_SKILL_RANGE_RING_SLIDE_SPEED = 150;

export interface IZCSkillRangeRingOptions {
    readonly x: number;
    readonly y: number;

    readonly logicRadius: number;

    readonly worldRadius: number;

    readonly seconds: number;
    readonly owner: ZCOwner;
    readonly sourceUnitId: number;
    readonly skillId: number;
    readonly skillName: string;
}

export function pushSkillRangeRingEvent(
    state: ZCSnapshot, options: IZCSkillRangeRingOptions, followCenter = false,
): boolean {
    const { x, y, logicRadius, worldRadius, seconds, owner, sourceUnitId, skillId, skillName } = options;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (!(logicRadius > 0) || !(seconds > 0)) return false;
    const now = state.elapsedSeconds;
    const alive = state.combatEvents.find((event) => event.effectPrefabPath === ZC_SKILL_RANGE_RING_PREFAB_PATH
        && event.sourceUnitId === sourceUnitId
        && event.startedAt + event.durationSeconds > now);
    if (alive) {
        if (!followCenter) return false;

        alive.startedAt = now;
        alive.durationSeconds = seconds;
        alive.effectScale = zcSkillRangeRingScale(logicRadius);
        alive.radius = worldRadius;

        const dx = x - alive.toX;
        const dy = y - alive.toY;
        const distance = Math.hypot(dx, dy);
        if (distance > 1e-6) {

            if (distance * 10 > 1) {
                alive.slideFromX = alive.toX;
                alive.slideFromY = alive.toY;
                alive.slideStartAt = now;
                alive.slideSeconds = distance / ZC_SKILL_RANGE_RING_SLIDE_SPEED;
            } else {
                alive.slideFromX = undefined;
                alive.slideFromY = undefined;
                alive.slideStartAt = undefined;
                alive.slideSeconds = undefined;
            }
            alive.fromX = x;
            alive.fromY = y;
            alive.toX = x;
            alive.toY = y;
        }
        return true;
    }
    state.combatEvents.push({
        id: state.nextCombatEventId++,
        type: ZCCombatEventType.Area,
        owner,
        sourceUnitId,
        targetUnitId: null,
        skillId,
        skillName,
        effectKey: null,
        projectileKey: null,
        effectPrefabPath: ZC_SKILL_RANGE_RING_PREFAB_PATH,
        fromX: x,
        fromY: y,
        toX: x,
        toY: y,

        radius: worldRadius,
        damage: 0,
        empowered: false,
        audioCue: ZCCombatAudioCue.Mute,
        startedAt: now,
        durationSeconds: seconds,
        effectScale: zcSkillRangeRingScale(logicRadius),
    });
    return true;
}
