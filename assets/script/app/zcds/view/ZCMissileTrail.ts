import { type IZCEffectTrailSpec, zcEffectTrailOf, zcEffectTrailPaths } from '../model/ZCEffectCatalog';

export type IZCMissileTrailSpec = IZCEffectTrailSpec;

export interface IZCMissileTrailQuad {

    readonly x0: number;

    readonly x1: number;

    readonly halfWidth0: number;

    readonly halfWidth1: number;

    readonly alpha: number;
}

export function zcMissileTrailOf(prefabPath: string | null | undefined): IZCMissileTrailSpec | null {
    return zcEffectTrailOf(prefabPath);
}

export function zcMissileTrailPaths(): readonly string[] {
    return zcEffectTrailPaths();
}

export function zcMissileTrailQuads(
    spec: IZCMissileTrailSpec,
    alphaScale = 1,
): IZCMissileTrailQuad[] {
    const slices = Math.max(1, Math.round(spec.slices));
    const scale = Number.isFinite(alphaScale) ? Math.max(0, Math.min(1, alphaScale)) : 1;
    const quads: IZCMissileTrailQuad[] = [];
    for (let index = 0; index < slices; index += 1) {

        const t0 = index / slices;
        const t1 = (index + 1) / slices;
        quads.push({
            x0: spec.startX - spec.length * t0,
            x1: spec.startX - spec.length * t1,
            halfWidth0: spec.rootHalfWidth + (spec.tipHalfWidth - spec.rootHalfWidth) * t0,
            halfWidth1: spec.rootHalfWidth + (spec.tipHalfWidth - spec.rootHalfWidth) * t1,
            alpha: Math.max(0, spec.alpha * (1 - (t0 + t1) / 2) * scale),
        });
    }
    return quads;
}
