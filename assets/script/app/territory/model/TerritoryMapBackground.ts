
export interface ITerritoryPageBackgroundTile {
    readonly x: number;
    readonly y: number;
}

export const TERRITORY_PAGE_BACKGROUND_MAX_TILES = 48;

export const TERRITORY_PAGE_BACKGROUND_STAGGER_MIN = 0.15;
export const TERRITORY_PAGE_BACKGROUND_STAGGER_MAX = 0.45;

function rowNoise(row: number): number {
    let h = Math.imul(row | 0, 0x27d4eb2d) ^ 0x9e3779b9;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

export function territoryPageBackgroundStagger(row: number, tileWidth: number): number {
    if (!Number.isFinite(row) || !Number.isFinite(tileWidth) || !(tileWidth > 0)) return 0;
    if (row === 0) return 0;
    const span = TERRITORY_PAGE_BACKGROUND_STAGGER_MAX - TERRITORY_PAGE_BACKGROUND_STAGGER_MIN;
    return tileWidth * (TERRITORY_PAGE_BACKGROUND_STAGGER_MIN + span * rowNoise(row));
}

export function territoryPageBackgroundTiles(
    pageWidth: number,
    pageHeight: number,
    tileWidth: number,
    tileHeight: number,
): ITerritoryPageBackgroundTile[] {
    for (const value of [pageWidth, pageHeight, tileWidth, tileHeight]) {
        if (!Number.isFinite(value) || !(value > 0)) return [];
    }
    const halfW = pageWidth / 2;
    const halfH = pageHeight / 2;
    const rowStart = Math.floor(-halfH / tileHeight) - 1;
    const rowEnd = Math.ceil(halfH / tileHeight) + 1;
    const tiles: ITerritoryPageBackgroundTile[] = [];
    for (let row = rowStart; row <= rowEnd; row += 1) {
        const y = row * tileHeight;
        const stagger = territoryPageBackgroundStagger(row, tileWidth);
        const colStart = Math.floor((-halfW - stagger) / tileWidth) - 1;
        const colEnd = Math.ceil((halfW - stagger) / tileWidth) + 1;
        for (let col = colStart; col <= colEnd; col += 1) {
            tiles.push({ x: col * tileWidth + stagger, y });
            if (tiles.length > TERRITORY_PAGE_BACKGROUND_MAX_TILES) return [];
        }
    }
    return tiles;
}
