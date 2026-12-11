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
    rankMatchGradeName,
    rankMatchGradeProgress,
    rankMatchSeasonCountdown,
    rankMatchSeasonTasks,
} from '../assets/script/app/rankMatch/model/RankMatchModel';
import { RankMatchController } from '../assets/script/app/rankMatch/application/RankMatchController';
import type { IRankMatchPushPort } from '../assets/script/app/rankMatch/application/RankMatchController';
import {
    RANK_MATCH_EVENT,
    RankMatchAction,
    RankMatchMainTab,
    RankMatchSection,
} from '../assets/script/app/rankMatch/application/RankMatchEvents';
import type { IRankMatchViewState } from '../assets/script/app/rankMatch/application/RankMatchEvents';
import type { RankMatchReader } from '../assets/script/app/rankMatch/application/RankMatchRepository';
import { ScopedRequestStatus } from '../assets/script/app/net/RequestGuard';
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
    assert.deepEqual(realChallenge.params, ['1', opp.uid]);
    assert.deepEqual(npcChallenge.params, ['2', '4']);
    assert.equal(rankMatchEvaluateChallenge(target(6, NPC, 'NPC'), 2, false).allowed, false);
    assert.equal(rankMatchEvaluateChallenge({ ...opp, uid: undefined }, 2, false).allowed, false);
    assert.equal(rankMatchEvaluateChallenge(opp, 0, false).allowed, false);
    assert.equal(rankMatchEvaluateChallenge({ ...opp, canChallenge: false }, 2, false).allowed, false);

    const freeRefresh = rankMatchEvaluateRefresh({
        batchVersion: 1, freeRefreshLeft: 2, costRefresh: 30, challengeLeft: 3, targets: [opp],
    }, false);
    assert.equal(freeRefresh.allowed, true);
    assert.equal(freeRefresh.isFree, true);
    assert.equal(freeRefresh.buttonText, '换一批');

    const paidRefresh = rankMatchEvaluateRefresh({
        batchVersion: 1, freeRefreshLeft: 0, costRefresh: 30, challengeLeft: 3, targets: [opp],
    }, false);
    assert.equal(paidRefresh.allowed, false);
    assert.equal(paidRefresh.isFree, false);
    assert.equal(paidRefresh.buttonText, '换一批(30)');

    const tasks = rankMatchSeasonTasks({
        point: 1460, rank: 28, gradeId: 1006, seasonId: 1, seasonEndTime: null as unknown as Long,
        bestRank: 24, unlocked: true, winCount: 12, loseCount: 6, challengeLeft: 3,
    });
    assert.equal(tasks.tasks[0].label, '• 累计挑战20次 (18/20)');
    assert.equal(tasks.tasks[0].achieved, false);
    assert.equal(tasks.tasks[1].label, '• 排位赛胜场达10次 (已完成)');
    assert.equal(tasks.tasks[1].achieved, true);
    assert.equal(tasks.allAchieved, true);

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

test('uses the published request routes and encodes list reads without refresh', () => {
    assert.equal(cmd.MessageId.CmdRankMatchInfoRspMsg, 1010837840);
    assert.equal(cmd.MessageId.CmdRankMatchListRspMsg, 171208352);
    assert.equal(cmd.MessageId.CmdRankMatchRankListRspMsg, 1716844436);
    assert.equal(cmd.MessageId.CmdRankMatchReportRspMsg, 1229303542);
    assert.equal(cmd.MessageId.CmdRankMatchSeasonInfoRspMsg, 2097571149);
    const request = cmd.CmdRankMatchListReqMsg;
    assert.equal(request.encode(request.create({})).finish().length, 0);
    assert.equal(request.decode(request.encode(request.create({ refresh: true })).finish()).refresh, true);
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
        newPoint: 60, scoreDelta: -6, newRank: 1030,
    });
    assert.equal(battleResultOf(result.battleType, null).rankMatch, undefined);
    assert.deepEqual(buildZCBattleReturnParams({ battleType: ZC_BATTLE_TYPE_RANK_MATCH, pveContext: null }), {
        initialTab: MainTab.Challenge, reopenRankMatch: true,
    });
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
    assert.match(latest().status, /本地预览/);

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
});
