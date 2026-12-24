import { instantiate, Node, Prefab } from 'cc';
import { PREVIEW } from 'cc/env';
import * as protobufModule from 'protobufjs/minimal.js';
import { ResourceScope } from '../../core/asset/ResourceScope';
import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { CmdRankMatchReportType, CmdRankMatchTargetType } from '../generated/netProto/CmdInterface';
import { FEATURE_OPEN_TABLE } from '../main/MainFeatureAccess';
import { MainTab, MainTabTarget, mainTabTarget } from '../main/MainTabModel';
import { GameNet } from '../net/GameNet';
import { ScopedRequestStatus } from '../net/ScopedNetSender';
import type { ScopedRequestOutcome } from '../net/ScopedNetSender';
import type { RankMatchReader } from '../rankMatch/application/RankMatchRepository';
import { MainPageComposition } from './main/MainPageComposition';

export type RankMatchPreviewMode = 'sample' | 'offline' | 'locked';

export function readRankMatchPreviewMode(): RankMatchPreviewMode | null {
    if (!PREVIEW || typeof location === 'undefined') {
        return null;
    }
    if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
        return null;
    }
    const mode = new URLSearchParams(location.search).get('rankPreview');
    return mode === 'sample' || mode === 'offline' || mode === 'locked' ? mode : null;
}

export async function mountRankMatchPreview(
    context: IControllerContext, parent: Node, scope: ResourceScope, mode: RankMatchPreviewMode,
): Promise<void> {
    const target = mainTabTarget(MainTab.Challenge, new Set([MainTab.Challenge]));
    if (target?.kind !== MainTabTarget.Page) {
        throw new Error('挑战页预览资源未登记');
    }
    const [prefab] = await Promise.all([
        context.assets.load(target.path, Prefab, { bundle: target.bundle, scope }),
        context.configs.getTable(FEATURE_OPEN_TABLE),
        GameNet.instance.prepare(),
    ]);
    if (scope.disposed) {
        return;
    }
    const page = instantiate(prefab);
    scope.defer(() => page.destroy());
    const composition = new MainPageComposition(context, page, () => {}, undefined, mode !== 'locked');
    scope.defer(() => composition.dispose());
    page.setParent(parent);
    composition.start();
}

const SAMPLE_NAMES = ['青松', '长风', '石桥', '远山', '秋水', '松月', '白露', '晚晴', '云帆', '星河'];
const SAMPLE_AVATARS = [70024, 70023, 70001, 70005, 70026, 70009, 70017, 70003, 70007, 70022];
const SAMPLE_PLAYER = { name: '暴区Ⅲ', gradeId: 1006, point: 1460, rank: 28, avatar: 70027 };
/** 样例/离线预览下顶部战力胶囊展示的本地阵容战力（真实环境读 cardRepository）。 */
export const RANK_MATCH_PREVIEW_POWER = 21600;

function sampleLong(value: number): Long {
    // Creator 预览把 CommonJS 包放在默认导出下；声明只描述编解码需要的 Long 子集。
    const { default: protobuf = protobufModule } = protobufModule as typeof protobufModule & {
        default?: typeof protobufModule;
    };
    return protobuf.util.LongBits.fromNumber(value).toLong(true) as Long;
}

function sampleReply<T>(response: T): Promise<ScopedRequestOutcome<T>> {
    return Promise.resolve({ status: ScopedRequestStatus.Ok, response });
}

function sampleSeasonEndSec(): number {
    return Math.floor(Date.now() / 1000) + 5 * 86400 + 12 * 3600 + 600;
}

function sampleReportClockSec(hours: number, minutes: number): number {
    const date = new Date();
    date.setHours(hours, minutes, 0, 0);
    return Math.floor(date.getTime() / 1000);
}

