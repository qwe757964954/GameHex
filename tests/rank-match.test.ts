import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import type { ConfigService } from '../assets/script/core/config/ConfigService';
import { battleResultMessageName, battleResultOf } from '../assets/script/app/battle/BattleResultTable';
import { ZC_BATTLE_TYPE_RANK_MATCH } from '../assets/script/app/battle/BattleStartModel';
import { MainTab } from '../assets/script/app/main/MainTabModel';
import { buildZCBattleReturnParams } from '../assets/script/app/zcds/application/ZCBattleEntryBuilder';
import {
    RankMatchModel,
    rankMatchApplyFormalUnlock,
    rankMatchApplyGradeUp,
    rankMatchEvaluateChallenge,
    rankMatchEvaluateRefresh,
    rankMatchFindRewardTier,
    rankMatchFormatClock,
    rankMatchGradeIdForPoint,
    rankMatchGradeName,
    rankMatchGradeNameForPoint,
    rankMatchGradeProgress,
    rankMatchLeaderboardFromRoles,
    rankMatchSeasonCountdown,
    rankMatchSeasonTasks,
    rankMatchSettlementStats,
} from '../assets/script/app/rankMatch/model/RankMatchModel';
import { RankMatchController } from '../assets/script/app/rankMatch/application/RankMatchController';
import type { IRankMatchPushPort } from '../assets/script/app/rankMatch/application/RankMatchController';
import {
    RANK_MATCH_EVENT,
    RANK_MATCH_TEXT,
    RankMatchAction,
    RankMatchMainTab,
    RankMatchSection,
} from '../assets/script/app/rankMatch/application/RankMatchEvents';
import type { IRankMatchViewState } from '../assets/script/app/rankMatch/application/RankMatchEvents';
import type { RankMatchReader } from '../assets/script/app/rankMatch/application/RankMatchRepository';
import { ScopedRequestStatus } from '../assets/script/app/net/ScopedNetSender';
import { CmdRankMatchReportType, CmdRankMatchTargetType, CmdRankType } from '../assets/script/app/generated/netProto/CmdInterface';
import protobufRoot from '../assets/script/lib/protobuf/protoCompiledStatic';

const REAL = CmdRankMatchTargetType.RANK_MATCH_TARGET_REAL;
const NPC = CmdRankMatchTargetType.RANK_MATCH_TARGET_NPC;
const cmd = protobufRoot.com.xkhy.tafang.cmd;

test('decodes the final player-info wire tags without a title field', () => {
    const bytes = Uint8Array.of(
        0x0a, 0x1a,
        0x08, 12, 0x10, 23, 0x18, 0xe9, 0x07,
        0x20, 34, 0x28, 0x80, 0x80, 0x80, 0x80, 0x10,
        0x30, 4, 0x38, 1, 0x40, 8, 0x48, 2, 0x50, 3, 0x5a, 0,
    );
    const { info } = cmd.CmdRankMatchInfoRspMsg.decode(bytes);
    assert.equal(info.gradeId, 1001);
    assert.equal(info.seasonId, 34);
    assert.equal(String(info.seasonEndTime), '4294967296');
    assert.equal(info.bestRank, 4);
    assert.equal(info.unlocked, true);
    assert.equal(info.winCount, 8);
    assert.equal(info.loseCount, 2);
    assert.equal(info.challengeLeft, 3);
    assert.deepEqual(info.defense?.heroIds, []);
    assert.equal('titleId' in info, false);
    assert.equal(CmdRankType.RANK_MATCH_RANK, 54);
    assert.equal(cmd.CmdRankType.RANK_MATCH_RANK, 54);
});

test('displays the configured grade label and preserves unknown server IDs', () => {
    const grades = [{ gradeId: 1001, gradeName: ' 暴镇Ⅰ ' }, { gradeId: 1002, gradeName: '' }];
    assert.equal(rankMatchGradeName(grades, 1001), '暴镇Ⅰ');
    assert.equal(rankMatchGradeName(grades, 1002), '1002');
    assert.equal(rankMatchGradeName(grades, 1022), '1022');
});

test('computes grade progress, countdown, reward bracket, guards, and season tasks', () => {
    const grades = [
        { gradeId: 1005, gradeName: '暴区Ⅱ', minPoint: 1000, maxPoint: 1350 },
        { gradeId: 1006, gradeName: '暴区Ⅲ', minPoint: 1350, maxPoint: 1700 },
        { gradeId: 1007, gradeName: '暴城Ⅰ', minPoint: 1700, maxPoint: 2100 },
    ];
    const prog = rankMatchGradeProgress(grades, 1006, 1525);
    assert.equal(prog.currentName, '暴区Ⅲ');
    assert.equal(prog.nextName, '暴城Ⅰ');
    assert.equal(prog.nextMinPoint, 1700);
    assert.equal(prog.progress, 0.5);
    assert.equal(prog.progressText, '1525 / 1700');
    assert.equal(prog.isMaxGrade, false);

    const maxProg = rankMatchGradeProgress(grades, 1007, 2500);
    assert.equal(maxProg.isMaxGrade, true);
    assert.equal(maxProg.progress, 1);

    assert.equal(rankMatchSeasonCountdown(1000 + 5 * 86400 + 12 * 3600, 1000), '5天 12小时');
    assert.equal(rankMatchSeasonCountdown(1000 + 3 * 3600 + 25 * 60, 1000), '3小时 25分');
    assert.equal(rankMatchSeasonCountdown(900, 1000), '已结算');
    assert.equal(rankMatchFormatClock(0), '--:--');

    const tiers = [
        { id: 1, rankMin: 1, rankMax: 10, rankDesc: '前10', reward: [{ resId: 10129, number: 200000 }] },
        { id: 2, rankMin: 11, rankMax: 50, rankDesc: '11-50', reward: [{ resId: 10129, number: 120000 }] },
    ];
    assert.equal(rankMatchFindRewardTier(tiers, 28)?.id, 2);
    assert.equal(rankMatchFindRewardTier(tiers, 0)?.id, 2);

    const opp = { ...target(1, REAL, '青松'), uid: '18446744073709551615' };
    const realChallenge = rankMatchEvaluateChallenge(opp, 2, false);
    const npcChallenge = rankMatchEvaluateChallenge(target(4, NPC, 'NPC'), 2, false);
    assert.ok(realChallenge.allowed && npcChallenge.allowed);
    assert.deepEqual(realChallenge.params, ['1']);
    assert.deepEqual(npcChallenge.params, ['4']);
    assert.equal(rankMatchEvaluateChallenge(target(6, NPC, 'NPC'), 2, false).allowed, false);
    assert.deepEqual(rankMatchEvaluateChallenge({ ...opp, uid: undefined }, 2, false).params, ['1']);
    assert.equal(rankMatchEvaluateChallenge(opp, 0, false).allowed, false);
    assert.equal(rankMatchEvaluateChallenge({ ...opp, canChallenge: false }, 2, false).allowed, false);

    const freeRefresh = rankMatchEvaluateRefresh({
        batchVersion: 1, freeRefreshLeft: 2, costRefresh: 30, challengeLeft: 3, targets: [opp],
    }, false);
    assert.equal(freeRefresh.allowed, true);
    assert.equal(freeRefresh.isFree, true);
    assert.equal(freeRefresh.buttonText, '换一批');
    assert.equal(freeRefresh.reason, '');

    const paidRefresh = rankMatchEvaluateRefresh({
        batchVersion: 1, freeRefreshLeft: 0, costRefresh: 30, challengeLeft: 3, targets: [opp],
    }, false);
    assert.equal(paidRefresh.allowed, true);
    assert.equal(paidRefresh.isFree, false);
    assert.equal(paidRefresh.cost, 30);
    assert.equal(paidRefresh.buttonText, '换一批(30)');
    assert.equal(paidRefresh.reason, '');

    const noCostRefresh = rankMatchEvaluateRefresh({
        batchVersion: 1, freeRefreshLeft: 0, costRefresh: 0, challengeLeft: 3, targets: [opp],
    }, false);
    assert.equal(noCostRefresh.allowed, false);
    assert.equal(noCostRefresh.reason, '换批次数不足');

    const busyRefresh = rankMatchEvaluateRefresh({
        batchVersion: 1, freeRefreshLeft: 2, costRefresh: 30, challengeLeft: 3, targets: [opp],
    }, true);
    assert.equal(busyRefresh.allowed, false);
    assert.match(busyRefresh.reason, /稍候/);

    const tasks = rankMatchSeasonTasks({
        point: 1460, rank: 28, gradeId: 1006, seasonId: 1, seasonEndTime: null as unknown as Long,
        bestRank: 24, unlocked: true, winCount: 12, loseCount: 6, challengeLeft: 3,
    });
    assert.equal(tasks.tasks[0].label, '• 累计挑战20次 (18/20)');
    assert.equal(tasks.tasks[0].achieved, false);
    assert.equal(tasks.tasks[1].label, '• 排位赛胜场达10次 (已完成)');
    assert.equal(tasks.tasks[1].achieved, true);
    assert.equal(tasks.allAchieved, false);

    const tasksDone = rankMatchSeasonTasks({
        point: 1460, rank: 28, gradeId: 1006, seasonId: 1, seasonEndTime: null as unknown as Long,
        bestRank: 24, unlocked: true, winCount: 10, loseCount: 10, challengeLeft: 3,
    });
    assert.equal(tasksDone.allAchieved, true);

    const tasksChallengeOnly = rankMatchSeasonTasks({
        point: 1460, rank: 28, gradeId: 1006, seasonId: 1, seasonEndTime: null as unknown as Long,
        bestRank: 24, unlocked: true, winCount: 0, loseCount: 20, challengeLeft: 3,
    });
    assert.equal(tasksChallengeOnly.allAchieved, false);

    const infoBase: CmdRankMatchData = {
        point: 1460, rank: 28, gradeId: 1005, seasonId: 1, seasonEndTime: null as unknown as Long,
        bestRank: 28, unlocked: false, winCount: 1, loseCount: 0, challengeLeft: 3,
    };
    assert.equal(rankMatchApplyGradeUp(infoBase, { oldGradeId: 1005, newGradeId: 1006, isGroupUp: false })?.gradeId, 1006);
    const unlocked = rankMatchApplyFormalUnlock(infoBase, { rank: 19 });
    assert.equal(unlocked?.unlocked, true);
    assert.equal(unlocked?.rank, 19);
});

