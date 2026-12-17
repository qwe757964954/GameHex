import { ZCBuildingType, ZCTileState } from './ZCGameTypes';

export const ZC_MONSTER_FOCUS_GAP_ABOVE_BAR = 3;

export function zcMonsterFocusSpineY(barTopY: number, artLiftPx: number,
    gapAboveBar = ZC_MONSTER_FOCUS_GAP_ABOVE_BAR): number {
    return barTopY + gapAboveBar - (Number.isFinite(artLiftPx) ? artLiftPx : 0);
}

export const ZC_MONSTER_FOCUS_SPINE_SCALE = 1.5;

export const ZC_MONSTER_FOCUS_SPINE_ART_LIFT = 200;

export function zcMonsterFocusSpineScale(baseScaleY: number): number {
    const base = Number.isFinite(baseScaleY) && baseScaleY !== 0 ? Math.abs(baseScaleY) : 1;
    return base * ZC_MONSTER_FOCUS_SPINE_SCALE;
}

export function zcMonsterFocusSpineArtLiftPx(boundsY: number | null | undefined, scaleY: number): number {
    const raw = Number.isFinite(boundsY) ? Math.abs(boundsY as number) : ZC_MONSTER_FOCUS_SPINE_ART_LIFT;
    const scale = Number.isFinite(scaleY) ? Math.abs(scaleY) : 1;
    return raw * scale;
}

export function zcMonsterFocusButtonY(barTopY: number, halfButton: number,
    gapAboveBar = ZC_MONSTER_FOCUS_GAP_ABOVE_BAR): number {
    return barTopY + gapAboveBar + halfButton;
}

export const ZC_MONSTER_FOCUS_LABEL_GAP = 2;

export function zcMonsterFocusLabelY(halfButton: number, halfLabel: number,
    gap = ZC_MONSTER_FOCUS_LABEL_GAP): number {
    const button = Number.isFinite(halfButton) ? halfButton : 0;
    const label = Number.isFinite(halfLabel) ? halfLabel : 0;
    return button + gap + label;
}

export enum ZCMonsterTintState {
    Sleep = 'sleep',
    Awake = 'awake',
    Captured = 'captured',
}

export interface IZCMonsterTint {
    readonly r: number;
    readonly g: number;
    readonly b: number;
    readonly a: number;
}

export const ZC_MONSTER_SLEEP_GRAY = 0xB4;

export const ZC_MONSTER_SLEEP_ALPHA = 255;

export const ZC_MONSTER_AWAKE_RED = 0x96;
export const ZC_MONSTER_AWAKE_GREEN = 0x54;
export const ZC_MONSTER_AWAKE_BLUE = 0x54;

export const ZC_MONSTER_TINTS: Readonly<Record<ZCMonsterTintState, IZCMonsterTint>> = Object.freeze({
    [ZCMonsterTintState.Sleep]: { r: ZC_MONSTER_SLEEP_GRAY, g: ZC_MONSTER_SLEEP_GRAY, b: ZC_MONSTER_SLEEP_GRAY, a: ZC_MONSTER_SLEEP_ALPHA },
    [ZCMonsterTintState.Awake]: { r: ZC_MONSTER_AWAKE_RED, g: ZC_MONSTER_AWAKE_GREEN, b: ZC_MONSTER_AWAKE_BLUE, a: 255 },

    [ZCMonsterTintState.Captured]: { r: 255, g: 255, b: 255, a: 255 },
});

export function zcMonsterTintStateOf(input: {
    readonly monster: boolean;
    readonly owner: string;
    readonly awake: boolean;
    readonly hp: number;
}): ZCMonsterTintState | null {
    if (!input.monster) return null;
    if (input.owner !== 'neutral') return ZCMonsterTintState.Captured;
    if (input.awake && (input.hp > 0 || !Number.isFinite(input.hp))) return ZCMonsterTintState.Awake;
    return ZCMonsterTintState.Sleep;
}

export function zcMonsterIdleTimeScale(state: ZCMonsterTintState | null): number {
    return state === ZCMonsterTintState.Sleep ? 0.35 : 1;
}

export enum ZCMonsterFocusBlock {
    NotAdjacent = 'notAdjacent',
    Cooldown = 'cooldown',
}

export enum ZCMonsterFocusToggleKind {
    Started = 'started',
    Cancelled = 'cancelled',
}

export interface IZCMonsterFocusToggleResult {
    readonly ok: boolean;
    readonly kind: ZCMonsterFocusToggleKind | null;
    readonly reason: ZCMonsterFocusBlock | null;
}

export const ZC_MONSTER_FOCUS_TOAST: Readonly<Record<ZCMonsterFocusBlock | ZCMonsterFocusToggleKind, string>> = Object.freeze({
    [ZCMonsterFocusBlock.NotAdjacent]: '相邻地块才能集火野怪',
    [ZCMonsterFocusBlock.Cooldown]: '集火冷却中，请稍候',
    [ZCMonsterFocusToggleKind.Started]: '开始激活野怪',
    [ZCMonsterFocusToggleKind.Cancelled]: '集火取消',
});

export enum ZCMonsterFocusSpineVisual {
    Locked = 'locked',
    Idle = 'idle',
    Active = 'active',
}

export function zcMonsterFocusSpineVisualOf(input: {
    readonly unlocked: boolean;
    readonly tintState: ZCMonsterTintState | null;
}): ZCMonsterFocusSpineVisual {
    if (!input.unlocked) return ZCMonsterFocusSpineVisual.Locked;
    return input.tintState === ZCMonsterTintState.Sleep ? ZCMonsterFocusSpineVisual.Idle : ZCMonsterFocusSpineVisual.Active;
}

export function zcReinforcementSpawnHexOf(
    hexes: readonly {
        readonly id: number;
        readonly owner: string;
        readonly building: string;
        readonly hp: number;
        readonly state?: string;
    }[],
    owner: string,
    fallbackHexId: number,
    fallbackX = 0,
    fallbackY = 0,
    positionOf?: (hex: { readonly id: number }) => { readonly x: number; readonly y: number } | null,
): number {
    let barracks = -1;
    let owned = -1;
    let ownedDistance = Infinity;
    for (const hex of hexes) {
        if (hex.owner !== owner || hex.state === ZCTileState.Ruins) continue;
        const alive = hex.building !== ZCBuildingType.None && hex.hp > 0;
        if (alive && hex.building === ZCBuildingType.Hq) return hex.id;
        if (alive && hex.building === ZCBuildingType.Barracks && (barracks < 0 || hex.id < barracks)) barracks = hex.id;

        const point = positionOf ? positionOf(hex) : null;
        const distance = point ? (point.x - fallbackX) ** 2 + (point.y - fallbackY) ** 2 : 0;
        if (distance < ownedDistance || (distance === ownedDistance && owned >= 0 && hex.id < owned)) {
            owned = hex.id;
            ownedDistance = distance;
        }
    }
    if (barracks >= 0) return barracks;
    if (owned >= 0) return owned;
    return fallbackHexId;
}
