import { TERRITORY_STATION_STATE } from '../application/TerritoryViewState';
export { TERRITORY_STATION_STATE } from '../application/TerritoryViewState';
import { Color } from 'cc';
import { TERRITORY_SITE_TYPE } from '../model/TerritoryMapConfig';
import { TERRITORY_PATROL_DIM_RGB, TERRITORY_PATROL_EDGE_RGB } from '../model/TerritoryMonsterPatrol';


export const TERRITORY_COLORS = Object.freeze({
    page: Object.freeze(new Color(46, 32, 22, 255)),
    panel: Object.freeze(new Color(74, 54, 38, 248)),
    panelLight: Object.freeze(new Color(92, 70, 48, 255)),
    gold: Object.freeze(new Color(245, 201, 92, 255)),
    cream: Object.freeze(new Color(238, 235, 214, 255)),
    muted: Object.freeze(new Color(196, 181, 160, 255)),
    available: Object.freeze(new Color(74, 138, 92, 255)),
    owned: Object.freeze(new Color(122, 158, 78, 255)),
    cleared: Object.freeze(new Color(43, 160, 110, 255)),
    exploring: Object.freeze(new Color(201, 138, 61, 255)),
    danger: Object.freeze(new Color(160, 67, 57, 255)),
    locked: Object.freeze(new Color(230, 30, 24, 255)),
    unbound: Object.freeze(new Color(107, 93, 79, 255)),
    randomConditionText: Object.freeze(new Color(230, 30, 24, 255)),
    randomAvailableText: Object.freeze(new Color(255, 255, 255, 255)),
    mapLabelText: Object.freeze(new Color(62, 43, 30, 255)),
});

export const TERRITORY_THEME_TOKENS = Object.freeze({
    buttonDim: Object.freeze(new Color(120, 118, 112, 255)),
    maskClear: Object.freeze(new Color(255, 255, 255, 0)),
});

export const TERRITORY_PATROL_COLORS = Object.freeze({
    dim: Object.freeze(new Color(TERRITORY_PATROL_DIM_RGB[0], TERRITORY_PATROL_DIM_RGB[1], TERRITORY_PATROL_DIM_RGB[2], 255)),
    edge: Object.freeze(new Color(TERRITORY_PATROL_EDGE_RGB[0], TERRITORY_PATROL_EDGE_RGB[1], TERRITORY_PATROL_EDGE_RGB[2], 255)),
} as const);

export const TERRITORY_CHEST_FX_COLORS = Object.freeze({
    ray: Object.freeze(new Color(255, 226, 138)),
    stars: Object.freeze([
        Object.freeze(new Color(126, 232, 255)),
        Object.freeze(new Color(196, 156, 255)),
        Object.freeze(new Color(255, 226, 128)),
        Object.freeze(new Color(150, 240, 168)),
        Object.freeze(new Color(255, 168, 208)),
    ]),
    rainbow: Object.freeze([
        Object.freeze(new Color(178, 118, 255)),
        Object.freeze(new Color(96, 158, 255)),
        Object.freeze(new Color(96, 232, 236)),
        Object.freeze(new Color(122, 232, 132)),
        Object.freeze(new Color(255, 226, 110)),
        Object.freeze(new Color(255, 150, 200)),
    ]),
} as const);

export const TERRITORY_TAP_FX_COLORS = Object.freeze({
    glow: Object.freeze(new Color(126, 232, 132, 255)),
    ring: Object.freeze(new Color(126, 206, 255, 255)),
});

const UNBOUND_PVP_TINT = Object.freeze(new Color(148, 92, 60, 255));
const UNBOUND_RESOURCE_TINT = Object.freeze(new Color(167, 126, 46, 255));
const UNBOUND_BONUS_TINT = Object.freeze(new Color(190, 140, 70, 255));

export function territoryStationTint(state: TERRITORY_STATION_STATE): Color {
    switch (state) {
        case TERRITORY_STATION_STATE.Owned: return TERRITORY_COLORS.owned;
        case TERRITORY_STATION_STATE.Exploring: return TERRITORY_COLORS.exploring;
        case TERRITORY_STATION_STATE.Available: return TERRITORY_COLORS.available;
        default: return TERRITORY_COLORS.locked;
    }
}

export function territoryBossTint(): Color {
    return TERRITORY_COLORS.danger;
}

export function territoryUnboundTint(type: TERRITORY_SITE_TYPE): Color {
    switch (type) {
        case TERRITORY_SITE_TYPE.AsyncPvp: return UNBOUND_PVP_TINT;
        case TERRITORY_SITE_TYPE.FixedResource:
        case TERRITORY_SITE_TYPE.PatrolChest: return UNBOUND_RESOURCE_TINT;
        case TERRITORY_SITE_TYPE.Bonus: return UNBOUND_BONUS_TINT;
        default: return TERRITORY_COLORS.unbound;
    }
}