function target(slot: number, type: CmdRankMatchTargetType, name: string): CmdRankMatchTarget {
    return { slot, type, name, gradeId: 1001, point: 0, attack: null, power: null, expectScore: 12, canChallenge: true };
}

function batch(batchVersion: number, targets: CmdRankMatchTarget[]): CmdRankMatchListRspMsg {
    return { batchVersion, targets, freeRefreshLeft: 1, costRefresh: 30, challengeLeft: 2 };
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(res => { resolve = res; });
    return { promise, resolve };
}

function flush(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 20));
}

test('uses the published request routes and encodes list reads without refresh', () => {
    assert.equal(cmd.MessageId.CmdRankMatchInfoRspMsg, 1010837840);
    assert.equal(cmd.MessageId.CmdRankMatchListRspMsg, 171208352);
    assert.equal(cmd.MessageId.CmdGetRankRspMsg, 345265589);
    const rankRequest = cmd.CmdGetRankReqMsg;
    const rankDecoded = rankRequest.decode(rankRequest.encode(rankRequest.create({
        rankType: CmdRankType.RANK_MATCH_RANK, showNum: 100, unionId: '123',
    })).finish());
    assert.equal(rankDecoded.rankType, CmdRankType.RANK_MATCH_RANK);
    assert.equal(rankDecoded.showNum, 100);
    assert.equal(String(rankDecoded.unionId), '123');
    assert.equal(cmd.MessageId.CmdRankMatchReportRspMsg, 1229303542);
    assert.equal(cmd.MessageId.CmdRankMatchSeasonInfoRspMsg, 2097571149);
    const request = cmd.CmdRankMatchListReqMsg;
    assert.equal(request.encode(request.create({})).finish().length, 0);
    assert.equal(request.decode(request.encode(request.create({ refresh: true })).finish()).refresh, true);
    const repository = readFileSync('assets/script/app/rankMatch/application/RankMatchRepository.ts', 'utf8');
    assert.match(repository, /RequestGetRank/);
    assert.match(repository, /CmdRankType\.RANK_MATCH_RANK/);
    assert.equal(repository.includes('CmdRankMatchRankListReqMsg'), false,
        '排位赛排行榜走通用 CmdGetRankReqMsg(rankType=54)，不是 CmdRankMatchRankListReqMsg');
});

test('maps generic rank roles into leaderboard rows and derives my grade from points', () => {
    const roles = [
        { rank: 1, roleId: 11 as unknown as Long, roleName: '青松', roleImg: 70001 as unknown as Long, value: 3800 as unknown as Long },
        { rank: 2, roleId: 12 as unknown as Long, roleName: '长风', value: 1460 as unknown as Long },
        { rank: 0, roleId: 13 as unknown as Long, roleName: '未上榜', value: 0 as unknown as Long },
    ];
    const snapshot = rankMatchLeaderboardFromRoles(roles, roles[1], 2);
    assert.deepEqual(snapshot.rankList.map(row => [row.rank, row.name, row.point, row.avatar]), [
        [1, '青松', 3800, 70001],
        [2, '长风', 1460, null],
    ]);
    assert.equal(snapshot.myRank?.rank, 2);
    assert.equal(snapshot.myRank?.gradeId, 0);
    assert.equal(rankMatchLeaderboardFromRoles(roles, roles[1], 1).rankList.length, 1);
    assert.equal(rankMatchLeaderboardFromRoles(null, null, 100).myRank, null);
    const grades = [
        { gradeId: 1005, gradeName: '暴区Ⅱ', minPoint: 1000, maxPoint: 1350 },
        { gradeId: 1006, gradeName: '暴区Ⅲ', minPoint: 1350, maxPoint: 1700 },
    ];
    assert.equal(rankMatchGradeNameForPoint(grades, 1460), '暴区Ⅲ');
    assert.equal(rankMatchGradeNameForPoint(grades, 999), '');
});

test('RankMatchController paginates cached generic leaderboard and respects rankShowCount', async () => {
    const source = {};
    const rendered: IRankMatchViewState[] = [];
    const listener = (state: IRankMatchViewState, emitter: object): void => {
        if (emitter === source) rendered.push(state);
    };
    EventMgr.instance.on(RANK_MATCH_EVENT.render, listener, source);
    let calls = 0;
    let requestedShowNum = 0;
    const rows = Array.from({ length: 12 }, (_, index) => ({
        uid: (index + 1) as unknown as Long,
        name: `P${index + 1}`,
        gradeId: 0,
        point: 1460 - index * 10,
        rank: index + 1,
    }));
    const info = {
        point: 1460, rank: 28, gradeId: 1006, seasonId: 1, seasonEndTime: 0 as unknown as Long,
        bestRank: 20, unlocked: true, winCount: 1, loseCount: 1, challengeLeft: 3,
    };
    const reader: RankMatchReader = {
        async getInfo() { return { status: ScopedRequestStatus.Ok, response: { info } }; },
        async getOpponents() { return { status: ScopedRequestStatus.Ok, response: batch(1, [target(1, REAL, '青松')]) }; },
        async refreshOpponents() { return { status: ScopedRequestStatus.Ok, response: batch(2, []) }; },
        async getLeaderboard(showNum) {
            calls += 1;
            requestedShowNum = showNum;
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    myRank: { uid: 100 as unknown as Long, name: '我', gradeId: 0, point: 1460, rank: 28 },
                    rankList: rows,
                },
            };
        },
        async getReports() { return { status: ScopedRequestStatus.Ok, response: { reports: [] } }; },
        async getSeason() {
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    info: {
                        seasonId: 1, seasonEndTime: 0 as unknown as Long,
                        lastSeasonRank: 0, lastSeasonGradeId: 0, nextDailySettleTime: 0 as unknown as Long,
                    },
                },
            };
        },
        dispose() {},
    };
    const configs: Pick<ConfigService, 'getTable'> = {
        async getTable<T>(name: string): Promise<readonly T[]> {
            if (name === 'rankGrade') {
                return [{ gradeId: 1006, gradeName: '暴区Ⅲ', minPoint: 1350, maxPoint: 1700 }] as unknown as readonly T[];
            }
            if (name === 'rankGlobal') return [{ rankShowCount: 12 }] as unknown as readonly T[];
            return [];
        },
    };
    const controller = new RankMatchController(source, configs as ConfigService, reader, '', null);
    await controller.start();
    await new Promise(resolve => setTimeout(resolve, 10));
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchSection.Leaderboard, source);
    await new Promise(resolve => setTimeout(resolve, 10));
    const latest = (): IRankMatchViewState => rendered[rendered.length - 1];
    assert.equal(requestedShowNum, 12);
    assert.equal(calls, 1);
    assert.equal(latest().leaderboard.rows.length, 5);
    assert.equal(latest().leaderboard.canGoNext, true);
    assert.equal(latest().leaderboard.myRank?.nameText, '暴区Ⅲ');
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.NextPage, source);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(calls, 1, '翻页应复用首次拉取的全量榜单');
    assert.equal(latest().leaderboard.rows.length, 5);
    assert.equal(latest().leaderboard.rows[0].rank, 6);
    assert.equal(latest().leaderboard.canGoNext, true);
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.NextPage, source);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(latest().leaderboard.rows.length, 2);
    assert.equal(latest().leaderboard.canGoNext, false);
    controller.dispose();
    EventMgr.instance.offTarget(source);
});

