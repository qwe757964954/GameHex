import { type IZCEffectBeamSpec, zcEffectBeamOf } from '../model/ZCEffectCatalog';
import { ZC_EFFECT_SCALE } from '../model/ZCEffectTuning';

export type IZCBeamSpec = IZCEffectBeamSpec;

export const ZC_BEAM_MIN_LENGTH = ZC_EFFECT_SCALE.beamMinLength;

export function zcBeamWidthScaleOf(spec: IZCBeamSpec, skillId: number | undefined): number {
    return spec.widthScale * beamMultiplierOf(spec, skillId);
}

export function zcBeamCoreWidthOf(spec: IZCBeamSpec, skillId: number | undefined): number {
    return spec.coreWidth * beamMultiplierOf(spec, skillId);
}

function beamMultiplierOf(spec: IZCBeamSpec, skillId: number | undefined): number {
    if (skillId === undefined || !spec.widthMultiplierBySkill) return 1;
    const mult = spec.widthMultiplierBySkill[skillId];
    return mult !== undefined ? mult : 1;
}

export function zcBeamOvershootOf(spec: IZCBeamSpec, skillId: number | undefined): number {
    if (skillId === undefined || !spec.overShootBySkill) return 0;
    const reach = spec.overShootBySkill[skillId];
    return reach !== undefined && Number.isFinite(reach) && reach > 0 ? reach : 0;
}

export function zcBeamSpecOf(effectPrefabPath: string | null | undefined): IZCBeamSpec | null {
    return zcEffectBeamOf(effectPrefabPath);
}

export interface IZCBeamFrame {

    readonly x: number;
    readonly y: number;

    readonly angleDegrees: number;

    readonly length: number;
}

export function zcBeamFrame(
    from: Readonly<{ x: number; y: number }>,
    to: Readonly<{ x: number; y: number }>,
    spec: IZCBeamSpec,
    skillId?: number,
): IZCBeamFrame {
    const endX = to.x;
    const endY = to.y + (spec.tailLift ?? 0);
    const dx = endX - from.x;
    const dy = endY - from.y;
    const span = Math.hypot(dx, dy);

    const angle = span === 0 ? 0 : Math.atan2(dy, dx);

    const forward = Math.min(spec.muzzleForward, span * 0.5);
    const x = from.x + Math.cos(angle) * forward;
    const y = from.y + Math.sin(angle) * forward + spec.muzzleLift;

    const overshoot = zcBeamOvershootOf(spec, skillId);
    const length = overshoot > 0
        ? overshoot
        : Math.max(ZC_BEAM_MIN_LENGTH, Math.hypot(endX - x, endY - y));
    return {
        x,
        y,
        angleDegrees: angle * 180 / Math.PI,
        length,
    };
}

export interface IZCBeamStretch {

    readonly scaleX: number;

    readonly offsetX: number;
}

export function zcBeamStretchOf(
    spec: IZCBeamSpec,
    canvasWidth: number,
    length: number,
): IZCBeamStretch {
    const contentWidth = Math.max(1, (spec.contentEnd - spec.contentStart) * canvasWidth);
    const scaleX = Math.max(ZC_BEAM_MIN_LENGTH, length) / contentWidth;
    return { scaleX, offsetX: -spec.contentStart * canvasWidth * scaleX };
}

export function zcBeamAimLimitPx(
    radiusWorld: number,
    aimDegrees: number,
    scaleX: number,
    scaleY: number,
): number {
    if (!Number.isFinite(radiusWorld) || radiusWorld <= 0) return 0;
    if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY)) return 0;
    const radians = (Number.isFinite(aimDegrees) ? aimDegrees : 0) * Math.PI / 180;

    const unit = Math.hypot(Math.cos(radians) * scaleX, Math.sin(radians) * scaleY);
    const length = radiusWorld * unit;
    return Number.isFinite(length) && length > 0 ? length : 0;
}
