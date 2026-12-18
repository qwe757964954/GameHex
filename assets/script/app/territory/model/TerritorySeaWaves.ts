
const DOC_DESIGN_WIDTH = 474;

const PROJECT_DESIGN_WIDTH = 720;

export const TERRITORY_SEA_WAVE_TILE_SCALE = PROJECT_DESIGN_WIDTH / DOC_DESIGN_WIDTH;

export const TERRITORY_SEA_WAVE_TILE_ZOOM = 1.35;

export const TERRITORY_SEA_WAVE_SPEED_SCALE = 0.8;

export interface ITerritorySeaWaveLayer {
    readonly nodeName: string;
    readonly artKey: 'waveA' | 'waveB';
    readonly tileSize: number;
    readonly speedX: number;
    readonly speedY: number;
    readonly opacityMin: number;
    readonly opacityMax: number;
}

export const TERRITORY_SEA_WAVE_LAYERS: readonly ITerritorySeaWaveLayer[] = Object.freeze([
    {
        nodeName: 'SeaWaveA',
        artKey: 'waveA',
        tileSize: 256 * TERRITORY_SEA_WAVE_TILE_SCALE * TERRITORY_SEA_WAVE_TILE_ZOOM,
        speedX: 0.125 * TERRITORY_SEA_WAVE_SPEED_SCALE / TERRITORY_SEA_WAVE_TILE_ZOOM,
        speedY: 0.0117 * TERRITORY_SEA_WAVE_SPEED_SCALE / TERRITORY_SEA_WAVE_TILE_ZOOM,
        opacityMin: 0.15,
        opacityMax: 0.15,
    },
    {
        nodeName: 'SeaWaveB',
        artKey: 'waveB',
        tileSize: 96 * TERRITORY_SEA_WAVE_TILE_SCALE,
        speedX: -0.0833 * TERRITORY_SEA_WAVE_SPEED_SCALE,
        speedY: 0.0417 * TERRITORY_SEA_WAVE_SPEED_SCALE,
        opacityMin: 0.02,
        opacityMax: 0.06,
    },
]);

export function territorySeaWaveTiling(size: number, layer: ITerritorySeaWaveLayer): number {
    const tile = layer.tileSize;
    if (!(size > 0) || !Number.isFinite(size) || !(tile > 0)) return 1;
    return size / tile;
}

export function territorySeaWavePixelSpeed(layer: ITerritorySeaWaveLayer): number {
    return Math.abs(layer.speedX) * layer.tileSize;
}

export function territorySeaWaveOpacityRange(
    layer: ITerritorySeaWaveLayer,
): { min: number; max: number } {
    const lo = clamp01(layer.opacityMin);
    const hi = clamp01(layer.opacityMax);
    return lo <= hi ? { min: lo, max: hi } : { min: hi, max: lo };
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function territorySeaWaveOffset(
    elapsedSeconds: number,
    layer: ITerritorySeaWaveLayer,
): { x: number; y: number } {
    const seconds = Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? elapsedSeconds : 0;
    return {
        x: wrapUnit(layer.speedX * seconds),
        y: wrapUnit(layer.speedY * seconds),
    };
}

function wrapUnit(value: number): number {
    if (!Number.isFinite(value)) return 0;
    const wrapped = value - Math.floor(value);
    return wrapped >= 1 ? 0 : wrapped;
}