test('header power pill reads locally loaded lineup power instead of arena points', async () => {
    const source = {};
    const rendered: IRankMatchViewState[] = [];
    const listener = (state: IRankMatchViewState, emitter: object): void => {
        if (emitter === source) rendered.push(state);
    };
    EventMgr.instance.on(RANK_MATCH_EVENT.render, listener, source);
    const info = {
        point: 0, rank: 2000, gradeId: 1001, seasonId: 8, seasonEndTime: 0 as unknown as Long,
        bestRank: 0, unlocked: true, winCount: 0, loseCount: 0, challengeLeft: 2,
    };
    const reader: RankMatchReader = {
        async getInfo() { return { status: ScopedRequestStatus.Ok, response: { info } }; },
        async getOpponents() { return { status: ScopedRequestStatus.Ok, response: batch(1, [target(1, REAL, '青松')]) }; },
        async refreshOpponents() { return { status: ScopedRequestStatus.Ok, response: batch(2, []) }; },
        async getLeaderboard() { return { status: ScopedRequestStatus.Ok, response: { myRank: null, rankList: [] } }; },
        async getReports() { return { status: ScopedRequestStatus.Ok, response: { reports: [] } }; },
        async getSeason() {
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    info: {
                        seasonId: 8, seasonEndTime: 0 as unknown as Long,
                        lastSeasonRank: 0, lastSeasonGradeId: 0, nextDailySettleTime: 0 as unknown as Long,
                    },
                },
            };
        },
        dispose() {},
    };
    const configs: Pick<ConfigService, 'getTable'> = {
        async getTable<T>(name: string): Promise<readonly T[]> {
            if (name === 'rankGrade') return [{ gradeId: 1001, gradeName: '暴镇Ⅰ', minPoint: 0, maxPoint: 200 }] as unknown as readonly T[];
            if (name === 'rankGlobal') return [{ rankShowCount: 100 }] as unknown as readonly T[];
            return [];
        },
    };
    const latest = (): IRankMatchViewState => rendered[rendered.length - 1];
    const controller = new RankMatchController(source, configs as ConfigService, reader, '', null, null, async () => 1431);
    await controller.start();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(latest().header.powerText, '1431');
    assert.equal(latest().header.pointText, '0', '积分 0 不能串到战力胶囊');
    controller.dispose();

    rendered.length = 0;
    const bare = new RankMatchController(source, configs as ConfigService, reader, '', null);
    await bare.start();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(latest().header.powerText, '--', '未注入战力读取时显示占位符');
    bare.dispose();
    EventMgr.instance.offTarget(source);
});

test('accepts one authoritative snapshot by slot and rejects stale or malformed snapshots', () => {
    const model = new RankMatchModel();
    const olderRead = model.beginRead();
    const currentRead = model.beginRead();
    assert.equal(model.acceptBatch(olderRead, batch(8, [])), false);
    assert.equal(model.acceptBatch(currentRead, batch(8, [target(5, NPC, 'B'), target(2, REAL, 'A')])), true);
    assert.deepEqual(model.batch?.targets.map(row => row.slot), [2, 5]);
    assert.equal(model.batch?.challengeLeft, 2);
    assert.equal(model.batch?.freeRefreshLeft, 1);
    assert.equal(model.batch?.costRefresh, 30);
    assert.equal(model.acceptBatch(model.beginRead(), batch(7, [])), false);
    assert.equal(model.acceptBatch(model.beginRead(), batch(8, [target(2, REAL, 'A'), target(2, NPC, 'B')])), false);
    assert.deepEqual(model.batch?.targets.map(row => row.name), ['A', 'B']);
});

test('invalidated batches stay unavailable until a fresh snapshot meets the batch version', () => {
    const model = new RankMatchModel();
    assert.equal(model.acceptBatch(model.beginRead(), batch(8, [target(1, REAL, 'A')])), true);
    const pending = model.beginRead();
    assert.equal(model.invalidate(9), true);
    assert.equal(model.batch, null);
    assert.equal(model.applyRefresh({ npcTargets: [{ slot: 2, target: target(2, NPC, 'late') }] }), false);
    assert.equal(model.acceptBatch(pending, batch(9, [])), false);
    assert.equal(model.acceptBatch(model.beginRead(), batch(8, [])), false);
    assert.equal(model.acceptBatch(model.beginRead(), batch(9, [])), true);
    assert.equal(model.invalidate(8), false);
    assert.equal(model.batch?.batchVersion, 9);
});

test('applies real-slot changes and replaces the NPC population atomically', () => {
    const model = new RankMatchModel();
    assert.equal(model.acceptBatch(model.beginRead(), batch(8, [
        target(1, REAL, 'remove'), target(2, REAL, 'retain'), target(5, NPC, 'old NPC'),
    ])), true);
    const pending = model.beginRead();
    assert.equal(model.applyRefresh({
        changed: [{ slot: 1 }],
        npcTargets: [{ slot: 4, target: target(4, NPC, 'new NPC') }],
    }), true);
    assert.equal(model.acceptBatch(pending, batch(8, [])), false);
    assert.deepEqual(model.batch?.targets.map(row => row.name), ['retain', 'new NPC']);
    assert.equal(model.applyRefresh({ npcTargets: [{ slot: 2, target: target(2, NPC, 'collision') }] }), false);
    assert.deepEqual(model.batch?.targets.map(row => row.name), ['retain', 'new NPC']);
});

test('1006 payload round-trips signed fields and authority flags in the published codec', () => {
    const codec = cmd.CmdRankMatchBattleResultInfo;
    const message = codec.create({
        scoreDelta: -6, basePoint: 10, targetType: NPC, newPoint: 60, newRank: 1030,
        rankChange: -2, newGradeId: 1001, isPromote: false, isUnlockFormal: false,
    });
    const envelope = cmd.CmdBattleResultBroMsg;
    const result = envelope.decode(envelope.encode(envelope.create({
        battleType: 1006, code: 2, dataBytes: codec.encode(message).finish(),
    })).finish());
    assert.equal(result.battleType, 1006);
    assert.equal(result.code, 2);
    assert.equal(battleResultMessageName(result.battleType), 'CmdRankMatchBattleResultInfo');
    const decoded = codec.decode(result.dataBytes);
    assert.equal(decoded.rankChange, -2);
    assert.equal(decoded.isUnlockFormal, false);
    assert.deepEqual(battleResultOf(result.battleType, decoded).rankMatch, {
        newPoint: 60, scoreDelta: -6, newRank: 1030, rankChange: -2, newGradeId: 1001, isPromote: false,
    });
    assert.equal(battleResultOf(result.battleType, null).rankMatch, undefined);
    assert.deepEqual(buildZCBattleReturnParams({ battleType: ZC_BATTLE_TYPE_RANK_MATCH, pveContext: null }), {
        initialTab: MainTab.Challenge, reopenRankMatch: true,
    });
});

test('settlement stats derive score and progress range from the grade table', () => {
    const grades = [
        { gradeId: 1001, gradeName: '暴镇Ⅰ', minPoint: 0, maxPoint: 200 },
        { gradeId: 1002, gradeName: '暴镇Ⅱ', minPoint: 200, maxPoint: 450 },
        { gradeId: 1003, gradeName: '暴镇Ⅲ', minPoint: 450, maxPoint: 700 },
    ];
    const normal = rankMatchSettlementStats(grades, {
        newPoint: 144, scoreDelta: 36, newGradeId: 1001, isPromote: false,
    });
    assert.equal(normal.fromScore, 108);
    assert.equal(normal.toScore, 144);
    assert.equal(normal.promoted, false);
    assert.ok(Math.abs(normal.fromProgress - 0.54) < 1e-9);
    assert.ok(Math.abs(normal.progress - 0.72) < 1e-9);
    assert.equal(rankMatchGradeIdForPoint(grades, 108), 1001);

    const promoted = rankMatchSettlementStats(grades, {
        newPoint: 220, scoreDelta: 36, newGradeId: 1002, isPromote: true,
    });
    assert.equal(promoted.fromScore, 184);
    assert.equal(promoted.promoted, true);
    assert.equal(promoted.fromProgress, 0);
    assert.ok(Math.abs(promoted.progress - 0.08) < 1e-9);

    const unknown = rankMatchSettlementStats(grades, {
        newPoint: 144, scoreDelta: 36, newGradeId: 9999, isPromote: false,
    });
    assert.equal(unknown.progress, 0);
    assert.equal(unknown.fromProgress, 0);
});

