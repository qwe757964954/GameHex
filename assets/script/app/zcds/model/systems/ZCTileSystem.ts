import { wallDurability } from '../../../../core/combat/WallDurability';
import { ZCTileState, ZCBuildingType, type ZCHexState, type ZCSnapshot } from '../ZCGameTypes';
import type { ZCOwner } from '../ZCMapConfig';
import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import type { ZCMatchConfig, ZCMatchMap } from '../ZCMatchConfig';

export class ZCTileSystem {
    static finishDevelopment(hex: ZCHexState, config: Pick<ZCMatchConfig, 'ownerBuildingLevels' | 'ownerWallSkills'> & {
        readonly rules: Pick<ZCRuntimeRules, 'wallMaxHp' | 'wallHpByLevel'>;
    }): void {
        hex.developmentResolved = true;
        hex.state = ZCTileState.Developed;
        const owner = hex.owner;
        const wallLevel = owner === 'neutral' ? undefined : config.ownerBuildingLevels?.[owner]?.wall;
        const hpPct = owner === 'neutral' ? 0 : config.ownerWallSkills?.[owner]?.hpPct ?? 0;
        hex.wallMaxHp = hex.wallHp = this.wallMaxHp(wallLevel, hpPct, config.rules);
        if (wallLevel === undefined) delete hex.wallLevel;
        else hex.wallLevel = wallLevel;
        hex.wallBreachedEdge = null;
    }

    static wallMaxHp(wallLevel: number | undefined, hpPct: number,
        rules: Pick<ZCRuntimeRules, 'wallMaxHp' | 'wallHpByLevel'>): number {
        const baseHp = wallLevel === undefined ? undefined : rules.wallHpByLevel?.[wallLevel];
        return baseHp === undefined ? rules.wallMaxHp : wallDurability(baseHp, hpPct);
    }

    static refresh(state: ZCSnapshot, map: ZCMatchMap): void {
        for (const hex of state.hexes) {
            if (hex.building !== ZCBuildingType.None && hex.hp > 0) {
                hex.state = ZCTileState.Developed;
                continue;
            }
            if (hex.developmentResolved) {
                hex.state = ZCTileState.Developed;
                continue;
            }
            if (hex.state === ZCTileState.Ruins) continue;
            if (hex.owner === 'neutral') {

                hex.state = this.hasAdjacentAnchor(state, map, hex.id) ? ZCTileState.Developable : ZCTileState.Occupiable;
                continue;
            }
            hex.state = this.hasAdjacentDeveloped(state, map, hex.id, hex.owner) ? ZCTileState.Developable : ZCTileState.Occupied;
        }
    }

    static canDevelopFor(
        state: ZCSnapshot, map: ZCMatchMap, hexId: number, owner: ZCOwner,
    ): boolean {
        const hex = state.hexes[hexId];
        const config = map.hexes[hexId];

        if (!hex || !config?.playable) return false;
        if (hex.neutralResourceId) return false;

        if (hex.state === ZCTileState.Ruins || hex.developmentResolved || hex.building !== ZCBuildingType.None) return false;
        if (hex.owner === owner) return hex.state === ZCTileState.Developable;
        if (hex.owner !== 'neutral' || hex.state !== ZCTileState.Developable) return false;
        return this.hasAdjacentDeveloped(state, map, hexId, owner);
    }

    static hasAdjacentDeveloped(state: ZCSnapshot, map: ZCMatchMap, hexId: number, owner: ZCOwner): boolean {
        return map.hexes[hexId].neighbors.some((neighborId) => {
            const neighbor = state.hexes[neighborId];
            return neighbor.owner === owner && this.isDevelopedAnchor(neighbor);
        });
    }

    private static hasAdjacentAnchor(state: ZCSnapshot, map: ZCMatchMap, hexId: number): boolean {
        return map.hexes[hexId].neighbors.some((neighborId) => {
            const neighbor = state.hexes[neighborId];
            return neighbor.owner !== 'neutral' && this.isDevelopedAnchor(neighbor);
        });
    }

    private static isDevelopedAnchor(neighbor: ZCHexState): boolean {
        return neighbor.developmentResolved
            || (neighbor.building !== ZCBuildingType.None && neighbor.hp > 0);
    }

    static hasExposedWall(state: ZCSnapshot, map: ZCMatchMap, hex: ZCHexState): boolean {
        if (hex.owner === 'neutral' || hex.wallHp <= 0
            || (!hex.developmentResolved && hex.building === ZCBuildingType.None)) return false;
        const neighbors = map.hexes[hex.id].neighbors;
        if (neighbors.length < 6) return true;
        return neighbors.some((neighborId) => {
            const neighbor = state.hexes[neighborId];
            return neighbor.owner !== hex.owner
                || (!neighbor.developmentResolved && neighbor.building === ZCBuildingType.None);
        });
    }

}
