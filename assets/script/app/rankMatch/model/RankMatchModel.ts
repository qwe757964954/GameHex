import { CmdRankMatchTargetType } from '../../generated/netProto/CmdInterface';
import { formatDamageStatsValue, formatResourceAmount } from '../../../core/math/CompactNumber';

export interface IRankMatchGoodItem {
    readonly resId: number;
    readonly number: number;
}

export type RankMatchGradeRow = Readonly<Pick<IRefrankGrade, 'gradeId' | 'gradeName'>> & {
    readonly gradeGroup?: number;
    readonly gradeStage?: number;
    readonly minPoint?: number;
    readonly maxPoint?: number;
    readonly winBasePoint?: number;
    readonly npcWinBasePoint?: number;
    readonly losePoint?: number;
    readonly firstReward?: readonly IRankMatchGoodItem[];
    readonly gradeDesc?: string;
};

export interface IRankMatchRewardTierRow {
    readonly id: number;
    readonly rankMin: number;
    readonly rankMax: number;
    readonly rankDesc: string;
    readonly reward: readonly IRankMatchGoodItem[];
}

export interface IRankMatchGlobalRow {
    readonly initRank?: number;
    readonly formalRank?: number;
    readonly matchFreeRefresh?: number;
    readonly matchRefreshCost?: number;
    readonly matchRefreshCostItem?: number;
    readonly battleReportKeepDays?: number;
    readonly dailySettleHour?: number;
    readonly seasonDays?: number;
    readonly dailyFreeChallenge?: number;
    readonly rankShowCount?: number;
}

export interface IRankMatchGradeProgress {
    readonly currentName: string;
    readonly nextName: string;
    readonly nextMinPoint: number;
    readonly progress: number;
    readonly progressText: string;
    readonly isMaxGrade: boolean;
}

export type IRankMatchChallengeGuard =
    | { readonly allowed: true; readonly reason: ''; readonly params: readonly [string] }
    | { readonly allowed: false; readonly reason: string; readonly buttonText?: string };

export interface IRankMatchRefreshGuard {
    readonly allowed: boolean;
    readonly isFree: boolean;
    readonly cost: number;
    readonly buttonText: string;
    readonly reason: string;
}

export interface IRankMatchSeasonTaskProgress {
    readonly label: string;
    readonly title: string;
    readonly current: number;
    readonly goal: number;
    readonly achieved: boolean;
}

export interface IRankMatchSeasonTasksSummary {
    readonly tasks: readonly IRankMatchSeasonTaskProgress[];
    readonly allAchieved: boolean;
}

export interface IRankMatchBatch {
    readonly batchVersion: number;
    readonly freeRefreshLeft: number;
    readonly costRefresh: number;
    readonly challengeLeft: number;
    readonly targets: readonly Readonly<CmdRankMatchTarget>[];
}

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;
const SEASON_TASK_CHALLENGE_GOAL = 20;
const SEASON_TASK_WIN_GOAL = 10;

export function toRankMatchNumber(value: number | Long | null | undefined): number {
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : 0;
    }
    if (value && typeof value === 'object' && 'toNumber' in value && typeof value.toNumber === 'function') {
        const parsed = value.toNumber();
        return Number.isFinite(parsed) ? parsed : 0;
    }
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
}

export function rankMatchGradeName(rows: readonly RankMatchGradeRow[], gradeId: number): string {
    return rows.find(row => row.gradeId === gradeId)?.gradeName?.trim() || String(gradeId);
}

export function rankMatchGradeProgress(
    rows: readonly RankMatchGradeRow[],
    gradeId: number,
    point: number,
): IRankMatchGradeProgress {
    const sorted = [...rows].sort((left, right) => left.gradeId - right.gradeId);
    const index = sorted.findIndex(row => row.gradeId === gradeId);
    const current = index >= 0 ? sorted[index] : null;
    const next = index >= 0 && index + 1 < sorted.length ? sorted[index + 1] : null;
    const currentName = current?.gradeName?.trim() || String(gradeId);
    const safePoint = Math.max(0, Math.floor(point));

    if (!next) {
        const cap = current?.maxPoint && current.maxPoint < 999999 ? current.maxPoint : Math.max(1, safePoint);
        return {
            currentName,
            nextName: '',
            nextMinPoint: cap,
            progress: 1,
            progressText: `${safePoint}`,
            isMaxGrade: true,
        };
    }

    const nextName = next.gradeName?.trim() || String(next.gradeId);
    const floorPoint = Math.max(0, current?.minPoint ?? 0);
    const targetPoint = Math.max(floorPoint + 1, next.minPoint ?? current?.maxPoint ?? safePoint + 1);
    const span = Math.max(1, targetPoint - floorPoint);
    const clamped = Math.max(0, Math.min(1, (safePoint - floorPoint) / span));

    return {
        currentName,
        nextName,
        nextMinPoint: targetPoint,
        progress: clamped,
        progressText: `${safePoint} / ${targetPoint}`,
        isMaxGrade: false,
    };
}

