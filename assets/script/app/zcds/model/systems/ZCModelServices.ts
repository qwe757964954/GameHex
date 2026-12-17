import type { ZCDeckBonuses, ZCDeckCard, ZCUnitDefinition } from '../ZCCombatCatalog';
import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import type { ZCDamageSource, ZCFloatText, ZCHexState, ZCUnitState } from '../ZCGameTypes';
import type { ZCOwner } from '../ZCMapConfig';
import type { ZCMapGeometry } from '../ZCMapGeometry';
import type { ZCStatusSystem } from '../ZCStatusEffect';

export interface IZCModelServices {
    readonly rules: Readonly<ZCRuntimeRules>;
    readonly statusSystem: ZCStatusSystem;
    readonly geometry: ZCMapGeometry;

    random(): number;

    unitPosition(unit: ZCUnitState, result?: { x: number; y: number }): { x: number; y: number };

    effectiveDefinition(unit: ZCUnitState): ZCUnitDefinition;
    damageUnit(unit: ZCUnitState, damage: number, source: ZCDamageSource): ZCFloatText | null;
    hex(id: number): ZCHexState | null;
    hasExposedWall(hex: ZCHexState): boolean;
    unitCount(owner: ZCOwner): number;
    spawnUnit(owner: ZCOwner, card: ZCDeckCard, tier: number, hexId: number): void;
    bonuses(owner: ZCOwner): ZCDeckBonuses;
}