test('RankMatchController orchestrates tabs, refresh, overlays, broadcasts, and dispose cleanup', async () => {
    const source = {};
    const rendered: IRankMatchViewState[] = [];
    const listener = (state: IRankMatchViewState, emitter: object): void => {
        if (emitter === source) {
            rendered.push(state);
        }
    };
    EventMgr.instance.on(RANK_MATCH_EVENT.render, listener, source);

    const pushHandlers = new Map<string, { caller: object; handler: (...args: unknown[]) => void }>();
    let removedCaller: object | null = null;
    const pushPort: IRankMatchPushPort = {
        addEvent(eventName, caller, handler) {
            pushHandlers.set(eventName, { caller, handler });
        },
        removeCaller(caller) {
            removedCaller = caller;
            pushHandlers.clear();
        },
    };

    let refreshCount = 0;
    let disposedRepo = false;
    const reader: RankMatchReader = {
        async getInfo() {
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    info: {
                        point: 1460, rank: 28, gradeId: 1006, seasonId: 1,
                        seasonEndTime: 0 as unknown as Long, bestRank: 20, unlocked: true,
                        winCount: 12, loseCount: 6, challengeLeft: 3,
                    },
                },
            };
        },
        async getOpponents() {
            return {
                status: ScopedRequestStatus.Ok,
                response: batch(1, [target(1, REAL, '青松'), target(2, REAL, '长风')]),
            };
        },
        async refreshOpponents() {
            refreshCount += 1;
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    batchVersion: 2, freeRefreshLeft: 0, costRefresh: 30, challengeLeft: 3,
                    targets: [target(1, REAL, '石桥')],
                },
            };
        },
        async getLeaderboard() {
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    myRank: { uid: 100 as unknown as Long, name: '我', gradeId: 1006, point: 1460, rank: 28 },
                    rankList: [{ uid: 1 as unknown as Long, name: '青松', gradeId: 1007, point: 3800, rank: 1 }],
                },
            };
        },
        async getReports(type) {
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    reports: [{
                        reportId: 'r1', type, oppName: type === CmdRankMatchReportType.RANK_MATCH_REPORT_ATTACK ? '青松' : '秋水',
                        oppGradeId: 1006, oppAttack: 0 as unknown as Long, result: 1, scoreDelta: 18,
                        rankBefore: 30, rankAfter: 28, createTime: 0 as unknown as Long,
                    }],
                },
            };
        },
        async getSeason() {
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    info: {
                        seasonId: 1, seasonEndTime: 0 as unknown as Long,
                        lastSeasonRank: 42, lastSeasonGradeId: 1005, nextDailySettleTime: 0 as unknown as Long,
                    },
                },
            };
        },
        dispose() {
            disposedRepo = true;
        },
    };

    const configs: Pick<ConfigService, 'getTable'> = {
        async getTable<T>(name: string): Promise<readonly T[]> {
            if (name === 'rankGrade') {
                return [
                    { gradeId: 1005, gradeName: '暴区Ⅱ', minPoint: 1000, maxPoint: 1350 },
                    { gradeId: 1006, gradeName: '暴区Ⅲ', minPoint: 1350, maxPoint: 1700 },
                    { gradeId: 1007, gradeName: '暴城Ⅰ', minPoint: 1700, maxPoint: 2100 },
                ] as unknown as readonly T[];
            }
            if (name === 'rankGlobal') return [{ matchFreeRefresh: 3, matchRefreshCost: 30, rankShowCount: 100 }] as unknown as readonly T[];
            return [];
        },
    };

    const controller = new RankMatchController(source, configs as ConfigService, reader, '', pushPort);
    await controller.start();
    await new Promise(resolve => setTimeout(resolve, 10));

    const latest = (): IRankMatchViewState => rendered[rendered.length - 1];
    assert.equal(latest().activeTab, RankMatchMainTab.Opponents);
    assert.deepEqual(latest().opponents.rows.map(r => r.name), ['青松', '长风']);
    assert.equal(latest().header.rankText, '第28名');

    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.RefreshOpponents, source);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(refreshCount, 1);
    assert.deepEqual(latest().opponents.rows.map(r => r.name), ['石桥']);

    // Live broadcast push updates opponent slot in place
    const refreshPush = pushHandlers.get('CmdRankMatchRefreshBroMsg');
    assert.ok(refreshPush);
    refreshPush.handler.call(refreshPush.caller, {
        changed: [{ slot: 1, target: target(1, REAL, '远山') }],
    });
    assert.deepEqual(latest().opponents.rows.map(r => r.name), ['远山']);

    // A reader-only session cannot launch a battle.
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, { action: RankMatchAction.Challenge, slot: 1 }, source);
    assert.match(latest().notice, /本地预览/);

    // Switch to Season and open/close reward preview overlay
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchSection.Season, source);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(latest().activeTab, RankMatchMainTab.Season);
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.ShowRewardPreview, source);
    assert.ok(latest().overlay);
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.CloseOverlay, source);
    assert.equal(latest().overlay, null);

    // Dispose unsubscribes push port and repository
    controller.dispose();
    EventMgr.instance.offTarget(source);
    assert.equal(disposedRepo, true);
    assert.equal(removedCaller, controller);
});

test('RankMatchController reloads opponents after an invalidate broadcast interrupts manual refresh', async () => {
    const source = {};
    const rendered: IRankMatchViewState[] = [];
    const listener = (state: IRankMatchViewState, emitter: object): void => {
        if (emitter === source) rendered.push(state);
    };
    EventMgr.instance.on(RANK_MATCH_EVENT.render, listener, source);
    const pushHandlers = new Map<string, { caller: object; handler: (...args: unknown[]) => void }>();
    const pushPort: IRankMatchPushPort = {
        addEvent(eventName, caller, handler) { pushHandlers.set(eventName, { caller, handler }); },
        removeCaller() { pushHandlers.clear(); },
    };
    let infoCalls = 0;
    let opponentCalls = 0;
    const pendingRefresh = deferred<CmdRankMatchListRspMsg>();
    const info: CmdRankMatchData = {
        point: 1460, rank: 28, gradeId: 1006, seasonId: 1, seasonEndTime: 0 as unknown as Long,
        bestRank: 20, unlocked: true, winCount: 12, loseCount: 6, challengeLeft: 3,
    };
    const reader: RankMatchReader = {
        async getInfo() {
            infoCalls += 1;
            return { status: ScopedRequestStatus.Ok, response: { info } };
        },
        async getOpponents() {
            opponentCalls += 1;
            return {
                status: ScopedRequestStatus.Ok,
                response: opponentCalls === 1
                    ? batch(5, [target(1, REAL, '青松')])
                    : batch(6, [target(1, REAL, '新批次')]),
            };
        },
        refreshOpponents() {
            return pendingRefresh.promise.then(response => ({ status: ScopedRequestStatus.Ok, response }));
        },
        async getLeaderboard() {
            return { status: ScopedRequestStatus.Ok, response: { myRank: null, rankList: [] } };
        },
        async getReports() { return { status: ScopedRequestStatus.Ok, response: { reports: [] } }; },
        async getSeason() {
            return {
                status: ScopedRequestStatus.Ok,
                response: { info: {
                    seasonId: 1, seasonEndTime: 0 as unknown as Long,
                    lastSeasonRank: 0, lastSeasonGradeId: 0, nextDailySettleTime: 0 as unknown as Long,
                } },
            };
        },
        dispose() {},
    };
    const configs: Pick<ConfigService, 'getTable'> = {
        async getTable<T>(name: string): Promise<readonly T[]> {
            if (name === 'rankGrade') {
                return [{ gradeId: 1006, gradeName: '暴区Ⅲ', minPoint: 1350, maxPoint: 1700 }] as unknown as readonly T[];
            }
            if (name === 'rankGlobal') return [{ matchFreeRefresh: 3, matchRefreshCost: 30, rankShowCount: 100 }] as unknown as readonly T[];
            return [];
        },
    };
    const controller = new RankMatchController(source, configs as ConfigService, reader, '', pushPort);
    await controller.start();
    await flush();
    assert.deepEqual(rendered[rendered.length - 1].opponents.rows.map(row => row.name), ['青松']);

    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.RefreshOpponents, source);
    await flush();
    const invalidate = pushHandlers.get('CmdRankMatchInvalidateBroMsg');
    assert.ok(invalidate);
    invalidate.handler.call(invalidate.caller, { batchVersion: 6 });
    pendingRefresh.resolve(batch(5, [target(1, REAL, '旧换批')]));
    await flush();

    assert.equal(infoCalls, 2, 'invalidate broadcast also reloads player info');
    assert.equal(opponentCalls, 2, 'stale manual refresh response must trigger a fresh opponents read');
    const latest = rendered[rendered.length - 1];
    assert.deepEqual(latest.opponents.rows.map(row => row.name), ['新批次']);
    assert.doesNotMatch(latest.status, /无法读取/);
    assert.equal(latest.canReload, true);
    controller.dispose();
    EventMgr.instance.offTarget(source);
});

