import { isUInt32, toCount } from '../net/RequestGuard';
import { parseCmdGoodsList, type ICmdGoodsLike } from '../common/RewardEntries';
import {
    ZC_BATTLE_TYPE_CHAPTER,
    ZC_BATTLE_TYPE_ITEM_BATTLE,
    ZC_BATTLE_TYPE_RANK_MATCH,
    ZC_BATTLE_TYPE_SLG_CAMP,
    ZC_BATTLE_TYPE_SLG_MONSTER,
} from './BattleStartModel';

export interface IZCChapterBattleResult {
    readonly goods: readonly ICmdGoodsLike[];
    readonly treasureId: number;
    readonly warScore?: number;
    readonly rankMatch?: Readonly<Pick<CmdRankMatchBattleResultInfo, 'newPoint' | 'scoreDelta' | 'newRank' | 'rankChange' | 'newGradeId' | 'isPromote'>>;
}

export const BATTLE_RESULT_WAIT_MS = 1500;

export function isChapterBattleResult(battleType: number): boolean {
    return toCount(battleType) === ZC_BATTLE_TYPE_CHAPTER;
}

export function battleResultMessageName(battleType: number): string | null {
    switch (battleType) {
        case ZC_BATTLE_TYPE_CHAPTER: return 'CmdChapterBattleResultInfo';
        case ZC_BATTLE_TYPE_SLG_MONSTER: return 'CmdSlgMonsterBattleResultInfo';
        case ZC_BATTLE_TYPE_SLG_CAMP: return 'CmdSlgCampBattleResultInfo';
        case ZC_BATTLE_TYPE_RANK_MATCH: return 'CmdRankMatchBattleResultInfo';
        case ZC_BATTLE_TYPE_ITEM_BATTLE: return 'CmdChapterBattleResultInfo';
        default: return null;
    }
}

export function battleResultOf(battleType: number, raw: unknown): IZCChapterBattleResult {
    if (isChapterBattleResult(battleType) || battleType === ZC_BATTLE_TYPE_ITEM_BATTLE) {
        return chapterBattleResultOf(raw);
    }
    if (battleType === ZC_BATTLE_TYPE_RANK_MATCH) {
        if (!raw || typeof raw !== 'object') return { goods: [], treasureId: 0 };
        const row = raw as Record<string, unknown>;
        const newPoint = row.newPoint;
        const scoreDelta = row.scoreDelta;
        const newRank = row.newRank;
        const rankChange = row.rankChange;
        const newGradeId = row.newGradeId;
        const isPromote = row.isPromote;
        if (!isUInt32(newPoint) || !isSignedInt32(scoreDelta) || !isUInt32(newRank)
            || !isSignedInt32(rankChange) || !isUInt32(newGradeId) || typeof isPromote !== 'boolean') {
            return { goods: [], treasureId: 0 };
        }
        return {
            goods: parseCmdGoodsList(row.firstReward),
            treasureId: 0,
            rankMatch: {
                newPoint,
                scoreDelta,
                newRank,
                rankChange,
                newGradeId,
                isPromote,
            },
        };
    }
    const row = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const warScore = row.warScore;
    return {
        goods: parseCmdGoodsList(row.cmdGoods),
        treasureId: 0,
        ...(battleType === ZC_BATTLE_TYPE_SLG_CAMP && Object.prototype.hasOwnProperty.call(row, 'warScore') && isUInt32(warScore)
            ? { warScore } : {}),
    };
}

function isSignedInt32(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= -0x80000000 && value <= 0x7fffffff;
}

export function chapterBattleResultOf(raw: unknown): IZCChapterBattleResult {
    if (!raw || typeof raw !== 'object') return { goods: [], treasureId: 0 };
    const row = raw as Record<string, unknown>;
    return {
        goods: parseCmdGoodsList(row.cmdGoods),
        treasureId: toCount(row.treasureId),
    };
}