export function rankMatchSeasonCountdown(endTimeSec: number, nowSec: number): string {
    const remaining = Math.floor(endTimeSec - nowSec);
    if (remaining <= 0) {
        return '已结算';
    }
    const days = Math.floor(remaining / SECONDS_PER_DAY);
    const hours = Math.floor((remaining % SECONDS_PER_DAY) / SECONDS_PER_HOUR);
    const minutes = Math.floor((remaining % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
    if (days > 0) {
        return `${days}天 ${hours}小时`;
    }
    if (hours > 0) {
        return `${hours}小时 ${minutes}分`;
    }
    return minutes > 0 ? `${minutes}分钟` : '即将结算';
}

export function rankMatchFormatClock(timestampSec: number): string {
    if (timestampSec <= 0) {
        return '--:--';
    }
    const date = new Date(timestampSec * 1000);
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
}

export function rankMatchFormatDateTime(timestampSec: number): string {
    if (timestampSec <= 0) {
        return '--';
    }
    const date = new Date(timestampSec * 1000);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${month}-${day} ${hh}:${mm}`;
}

export function rankMatchFormatPower(power: number | Long | null | undefined): string {
    return formatDamageStatsValue(toRankMatchNumber(power));
}

export function rankMatchFormatAmount(amount: number | Long | null | undefined): string {
    return formatResourceAmount(toRankMatchNumber(amount));
}

export interface IRankMatchLeaderboardSnapshot {
    readonly rankList: readonly CmdRankMatchRankItem[];
    readonly myRank: CmdRankMatchRankItem | null;
}

export function rankMatchRankItemFromRole(role: CmdRankRole | null | undefined): CmdRankMatchRankItem | null {
    if (!role || !(role.rank > 0)) return null;
    return {
        uid: role.roleId,
        name: typeof role.roleName === 'string' ? role.roleName : '',
        avatar: role.roleImg ?? null,
        gradeId: 0,
        point: toRankMatchNumber(role.value),
        rank: role.rank,
    };
}

export function rankMatchLeaderboardFromRoles(
    roles: readonly CmdRankRole[] | null | undefined,
    myRole: CmdRankRole | null | undefined,
    showNum: number,
): IRankMatchLeaderboardSnapshot {
    const limit = Number.isFinite(showNum) && showNum > 0 ? Math.floor(showNum) : 100;
    const rankList = (roles ?? [])
        .map(role => rankMatchRankItemFromRole(role))
        .filter((row): row is CmdRankMatchRankItem => row !== null)
        .slice(0, limit);
    return { rankList, myRank: rankMatchRankItemFromRole(myRole) };
}

function rankMatchGradeRowForPoint(rows: readonly RankMatchGradeRow[], point: number): RankMatchGradeRow | null {
    const safePoint = Math.max(0, Math.floor(point));
    let match: RankMatchGradeRow | null = null;
    let matchMinPoint = -Infinity;
    for (const row of rows) {
        if (typeof row.minPoint !== 'number' || safePoint < row.minPoint) continue;
        if (typeof row.maxPoint === 'number' && safePoint > row.maxPoint) continue;
        if (!match || row.minPoint > matchMinPoint) {
            match = row;
            matchMinPoint = row.minPoint;
        }
    }
    return match;
}

export function rankMatchGradeNameForPoint(rows: readonly RankMatchGradeRow[], point: number): string {
    const match = rankMatchGradeRowForPoint(rows, point);
    if (!match) return '';
    return match.gradeName?.trim() || String(match.gradeId);
}

export function rankMatchGradeIdForPoint(rows: readonly RankMatchGradeRow[], point: number): number {
    return rankMatchGradeRowForPoint(rows, point)?.gradeId ?? 0;
}

export interface IRankMatchSettlementStats {
    readonly fromScore: number;
    readonly toScore: number;
    readonly fromProgress: number;
    readonly progress: number;
    readonly promoted: boolean;
}

export function rankMatchSettlementStats(
    rows: readonly RankMatchGradeRow[],
    result: Readonly<Pick<CmdRankMatchBattleResultInfo, 'newPoint' | 'scoreDelta' | 'newGradeId' | 'isPromote'>>,
): IRankMatchSettlementStats {
    const toScore = Math.max(0, Math.floor(toRankMatchNumber(result.newPoint)));
    const rawFrom = toScore - toRankMatchNumber(result.scoreDelta);
    const fromScore = Math.max(0, Math.floor(Number.isFinite(rawFrom) ? rawFrom : toScore));
    const promoted = result.isPromote === true;
    const gradeId = result.newGradeId > 0 ? result.newGradeId : rankMatchGradeIdForPoint(rows, toScore);
    const knownGrade = rows.some(row => row.gradeId === gradeId);
    const progress = knownGrade ? rankMatchGradeProgress(rows, gradeId, toScore).progress : 0;
    const fromProgress = promoted || !knownGrade ? 0 : rankMatchGradeProgress(rows, gradeId, fromScore).progress;
    return { fromScore, toScore, fromProgress, progress, promoted };
}

export function rankMatchFindRewardTier(
    rows: readonly IRankMatchRewardTierRow[],
    rank: number,
): IRankMatchRewardTierRow | null {
    if (rows.length === 0) {
        return null;
    }
    const safeRank = rank > 0 ? rank : 999999;
    return rows.find(row => safeRank >= row.rankMin && safeRank <= row.rankMax) ?? rows[rows.length - 1];
}

export function rankMatchEvaluateChallenge(
    target: Readonly<CmdRankMatchTarget> | null,
    challengeLeft: number,
    busy: boolean,
): IRankMatchChallengeGuard {
    if (busy) {
        return { allowed: false, reason: '正在同步排位数据，请稍候' };
    }
    if (!target) {
        return { allowed: false, reason: '对手信息已失效，请刷新列表' };
    }
    if (!Number.isInteger(challengeLeft) || challengeLeft <= 0) {
        return { allowed: false, reason: '今日挑战次数已用完', buttonText: '次数不足' };
    }
    if (target.canChallenge !== true) {
        return { allowed: false, reason: '当前对手不可挑战，请选择其他对手或刷新列表', buttonText: '不可挑战' };
    }
    if (target.type === CmdRankMatchTargetType.RANK_MATCH_TARGET_REAL && isValidSlot(target.slot)) {
        return { allowed: true, reason: '', params: [String(target.slot)] };
    }
    if (target.type === CmdRankMatchTargetType.RANK_MATCH_TARGET_NPC && isValidSlot(target.slot)) {
        return { allowed: true, reason: '', params: [String(target.slot)] };
    }
    return { allowed: false, reason: '对手槽位无效，请刷新列表', buttonText: '不可挑战' };
}

export function rankMatchEvaluateRefresh(
    batch: IRankMatchBatch | null,
    busy: boolean,
): IRankMatchRefreshGuard {
    if (busy) {
        return { allowed: false, isFree: true, cost: 0, buttonText: '换一批', reason: '正在同步排位数据，请稍候' };
    }
    if (!batch) {
        return { allowed: false, isFree: true, cost: 0, buttonText: '换一批', reason: '对手列表尚未就绪，请刷新列表' };
    }
    if (batch.freeRefreshLeft > 0) {
        return { allowed: true, isFree: true, cost: 0, buttonText: '换一批', reason: '' };
    }
    const cost = Math.max(0, batch.costRefresh);
    if (cost > 0) {
        return { allowed: true, isFree: false, cost, buttonText: `换一批(${cost})`, reason: '' };
    }
    return {
        allowed: false,
        isFree: false,
        cost,
        buttonText: '换一批',
        reason: '换批次数不足',
    };
}

export function rankMatchSeasonTasks(info: Readonly<CmdRankMatchData> | null): IRankMatchSeasonTasksSummary {
    const wins = Math.max(0, info?.winCount ?? 0);
    const total = Math.max(0, wins + Math.max(0, info?.loseCount ?? 0));
    const challengeDone = total >= SEASON_TASK_CHALLENGE_GOAL;
    const winDone = wins >= SEASON_TASK_WIN_GOAL;
    const tasks: IRankMatchSeasonTaskProgress[] = [
        {
            label: challengeDone
                ? `• 累计挑战${SEASON_TASK_CHALLENGE_GOAL}次 (已完成)`
                : `• 累计挑战${SEASON_TASK_CHALLENGE_GOAL}次 (${total}/${SEASON_TASK_CHALLENGE_GOAL})`,
            title: `累计挑战${SEASON_TASK_CHALLENGE_GOAL}次`,
            current: Math.min(total, SEASON_TASK_CHALLENGE_GOAL),
            goal: SEASON_TASK_CHALLENGE_GOAL,
            achieved: challengeDone,
        },
        {
            label: winDone
                ? `• 排位赛胜场达${SEASON_TASK_WIN_GOAL}次 (已完成)`
                : `• 排位赛胜场达${SEASON_TASK_WIN_GOAL}次 (${wins}/${SEASON_TASK_WIN_GOAL})`,
            title: `排位赛胜场达${SEASON_TASK_WIN_GOAL}次`,
            current: Math.min(wins, SEASON_TASK_WIN_GOAL),
            goal: SEASON_TASK_WIN_GOAL,
            achieved: winDone,
        },
    ];
    return {
        tasks,
        allAchieved: challengeDone && winDone,
    };
}

export function rankMatchApplyGradeUp(
    info: Readonly<CmdRankMatchData> | null,
    push: Readonly<CmdRankMatchGradeUpBroMsg>,
): CmdRankMatchData | null {
    if (!info) {
        return null;
    }
    return { ...info, gradeId: push.newGradeId };
}

export function rankMatchApplyFormalUnlock(
    info: Readonly<CmdRankMatchData> | null,
    push: Readonly<CmdRankMatchFormalUnlockBroMsg>,
): CmdRankMatchData | null {
    if (!info) {
        return null;
    }
    return { ...info, unlocked: true, rank: push.rank > 0 ? push.rank : info.rank };
}

function isValidSlot(slot: number): boolean {
    return Number.isInteger(slot) && slot >= 1 && slot <= 5;
}

export class RankMatchModel {
    private revision = 0;
    private minimumBatch = 0;
    private current: IRankMatchBatch | null = null;

    get batch(): IRankMatchBatch | null {
        return this.current;
    }

    clearBatch(): void {
        this.current = null;
        this.revision += 1;
    }

    beginRead(): number {
        this.revision += 1;
        return this.revision;
    }

    acceptBatch(revision: number, response: CmdRankMatchListRspMsg): boolean {
        if (revision !== this.revision || response.batchVersion < this.minimumBatch) {
            return false;
        }

        const bySlot = new Map<number, Readonly<CmdRankMatchTarget>>();
        for (const target of response.targets ?? []) {
            if (!isValidSlot(target.slot) || bySlot.has(target.slot)) {
                return false;
            }
            if (!this.hasKnownType(target)) {
                return false;
            }
            bySlot.set(target.slot, target);
        }
        this.minimumBatch = response.batchVersion;
        this.current = this.withTargets(response, bySlot);
        return true;
    }

    invalidate(batchVersion: number): boolean {
        if (batchVersion <= this.minimumBatch) {
            return false;
        }
        this.minimumBatch = batchVersion;
        this.current = null;
        this.revision += 1;
        return true;
    }

    applyRefresh(push: CmdRankMatchRefreshBroMsg): boolean {
        if (!this.current) {
            return false;
        }

        const bySlot = new Map<number, Readonly<CmdRankMatchTarget>>();
        for (const target of this.current.targets) {
            if (target.type === CmdRankMatchTargetType.RANK_MATCH_TARGET_REAL) {
                bySlot.set(target.slot, target);
            }
        }
        if (!this.applySlots(bySlot, push.changed ?? [], CmdRankMatchTargetType.RANK_MATCH_TARGET_REAL)) {
            return false;
        }
        if (!this.applySlots(bySlot, push.npcTargets ?? [], CmdRankMatchTargetType.RANK_MATCH_TARGET_NPC)) {
            return false;
        }

        this.current = this.withTargets(this.current, bySlot);
        this.revision += 1;
        return true;
    }

    private applySlots(
        bySlot: Map<number, Readonly<CmdRankMatchTarget>>,
        changes: readonly CmdRankMatchSlotTarget[],
        type: CmdRankMatchTargetType,
    ): boolean {
        const seen = new Set<number>();
        for (const { slot, target } of changes) {
            if (!isValidSlot(slot) || seen.has(slot)) {
                return false;
            }
            seen.add(slot);
            if (target && (target.slot !== slot || target.type !== type)) {
                return false;
            }
            if (type === CmdRankMatchTargetType.RANK_MATCH_TARGET_NPC && bySlot.has(slot)) {
                return false;
            }
            if (target) {
                bySlot.set(slot, target);
            } else {
                bySlot.delete(slot);
            }
        }
        return true;
    }

    private hasKnownType(target: CmdRankMatchTarget): boolean {
        return target.type === CmdRankMatchTargetType.RANK_MATCH_TARGET_REAL
            || target.type === CmdRankMatchTargetType.RANK_MATCH_TARGET_NPC;
    }

    private withTargets(
        batch: Omit<IRankMatchBatch, 'targets'>,
        bySlot: ReadonlyMap<number, Readonly<CmdRankMatchTarget>>,
    ): IRankMatchBatch {
        return {
            batchVersion: batch.batchVersion,
            freeRefreshLeft: batch.freeRefreshLeft,
            costRefresh: batch.costRefresh,
            challengeLeft: batch.challengeLeft,
            targets: Array.from(bySlot.values()).sort((left, right) => left.slot - right.slot),
        };
    }
}
