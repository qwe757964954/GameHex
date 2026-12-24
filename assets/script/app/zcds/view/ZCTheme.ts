import { Color } from 'cc';
import type { ZCFaction } from '../model/ZCMapConfig';
import { ZC_MONSTER_TINTS, ZCMonsterTintState } from '../model/ZCMonsterPresentation';
import { ZCCombatFloatTextKind, ZCExtraFloatTextKind, type ZCFloatTextKind } from '../model/ZCGameTypes';
import type { ZCGuideReward } from '../model/ZCGuideConfig';

export const ZC_BOSS_HP_BAR_COLORS: readonly Color[] = Object.freeze([
    Object.freeze(new Color(252, 63, 67, 255)),
    Object.freeze(new Color(255, 146, 48, 255)),
    Object.freeze(new Color(168, 92, 255, 255)),
]);

export const ZC_CLIENT_COLORS = Object.freeze({
    ink: Object.freeze(new Color(18, 28, 40, 255)),
    ice: Object.freeze(new Color(218, 235, 244, 255)),

    player: Object.freeze(new Color(126, 130, 255, 255)),
    playerEdge: Object.freeze(new Color(126, 130, 255, 255)),
    enemy: Object.freeze(new Color(251, 73, 105, 255)),
    enemyEdge: Object.freeze(new Color(251, 73, 105, 255)),
    enemy2: Object.freeze(new Color(251, 204, 73, 255)),
    enemy2Edge: Object.freeze(new Color(251, 204, 73, 255)),
    enemy3: Object.freeze(new Color(189, 73, 251, 255)),
    enemy3Edge: Object.freeze(new Color(189, 73, 251, 255)),
    neutral: Object.freeze(new Color(196, 218, 229, 255)),
    ruins: Object.freeze(new Color(94, 101, 108, 255)),
    paper: Object.freeze(new Color(248, 244, 226, 255)),
    gold: Object.freeze(new Color(255, 198, 45, 255)),

    hint: Object.freeze(new Color(62, 227, 111, 255)),
    white: Object.freeze(new Color(255, 255, 255, 255)),
    muted: Object.freeze(new Color(173, 192, 202, 255)),
} as const);

export const ZC_HUD_DEAD_AVATAR_TINT = Object.freeze(new Color(72, 72, 72, 255));

const FACTION_COLOR_BY_FACTION: Readonly<Record<ZCFaction, Color>> = {
    player: ZC_CLIENT_COLORS.player,
    enemy: ZC_CLIENT_COLORS.enemy,
    enemy2: ZC_CLIENT_COLORS.enemy2,
    enemy3: ZC_CLIENT_COLORS.enemy3,
    neutral: ZC_CLIENT_COLORS.neutral,
};

export function zcFactionColor(owner: ZCFaction): Color {
    return FACTION_COLOR_BY_FACTION[owner];
}

const ZC_DEEP_SATURATION = 1.45;

export const ZC_DEEP_DARKEN = 0.9;

export function zcDeepFactionColor(owner: ZCFaction, alpha = 255): Color {
    const base = zcFactionColor(owner);
    const lum = 0.299 * base.r + 0.587 * base.g + 0.114 * base.b;
    const deepen = (channel: number): number => {

        const saturated = Math.max(0, Math.min(255, lum + (channel - lum) * ZC_DEEP_SATURATION));
        return Math.max(0, Math.min(255, Math.round(saturated * ZC_DEEP_DARKEN)));
    };
    return new Color(deepen(base.r), deepen(base.g), deepen(base.b), alpha);
}

export const ZC_RUINS_GRAY_MIX = 0.45;

export function zcRuinsFactionColor(owner: ZCFaction, alpha = 255): Color {
    const ruins = ZC_CLIENT_COLORS.ruins;
    if (owner === 'neutral') return new Color(ruins.r, ruins.g, ruins.b, alpha);
    const base = zcFactionColor(owner);
    const k = Math.min(1, Math.max(0, ZC_RUINS_GRAY_MIX));
    const mix = (channel: number, gray: number): number => Math.round(channel + (gray - channel) * k);
    return new Color(mix(base.r, ruins.r), mix(base.g, ruins.g), mix(base.b, ruins.b), alpha);
}

