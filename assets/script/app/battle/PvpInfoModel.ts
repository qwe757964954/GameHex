import { toCount } from '../net/RequestGuard';
import type { MatchProfileLookup } from './BattleStartModel';
import type { MatchPlayerData } from '../matching/MatchTypes';

export interface ZCPvpInfo {
    readonly grade: number;
    readonly score: number;
    readonly winCount: number;
    readonly gradeRewardTag: number;
}

export function normalizePvpInfo(rsp: CmdPvpInfoRspMsg | null | undefined): ZCPvpInfo | null {
    const info = rsp?.info;
    if (!info) {
        if (rsp) console.warn('[PvpInfoModel] 响应缺少 info，已丢弃', rsp);
        return null;
    }
    return {
        grade: toCount(info.grade),
        score: toCount(info.score),
        winCount: toCount(info.winCount),
        gradeRewardTag: toCount(info.gradeRewardTag),
    };
}

export function applyPvpInfoToPlayerView(
    base: MatchPlayerData,
    info: ZCPvpInfo | null,
    lookup?: MatchProfileLookup | null,
): MatchPlayerData {
    if (!info) return base;
    const next: MatchPlayerData = { ...base };
    const rank = lookup ? lookup.gradeName(info.grade) : '';
    if (rank) next.rank = rank;
    if (info.score > 0) next.trophy = info.score;
    return next;
}
