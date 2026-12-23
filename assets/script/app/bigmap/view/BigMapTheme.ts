import { Color, Label, Node, SpriteFrame } from 'cc';
import { BigMapTerrain } from '../model/BigMapTypes';

export const BIGMAP_COLORS = Object.freeze({
    campOccupied: Object.freeze(new Color(220, 60, 50, 255)),
    campUnoccupied: Object.freeze(new Color(245, 205, 60, 255)),

    pageBg: Object.freeze(new Color(201, 176, 138, 255)),

    panel: Object.freeze(new Color(248, 239, 221, 250)),

    panelLight: Object.freeze(new Color(245, 224, 172, 255)),

    border: Object.freeze(new Color(176, 138, 78, 255)),

    gold: Object.freeze(new Color(232, 137, 26, 255)),

    text: Object.freeze(new Color(90, 58, 24, 255)),

    muted: Object.freeze(new Color(138, 106, 68, 255)),

    danger: Object.freeze(new Color(180, 70, 15, 255)),

    open: Object.freeze(new Color(95, 168, 46, 255)),

    locked: Object.freeze(new Color(138, 128, 115, 255)),
    occupied: Object.freeze(new Color(232, 137, 26, 255)),
    unavailable: Object.freeze(new Color(74, 79, 74, 255)),

    player: Object.freeze(new Color(62, 134, 216, 255)),
    npc: Object.freeze(new Color(193, 105, 74, 255)),

    plain: Object.freeze(new Color(38, 52, 42, 255)),
    forest: Object.freeze(new Color(32, 66, 46, 255)),
    rock: Object.freeze(new Color(56, 56, 60, 255)),
    water: Object.freeze(new Color(30, 58, 86, 255)),
    gridLine: Object.freeze(new Color(70, 92, 74, 130)),
    ringLine: Object.freeze(new Color(120, 156, 126, 190)),
} as const);

export const BIGMAP_TERRITORY_COLORS: readonly Color[] = Object.freeze([
    Object.freeze(new Color(78, 143, 214)),
    Object.freeze(new Color(47, 163, 155)),
    Object.freeze(new Color(156, 107, 196)),
    Object.freeze(new Color(170, 96, 150)),
    Object.freeze(new Color(112, 118, 206)),
    Object.freeze(new Color(72, 108, 146)),
    Object.freeze(new Color(124, 140, 160)),
    Object.freeze(new Color(46, 111, 134)),
]);

export const BIGMAP_TERRITORY_SELF_COLOR = BIGMAP_COLORS.open;
export const BIGMAP_TERRITORY_ENEMY_COLOR = BIGMAP_COLORS.campOccupied;

export const BIGMAP_TERRITORY_LOCKED_COLOR = Object.freeze(new Color(0x75, 0x75, 0x75));

export const BIGMAP_TERRITORY_FILL_ALPHA = 104;
export const BIGMAP_TERRITORY_STROKE_ALPHA = 216;

export const BIGMAP_TERRITORY_OWNED_FILL_ALPHA = 150;

export const BIGMAP_TERRITORY_LOCKED_FILL_ALPHA = 132;

export const BIGMAP_TERRITORY_NEIGHBOR_GAP = 10;

export interface IBigMapButton {
    readonly node: Node;
    readonly label: Label;
    setEnabled(enabled: boolean): void;
    setText(text: string): void;
    setSkin(frame: SpriteFrame | null, foreground: Color): void;
}

export const BIGMAP_SKIN_COLORS = Object.freeze({
    text: Object.freeze(new Color(245, 233, 205)),
    nameOutline: Object.freeze(new Color(34, 30, 24, 255)),
    muted: Object.freeze(new Color(189, 180, 161)),
    gold: Object.freeze(new Color(255, 202, 92)),
    dark: Object.freeze(new Color(41, 32, 21)),
    selectOuter: Object.freeze(new Color(20, 18, 14, 210)),
    selectInner: Object.freeze(new Color(255, 202, 92, 255)),
    placeOk: Object.freeze(new Color(24, 92, 40, 235)),
    placeBad: Object.freeze(new Color(122, 26, 26, 235)),
    placeLocked: Object.freeze(new Color(110, 110, 110, 150)),
    placeConfirmDisabled: Object.freeze(new Color(255, 255, 255, 140)),
    glowFill: Object.freeze(new Color(255, 226, 150, 64)),

    plotArea: Object.freeze(new Color(255, 255, 255, 80)),
    plotLocked: Object.freeze(new Color(96, 96, 96, 48)),

    plotFootprint: Object.freeze(new Color(150, 233, 150, 140)),
    ringUnder: Object.freeze(new Color(28, 24, 18, 150)),
    // 游戏内统一绿色进度：与战斗掉落宝箱读条同一档绿 [148,240,76]。
    ringDone: Object.freeze(new Color(148, 240, 76, 255)),
    ringUrgent: Object.freeze(new Color(148, 240, 76, 255)),
} as const);