test('RankMatchController refreshes current non-opponent tab, season info, and leaderboard cache on invalidate', async () => {
    const source = {};
    const rendered: IRankMatchViewState[] = [];
    const listener = (state: IRankMatchViewState, emitter: object): void => {
        if (emitter === source) rendered.push(state);
    };
    EventMgr.instance.on(RANK_MATCH_EVENT.render, listener, source);
    const pushHandlers = new Map<string, { caller: object; handler: (...args: unknown[]) => void }>();
    const pushPort: IRankMatchPushPort = {
        addEvent(eventName, caller, handler) { pushHandlers.set(eventName, { caller, handler }); },
        removeCaller() { pushHandlers.clear(); },
    };
    let infoCalls = 0;
    let seasonCalls = 0;
    let leaderCalls = 0;
    let currentSeason = 1;
    let currentGrade = 1005;
    let leaderName = '旧赛季榜首';
    const reader: RankMatchReader = {
        async getInfo() {
            infoCalls += 1;
            return {
                status: ScopedRequestStatus.Ok,
                response: { info: {
                    point: 1100, rank: 30, gradeId: currentGrade, seasonId: currentSeason,
                    seasonEndTime: 0 as unknown as Long, bestRank: 20, unlocked: true,
                    winCount: 1, loseCount: 1, challengeLeft: 3,
                } },
            };
        },
        async getOpponents() {
            return { status: ScopedRequestStatus.Ok, response: batch(1, [target(1, REAL, '青松')]) };
        },
        async refreshOpponents() {
            return { status: ScopedRequestStatus.Ok, response: batch(2, []) };
        },
        async getLeaderboard() {
            leaderCalls += 1;
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    myRank: { uid: 100 as unknown as Long, name: '我', gradeId: 0, point: 1100, rank: 30 },
                    rankList: [{ uid: 1 as unknown as Long, name: leaderName, gradeId: 0, point: 2000, rank: 1 }],
                },
            };
        },
        async getReports() { return { status: ScopedRequestStatus.Ok, response: { reports: [] } }; },
        async getSeason() {
            seasonCalls += 1;
            return {
                status: ScopedRequestStatus.Ok,
                response: { info: {
                    seasonId: currentSeason, seasonEndTime: 0 as unknown as Long,
                    lastSeasonRank: 0, lastSeasonGradeId: 0, nextDailySettleTime: 0 as unknown as Long,
                } },
            };
        },
        dispose() {},
    };
    const configs: Pick<ConfigService, 'getTable'> = {
        async getTable<T>(name: string): Promise<readonly T[]> {
            if (name === 'rankGrade') {
                return [
                    { gradeId: 1005, gradeName: '暴区Ⅱ', minPoint: 1000, maxPoint: 1350 },
                    { gradeId: 1006, gradeName: '暴区Ⅲ', minPoint: 1350, maxPoint: 1700 },
                ] as unknown as readonly T[];
            }
            if (name === 'rankGlobal') return [{ matchFreeRefresh: 3, matchRefreshCost: 30, rankShowCount: 100 }] as unknown as readonly T[];
            return [];
        },
    };
    const controller = new RankMatchController(source, configs as ConfigService, reader, '', pushPort);
    await controller.start();
    await flush();

    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchSection.Leaderboard, source);
    await flush();
    assert.equal(leaderCalls, 1);
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchSection.Season, source);
    await flush();
    assert.equal(seasonCalls, 1);
    assert.match(rendered[rendered.length - 1].season.seasonTitle, /第1赛季/);

    currentSeason = 2;
    currentGrade = 1006;
    leaderName = '新赛季榜首';
    const invalidate = pushHandlers.get('CmdRankMatchInvalidateBroMsg');
    assert.ok(invalidate);
    invalidate.handler.call(invalidate.caller, { batchVersion: 2 });
    await flush();

    assert.equal(infoCalls, 2, 'season reset invalidate must reload player/season info');
    assert.equal(seasonCalls, 2, 'season tab must reload on invalidate even when idle');
    const latest = rendered[rendered.length - 1];
    assert.match(latest.season.seasonTitle, /第2赛季/);
    assert.equal(latest.header.gradeName, '暴区Ⅲ');

    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchSection.Leaderboard, source);
    await flush();
    assert.equal(leaderCalls, 2, 'leaderboard cache must be invalidated');
    assert.equal(rendered[rendered.length - 1].leaderboard.rows[0].name, '新赛季榜首');
    controller.dispose();
    EventMgr.instance.offTarget(source);
});

test('RankMatchController applies grade-up/formal-unlock broadcasts, clears leaderboard cache, and gives status feedback', async () => {
    const source = {};
    const rendered: IRankMatchViewState[] = [];
    const listener = (state: IRankMatchViewState, emitter: object): void => {
        if (emitter === source) rendered.push(state);
    };
    EventMgr.instance.on(RANK_MATCH_EVENT.render, listener, source);
    const pushHandlers = new Map<string, { caller: object; handler: (...args: unknown[]) => void }>();
    const pushPort: IRankMatchPushPort = {
        addEvent(eventName, caller, handler) { pushHandlers.set(eventName, { caller, handler }); },
        removeCaller() { pushHandlers.clear(); },
    };
    let leaderCalls = 0;
    let failLeaderboard = false;
    const reader: RankMatchReader = {
        async getInfo() {
            return {
                status: ScopedRequestStatus.Ok,
                response: { info: {
                    point: 1200, rank: 30, gradeId: 1005, seasonId: 1, seasonEndTime: 0 as unknown as Long,
                    bestRank: 30, unlocked: false, winCount: 1, loseCount: 1, challengeLeft: 3,
                } },
            };
        },
        async getOpponents() {
            return { status: ScopedRequestStatus.Ok, response: batch(1, [target(1, REAL, '青松')]) };
        },
        async refreshOpponents() {
            return { status: ScopedRequestStatus.Ok, response: batch(2, []) };
        },
        async getLeaderboard() {
            leaderCalls += 1;
            if (failLeaderboard) {
                return { status: ScopedRequestStatus.Unconfirmed };
            }
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    myRank: { uid: 100 as unknown as Long, name: '我', gradeId: 0, point: 1200, rank: 30 },
                    rankList: [{ uid: 1 as unknown as Long, name: `榜首${leaderCalls}`, gradeId: 0, point: 2000, rank: 1 }],
                },
            };
        },
        async getReports() { return { status: ScopedRequestStatus.Ok, response: { reports: [] } }; },
        async getSeason() {
            return {
                status: ScopedRequestStatus.Ok,
                response: { info: {
                    seasonId: 1, seasonEndTime: 0 as unknown as Long,
                    lastSeasonRank: 0, lastSeasonGradeId: 0, nextDailySettleTime: 0 as unknown as Long,
                } },
            };
        },
        dispose() {},
    };
    const configs: Pick<ConfigService, 'getTable'> = {
        async getTable<T>(name: string): Promise<readonly T[]> {
            if (name === 'rankGrade') {
                return [
                    { gradeId: 1005, gradeName: '暴区Ⅱ', minPoint: 1000, maxPoint: 1350 },
                    { gradeId: 1006, gradeName: '暴区Ⅲ', minPoint: 1350, maxPoint: 1700 },
                    { gradeId: 1007, gradeName: '暴城Ⅰ', minPoint: 1700, maxPoint: 2100 },
                ] as unknown as readonly T[];
            }
            if (name === 'rankGlobal') return [{ matchFreeRefresh: 3, matchRefreshCost: 30, rankShowCount: 100 }] as unknown as readonly T[];
            return [];
        },
    };
    const controller = new RankMatchController(source, configs as ConfigService, reader, '', pushPort);
    await controller.start();
    await flush();
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchSection.Leaderboard, source);
    await flush();
    assert.equal(leaderCalls, 1);

    const gradeUp = pushHandlers.get('CmdRankMatchGradeUpBroMsg');
    const unlock = pushHandlers.get('CmdRankMatchFormalUnlockBroMsg');
    assert.ok(gradeUp && unlock);
    gradeUp.handler.call(gradeUp.caller, { oldGradeId: 1005, newGradeId: 1006, isGroupUp: true });
    await flush();
    let latest = rendered[rendered.length - 1];
    assert.equal(latest.header.gradeName, '暴区Ⅲ');
    assert.equal(latest.notice, '大段晋级成功');
    assert.equal(latest.status, '');
    assert.equal(leaderCalls, 2, 'grade-up must invalidate cached leaderboard while on leaderboard tab');
    assert.equal(latest.leaderboard.rows[0].name, '榜首2');

    gradeUp.handler.call(gradeUp.caller, { oldGradeId: 1006, newGradeId: 1007, isGroupUp: false });
    await flush();
    latest = rendered[rendered.length - 1];
    assert.equal(latest.header.gradeName, '暴城Ⅰ');
    assert.equal(latest.notice, '段位晋级成功');
    assert.equal(latest.status, '');
    assert.equal(leaderCalls, 3);

    unlock.handler.call(unlock.caller, { rank: 9 });
    await flush();
    latest = rendered[rendered.length - 1];
    assert.equal(latest.header.rankText, '第9名');
    assert.equal(latest.notice, '正式匹配已解锁');
    assert.equal(latest.status, '');
    assert.equal(leaderCalls, 4, 'formal unlock must invalidate cached leaderboard');

    failLeaderboard = true;
    gradeUp.handler.call(gradeUp.caller, { oldGradeId: 1007, newGradeId: 1008, isGroupUp: false });
    await flush();
    latest = rendered[rendered.length - 1];
    assert.equal(latest.status, RANK_MATCH_TEXT.unavailable);
    assert.equal(latest.notice, '段位晋级成功');
    assert.equal(latest.emptyText, '');
    assert.equal(latest.canReload, true);

    failLeaderboard = false;
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.Reload, source);
    await flush();
    latest = rendered[rendered.length - 1];
    assert.equal(latest.status, '');
    assert.equal(latest.notice, '');
    assert.equal(leaderCalls, 6);
    controller.dispose();
    EventMgr.instance.offTarget(source);
});

