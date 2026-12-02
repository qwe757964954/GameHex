import type { IZCSlgBattleType, ZCBattleStart } from '../../battle/BattleStartModel';
import type { MatchPlayerData } from '../../matching/MatchTypes';
import type { ITerritorySaveOwner } from '../../territory/model/TerritorySaveStore';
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
}

/** 单局启动所需数据；由 ZCBattleEntryBuilder 组装，再交给 ZCGame 实例消费。*/
export interface IZCGameEntry {
    readonly resources: IZCGamePreparedResources;
    readonly battleSeed: string | null;
    readonly matchConfig: ZCMatchConfig;
    readonly playerAvatars: Readonly<{ player: string; enemy: string }> | null;
    readonly seatProfiles: readonly (readonly [ZCOwner, IRankSeatProfile])[];
    /**
     * 席位 → 服务端战斗单元 id（`CmdBattleUnitInfo.unitId`），供战斗统计上报归属伤害。
     *
     * 与 {@link seatProfiles} 共用 `assignSeatUnits`，两边不会漂。本地模式（没有 `battle.units`）
     * 不产出这张表，统计里的 `unitId` 只能是 0（未知，不是 0 号单元）。
     */
    readonly seatUnitIds?: readonly (readonly [ZCOwner, number])[];
    /**
     * 席位 → 卡牌等级（`heroId`(= `pvpCard.id`) → `Lv`），只供结算 MVP 的 `Lv.x` 文案。
     *
     * 本地局 / 老回包没有 `battle.units` 时不产出，结算页收起等级行。
     */
    readonly heroLevels?: readonly (readonly [ZCOwner, Readonly<Record<string, number>>])[];
    readonly pveContext: IZCGamePveContext | null;
    readonly slgBattleType?: IZCSlgBattleType | null;
    /**
     * 本局的实际 battleType（`CmdStartBattleReqMsg.battleType` 那一份），结算广播用。
     *
     * 由 `buildZCBattleEntry` 按 `params.battleType` → `params.slgBattleType` → `null` 收敛；
     * 领地 PVE 不补 1002，运行时按 `pveContext` 兜底。漏传时结算不调 `waitResult`，
     * 奖励区全空且没有报错。
     */
    readonly battleType?: number | null;
}

/** 对局入口模式：PVP 匹配 或 领地守城 PVE。*/
export enum ZCGameEntryMode {
    Match = 'match',
    Defence = 'defence',
}

export interface ZCGameEntryParams {
    slgBattleType?: IZCSlgBattleType;
    /**
     * 本局的协议 battleType（1001 PVP / 1002 章节 / 1003 野怪 / 1004 据点）。
     *
     * 匹配入口（`IMatchingEntryParams.battleType`）必须原样透传，否则结算等不到
     * `CmdBattleResultBroMsg`，会出现「打得完、结算没奖励」。
    */
    battleType?: number;
    opponent?: MatchPlayerData;
    /** 领地/冒险绕过 PVP 匹配，携带关卡数据直接进入本地 PVE。*/
    pve?: {
        levelId: number;
        chapterId: number;
        stage: number;
        territoryCellId: number;
        /** 捕获发起战斗时的存档归属，结算不读取可能已切换的当前角色。*/
        territorySaveOwner: ITerritorySaveOwner | null;
        mode: ZCGameEntryMode;
        enemyName: string;
        /** 关卡 NPC / 塔防波次投影出的 pvpCard ID；为空时沿用默认 AI 卡组。*/
        enemyCardIds: number[];
        /** 敌方各 NPC 席位（enemy / enemy2 / enemy3 顺序）各一份卡牌组。*/
        enemyTeamCardIds: readonly (readonly number[])[];
        /** 领地关卡固定玩家与一名 NPC。*/
        playerCount: 2;
        hpRate: number;
        attackRate: number;
        /** `levelInfo.openGrideTime`：NPC 翻地块的最小间隔（秒）；缺省 / 0 时只受全局 `enemyAiIntervalSeconds` 约束。*/
        openGrideTime?: number;
        /** `levelInfo.gradeProModifier`：NPC 翻地块抽卡的品质权重乘数（键为 `ZCCardRarity` 档位）；玩家席位与金色保底不受影响。*/
        gradeProModifier?: ZCPvpRarityModifier;
        /** 塔防关卡的确定性出怪表；空数组表示该关卡尚无可用波次，回退普通守军 AI。*/
        waves: ReadonlyArray<{
            waveId: number;
            showAtSeconds: number;
            monsterId?: number;
            pvpCardId: number;
            monsterCount: number;
            hpRate: number;
            attackRate: number;
            /** BOSS 波（`defenceModWave.monsterType=3`，即每组最后一波）。*/
            isBoss?: boolean;
            /** 怪物体型（`defenceModWave.monsterSize`）：1 普通 / 2 BOSS，出怪时当模型缩放倍率。*/
            monsterSize?: number;
        }>;
    };
    /**
     * 本局的服务端数据（`CmdStartBattleRspMsg` 归一化结果：`battleId` / `seed` / 双方单元）。
     *
     * 拿不到时是 `null`，对局照常按本地数据开，不要加前置校验。`seed` 接进对局随机源，
     * 单元信息由 `ZCClientCombatConfig` 收敛成本局敌我卡池与武将修改器，`battleId` 用于战绩。
     */
    battle?: ZCBattleStart | null;
    /** 本机角色 id，用于把服务端多方单元稳定映射到 player，其余按 campId 映射到本地 AI。*/
    selfRoleId?: string;
    session?: ZCBattleController<ZCGame>;
}
