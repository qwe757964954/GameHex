import {
    applyUnitToPlayerView, splitBattleUnits, type MatchProfileLookup, type ZCBattleStart, type ZCBattleUnit,
} from '../battle/BattleStartModel';
import { applyPvpInfoToPlayerView, type ZCPvpInfo } from '../battle/PvpInfoModel';
import { matchSlotCount } from './MatchSlots';
import { MatchPhase, MatchRejectReason, type MatchPlayerData } from './MatchTypes';

export interface IMatchingViewState {
    readonly phase: MatchPhase;
    readonly mine: MatchPlayerData;
    readonly opponents: readonly MatchPlayerData[];
    readonly slots: number;
}

export class MatchingModel {
    private accepted: {
        readonly battle: ZCBattleStart;
        readonly mine: ZCBattleUnit;
        readonly opponents: readonly ZCBattleUnit[];
    } | null = null;
    private pvp: ZCPvpInfo | null = null;
    private hasElapsedMinimumSearchTime = false;

    constructor(
        private readonly base: MatchPlayerData,
        readonly selfRoleId: string | undefined,
        private readonly lookup: MatchProfileLookup | null,
        private readonly roomSeats: number | null = null,
    ) {}

    get battle(): ZCBattleStart | null {
        return this.accepted?.battle ?? null;
    }

    private get phase(): MatchPhase {
        return this.accepted && this.hasElapsedMinimumSearchTime ? MatchPhase.Matched : MatchPhase.Searching;
    }

    updatePvpInfo(info: ZCPvpInfo | null): void {
        this.pvp = info;
    }

    acceptBattleResult(battle: ZCBattleStart | null): MatchPhase | MatchRejectReason {
        if (this.accepted) return MatchRejectReason.Ignored;
        if (!battle) return MatchRejectReason.Rejected;

        const { mine } = splitBattleUnits(battle.units, this.selfRoleId);
        const opponents = battle.units.filter(unit => unit !== mine);
        if (!mine || opponents.length === 0) return MatchRejectReason.Rejected;
        this.accepted = { battle, mine, opponents };
        return this.phase;
    }

    elapseMinimumSearchTime(): boolean {
        if (this.hasElapsedMinimumSearchTime) return false;
        this.hasElapsedMinimumSearchTime = true;
        return this.phase === MatchPhase.Matched;
    }

    snapshot(): IMatchingViewState {
        const withPvp = applyPvpInfoToPlayerView(this.base, this.pvp, this.lookup);
        const mineFromUnit = applyUnitToPlayerView(withPvp, this.accepted?.mine ?? null, this.lookup);
        const mine = this.base.power > 0 ? { ...mineFromUnit, power: this.base.power } : mineFromUnit;
        const empty: MatchPlayerData = { name: '', avatarIcon: '', power: 0, rank: '', trophy: 0, artifactName: '', artifactIcon: '', cards: [] };
        return {
            phase: this.phase,
            mine,
            opponents: this.accepted?.opponents.map(unit => applyUnitToPlayerView(empty, unit, this.lookup)) ?? [],
            slots: matchSlotCount(this.roomSeats, this.battle?.units.length ?? 0),
        };
    }
}
