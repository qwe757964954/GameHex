import type { ZCScoreBreakdown, ZCSnapshot } from '../ZCGameTypes';
//  `ZCGameStatus` 是 enum，这里按**值**用（`ZCGameStatus.Defeat`）⇒ 不能塞进上面的 `import type`，
//  类型导入会在编译期被整条擦掉，运行到判负那一刻才炸 `ZCGameStatus is not defined`。
import { ZCGameStatus, ZCBuildingType, ZCUnitBattleState } from '../ZCGameTypes';
import { ZC_OWNER_ORDER, ZCOwner } from '../ZCMapConfig';
import type { ZCPveDefenceConfig } from '../ZCMatchConfig';

export type IZCOutcomeState = Pick<ZCSnapshot, 'hexes' | 'units' | 'status' | 'elapsedSeconds' | 'durationSeconds'>;

export interface IZCOutcomeContext {
    readonly activeOwners: readonly ZCOwner[];
    readonly pveDefence: Readonly<ZCPveDefenceConfig> | null;
    homeId(owner: ZCOwner): number;
}

/** 塔防 BOSS 波进度：spawned 表示已出场，alive 表示还有活口（多只 BOSS 需全部清掉）。*/
export interface IZCDefenceBossState {
    readonly spawned: boolean;
    readonly alive: boolean;
}

export interface IZCOutcomeResult {
    readonly status: Exclude<ZCGameStatus, 'playing'>;
    readonly reason: string;
    /**
     * 真正的胜方（平局为 `null`）。`status` 只是我方视角的二值，4 人局无法反推是谁赢；
     * 结算扫场要按胜方本色铺地，所以身份必须在这里定下来。
    */
    readonly winner: ZCOwner | null;
}

/** 结算四项对比优先级：领地数、主城血量、兵种数量、兵种总血量。*/
const OUTCOME_FIELDS: ReadonlyArray<{ key: keyof ZCScoreBreakdown; label: string }> = [
    { key: 'territory', label: '占领地块' },
    { key: 'mainCityHp', label: '主城血量' },
    { key: 'unitCount', label: '兵种数量' },
    { key: 'totalUnitHp', label: '兵种总血量' },
];

/** 两份结算数据按 `OUTCOME_FIELDS` 逐项比；0 = 四项完全相同。*/
function compareScores(left: ZCScoreBreakdown, right: ZCScoreBreakdown): number {
    for (const field of OUTCOME_FIELDS) {
        if (left[field.key] !== right[field.key]) return left[field.key] - right[field.key];
    }
    return 0;
}

/** 只读快照给出结算结果；写入对局状态由模型负责。*/
export class ZCOutcomeSystem {
    static scoreFor(state: IZCOutcomeState, owner: ZCOwner, homeId: number): ZCScoreBreakdown {
        const units = state.units.filter((unit) => unit.owner === owner && unit.battleState !== ZCUnitBattleState.Dead && !unit.captain);
        return {
            territory: state.hexes.filter((hex) => hex.owner === owner).length,
            mainCityHp: Math.max(0, state.hexes[homeId]?.hp || 0),
            unitCount: units.length,
            totalUnitHp: Math.round(units.reduce((total, unit) => total + Math.max(0, unit.hp), 0)),
        };
    }