export const BIGMAP_HUD_COLORS = Object.freeze({
    card: Object.freeze(new Color(72, 73, 83, 232)),
    cardDeep: Object.freeze(new Color(46, 47, 55, 240)),
    cardLight: Object.freeze(new Color(92, 93, 104, 236)),
    rim: Object.freeze(new Color(7, 7, 8, 255)),
    line: Object.freeze(new Color(176, 138, 78, 170)),
    cream: Object.freeze(new Color(238, 235, 214, 255)),
    muted: Object.freeze(new Color(178, 176, 168, 255)),
    gold: Object.freeze(new Color(245, 201, 92, 255)),
    ink: Object.freeze(new Color(48, 34, 22, 255)),
    danger: Object.freeze(new Color(214, 96, 62, 255)),
    dangerText: Object.freeze(new Color(255, 205, 190, 255)),
    mutedText: Object.freeze(new Color(224, 220, 208, 255)),
    scrim: Object.freeze(new Color(5, 10, 14, 205)),
} as const);

export const BIGMAP_DOCK_COLORS = Object.freeze({
    lockedCard: Object.freeze(new Color(90, 105, 139, 255)),
    lockedArt: Object.freeze(new Color(112, 116, 126, 255)),
} as const);

export const BIGMAP_BUTTON_COLORS = Object.freeze({
    primaryText: Object.freeze(new Color(48, 34, 22)),
    disabledText: Object.freeze(new Color(167, 159, 143)),
    disabledSkin: Object.freeze(new Color(140, 140, 140)),
} as const);

export const BIGMAP_TERRAIN_TINT: Readonly<Record<BigMapTerrain, Color>> = Object.freeze({
    [BigMapTerrain.Plain]: Object.freeze(new Color(255, 255, 255, 255)),
    [BigMapTerrain.Forest]: Object.freeze(new Color(248, 244, 226)),
    [BigMapTerrain.Rock]: Object.freeze(new Color(240, 238, 234)),
    [BigMapTerrain.Water]: Object.freeze(new Color(228, 240, 244)),
});

export const BIGMAP_TERRAIN_FILL: Readonly<Record<BigMapTerrain, Color>> = Object.freeze({
    [BigMapTerrain.Plain]: Object.freeze(new Color(206, 175, 138)),
    [BigMapTerrain.Forest]: Object.freeze(new Color(190, 198, 152)),
    [BigMapTerrain.Rock]: Object.freeze(new Color(190, 186, 178)),
    [BigMapTerrain.Water]: Object.freeze(new Color(152, 190, 202)),
});

export const BIGMAP_TRANSPARENT_TERRAIN_FILL: Readonly<Record<BigMapTerrain, Color>> = Object.freeze({
    [BigMapTerrain.Plain]: Object.freeze(new Color(0, 0, 0, 0)),
    [BigMapTerrain.Forest]: Object.freeze(new Color(96, 170, 104, 24)),
    [BigMapTerrain.Rock]: Object.freeze(new Color(120, 122, 132, 24)),
    [BigMapTerrain.Water]: Object.freeze(new Color(92, 138, 208, 40)),
});

export const BIGMAP_WORLD_COLORS = Object.freeze({
    transparentGrid: Object.freeze(new Color(70, 92, 74, 48)),
    fallbackGrid: Object.freeze(new Color(101, 79, 58)),
    cityUnavailable: Object.freeze(new Color(130, 130, 130)),
    monsterRespawning: Object.freeze(new Color(100, 100, 100)),
} as const);

export const BIGMAP_AVATAR_EMPTY_TINT = Object.freeze(new Color(150, 150, 150, 255));

export function createBigMapScratchColor(): Color {
    return new Color(255, 255, 255, 255);
}