test('RankMatchController allows paid refresh after free refreshes and reports rejection', async () => {
    const source = {};
    const rendered: IRankMatchViewState[] = [];
    const listener = (state: IRankMatchViewState, emitter: object): void => {
        if (emitter === source) rendered.push(state);
    };
    EventMgr.instance.on(RANK_MATCH_EVENT.render, listener, source);
    let refreshCalls = 0;
    const info: CmdRankMatchData = {
        point: 1460, rank: 28, gradeId: 1006, seasonId: 1, seasonEndTime: 0 as unknown as Long,
        bestRank: 20, unlocked: true, winCount: 12, loseCount: 6, challengeLeft: 3,
    };
    const reader: RankMatchReader = {
        async getInfo() { return { status: ScopedRequestStatus.Ok, response: { info } }; },
        async getOpponents() {
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    batchVersion: 1, freeRefreshLeft: 0, costRefresh: 30, challengeLeft: 3,
                    targets: [target(1, REAL, '青松')],
                },
            };
        },
        async refreshOpponents() {
            refreshCalls += 1;
            if (refreshCalls === 1) return { status: ScopedRequestStatus.Rejected };
            return {
                status: ScopedRequestStatus.Ok,
                response: {
                    batchVersion: 2, freeRefreshLeft: 0, costRefresh: 30, challengeLeft: 2,
                    targets: [target(1, REAL, '长风')],
                },
            };
        },
        async getLeaderboard() { return { status: ScopedRequestStatus.Ok, response: { myRank: null, rankList: [] } }; },
        async getReports() { return { status: ScopedRequestStatus.Ok, response: { reports: [] } }; },
        async getSeason() {
            return {
                status: ScopedRequestStatus.Ok,
                response: { info: {
                    seasonId: 1, seasonEndTime: 0 as unknown as Long,
                    lastSeasonRank: 0, lastSeasonGradeId: 0, nextDailySettleTime: 0 as unknown as Long,
                } },
            };
        },
        dispose() {},
    };
    const configs: Pick<ConfigService, 'getTable'> = {
        async getTable<T>(name: string): Promise<readonly T[]> {
            if (name === 'rankGrade') {
                return [{ gradeId: 1006, gradeName: '暴区Ⅲ', minPoint: 1350, maxPoint: 1700 }] as unknown as readonly T[];
            }
            if (name === 'rankGlobal') return [{ matchFreeRefresh: 3, matchRefreshCost: 30, rankShowCount: 100 }] as unknown as readonly T[];
            return [];
        },
    };
    const controller = new RankMatchController(source, configs as ConfigService, reader, '', null);
    await controller.start();
    await flush();
    const latest = (): IRankMatchViewState => rendered[rendered.length - 1];
    assert.equal(latest().opponents.canRefresh, true);
    assert.equal(latest().opponents.refreshButtonText, '换一批(30)');
    assert.equal(latest().opponents.refreshInfoText, '换批消耗 30');

    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.RefreshOpponents, source);
    await flush();
    assert.equal(refreshCalls, 1);
    assert.equal(latest().notice, RANK_MATCH_TEXT.refreshRejected);
    assert.equal(latest().status, '');
    assert.deepEqual(latest().opponents.rows.map(row => row.name), ['青松']);
    assert.equal(latest().opponents.canRefresh, true);

    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.RefreshOpponents, source);
    await flush();
    assert.equal(refreshCalls, 2);
    assert.deepEqual(latest().opponents.rows.map(row => row.name), ['长风']);
    assert.equal(latest().opponents.challengeLeftText, '挑战次数 2');
    assert.equal(latest().notice, '');
    assert.equal(latest().status, '');
    controller.dispose();
    EventMgr.instance.offTarget(source);
});

test('RankMatchController resyncs after an unconfirmed refresh and blocks another refresh until aligned', async () => {
    const source = {};
    const rendered: IRankMatchViewState[] = [];
    const listener = (state: IRankMatchViewState, emitter: object): void => {
        if (emitter === source) rendered.push(state);
    };
    EventMgr.instance.on(RANK_MATCH_EVENT.render, listener, source);
    let infoCalls = 0;
    let opponentCalls = 0;
    let refreshCalls = 0;
    const resync = deferred<CmdRankMatchListRspMsg>();
    const info: CmdRankMatchData = {
        point: 1460, rank: 28, gradeId: 1006, seasonId: 1, seasonEndTime: 0 as unknown as Long,
        bestRank: 20, unlocked: true, winCount: 12, loseCount: 6, challengeLeft: 3,
    };
    const reader: RankMatchReader = {
        async getInfo() {
            infoCalls += 1;
            return { status: ScopedRequestStatus.Ok, response: { info } };
        },
        async getOpponents() {
            opponentCalls += 1;
            if (opponentCalls === 1) {
                return { status: ScopedRequestStatus.Ok, response: batch(1, [target(1, REAL, '青松')]) };
            }
            const response = await resync.promise;
            return { status: ScopedRequestStatus.Ok, response };
        },
        async refreshOpponents() {
            refreshCalls += 1;
            return { status: ScopedRequestStatus.Unconfirmed };
        },
        async getLeaderboard() { return { status: ScopedRequestStatus.Ok, response: { myRank: null, rankList: [] } }; },
        async getReports() { return { status: ScopedRequestStatus.Ok, response: { reports: [] } }; },
        async getSeason() {
            return {
                status: ScopedRequestStatus.Ok,
                response: { info: {
                    seasonId: 1, seasonEndTime: 0 as unknown as Long,
                    lastSeasonRank: 0, lastSeasonGradeId: 0, nextDailySettleTime: 0 as unknown as Long,
                } },
            };
        },
        dispose() {},
    };
    const configs: Pick<ConfigService, 'getTable'> = {
        async getTable<T>(name: string): Promise<readonly T[]> {
            if (name === 'rankGrade') {
                return [{ gradeId: 1006, gradeName: '暴区Ⅲ', minPoint: 1350, maxPoint: 1700 }] as unknown as readonly T[];
            }
            if (name === 'rankGlobal') return [{ matchFreeRefresh: 3, matchRefreshCost: 30, rankShowCount: 100 }] as unknown as readonly T[];
            return [];
        },
    };
    const controller = new RankMatchController(source, configs as ConfigService, reader, '', null);
    await controller.start();
    await flush();
    const latest = (): IRankMatchViewState => rendered[rendered.length - 1];
    assert.deepEqual(latest().opponents.rows.map(row => row.name), ['青松']);
    assert.equal(latest().opponents.canRefresh, true);

    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.RefreshOpponents, source);
    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.RefreshOpponents, source);
    await flush();
    assert.equal(refreshCalls, 1);
    assert.equal(opponentCalls, 2, 'unconfirmed refresh must resync opponents');
    assert.equal(infoCalls, 2, 'unconfirmed refresh must resync info');
    assert.equal(latest().status, RANK_MATCH_TEXT.accessing);
    assert.equal(latest().opponents.canRefresh, false);
    assert.equal(latest().opponents.rows.length, 0);

    EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.RefreshOpponents, source);
    assert.equal(refreshCalls, 1);

    resync.resolve({
        batchVersion: 3, freeRefreshLeft: 1, costRefresh: 30, challengeLeft: 3,
        targets: [target(1, REAL, '新对手')],
    });
    await flush();
    const finalState = latest();
    assert.equal(finalState.status, '');
    assert.equal(finalState.notice, RANK_MATCH_TEXT.refreshUnconfirmed);
    assert.deepEqual(finalState.opponents.rows.map(row => row.name), ['新对手']);
    assert.equal(finalState.opponents.canRefresh, true);
    assert.equal(refreshCalls, 1);
    controller.dispose();
    EventMgr.instance.offTarget(source);
});

test('RankMatchController surfaces core config failures and recovers on reload', async () => {
    const source = {};
    const rendered: IRankMatchViewState[] = [];
    const listener = (state: IRankMatchViewState, emitter: object): void => {
        if (emitter === source) rendered.push(state);
    };
    EventMgr.instance.on(RANK_MATCH_EVENT.render, listener, source);
    const errors: unknown[][] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => { errors.push(args); };
    let gradeCalls = 0;
    let infoCalls = 0;
    let opponentCalls = 0;
    const info: CmdRankMatchData = {
        point: 1460, rank: 28, gradeId: 1006, seasonId: 1, seasonEndTime: 0 as unknown as Long,
        bestRank: 20, unlocked: true, winCount: 12, loseCount: 6, challengeLeft: 3,
    };
    const reader: RankMatchReader = {
        async getInfo() {
            infoCalls += 1;
            return { status: ScopedRequestStatus.Ok, response: { info } };
        },
        async getOpponents() {
            opponentCalls += 1;
            return { status: ScopedRequestStatus.Ok, response: batch(1, [target(1, REAL, '青松')]) };
        },
        async refreshOpponents() { return { status: ScopedRequestStatus.Ok, response: batch(2, []) }; },
        async getLeaderboard() { return { status: ScopedRequestStatus.Ok, response: { myRank: null, rankList: [] } }; },
        async getReports() { return { status: ScopedRequestStatus.Ok, response: { reports: [] } }; },
        async getSeason() {
            return {
                status: ScopedRequestStatus.Ok,
                response: { info: {
                    seasonId: 1, seasonEndTime: 0 as unknown as Long,
                    lastSeasonRank: 0, lastSeasonGradeId: 0, nextDailySettleTime: 0 as unknown as Long,
                } },
            };
        },
        dispose() {},
    };
    const configs: Pick<ConfigService, 'getTable'> = {
        async getTable<T>(name: string): Promise<readonly T[]> {
            if (name === 'rankGrade') {
                gradeCalls += 1;
                if (gradeCalls === 1) throw new Error('config down');
                if (gradeCalls === 2) return [];
                return [{ gradeId: 1006, gradeName: '暴区Ⅲ', minPoint: 1350, maxPoint: 1700 }] as unknown as readonly T[];
            }
            if (name === 'rankGlobal') return [{ matchFreeRefresh: 3, matchRefreshCost: 30, rankShowCount: 100 }] as unknown as readonly T[];
            return [];
        },
    };
    let controller: RankMatchController | null = null;
    try {
        controller = new RankMatchController(source, configs as ConfigService, reader, '', null);
        await controller.start();
        await flush();
        const latest = (): IRankMatchViewState => rendered[rendered.length - 1];
        assert.equal(latest().status, RANK_MATCH_TEXT.configFailed);
        assert.equal(latest().notice, '');
        assert.equal(latest().canReload, true);
        assert.equal(infoCalls, 0);
        assert.equal(opponentCalls, 0);
        assert.ok(errors.length > 0);

        EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.Reload, source);
        await flush();
        assert.equal(latest().status, RANK_MATCH_TEXT.configFailed);
        assert.equal(latest().canReload, true);
        assert.equal(infoCalls, 0);
        assert.equal(opponentCalls, 0);

        EventMgr.instance.emit(RANK_MATCH_EVENT.intent, RankMatchAction.Reload, source);
        await flush();
        assert.equal(latest().status, '');
        assert.equal(latest().notice, '');
        assert.equal(infoCalls, 1);
        assert.equal(opponentCalls, 1);
        assert.deepEqual(latest().opponents.rows.map(row => row.name), ['青松']);
        assert.equal(latest().opponents.canRefresh, true);
    } finally {
        console.error = originalError;
        controller?.dispose();
        EventMgr.instance.offTarget(source);
    }
});