export function zcTowardWhite(color: Color, amount: number): Color {
    if (!(amount > 0)) return new Color(color.r, color.g, color.b, color.a);
    const k = Math.min(1, amount);
    const mix = (channel: number): number => Math.round(channel + (255 - channel) * k);
    return new Color(mix(color.r), mix(color.g), mix(color.b), color.a);
}

const ZC_TERRITORY_FILL_ALPHA = 150;

export function zcMutableColor(r = 255, g = 255, b = 255, a = 255): Color {
    return new Color(r, g, b, a);
}

const ZC_ALPHA_COLOR_CACHE = new Map<number, Color>();

export function zcCachedAlphaColor(color: Color, alpha: number): Color {
    const a = Math.max(0, Math.min(255, Math.round(alpha)));
    const key = ((((color.r << 16) | (color.g << 8) | color.b) << 8) | a);
    const cached = ZC_ALPHA_COLOR_CACHE.get(key);
    if (cached) return cached;
    const created = Object.freeze(new Color(color.r, color.g, color.b, a));
    ZC_ALPHA_COLOR_CACHE.set(key, created);
    return created;
}

export const ZC_CLAIMABLE_TILE_HIGHLIGHT_COLORS = Object.freeze({
    glow: Object.freeze(new Color(255, 255, 255, 150)),
    core: ZC_CLIENT_COLORS.white,
});

export const ZC_BARRACKS_SKILL_ITEM_COLORS = Object.freeze({
    locked: Object.freeze(new Color(104, 116, 108, 255)),
    unlocked: ZC_CLIENT_COLORS.white,
});

export const ZC_ARTIFACT_GLOW_COLOR = Object.freeze(new Color(255, 226, 120, 255));

export const ZC_SLOW_FOOTPRINT_BASE_COLOR = Object.freeze(new Color(96, 190, 255, 255));

const ZC_OUTLINE_INNER_COLOR_BY_FACTION: Readonly<Record<ZCFaction, Color>> = Object.freeze({
    player: Object.freeze(new Color(135, 138, 231, 255)),
    enemy: Object.freeze(new Color(228, 95, 119, 255)),
    enemy2: Object.freeze(new Color(228, 193, 95, 255)),
    enemy3: Object.freeze(new Color(182, 95, 228, 255)),
    neutral: Object.freeze(new Color(187, 204, 212, 255)),
});

export function zcOutlineInnerColor(owner: ZCFaction): Color {
    return ZC_OUTLINE_INNER_COLOR_BY_FACTION[owner];
}

function zcTerritoryFillColor(owner: ZCFaction, deep: boolean): Color {
    if (owner === 'neutral') {
        if (!deep) return Object.freeze(new Color(236, 232, 224, 0));
        const shade = zcDeepFactionColor('neutral');
        return Object.freeze(new Color(shade.r, shade.g, shade.b, 0));
    }
    const color = deep ? zcDeepFactionColor(owner) : zcFactionColor(owner);
    return Object.freeze(new Color(color.r, color.g, color.b, ZC_TERRITORY_FILL_ALPHA));
}

function zcTerritoryRuinsFillColor(owner: ZCFaction): Color {
    const color = zcRuinsFactionColor(owner);
    return Object.freeze(new Color(color.r, color.g, color.b, ZC_TERRITORY_FILL_ALPHA));
}

export const ZC_TERRITORY_FILL_COLORS: Readonly<Record<ZCFaction, Color>> = Object.freeze({
    player: zcTerritoryFillColor('player', false),
    enemy: zcTerritoryFillColor('enemy', false),
    enemy2: zcTerritoryFillColor('enemy2', false),
    enemy3: zcTerritoryFillColor('enemy3', false),
    neutral: zcTerritoryFillColor('neutral', false),
});

export const ZC_TERRITORY_DEEP_FILL_COLORS: Readonly<Record<ZCFaction, Color>> = Object.freeze({
    player: zcTerritoryFillColor('player', true),
    enemy: zcTerritoryFillColor('enemy', true),
    enemy2: zcTerritoryFillColor('enemy2', true),
    enemy3: zcTerritoryFillColor('enemy3', true),
    neutral: zcTerritoryFillColor('neutral', true),
});