function createSampleReader(): RankMatchReader {
    let batchVersion = 1;
    let freeRefreshLeft = 2;
    let offset = 0;

    const buildOpponents = (): CmdRankMatchListRspMsg => {
        const targets: CmdRankMatchTarget[] = [0, 1, 2].map(index => {
            const pick = (offset + index) % SAMPLE_NAMES.length;
            return {
                slot: index + 1,
                uid: String(pick + 1),
                type: CmdRankMatchTargetType.RANK_MATCH_TARGET_REAL,
                name: SAMPLE_NAMES[pick],
                avatar: sampleLong(SAMPLE_AVATARS[pick]),
                gradeId: 1004 + index,
                point: 1340 + index * 36,
                attack: sampleLong(8100 + index * 520),
                power: sampleLong(18600 + index * 730),
                expectScore: 18 + index,
                canChallenge: true,
            };
        });
        return {
            batchVersion,
            freeRefreshLeft,
            costRefresh: 30,
            challengeLeft: 3,
            targets,
        };
    };

    return {
        getInfo() {
            return sampleReply({
                info: {
                    point: SAMPLE_PLAYER.point,
                    rank: SAMPLE_PLAYER.rank,
                    gradeId: SAMPLE_PLAYER.gradeId,
                    seasonId: 1,
                    seasonEndTime: sampleLong(sampleSeasonEndSec()),
                    bestRank: 24,
                    unlocked: true,
                    winCount: 12,
                    loseCount: 6,
                    challengeLeft: 3,
                },
            });
        },
        getOpponents() {
            return sampleReply(buildOpponents());
        },
        refreshOpponents() {
            batchVersion += 1;
            freeRefreshLeft = Math.max(0, freeRefreshLeft - 1);
            offset = (offset + 3) % SAMPLE_NAMES.length;
            return sampleReply(buildOpponents());
        },
        getLeaderboard(showNum) {
            const limit = Number.isFinite(showNum) && showNum > 0 ? Math.floor(showNum) : 0;
            return sampleReply({
                myRank: {
                    uid: sampleLong(100),
                    name: SAMPLE_PLAYER.name,
                    avatar: sampleLong(SAMPLE_PLAYER.avatar),
                    gradeId: SAMPLE_PLAYER.gradeId,
                    point: SAMPLE_PLAYER.point,
                    rank: SAMPLE_PLAYER.rank,
                },
                rankList: SAMPLE_NAMES.slice(0, limit).map((name, index) => ({
                    uid: sampleLong(index + 1),
                    name,
                    avatar: sampleLong(SAMPLE_AVATARS[index]),
                    gradeId: 1021 - index,
                    point: 3800 - index * 85,
                    rank: index + 1,
                })),
            });
        },
        getReports(type, page, size) {
            const attack = type === CmdRankMatchReportType.RANK_MATCH_REPORT_ATTACK;
            const all: CmdRankMatchReport[] = attack
                ? [
                    {
                        reportId: 'atk-1', type, oppName: '青松', oppAvatar: sampleLong(70024), oppGradeId: 1005,
                        oppAttack: sampleLong(9800), result: 1, scoreDelta: 18, rankBefore: 31, rankAfter: 28,
                        createTime: sampleLong(sampleReportClockSec(12, 40)),
                    },
                    {
                        reportId: 'atk-2', type, oppName: '长风', oppAvatar: sampleLong(70023), oppGradeId: 1006,
                        oppAttack: sampleLong(10240), result: 0, scoreDelta: 0, rankBefore: 28, rankAfter: 28,
                        createTime: sampleLong(sampleReportClockSec(11, 25)),
                    },
                    {
                        reportId: 'atk-3', type, oppName: '石桥', oppAvatar: sampleLong(70001), oppGradeId: 1005,
                        oppAttack: sampleLong(9920), result: 1, scoreDelta: 18, rankBefore: 34, rankAfter: 31,
                        createTime: sampleLong(sampleReportClockSec(10, 7)),
                    },
                ]
                : [
                    {
                        reportId: 'def-1', type, oppName: '远山', oppAvatar: sampleLong(70005), oppGradeId: 1005,
                        oppAttack: sampleLong(9600), result: 1, scoreDelta: 12, rankBefore: 29, rankAfter: 28,
                        createTime: sampleLong(sampleReportClockSec(14, 15)),
                    },
                    {
                        reportId: 'def-2', type, oppName: '秋水', oppAvatar: sampleLong(70026), oppGradeId: 1006,
                        oppAttack: sampleLong(10400), result: 0, scoreDelta: 0, rankBefore: 28, rankAfter: 29,
                        createTime: sampleLong(sampleReportClockSec(9, 50)),
                    },
                ];
            const start = (page - 1) * size;
            return sampleReply({ reports: all.slice(start, start + size) });
        },
        getSeason() {
            const endSec = sampleSeasonEndSec();
            return sampleReply({
                info: {
                    seasonId: 1,
                    seasonEndTime: sampleLong(endSec),
                    lastSeasonRank: 42,
                    lastSeasonGradeId: 1004,
                    nextDailySettleTime: sampleLong(Math.floor(Date.now() / 1000) + 6 * 3600),
                },
            });
        },
        dispose() {},
    };
}

export const rankMatchSampleReader: RankMatchReader = createSampleReader();

const readOffline = async () => ({ status: ScopedRequestStatus.Offline } as const);
export const rankMatchOfflineReader: RankMatchReader = Object.freeze({
    getInfo: readOffline,
    getOpponents: readOffline,
    refreshOpponents: readOffline,
    getLeaderboard: readOffline,
    getReports: readOffline,
    getSeason: readOffline,
    dispose() {},
});