    static checkOutcome(
        state: IZCOutcomeState,
        context: IZCOutcomeContext,
        nextDefenceWaveIndex: number,
        defenceBoss?: IZCDefenceBossState,
    ): IZCOutcomeResult | null {
        if (state.status !== ZCGameStatus.Playing) return null;
        if (context.pveDefence) {
            const playerHome = state.hexes[context.homeId(ZCOwner.Player)];
            if (!playerHome || playerHome.owner !== ZCOwner.Player || playerHome.building !== ZCBuildingType.Hq || playerHome.hp <= 0) {
                // 塔防失败没有「PvP 胜方」，扫场仍按敌方色铺（= 现存行为），显式写出来免得被当成漏填。
                return { status: ZCGameStatus.Defeat, reason: '塔防失败：我方主城领地已失守。', winner: ZCOwner.Enemy };
            }
            // 塔防关卡需击败首领才判胜利，清空中间波次或敌方主城均不提前判胜。
            const boss = defenceBoss ?? {
                spawned: nextDefenceWaveIndex >= context.pveDefence.waves.length,
                alive: state.units.some((unit) => unit.owner !== ZCOwner.Player && unit.battleState !== ZCUnitBattleState.Dead),
            };
            return boss.spawned && !boss.alive
                ? { status: ZCGameStatus.Victory, reason: '塔防胜利：BOSS 已被击败。', winner: ZCOwner.Player }
                : null;
        }
        const developedCount = (owner: ZCOwner): number => state.hexes.filter((hex) =>
            hex.owner === owner && hex.building !== ZCBuildingType.None && hex.hp > 0).length;
        if (context.activeOwners.slice(1).every((owner) => developedCount(owner) === 0)) {
            return { status: ZCGameStatus.Victory, reason: '强攻胜利：全部对手的已开发地块归零！', winner: ZCOwner.Player };
        }
        if (developedCount(ZCOwner.Player) === 0) {
            // 我方被打光：胜方是还站着的那个人，4 人局里可能是任意一个敌方席位。
            // 走到这里时至少还有一个对手有地（全归零那条已经先返回了）。
            const survivors = this.rankOwners(
                state,
                context.activeOwners.filter((owner) => owner !== ZCOwner.Player && developedCount(owner) > 0),
                context,
            );
            return {
                status: ZCGameStatus.Defeat,
                reason: '战斗失败：我方已开发地块归零。',
                winner: survivors.length ? this.leaderOf(survivors).best.owner : null,
            };
        }
        if (state.elapsedSeconds < state.durationSeconds) return null;
        return this.compareScores(state, context);
    }

    /** 按 `scoreFor` 给一批席位打分（顺序保持传入顺序，供 `leaderOf` 做稳定排序）。*/
    private static rankOwners(
        state: IZCOutcomeState,
        owners: readonly ZCOwner[],
        context: IZCOutcomeContext,
    ): Array<{ owner: ZCOwner; score: ZCScoreBreakdown }> {
        return owners.map((owner) => ({ owner, score: this.scoreFor(state, owner, context.homeId(owner)) }));
    }

    /** 四项比较后的榜首及与之全等的平局席位列表。*/
    private static leaderOf(
        entries: ReadonlyArray<{ owner: ZCOwner; score: ZCScoreBreakdown }>,
    ): { best: { owner: ZCOwner; score: ZCScoreBreakdown }; tied: Array<{ owner: ZCOwner; score: ZCScoreBreakdown }> } {
        const best = entries.slice().sort((a, b) => compareScores(b.score, a.score))[0];
        return { best, tied: entries.filter((entry) => compareScores(entry.score, best.score) === 0) };
    }

    private static compareScores(state: IZCOutcomeState, context: IZCOutcomeContext): IZCOutcomeResult {
        const player = this.scoreFor(state, ZCOwner.Player, context.homeId(ZCOwner.Player));
        const scores = this.rankOwners(state, context.activeOwners, context);
        const { best, tied } = this.leaderOf(scores);
        if (tied.length > 1) {
            return { status: ZCGameStatus.Draw, reason: `${tied.length} 方四项结算数据完全相同，本局平局。`, winner: null };
        }
        const won = best.owner === ZCOwner.Player;
        const comparison = won
            ? scores.filter((entry) => entry.owner !== ZCOwner.Player).sort((a, b) => compareScores(b.score, a.score))[0]?.score
            : best.score;
        const decisive = OUTCOME_FIELDS.find((field) => comparison && player[field.key] !== comparison[field.key]);
        const ownerName = best.owner === ZCOwner.Player ? '我方' : `对手${ZC_OWNER_ORDER.indexOf(best.owner)}`;
        return {
            status: won ? ZCGameStatus.Victory : ZCGameStatus.Defeat,
            reason: `${won ? '结算胜利' : '结算失败'}：${ownerName}按${decisive?.label ?? '综合数据'}领先。`,
            // 分数局要按领先的那一方上色，而不是「我方输 ⇒ 一律红方色」。
            winner: best.owner,
        };
    }
}