export const ZC_TERRITORY_RUINS_FILL_COLORS: Readonly<Record<ZCFaction, Color>> = Object.freeze({
    player: zcTerritoryRuinsFillColor('player'),
    enemy: zcTerritoryRuinsFillColor('enemy'),
    enemy2: zcTerritoryRuinsFillColor('enemy2'),
    enemy3: zcTerritoryRuinsFillColor('enemy3'),
    neutral: zcTerritoryRuinsFillColor('neutral'),
});

export const ZC_FLOAT_TEXT_COLORS = Object.freeze({
    normalDamage: Object.freeze(new Color(255, 255, 255, 255)),
    playerLoss: Object.freeze(new Color(255, 72, 62, 255)),
    heal: Object.freeze(new Color(91, 255, 49, 255)),
    resisted: Object.freeze(new Color(150, 150, 150, 255)),
    execute: Object.freeze(new Color(255, 105, 72, 255)),
    miss: Object.freeze(new Color(120, 205, 255, 255)),
    gold: Object.freeze(new Color(255, 198, 45, 255)),

    artifact: Object.freeze(new Color(0x44, 0x95, 0xdf, 255)),
} as const);

export const ZC_FLOAT_TEXT_COLOR_BY_KIND: Readonly<Record<ZCFloatTextKind, Color>> = Object.freeze({
    [ZCCombatFloatTextKind.Damage]: ZC_FLOAT_TEXT_COLORS.normalDamage,
    [ZCCombatFloatTextKind.Critical]: ZC_FLOAT_TEXT_COLORS.normalDamage,
    [ZCExtraFloatTextKind.Heal]: ZC_FLOAT_TEXT_COLORS.heal,
    [ZCCombatFloatTextKind.Restraint]: ZC_FLOAT_TEXT_COLORS.normalDamage,
    [ZCCombatFloatTextKind.Resisted]: ZC_FLOAT_TEXT_COLORS.resisted,
    [ZCCombatFloatTextKind.Execute]: ZC_FLOAT_TEXT_COLORS.execute,
    [ZCExtraFloatTextKind.Miss]: ZC_FLOAT_TEXT_COLORS.miss,
    [ZCCombatFloatTextKind.Artifact]: ZC_FLOAT_TEXT_COLORS.artifact,
    [ZCExtraFloatTextKind.Gold]: ZC_FLOAT_TEXT_COLORS.gold,
    [ZCExtraFloatTextKind.GoldIncome]: ZC_FLOAT_TEXT_COLORS.gold,
});

export const ZC_OUTLINE_COLORS = Object.freeze({
    selectedHex: Object.freeze(new Color(255, 235, 150, 255)),

    neutralGrid: Object.freeze(new Color(90, 55, 30, 70)),
} as const);

export const ZC_COUNTDOWN_COLORS = Object.freeze({
    normal: ZC_CLIENT_COLORS.white,
    warning: ZC_CLIENT_COLORS.gold,
    urgent: Object.freeze(new Color(255, 105, 94, 255)),
});

export const ZC_SPAWN_SELECTION_COLORS = Object.freeze({
    confirmReady: ZC_CLIENT_COLORS.white,
    confirmInvalid: Object.freeze(new Color(176, 96, 96, 255)),
    confirmIdle: Object.freeze(new Color(128, 136, 150, 255)),
} as const);

const ZC_GUIDE_INK_COLOR = Object.freeze(new Color(103, 70, 56, 255));
export const ZC_GUIDE_RARITY_COLORS: Readonly<Record<ZCGuideReward['rarity'], Color>> = Object.freeze({
    0: ZC_GUIDE_INK_COLOR,
    1: Object.freeze(new Color(52, 112, 50, 255)),
    2: Object.freeze(new Color(62, 105, 171, 255)),
    3: Object.freeze(new Color(114, 68, 162, 255)),
    4: Object.freeze(new Color(215, 95, 8, 255)),
});