test('RankMatch.prefab adheres to Cocos UI_2D, Button NONE, and CUSTOM Sprite trim=false guards', () => {
    const raw = JSON.parse(readFileSync('assets/bundles/main-pages/ui/adventure/RankMatch.prefab', 'utf8')) as Array<Record<string, unknown>>;
    const nodes = raw.filter(entry => entry.__type__ === 'cc.Node');
    const buttons = raw.filter(entry => entry.__type__ === 'cc.Button');
    const sprites = raw.filter(entry => entry.__type__ === 'cc.Sprite');

    assert.ok(nodes.length >= 100, 'RankMatch.prefab should contain the full structured UI hierarchy');
    assert.ok(buttons.length >= 15, 'RankMatch.prefab should contain all tab, row, pagination, and action buttons');

    for (const node of nodes) {
        assert.equal(node._layer, 33554432, `Node ${String(node._name)} must be on UI_2D layer`);
    }
    for (const btn of buttons) {
        assert.equal(btn._transition, 0, 'cc.Button transition must be NONE (0)');
        assert.equal(btn._target, null, 'cc.Button target must be null');
    }
    for (const sprite of sprites) {
        if (sprite._sizeMode === 0) {
            assert.equal(sprite._isTrimmedMode, false, 'CUSTOM sizeMode Sprite must disable trim');
        }
    }

    const root = raw.find(entry => entry.__type__ === 'cc.Node' && entry._parent === null) as
        { _components?: Array<{ __id__: number }> } | undefined;
    assert.ok(root, 'RankMatch.prefab should have a root node');
    const rootComponents = (root!._components ?? []).map(ref => raw[ref.__id__] as Record<string, unknown>);
    const blocker = rootComponents.find(comp => comp.__type__ === 'cc.BlockInputEvents');
    assert.ok(blocker, 'RankMatch root must carry cc.BlockInputEvents so clicks never fall through to the page below');
    assert.equal(blocker!._enabled, true, 'RankMatch root cc.BlockInputEvents must be enabled');
});

test('RankMatch 底栏对齐公共页签与两态图标，人物脚底落在石台顶面', () => {
    type Obj = Record<string, any>;
    const raw = JSON.parse(readFileSync('assets/bundles/main-pages/ui/adventure/RankMatch.prefab', 'utf8')) as Obj[];
    const frameUuid = (metaPath: string): string => {
        const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as { subMetas: Record<string, { importer?: string; uuid: string }> };
        const frame = Object.values(meta.subMetas).find(sub => sub.importer === 'sprite-frame');
        assert.ok(frame, `${metaPath} 缺少 sprite-frame 子资源`);
        return frame!.uuid;
    };
    const componentsOf = (node: Obj): Obj[] =>
        (node._components as Array<{ __id__: number }>).map(ref => raw[ref.__id__]);
    const componentOf = (node: Obj, type: string): Obj => {
        const comp = componentsOf(node).find(item => item.__type__ === type);
        assert.ok(comp, `Node ${String(node._name)} 缺少 ${type}`);
        return comp!;
    };
    const childNamed = (node: Obj, name: string): Obj => {
        const child = (node._children as Array<{ __id__: number }>).map(ref => raw[ref.__id__])
            .find(item => item.__type__ === 'cc.Node' && item._name === name);
        assert.ok(child, `Node ${String(node._name)} 缺少子节点 ${name}`);
        return child!;
    };
    const tabbar = (stem: string): string => frameUuid(`assets/bundles/main-pages/image/tabbar/${stem}.png.meta`);

    const root = raw.find(entry => entry.__type__ === 'cc.Node' && entry._parent === null)!;
    const page = componentsOf(root).find(comp => comp.mainTabSprites !== undefined)!;
    assert.ok(page, 'Root 缺 RankMatchPage 组件');

    const hero = raw.find(entry => entry.__type__ === 'cc.Node' && entry._name === 'HeroSpine')!;
    assert.equal(hero._lpos.y, 77, 'HeroSpine 脚底需落在 rm_pedestal_stone 顶面中心');
    assert.equal(hero._lscale.x, 0.20);

    const footer = childNamed(root, 'Footer');
    assert.deepEqual(footer._lpos, { __type__: 'cc.Vec3', x: 0, y: -582.360248447205, z: 0 });
    assert.equal(componentOf(footer, 'cc.Sprite')._spriteFrame.__uuid__, tabbar('tabbar_bg'));

    const tabs = [
        { name: 'OpponentTab', x: -2.5, right: 296, plate: 'tab_bg_on', icon: 'tab_opponent_on', caption: '对手' },
        { name: 'LeaderboardTab', x: 140.5, right: 153, plate: 'tab_bg_off', icon: 'tab_leaderboard_off', caption: '排行榜' },
        { name: 'SeasonTab', x: 283.5, right: 10, plate: 'tab_bg_off', icon: 'tab_season_off', caption: '赛季' },
    ];
    for (const tab of tabs) {
        const node = childNamed(footer, tab.name);
        assert.equal(node._lpos.x, tab.x, `${tab.name} 槽位 x`);
        assert.equal(node._lpos.y, 0);
        assert.deepEqual(componentOf(node, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 133, height: 101 });
        assert.equal(componentOf(node, 'cc.Sprite')._spriteFrame.__uuid__, tabbar(tab.plate), `${tab.name} 底板需用公共 ${tab.plate}`);
        assert.equal(componentOf(node, 'cc.Widget')._alignFlags, 34);
        assert.equal(componentOf(node, 'cc.Widget')._right, tab.right);

        const tabIcon = childNamed(node, 'TabIcon');
        assert.deepEqual(tabIcon._lpos, { __type__: 'cc.Vec3', x: 0, y: 17, z: 0 });
        assert.deepEqual(componentOf(tabIcon, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 52, height: 52 });
        assert.equal(componentOf(tabIcon, 'cc.Sprite')._spriteFrame.__uuid__, tabbar(tab.icon), `${tab.name} 图标需用公共 tabbar 两态图标`);

        const tabLabel = childNamed(node, 'TabLabel');
        assert.deepEqual(tabLabel._lpos, { __type__: 'cc.Vec3', x: 0, y: -25.5, z: 0 });
        assert.deepEqual(componentOf(tabLabel, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 52, height: 39.28 });
        const label = componentOf(tabLabel, 'cc.Label');
        assert.equal(label._string, tab.caption);
        assert.equal(label._fontSize, 24);
        assert.equal(label._lineHeight, 28);
        assert.equal(label._fontFamily, 'Microsoft YaHei');
        assert.equal(label._isBold, false);
        assert.equal(label._overflow, 0);
        assert.deepEqual(label._color, { __type__: 'cc.Color', r: 255, g: 254, b: 250, a: 255 });
        assert.equal(label._outlineWidth, 2);
        assert.deepEqual(label._outlineColor, { __type__: 'cc.Color', r: 0, g: 0, b: 0, a: 255 });
    }

    assert.equal(page.tabActiveFrame.__uuid__, tabbar('tab_bg_on'), 'tabActiveFrame 需指向公共 tab_bg_on');
    assert.equal(page.tabInactiveFrame.__uuid__, tabbar('tab_bg_off'), 'tabInactiveFrame 需指向公共 tab_bg_off');
    const plateSprites = (page.mainTabSprites as Array<{ __id__: number }>).map(ref => raw[ref.__id__]);
    assert.deepEqual(plateSprites.map(sprite => sprite._spriteFrame.__uuid__),
        [tabbar('tab_bg_on'), tabbar('tab_bg_off'), tabbar('tab_bg_off')]);

    const iconSprites = (page.mainTabIconSprites as Array<{ __id__: number }>).map(ref => raw[ref.__id__]);
    assert.equal(iconSprites.length, 3, 'mainTabIconSprites 需绑定三枚页签图标');
    assert.deepEqual(iconSprites.map(sprite => sprite.__type__), ['cc.Sprite', 'cc.Sprite', 'cc.Sprite']);
    assert.deepEqual(iconSprites.map(sprite => sprite._spriteFrame.__uuid__),
        [tabbar('tab_opponent_on'), tabbar('tab_leaderboard_off'), tabbar('tab_season_off')]);
    assert.deepEqual((page.mainTabIconFrames as Array<{ __uuid__: string }>).map(frame => frame.__uuid__), [
        tabbar('tab_opponent_on'), tabbar('tab_opponent_off'),
        tabbar('tab_leaderboard_on'), tabbar('tab_leaderboard_off'),
        tabbar('tab_season_on'), tabbar('tab_season_off'),
    ], 'mainTabIconFrames 需按 [第i页签 on, off] 顺序提供六枚两态图标');
});

