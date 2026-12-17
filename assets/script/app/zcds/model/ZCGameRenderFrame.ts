import type { ZCUnitDefinition } from './ZCCombatCatalog';
import type {
    DeepReadonly,
    ZCArtifactCast,
    ZCArtifactChargeGain,
    ZCBuildingCooldownState,
    ZCBuildingDestruction,
    ZCBuildingShake,
    ZCCardReveal,
    ZCCombatAudioCueEvent,
    ZCFloatText,
    ZCHexActivation,
    ZCHexState,
    ZCHitFx,
    ZCMonsterDeath,
    ZCNeutralReward,
    ZCSkillAnnounce,
    ZCSnapshot,
} from './ZCGameTypes';
import type { ZCOwner } from './ZCMapConfig';
import type { ZCMatchMap } from './ZCMatchConfig';

export interface ZCGameRenderHex {
    readonly state: DeepReadonly<ZCHexState>;
    readonly canDevelop: boolean;
    readonly canBuildTower: boolean;

    readonly towerUnlockOwner: ZCOwner | null;
    readonly cooldown: DeepReadonly<ZCBuildingCooldownState> | null;
    readonly activation: DeepReadonly<ZCHexActivation> | null;
    readonly connectedDevelopedHexIds: readonly number[];
}

export interface ZCCaptainRespawn {
    readonly owner: ZCOwner;

    readonly hexId: number;

    readonly progress: number;

    readonly secondsLeft: number;
}

export interface ZCGameRenderFrame {
    readonly snapshot: DeepReadonly<ZCSnapshot>;
    readonly mapConfig: ZCMatchMap;
    readonly terrainRevision: number;
    readonly simulationStepSeconds: number;
    readonly interpolationAlpha: number;
    readonly owners: readonly ZCOwner[];

    readonly winner: ZCOwner | null;
    readonly hexesById: ReadonlyMap<number, ZCGameRenderHex>;
    readonly unitDefinitionsById: ReadonlyMap<string, ZCUnitDefinition>;
    readonly floatTexts: readonly DeepReadonly<ZCFloatText>[];
    readonly hitFxs: readonly DeepReadonly<ZCHitFx>[];
    readonly cardReveals: readonly DeepReadonly<ZCCardReveal>[];
    readonly hexActivations: readonly DeepReadonly<ZCHexActivation>[];
    readonly neutralRewards: readonly DeepReadonly<ZCNeutralReward>[];

    readonly artifactChargeGains?: readonly DeepReadonly<ZCArtifactChargeGain>[];

    readonly skillAnnounces: readonly DeepReadonly<ZCSkillAnnounce>[];

    readonly artifactCasts?: readonly DeepReadonly<ZCArtifactCast>[];

    readonly captainRespawns?: ReadonlyMap<number, ZCCaptainRespawn>;

    readonly slowedUnitIds?: ReadonlySet<number>;
}

export interface ZCBattlePresentationEvents {
    readonly buildingShakes: readonly DeepReadonly<ZCBuildingShake>[];

    readonly buildingDestructions: readonly DeepReadonly<ZCBuildingDestruction>[];

    readonly monsterDeaths: readonly DeepReadonly<ZCMonsterDeath>[];

    readonly audioCues?: readonly DeepReadonly<ZCCombatAudioCueEvent>[];
}
