import { type ZCScoreBreakdown, type ZCSnapshot, ZCGameStatus, ZCBuildingType, ZCUnitBattleState } from '../ZCGameTypes';

import { ZC_OWNER_ORDER, ZCOwner } from '../ZCMapConfig';
import type { ZCPveDefenceConfig } from '../ZCMatchConfig';

export type IZCOutcomeState = Pick<ZCSnapshot, 'hexes' | 'units' | 'status' | 'elapsedSeconds' | 'durationSeconds'>;

export interface IZCOutcomeContext {
    readonly rallyBossOwner?: ZCOwner;
    readonly activeOwners: readonly ZCOwner[];
    readonly pveDefence: Readonly<ZCPveDefenceConfig> | null;
    homeId(owner: ZCOwner): number;
}

export interface IZCDefenceBossState {
    readonly spawned: boolean;
    readonly alive: boolean;
}

export interface IZCOutcomeResult {
    readonly status: Exclude<ZCGameStatus, 'playing'>;
    readonly reason: string;

    readonly winner: ZCOwner | null;
}

const OUTCOME_FIELDS: ReadonlyArray<{ key: keyof ZCScoreBreakdown; label: string }> = [
    { key: 'territory', label: '占领地块' },
    { key: 'mainCityHp', label: '主城血量' },
    { key: 'unitCount', label: '兵种数量' },
    { key: 'totalUnitHp', label: '兵种总血量' },
];

function compareScores(left: ZCScoreBreakdown, right: ZCScoreBreakdown): number {
    for (const field of OUTCOME_FIELDS) {
        if (left[field.key] !== right[field.key]) return left[field.key] - right[field.key];
    }
    return 0;
}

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
        const developedCount = (owner: ZCOwner): number => state.hexes.filter((hex) =>
            hex.owner === owner && hex.building !== ZCBuildingType.None && hex.hp > 0).length;
        const boss = context.rallyBossOwner;
        if (boss) {
            if (developedCount(boss) === 0) {
                return { status: ZCGameStatus.Victory, reason: '集结胜利：BOSS 已被击败。', winner: ZCOwner.Player };
            }
            if (context.activeOwners.every(owner => owner === boss || developedCount(owner) === 0)) {
                return { status: ZCGameStatus.Defeat, reason: '集结失败：全队已开发地块归零。', winner: boss };
            }
            return null;
        }
        if (context.pveDefence) {
            // 塔防失败与普通关卡同口径：只认「我方已开发地块归零」，主城单独被打掉但还有别的建筑时继续打。
            if (developedCount(ZCOwner.Player) === 0) {
                return { status: ZCGameStatus.Defeat, reason: '塔防失败：我方已开发地块归零。', winner: ZCOwner.Enemy };
            }
            const boss = defenceBoss ?? {
                spawned: nextDefenceWaveIndex >= context.pveDefence.waves.length,
                alive: state.units.some((unit) => unit.owner !== ZCOwner.Player && unit.battleState !== ZCUnitBattleState.Dead),
            };
            return boss.spawned && !boss.alive
                ? { status: ZCGameStatus.Victory, reason: '塔防胜利：BOSS 已被击败。', winner: ZCOwner.Player }
                : null;
        }
        if (context.activeOwners.slice(1).every((owner) => developedCount(owner) === 0)) {
            return { status: ZCGameStatus.Victory, reason: '强攻胜利：全部对手的已开发地块归零！', winner: ZCOwner.Player };
        }
        if (developedCount(ZCOwner.Player) === 0) {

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

    private static rankOwners(
        state: IZCOutcomeState,
        owners: readonly ZCOwner[],
        context: IZCOutcomeContext,
    ): Array<{ owner: ZCOwner; score: ZCScoreBreakdown }> {
        return owners.map((owner) => ({ owner, score: this.scoreFor(state, owner, context.homeId(owner)) }));
    }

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

            winner: best.owner,
        };
    }
}
