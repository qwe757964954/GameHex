import type { IZCSlgBattleType, ZCBattleStart } from '../../battle/BattleStartModel';
import type { MatchPlayerData } from '../../matching/MatchTypes';
import type { ITerritorySaveOwner } from '../../territory/model/TerritorySaveStore';
import type { ITerritoryMapCamera } from '../../territory/model/TerritoryMapZoom';
import type { ZCOwner } from '../model/ZCMapConfig';
import type { ZCMatchConfig } from '../model/ZCMatchConfig';
import type { ZCPvpRarityModifier } from '../model/ZCPvpTileRules';
import type { IRankSeatProfile } from '../model/ZCRankBoard';
import type { ZCGame } from '../ZCGame';
import type { ZCBattleController } from './ZCBattleController';
import type { IZCGamePreparedResources } from './ZCGamePreparedResources';

export interface IZCGamePveContext {
    readonly chapterId: number;
    readonly territoryCellId: number;
    readonly levelId: number;

    readonly territoryCamera?: ITerritoryMapCamera;
}

export interface IZCGameEntry {
    readonly resources: IZCGamePreparedResources;
    readonly battleSeed: string | null;
    readonly matchConfig: ZCMatchConfig;
    readonly playerAvatars: Readonly<{ player: string; enemy: string }> | null;
    readonly seatProfiles: readonly (readonly [ZCOwner, IRankSeatProfile])[];

    readonly seatUnitIds?: readonly (readonly [ZCOwner, number])[];

    readonly heroLevels?: readonly (readonly [ZCOwner, Readonly<Record<string, number>>])[];
    readonly pveContext: IZCGamePveContext | null;
    readonly slgBattleType?: IZCSlgBattleType | null;
    readonly slgReturnHexId?: number;
    readonly rallyBattle?: boolean;

    readonly battleType?: number | null;
    readonly itemBattleType?: number;
}

export enum ZCGameEntryMode {
    Match = 'match',
    Defence = 'defence',
}

export interface IZCRallyAutoJoin {
    readonly roleIds: readonly string[];
    readonly developInterval: number;
}

export interface ZCGameEntryParams {
    rallyAutoJoin?: IZCRallyAutoJoin;
    slgBattleType?: IZCSlgBattleType;
    slgReturnHexId?: number;
    rallyBattle?: boolean;

    battleType?: number;
    itemBattleType?: number;
    opponent?: MatchPlayerData;

    pve?: {
        levelId: number;
        chapterId: number;
        stage: number;
        territoryCellId: number;

        territoryCamera?: ITerritoryMapCamera;

        territorySaveOwner: ITerritorySaveOwner | null;
        mode: ZCGameEntryMode;
        enemyName: string;

        enemyCardIds: number[];

        enemyTeamCardIds: readonly (readonly number[])[];

        playerCount: 2;
        hpRate: number;
        attackRate: number;

        openGrideTime?: number;

        gradeProModifier?: ZCPvpRarityModifier;

        waves: ReadonlyArray<{
            waveId: number;
            showAtSeconds: number;
            monsterId?: number;
            pvpCardId: number;
            monsterCount: number;
            hpRate: number;
            attackRate: number;

            isBoss?: boolean;

            monsterSize?: number;

            restMonsterNum?: number;
        }>;
    };

    battle?: ZCBattleStart | null;

    selfRoleId?: string;
    session?: ZCBattleController<ZCGame>;
}