export const ZC_MONSTER_FOCUS_COLORS = Object.freeze({
    locked: Object.freeze(new Color(130, 140, 150)),
    focus: Object.freeze(new Color(45, 120, 225)),
    cancel: Object.freeze(new Color(235, 145, 55)),
    dimTint: Object.freeze(new Color(140, 146, 158, 255)),
} as const);

export const ZC_MONSTER_TINT_STATES = Object.freeze({
    sleep: Object.freeze(new Color(
        ZC_MONSTER_TINTS[ZCMonsterTintState.Sleep].r,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Sleep].g,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Sleep].b,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Sleep].a,
    )),
    awake: Object.freeze(new Color(
        ZC_MONSTER_TINTS[ZCMonsterTintState.Awake].r,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Awake].g,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Awake].b,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Awake].a,
    )),
} as const);

export const ZC_GATE_COOLDOWN_TINT = Object.freeze(new Color(105, 105, 105, 255));

const ZC_PULSE_TINT_GREEN = Object.freeze(new Color(90, 226, 138, 255));
export const ZC_HEX_PULSE_TINTS: readonly Color[] = Object.freeze([
    ZC_PULSE_TINT_GREEN,
    ZC_PULSE_TINT_GREEN,
    Object.freeze(new Color(72, 148, 255, 255)),
    Object.freeze(new Color(178, 108, 255, 255)),
    Object.freeze(new Color(255, 196, 60, 255)),
]);

export const ZC_HEX_CLICK_FX_COLORS = Object.freeze({

    pulse: Object.freeze(new Color(86, 226, 214, 255)),

    edgeCore: Object.freeze(new Color(226, 255, 244, 255)),

    edgeGlow: Object.freeze(new Color(72, 206, 190, 255)),

    core: Object.freeze(new Color(232, 255, 246, 255)),

    ringMain: Object.freeze(new Color(94, 232, 218, 255)),

    ringInner: Object.freeze(new Color(232, 255, 244, 255)),

    ringGlow: Object.freeze(new Color(92, 160, 255, 255)),

    ringTrail: Object.freeze(new Color(176, 250, 236, 255)),

    spark: Object.freeze(new Color(204, 255, 236, 255)),
} as const);

export const ZC_ARTIFACT_FLY_FX_COLORS = Object.freeze({

    core: Object.freeze(new Color(255, 248, 220, 255)),

    inner: Object.freeze(new Color(255, 210, 112, 255)),

    halo: Object.freeze(new Color(255, 148, 58, 255)),

    ring: Object.freeze(new Color(255, 190, 86, 255)),
} as const);

export const ZC_HEX_UI_COLORS = Object.freeze({
    spawnBaseNeighborFill: Object.freeze(new Color(0x1D, 0x24, 0xC8, 170)),
    insufficientGold: Object.freeze(new Color(255, 91, 91, 255)),
    enemyBuilding: Object.freeze(new Color(255, 175, 175, 255)),
    resourceResolved: Object.freeze(new Color(87, 220, 132, 255)),
    blockedFill: Object.freeze(new Color(255, 148, 148, ZC_TERRITORY_FILL_ALPHA)),
    unconfirmedHq: Object.freeze(new Color(255, 255, 255, 175)),
    blockedHq: Object.freeze(new Color(255, 112, 112, 195)),
} as const);

export const ZC_EFFECT_COLORS = Object.freeze({
    cardRevealName: ZC_CLIENT_COLORS.white,
    beamFallback: Object.freeze(new Color(150, 240, 255)),
    genericHitStroke: Object.freeze(new Color(255, 248, 216, 230)),
    neutralRewardLabel: Object.freeze(new Color(255, 205, 90, 255)),
    damageTrail: ZC_CLIENT_COLORS.white,
    unitDeadTint: Object.freeze(new Color(135, 135, 135, 190)),
    otherPlayerTint: Object.freeze(new Color(0x82, 0x82, 0x82, 255)),
    idleSeat: Object.freeze(new Color(120, 122, 128, 255)),
    goldDenyLabel: Object.freeze(new Color(255, 91, 91, 255)),
    genericFallback: Object.freeze(new Color(255, 229, 148, 255)),
} as const);