test('RankMatch 排位战报对齐效果图视觉件与多分辨率 Widget 适配', () => {
    type Obj = Record<string, any>;
    const raw = JSON.parse(readFileSync('assets/bundles/main-pages/ui/adventure/RankMatch.prefab', 'utf8')) as Obj[];
    const frameUuid = (metaPath: string): string => {
        const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as { subMetas: Record<string, { importer?: string; uuid: string }> };
        const frame = Object.values(meta.subMetas).find(sub => sub.importer === 'sprite-frame');
        assert.ok(frame, `${metaPath} 缺少 sprite-frame 子资源`);
        return frame!.uuid;
    };
    const rm = (stem: string): string => frameUuid(`assets/bundles/main-pages/image/rankMatch/${stem}.png.meta`);
    const componentsOf = (node: Obj): Obj[] =>
        (node._components as Array<{ __id__: number }>).map(ref => raw[ref.__id__]);
    const componentOf = (node: Obj, type: string): Obj => {
        const comp = componentsOf(node).find(item => item.__type__ === type);
        assert.ok(comp, `Node ${String(node._name)} 缺少 ${type}`);
        return comp!;
    };
    const childNamed = (node: Obj, name: string): Obj => {
        const child = (node._children as Array<{ __id__: number }>).map(ref => raw[ref.__id__])
            .find(item => item.__type__ === 'cc.Node' && item._name === name);
        assert.ok(child, `Node ${String(node._name)} 缺少子节点 ${name}`);
        return child!;
    };

    const root = raw.find(entry => entry.__type__ === 'cc.Node' && entry._parent === null)!;
    const page = componentsOf(root).find(comp => comp.reportTotalLabel !== undefined)!;
    assert.ok(page, 'Root 缺 RankMatchPage 组件');

    // ReportLayer 必须在 Footer 之前，保证底栏高亮可点且不被 DimMask 压暗
    const rootChildNames = (root._children as Array<{ __id__: number }>).map(ref => raw[ref.__id__]._name);
    const reportLayerIdx = rootChildNames.indexOf('ReportLayer');
    const footerIdx = rootChildNames.indexOf('Footer');
    assert.ok(reportLayerIdx >= 0 && footerIdx >= 0 && reportLayerIdx < footerIdx,
        `ReportLayer(${reportLayerIdx}) 应位于 Footer(${footerIdx}) 之前`);

    const reportLayer = childNamed(root, 'ReportLayer');
    const reportLayerWidget = componentOf(reportLayer, 'cc.Widget');
    assert.equal(reportLayerWidget._alignFlags, 45);
    assert.equal(reportLayerWidget._alignMode, 2);

    // DimMask 必须全屏四边对齐并拦截穿透点击，防止长屏/宽屏出现顶部或侧边漏光
    const dimMask = childNamed(reportLayer, 'DimMask');
    const dimWidget = componentOf(dimMask, 'cc.Widget');
    assert.equal(dimWidget._alignFlags, 45, 'DimMask 必须四边对齐全屏');
    assert.equal(dimWidget._alignMode, 2, 'DimMask Widget 应为 ON_WINDOW_RESIZE');
    assert.equal(dimWidget._top, 0);
    assert.equal(dimWidget._bottom, 0);
    assert.equal(dimWidget._left, 0);
    assert.equal(dimWidget._right, 0);
    assert.equal(componentOf(dimMask, 'cc.BlockInputEvents')._enabled, true, 'DimMask 必须启用 BlockInputEvents');

    // ReportPanel：四角藤蔓金属框 + 居中 Widget + 内部结构 Widget 锚定
    const panel = childNamed(reportLayer, 'ReportPanel');
    const panelWidget = componentOf(panel, 'cc.Widget');
    assert.equal(panelWidget._alignFlags, 18, 'ReportPanel 应水平/垂直居中锚定');
    assert.equal(panelWidget._alignMode, 2);
    const panelSprite = componentOf(panel, 'cc.Sprite');
    assert.equal(panelSprite._spriteFrame.__uuid__, rm('rm_report_panel_bg'));
    assert.equal(panelSprite._type, 1, 'ReportPanel 底框需为 SLICED');

    // 展翅标题牌与关闭按钮
    const titlePlaque = childNamed(panel, 'TitlePlaque');
    assert.equal(componentOf(titlePlaque, 'cc.Sprite')._spriteFrame.__uuid__, rm('rm_report_title_plaque'));
    assert.equal(componentOf(titlePlaque, 'cc.Widget')._alignMode, 2);
    const titleLabel = componentOf(childNamed(titlePlaque, 'TitleLabel'), 'cc.Label');
    assert.equal(titleLabel._string, '排位战报');
    assert.equal(titleLabel._enableOutline, true);

    const closeBtn = childNamed(panel, 'CloseButton');
    assert.equal(componentOf(closeBtn, 'cc.Sprite')._spriteFrame.__uuid__,
        frameUuid('assets/resources/image/common/ui/close/btn_close_red.png.meta'));
    assert.deepEqual(componentOf(closeBtn, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 64, height: 64 });
    assert.equal(componentOf(closeBtn, 'cc.Widget')._alignMode, 2);

    // 战绩摘要栏：3 个深色胶囊 + 剑/奖杯/火焰图标 + 白字/金数分离绑定
    const statsBar = childNamed(panel, 'StatsBar');
    assert.equal(componentOf(statsBar, 'cc.Sprite')._spriteFrame.__uuid__, rm('rm_report_inset_bg'));
    assert.equal(componentOf(statsBar, 'cc.Widget')._alignMode, 2);
    for (const pillName of ['StatTotalBg', 'StatWinRateBg', 'StatStreakBg']) {
        const pillSprite = componentOf(childNamed(statsBar, pillName), 'cc.Sprite');
        assert.equal(pillSprite._spriteFrame.__uuid__, rm('rm_report_stat_pill'));
        assert.equal(pillSprite._type, 1);
    }
    const statIcons = (statsBar._children as Array<{ __id__: number }>)
        .map(ref => raw[ref.__id__])
        .filter(node => node._name === 'Icon')
        .map(node => componentOf(node, 'cc.Sprite')._spriteFrame.__uuid__);
    assert.deepEqual(statIcons, [
        rm('rm_report_icon_swords'),
        rm('rm_report_icon_trophy'),
        rm('rm_report_icon_flame'),
    ], '战绩栏三枚图标须依次为交叉双剑、奖杯、火焰');
    for (const prop of ['reportTotalValueLabel', 'reportWinRateValueLabel', 'reportStreakValueLabel']) {
        const ref = page[prop] as { __id__: number } | undefined;
        assert.ok(ref && raw[ref.__id__]?.__type__ === 'cc.Label', `RankMatchPage.${prop} 必须绑定 Label`);
    }

    // 分段页签：高亮金底白字描边 + 灰蓝未选中底深字无描边
    const segmentTrack = childNamed(panel, 'SegmentTrack');
    assert.equal(componentOf(segmentTrack, 'cc.Sprite')._spriteFrame.__uuid__, rm('rm_report_subtab_track'));
    assert.equal(componentOf(segmentTrack, 'cc.Widget')._alignMode, 2);
    for (const tabName of ['AttackTab', 'DefenseTab']) {
        const tab = childNamed(segmentTrack, tabName);
        assert.equal(componentOf(tab, 'cc.Sprite')._spriteFrame.__uuid__, rm('rm_report_subtab_inactive'));
        assert.equal(componentOf(childNamed(tab, 'ActiveBg'), 'cc.Sprite')._spriteFrame.__uuid__, rm('rm_report_subtab_active'));
    }
    assert.equal(componentOf(childNamed(childNamed(segmentTrack, 'AttackTab'), 'Label'), 'cc.Label')._enableOutline, true);
    assert.equal(componentOf(childNamed(childNamed(segmentTrack, 'DefenseTab'), 'Label'), 'cc.Label')._enableOutline, false);

    // 列表容器、空态与双蓝灰翻页按钮
    const listBox = childNamed(panel, 'ListBox');
    assert.equal(componentOf(listBox, 'cc.Sprite')._spriteFrame.__uuid__, rm('rm_report_inset_bg'));
    assert.equal(componentOf(listBox, 'cc.Widget')._alignFlags, 21);
    assert.equal(componentOf(childNamed(listBox, 'ReportsEmpty'), 'cc.Widget')._alignFlags, 18);

    const pager = childNamed(panel, 'ReportPager');
    assert.equal(componentOf(pager, 'cc.Widget')._alignMode, 2);
    assert.equal(componentOf(childNamed(pager, 'PrevButton'), 'cc.Sprite')._spriteFrame.__uuid__, rm('rm_report_btn_slate'));
    assert.equal(componentOf(childNamed(pager, 'NextButton'), 'cc.Sprite')._spriteFrame.__uuid__, rm('rm_report_btn_slate'));

    // fileId 完整性：所有新增/既有节点与组件均为 22 位唯一 fileId
    const fileIds = raw
        .filter(o => o && (o.__type__ === 'cc.PrefabInfo' || o.__type__ === 'cc.CompPrefabInfo'))
        .map(o => String(o.fileId));
    assert.ok(fileIds.length > 0);
    for (const fid of fileIds) {
        assert.equal(fid.length, 22, `RankMatch.prefab fileId 长度应为 22: ${fid}`);
    }
    assert.equal(new Set(fileIds).size, fileIds.length, 'RankMatch.prefab 存在重复 fileId');
});
