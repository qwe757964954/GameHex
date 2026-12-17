import { ZCCombatEventType } from '../model/ZCCombatCatalog';
import type { ZCHitFxSurface } from '../model/ZCGameTypes';
import {
    ZCEffectAnchor,
    ZCEffectLayer,
    zcEffectAnchorOf,
    zcEffectHitFxSurfaceLiftY,
    zcEffectLayerOfPath,
    zcEffectLiftYOf,
    zcEffectOverlayChildOf,
} from '../model/ZCEffectCatalog';

export function zcCombatEffectAnchorOf(
    effectPrefabPath: string | null | undefined,
): ZCEffectAnchor {
    return zcEffectAnchorOf(effectPrefabPath);
}

export interface IZCombatEffectSpan {
    readonly fromX: number;
    readonly fromY: number;
    readonly toX: number;
    readonly toY: number;
}

export function zcCombatEffectAnchorPoint(
    span: Readonly<IZCombatEffectSpan>,
    anchor: ZCEffectAnchor,
): { x: number; y: number } {

    if (anchor === ZCEffectAnchor.Target) return { x: span.toX, y: span.toY };
    if (anchor !== ZCEffectAnchor.Midpoint) return { x: span.fromX, y: span.fromY };
    return { x: (span.fromX + span.toX) * 0.5, y: (span.fromY + span.toY) * 0.5 };
}

export function zcCombatEffectLiftY(effectPrefabPath: string | null | undefined): number {
    return zcEffectLiftYOf(effectPrefabPath);
}

export function zcCombatEffectLayerOf(type: ZCCombatEventType): ZCEffectLayer {
    return type === ZCCombatEventType.Area ? ZCEffectLayer.Ground : ZCEffectLayer.Top;
}

export function zcCombatEffectLayerOfPath(
    type: ZCCombatEventType,
    effectPrefabPath: string | null | undefined,
): ZCEffectLayer {
    return zcEffectLayerOfPath(effectPrefabPath) ?? zcCombatEffectLayerOf(type);
}

export function zcCombatEffectOverlayChild(effectPrefabPath: string | null | undefined): string | null {
    return zcEffectOverlayChildOf(effectPrefabPath);
}

export function zcCombatEffectSiblingIndex(
    layer: ZCEffectLayer,
    boardIndex: number,
    siblingCount: number,
): number {
    const last = Math.max(0, siblingCount - 1);
    if (layer === ZCEffectLayer.Top) return last;

    return Math.max(0, Math.min(boardIndex + 1, last));
}

export function zcHitFxSurfaceLiftY(surface: ZCHitFxSurface | null | undefined): number {
    return zcEffectHitFxSurfaceLiftY(surface);
}
