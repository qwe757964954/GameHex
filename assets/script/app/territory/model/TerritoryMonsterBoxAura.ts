
const FRAMES = 30;

const SAMPLE = 20;

export enum TerritoryMonsterBoxAuraKey {
    Lv3 = 'lv3',
    Lv4 = 'lv4',
}

const PREFAB_PATH: Readonly<Record<TerritoryMonsterBoxAuraKey, string>> = Object.freeze({
    [TerritoryMonsterBoxAuraKey.Lv3]: 'ui/territory/TerritoryMonsterBoxAuraLv3',
    [TerritoryMonsterBoxAuraKey.Lv4]: 'ui/territory/TerritoryMonsterBoxAuraLv4',
});

const MAP_PREFAB_PATH: Readonly<Record<TerritoryMonsterBoxAuraKey, string>> = Object.freeze({
    [TerritoryMonsterBoxAuraKey.Lv3]: 'ui/territory/TerritoryMonsterBoxAuraLv3Map',
    [TerritoryMonsterBoxAuraKey.Lv4]: 'ui/territory/TerritoryMonsterBoxAuraLv4Map',
});

const ART_BOX = Object.freeze({
    left: 27,
    right: 301,
    bottom: 1,
    top: 309,
});

export const TERRITORY_MONSTER_BOX_AURA = Object.freeze({
    frames: FRAMES,
    sample: SAMPLE,
    seconds: FRAMES / SAMPLE,

    size: 340,

    firstLv: 3,

    goldLv: 4,

    name: 'ChestAura',

    chestPx: 192,

    prefabPath: PREFAB_PATH,

    mapPrefabPath: MAP_PREFAB_PATH,

    mapArtCanvas: 128,

    artCanvas: 320,

    artBox: ART_BOX,

    chestBottomRatio: -42.87 / 128,

    chestCenterXRatio: 0.6 / 128,

    mapShrink: 0.49,

    mapSquashX: 0.92,
});

export function territoryMonsterBoxAuraKey(lv: number): TerritoryMonsterBoxAuraKey | null {
    if (!Number.isFinite(lv)) return null;
    const level = Math.floor(lv);
    if (level < TERRITORY_MONSTER_BOX_AURA.firstLv) return null;
    return level >= TERRITORY_MONSTER_BOX_AURA.goldLv ? TerritoryMonsterBoxAuraKey.Lv4 : TerritoryMonsterBoxAuraKey.Lv3;
}

export function territoryMonsterBoxAuraMapScale(iconSizePx: number): number {
    if (!Number.isFinite(iconSizePx) || iconSizePx <= 0) return 1;
    return iconSizePx / TERRITORY_MONSTER_BOX_AURA.chestPx;
}

export interface ITerritoryMonsterBoxAuraMapPose {
    readonly x: number;
    readonly y: number;
    readonly scaleX: number;
    readonly scaleY: number;
}

export function territoryMonsterBoxAuraMapPose(iconSizePx: number): ITerritoryMonsterBoxAuraMapPose {
    const aura = TERRITORY_MONSTER_BOX_AURA;
    const icon = Number.isFinite(iconSizePx) && iconSizePx > 0 ? iconSizePx : aura.chestPx;
    const scaleY = territoryMonsterBoxAuraMapScale(icon) * aura.mapShrink;
    const scaleX = scaleY * aura.mapSquashX;
    const artToNode = aura.size / aura.artCanvas;
    const perArtPxY = artToNode * scaleY;
    const perArtPxX = artToNode * scaleX;
    const box = aura.artBox;
    const half = aura.artCanvas / 2;
    const centerX = ((box.left + box.right) / 2 - half) * perArtPxX;
    const bottom = (box.bottom - half) * perArtPxY;
    return {
        scaleX,
        scaleY,
        x: aura.chestCenterXRatio * icon - centerX,
        y: aura.chestBottomRatio * icon - bottom,
    };
}
