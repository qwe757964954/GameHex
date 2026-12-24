import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import {
    CHAPTER_COLLECT_ANIM,
    ChapterCollectAnimPhase,
    ChapterCollectFlightPhase,
    ChapterCollectTierState,
    buildChapterCollectFlightPath,
    buildTerritoryChapterCollectProgress,
    chapterCollectAnimTotalSeconds,
    computeChapterCollectSegmentedRatio,
    computeChapterCollectTarget,
    readChapterNameCollectRow,
    resolveChapterCollectFlightSpacing,
    resolveNewlyReachedCollectTier,
    sampleChapterCollectAnim,
    sampleChapterCollectArrivalBounce,
    sampleChapterCollectFlight,
    sampleChapterCollectIconShake,
    sampleChapterCollectPlateFlash,
    writeChapterCollectTrailQuads,
    type IChapterCollectTrailQuad,
    type IChapterCollectRewardConfig,
} from '../assets/script/app/territory/model/TerritoryChapterCollectProgress';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { TerritoryModel } from '../assets/script/app/territory/application/TerritoryModel';
import {
    TerritoryIntent,
    TerritoryModelOutput,
    TerritoryUiEvent,
    TerritoryViewCommand,
    TerritoryViewEvent,
    type ITerritoryCommandEvent,
    type ITerritoryRenderEvent,
} from '../assets/script/app/territory/application/TerritoryEvents';
import { TerritoryRequestStatus } from '../assets/script/app/territory/model/TerritoryRequestStatus';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { buildTerritoryViewState, isTerritoryChestActionable } from '../assets/script/app/territory/application/TerritoryViewState';
import { TERRITORY_TEXTS } from '../assets/script/app/territory/model/TerritoryTexts';
import { isTerritoryBattleSite } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { GuideEvent, GuideOutput, isGuideEventStepPlayed, reportGuideComplete, requestGuideEventStep } from '../assets/script/app/guide/application/GuideEvents';
import { BOSS_10005_LEVEL_ID, BOSS_10005_PRE_DIALOG, BOSS_10005_PRE_STEP } from '../assets/script/app/guide/model/GuideBoss10005Config';
import { guideClickTrace, guideClickTraceOnce } from '../assets/script/app/guide/application/GuideClickProbe';
import { loadTsModule } from './helpers/cc-sandbox';
import { TerritorySaveStore } from '../assets/script/app/territory/model/TerritorySaveStore';
import { TERRITORY_BATTLE_STATUS } from '../assets/script/app/territory/model/TerritoryBattleStatus';
import { createControllerContext } from './helpers/controller-context';
import {
    asyncRepeatMap,
    asyncRepeatStage,
    bundle,
    createFakeGateway,
    createFakeLoader,
    createFakeStore,
    createHarness,
    flush,
    mapJson,
} from './helpers/territory-presenter-fixture';

function createMemoryStore() {
    const data = new Map<string, string>();
    return new TerritorySaveStore({ roleId: '1', serverId: '1' }, {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { data.set(key, value); },
        removeItem: (key: string) => { data.delete(key); },
    });
}

type TerritoryControllerCtor = typeof import('../assets/script/app/territory/application/TerritoryController')['TerritoryController'];

const { exports: controllerExports } = loadTsModule<{ TerritoryController: TerritoryControllerCtor }>(
    'assets/script/app/territory/application/TerritoryController.ts', {
        modules: {
            '/ControllerBase': { ControllerBase },
            '/GuideEvents': { GuideEvent, GuideOutput, isGuideEventStepPlayed, reportGuideComplete, requestGuideEventStep },
            '/GuideBoss10005Config': { BOSS_10005_LEVEL_ID, BOSS_10005_PRE_DIALOG, BOSS_10005_PRE_STEP },
            '/GuideClickProbe': { guideClickTrace, guideClickTraceOnce },
            '/GameNet': { GameNet: { instance: { addEvent() {}, removeCaller() {} } } },
            '/EventMgr': { EventMgr },
            '/TerritoryEvents': { TerritoryIntent, TerritoryModelOutput, TerritoryUiEvent, TerritoryViewCommand, TerritoryViewEvent },
            '/TerritoryViewState': { buildTerritoryViewState, isTerritoryChestActionable },
            '/TerritoryTexts': { TERRITORY_TEXTS },
            '/TerritoryMapConfig': { isTerritoryBattleSite },
        },
    },
);
const TerritoryController = controllerExports.TerritoryController;

const DEFAULT_TIERS: readonly IChapterCollectRewardConfig[] = [
    { process: 20, rewardId: 18011, rewardNum: 3 },
    { process: 45, rewardId: 18012, rewardNum: 3 },
    { process: 70, rewardId: 18013, rewardNum: 3 },
    { process: 95, rewardId: 18014, rewardNum: 3 },
];

test('分母按 ceil(N * process / 100) 向上取整（核对文档 7 章表）', () => {
    assert.deepEqual(
        DEFAULT_TIERS.map((t) => computeChapterCollectTarget(261, t.process)),
        [53, 118, 183, 248],
    );
    assert.deepEqual(
        DEFAULT_TIERS.map((t) => computeChapterCollectTarget(264, t.process)),
        [53, 119, 185, 251],
    );
    assert.deepEqual(
        DEFAULT_TIERS.map((t) => computeChapterCollectTarget(304, t.process)),
        [61, 137, 213, 289],
    );
    assert.deepEqual(
        DEFAULT_TIERS.map((t) => computeChapterCollectTarget(171, t.process)),
        [35, 77, 120, 163],
    );
});

test('收起态按达成宝箱数显示，红点仅标识可领取档位', () => {
    const step0 = buildTerritoryChapterCollectProgress({
        chapterId: 1,
        chapterTitle: '第一章',
        chapterName: '枯菌穹顶',
        totalCells: 100,
        passedCells: 10,
        configs: DEFAULT_TIERS,
        claimedIndexes: [],
    });
    assert.equal(step0.valid, true);
    assert.equal(step0.displayTitle, '第一章 枯菌穹顶');
    assert.equal(step0.hasClaimable, false);
    assert.equal(step0.lowestClaimableTier, null);
    assert.equal(step0.collapsedNumerator, 0);
    assert.equal(step0.collapsedDenominator, 4);
    assert.equal(step0.collapsedRatio, 0);

    const step1 = buildTerritoryChapterCollectProgress({
        chapterId: 1,
        chapterTitle: '第一章',
        chapterName: '枯菌穹顶',
        totalCells: 100,
        passedCells: 20,
        configs: DEFAULT_TIERS,
        claimedIndexes: [],
    });
    assert.equal(step1.hasClaimable, true);
    assert.deepEqual(step1.claimableIndexes, [1]);
    assert.equal(step1.lowestClaimableTier?.index, 1);
    assert.equal(step1.collapsedNumerator, 1);
    assert.equal(step1.collapsedDenominator, 4);
    assert.equal(step1.collapsedRatio, 0.25);
    assert.equal(step1.tiers[0].state, ChapterCollectTierState.Claimable);
    assert.equal(step1.tiers[1].state, ChapterCollectTierState.Unreached);

    const multi = buildTerritoryChapterCollectProgress({
        chapterId: 1,
        totalCells: 100,
        passedCells: 50,
        configs: DEFAULT_TIERS,
        claimedIndexes: [],
    });
    assert.deepEqual(multi.claimableIndexes, [1, 2]);
    assert.equal(multi.lowestClaimableTier?.index, 1);
    assert.equal(multi.collapsedRatio, 0.5);
    assert.equal(multi.completionRatio, 0.5);
    assert.equal(multi.expandedNumerator, 50, '待领奖时也显示全部已通关格数');
    assert.equal(multi.expandedRatio, 1);

    // 全档达标但末档未领：红点亮，收起态展示满态
    const lastPending = buildTerritoryChapterCollectProgress({
        chapterId: 1,
        totalCells: 100,
        passedCells: 100,
        configs: DEFAULT_TIERS,
        claimedIndexes: [1, 2, 3],
    });
    assert.equal(lastPending.hasClaimable, true);
    assert.equal(lastPending.allClaimed, false);
    assert.equal(lastPending.collapsedNumerator, 4);
    assert.equal(lastPending.collapsedRatio, 1);

    // 全领后保留满格，清除红点。
    const allDone = buildTerritoryChapterCollectProgress({
        chapterId: 1,
        totalCells: 100,
        passedCells: 100,
        configs: DEFAULT_TIERS,
        claimedIndexes: [1, 2, 3, 4],
    });
    assert.equal(allDone.valid, true);
    assert.equal(allDone.allClaimed, true);
    assert.equal(allDone.hasClaimable, false);
    assert.equal(allDone.collapsedRatio, 1);
});

test('一次跨多档只返回最低未领取新达标档位（§7.4）', () => {
    const state = buildTerritoryChapterCollectProgress({
        chapterId: 1,
        totalCells: 100,
        passedCells: 75,
        configs: DEFAULT_TIERS,
        claimedIndexes: [1],
    });
    const newly = resolveNewlyReachedCollectTier(15, 75, state.tiers, state.claimedIndexes);
    assert.equal(newly?.index, 2, '第 1 档已领应跳过，跨第 2/3 档只展开最低的第 2 档');
    assert.equal(resolveNewlyReachedCollectTier(75, 75, state.tiers, []), null);
});

test('非法配置兜底不崩溃、不除零（§10）', () => {
    const cases = [
        { totalCells: 0, configs: DEFAULT_TIERS },
        { totalCells: 100, configs: [] },
        { totalCells: 100, configs: [{ process: 0, rewardId: 1, rewardNum: 1 }] },
        { totalCells: 100, configs: [{ process: 120, rewardId: 1, rewardNum: 1 }] },
        { totalCells: 100, configs: [{ process: 40, rewardId: 1, rewardNum: 1 }, { process: 40, rewardId: 1, rewardNum: 1 }] },
        { totalCells: 100, configs: [{ process: 50, rewardId: 1, rewardNum: 1 }, { process: 30, rewardId: 1, rewardNum: 1 }] },
    ];
    for (const item of cases) {
        const res = buildTerritoryChapterCollectProgress({
            chapterId: 1,
            totalCells: item.totalCells,
            passedCells: 50,
            configs: item.configs,
            claimedIndexes: [],
        });
        assert.equal(res.valid, false);
        assert.equal(res.hasClaimable, false);
        assert.equal(res.collapsedRatio, 0);
    }
});

test('展开/停留 2.5s/收回时间轴与飞行缩放纯函数', () => {
    assert.equal(CHAPTER_COLLECT_ANIM.holdSeconds, 2.5);
    assert.equal(chapterCollectAnimTotalSeconds(), 3.05);

    const start = sampleChapterCollectAnim(0);
    assert.equal(start.phase, ChapterCollectAnimPhase.Expanding);
    assert.equal(start.plateScaleX, 0);
    assert.equal(start.iconScale, 1);

    const hold = sampleChapterCollectAnim(0.5);
    assert.equal(hold.phase, ChapterCollectAnimPhase.Holding);
    assert.equal(hold.plateScaleX, 1);
    assert.equal(hold.iconScale, CHAPTER_COLLECT_ANIM.iconMaxScale);
    assert.equal(hold.smallBarOpacity, 0);

    const collapsing = sampleChapterCollectAnim(CHAPTER_COLLECT_ANIM.expandSeconds + CHAPTER_COLLECT_ANIM.holdSeconds + 0.1);
    assert.equal(collapsing.phase, ChapterCollectAnimPhase.Collapsing);
    assert.ok(collapsing.plateScaleX > 0 && collapsing.plateScaleX < 1);

    const done = sampleChapterCollectAnim(chapterCollectAnimTotalSeconds() + 0.01);
    assert.equal(done.phase, ChapterCollectAnimPhase.Collapsed);
    assert.equal(done.done, true);
    assert.equal(done.plateScaleX, 0);
    assert.equal(done.iconScale, 1);

    assert.ok(resolveChapterCollectFlightSpacing(30) < CHAPTER_COLLECT_ANIM.flightIntervalSeconds);
    assert.equal(sampleChapterCollectArrivalBounce(0.075).scale, CHAPTER_COLLECT_ANIM.arrivalBounceMaxScale);
    assert.equal(sampleChapterCollectArrivalBounce(0.2).done, true);
});

test('★飞入轨迹：炸飞 100px/0.1s → 5px/0.1s，再 660px/s 沿贝塞尔弧线匀速飞向入口', () => {
    const path = buildChapterCollectFlightPath({ startX: 260, startY: -320, endX: -295, endY: -113 });
    assert.equal(CHAPTER_COLLECT_ANIM.burstFastPx, 100);
    assert.equal(CHAPTER_COLLECT_ANIM.burstSlowPx, 5);
    assert.equal(CHAPTER_COLLECT_ANIM.cruiseSpeedPxPerSecond, 660, '巡航速度 = 原 300px/s × 2.2');
    assert.equal(path.burstSeconds, 0.2);
    assert.ok(path.arcLength > 0, '巡航段应有弧长');
    assert.ok(Math.abs(path.cruiseSeconds - path.arcLength / 660) < 1e-9, '巡航时长 = 弧长 / 660px/s');
    assert.ok(Math.abs(path.totalSeconds - (0.2 + path.arcLength / 660)) < 1e-9);

    const at0 = sampleChapterCollectFlight(path, 0);
    assert.equal(at0.phase, ChapterCollectFlightPhase.BurstFast);
    assert.equal(at0.x, path.startX);
    assert.equal(at0.y, path.startY);
    assert.equal(at0.scale, 1);

    const atFast = sampleChapterCollectFlight(path, 0.1);
    assert.equal(atFast.phase, ChapterCollectFlightPhase.BurstSlow);
    assert.ok(Math.abs(Math.hypot(atFast.x - path.startX, atFast.y - path.startY) - 100) < 1e-6,
        '前 0.1s 炸飞 100px');

    const atBurstEnd = sampleChapterCollectFlight(path, 0.2);
    assert.equal(atBurstEnd.phase, ChapterCollectFlightPhase.Cruise);
    assert.ok(Math.abs(atBurstEnd.distance - 105) < 1e-6, '第 2 个 0.1s 只缓行 5px');

    // 巡航段全程 660px/s 匀速（沿弧长等距）
    const cruiseStart = 0.2;
    const a = sampleChapterCollectFlight(path, cruiseStart + 0.3);
    const b = sampleChapterCollectFlight(path, cruiseStart + 0.5);
    assert.equal(a.phase, ChapterCollectFlightPhase.Cruise);
    assert.ok(Math.abs((b.distance - a.distance) - 0.2 * 660) < 0.05, '0.2s 推进 132px 弧长');

    // 轨迹是弧线而非直线：巡航中点偏离 burstEnd→终点的弦
    const mid = sampleChapterCollectFlight(path, cruiseStart + path.cruiseSeconds * 0.5);
    const chordX = path.endX - path.burstEndX;
    const chordY = path.endY - path.burstEndY;
    const chordLen = Math.hypot(chordX, chordY);
    const offset = Math.abs(chordX * (mid.y - path.burstEndY) - chordY * (mid.x - path.burstEndX)) / chordLen;
    assert.ok(offset > 0.5, '贝塞尔弧线明显偏离直线');

    // 终点与到达态
    const done = sampleChapterCollectFlight(path, path.totalSeconds);
    assert.equal(done.phase, ChapterCollectFlightPhase.Done);
    assert.equal(done.done, true);
    assert.equal(done.x, path.endX);
    assert.equal(done.y, path.endY);
    assert.equal(done.scale, CHAPTER_COLLECT_ANIM.flightEndScale);

    // 起点距终点不足 105px 时炸飞位移等比缩短，不越过终点
    const near = buildChapterCollectFlightPath({ startX: 0, startY: 0, endX: 0, endY: -50 });
    assert.ok(Math.abs(near.burstFastPx + near.burstSlowPx - 50) < 1e-9);
    assert.ok(Math.abs(near.burstEndX) < 1e-9);
    assert.ok(Math.abs(near.burstEndY + 50) < 1e-9);
    assert.equal(sampleChapterCollectFlight(near, near.totalSeconds).done, true);
});

test('★白色三角拖尾：整体放大 2 倍宽、长度 3 倍（9 段、根半宽 14px、离头 16px、末段 48%）', () => {
    const path = buildChapterCollectFlightPath({ startX: 260, startY: -320, endX: -295, endY: -113 });
    const out: IChapterCollectTrailQuad[] = [];
    assert.equal(writeChapterCollectTrailQuads(path, 0, out), 0, '起飞前不产生拖尾');
    const elapsed = path.totalSeconds * 0.8;
    const count = writeChapterCollectTrailQuads(path, elapsed, out);
    assert.equal(count, CHAPTER_COLLECT_ANIM.trailSegments, '拖尾段数 = 配置段数');
    assert.equal(CHAPTER_COLLECT_ANIM.trailSpanRatio, 0.48, '长度取旧版 16% 的 3 倍');
    assert.equal(CHAPTER_COLLECT_ANIM.trailRootHalfWidthPx, 14, '宽度取旧版 7px 的 2 倍');
    assert.equal(CHAPTER_COLLECT_ANIM.trailGapPx, 16, '离头间隙取旧版 8px 的 2 倍');
    const head = sampleChapterCollectFlight(path, elapsed);
    // 第 1 段根部位于头部后方 8px（离头空隙），方向沿运动反方向
    const rootX = (out[0].ax + out[0].dx) / 2;
    const rootY = (out[0].ay + out[0].dy) / 2;
    const rootGap = Math.hypot(rootX - head.x, rootY - head.y);
    assert.ok(Math.abs(rootGap - CHAPTER_COLLECT_ANIM.trailGapPx) < 1e-3, '拖尾根部离头 16px');
    // 根宽 28px，逐段收窄，末段尾端收成尖
    const widthOf = (q: IChapterCollectTrailQuad, atHeadEnd: boolean): number => {
        const ax = atHeadEnd ? q.bx : q.ax;
        const ay = atHeadEnd ? q.by : q.ay;
        const dx = atHeadEnd ? q.cx : q.dx;
        const dy = atHeadEnd ? q.cy : q.dy;
        return Math.hypot(ax - dx, ay - dy);
    };
    assert.ok(Math.abs(widthOf(out[0], false) - CHAPTER_COLLECT_ANIM.trailRootHalfWidthPx * 2) < 1e-3);
    assert.ok(widthOf(out[0], true) > widthOf(out[1], true), '逐段收窄');
    const last = count - 1;
    assert.ok(widthOf(out[last], true) < 1e-3, '尾端收成尖端');
    assert.ok(out[0].alpha > out[1].alpha && out[1].alpha > out[last].alpha, '透明度向尾端衰减');
    assert.ok(out[0].alpha <= CHAPTER_COLLECT_ANIM.trailAlpha + 1e-9);
});

test('★到达反馈：底框亮起闪烁 1 次 + icon 收集抖动', () => {
    assert.equal(sampleChapterCollectPlateFlash(0).intensity, 0);
    const peak = sampleChapterCollectPlateFlash(CHAPTER_COLLECT_ANIM.plateFlashSeconds * 0.4);
    assert.equal(peak.intensity, 1, '闪烁峰值');
    assert.equal(peak.done, false);
    const finished = sampleChapterCollectPlateFlash(CHAPTER_COLLECT_ANIM.plateFlashSeconds);
    assert.equal(finished.done, true);
    assert.equal(finished.intensity, 0);

    const shake0 = sampleChapterCollectIconShake(0);
    assert.equal(shake0.offsetX, 0);
    assert.equal(shake0.angleDeg, 0);
    const shakeMid = sampleChapterCollectIconShake(0.05);
    assert.ok(shakeMid.offsetX !== 0 || shakeMid.angleDeg !== 0, '抖动期间非零');
    assert.ok(Math.abs(shakeMid.offsetX) <= CHAPTER_COLLECT_ANIM.iconShakeOffsetPx);
    assert.ok(Math.abs(shakeMid.angleDeg) <= CHAPTER_COLLECT_ANIM.iconShakeAngleDeg);
    const shakeDone = sampleChapterCollectIconShake(CHAPTER_COLLECT_ANIM.iconShakeSeconds);
    assert.equal(shakeDone.done, true);
    assert.equal(shakeDone.offsetX, 0);
    assert.equal(shakeDone.angleDeg, 0);
});

test('ChapterCollectEntryView：飞入走新路径模型，到达触发底框闪烁/icon 抖动/进度 +1', () => {
    const src = readFileSync('assets/script/app/territory/view/ChapterCollectEntryView.ts', 'utf8').replace(/\r\n/g, '\n');
    assert.match(src, /buildChapterCollectFlightPath\(\{/, '飞入节点必须按几何构建炸飞 + 贝塞尔路径');
    assert.match(src, /sampleChapterCollectFlight\(flight\.path, elapsedSeconds\)/, '逐帧按路径采样');
    assert.match(src, /writeChapterCollectTrailQuads\(path, elapsedSeconds, this\.trailQuads\)/, '白色三角拖尾按同一路径生成四边形');
    assert.match(src, /addComponent\(Graphics\)/, '飞行节点自带 Graphics 画白拖尾');
    assert.match(src, /this\.trailColor\.set\(255, 255, 255,/, '拖尾为白色');
    assert.match(src, /sampleChapterCollectPlateFlash\(/, '到达播放底框闪烁');
    assert.match(src, /sampleChapterCollectIconShake\(/, '到达播放 icon 收集抖动');
    assert.match(src, /this\.flashStartedAtMs = nowMs;/);
    assert.match(src, /this\.shakeStartedAtMs = nowMs;/);
    assert.match(src, /this\.displayPassed = nextPassed;/);
});

test('分段比例与 chapterName 解析', () => {
    const row = readChapterNameCollectRow([
        { chapterId: 1, chapterTitle: '第一章', chapterName: '枯菌穹顶', chapterCollectReward: DEFAULT_TIERS },
    ], 1);
    assert.equal(row?.chapterTitle, '第一章');
    assert.equal(row?.chapterCollectReward.length, 4);

    const state = buildTerritoryChapterCollectProgress({
        chapterId: 1,
        totalCells: 100,
        passedCells: 20,
        configs: DEFAULT_TIERS,
        claimedIndexes: [],
    });
    assert.equal(computeChapterCollectSegmentedRatio(20, state.tiers), 0.25);
    assert.equal(computeChapterCollectSegmentedRatio(95, state.tiers), 1);
});

test('Model + Controller：增量 passCells 派发飞入命令，快照不触发；点击领奖更新红点与防连点', async () => {
    const mapJson = {
        version: 1,
        mapKind: 'territoryChapter',
        id: 'collect-map',
        chapterId: 1,
        name: '枯菌穹顶',
        rows: 4,
        columns: 4,
        startCellId: 0,
        background: '',
        defaults: { silverCost: 0, staminaCost: 0, exploreSeconds: 0, combatPower: 0 },
        sites: [
            { id: 's1', cellId: 1, type: 'stage', configId: '101', footprint: [1], unlock: {} },
            { id: 's2', cellId: 2, type: 'stage', configId: '102', footprint: [2], unlock: {} },
            { id: 's3', cellId: 3, type: 'stage', configId: '103', footprint: [3], unlock: {} },
            { id: 's4', cellId: 4, type: 'stage', configId: '104', footprint: [4], unlock: {} },
            { id: 's5', cellId: 5, type: 'stage', configId: '105', footprint: [5], unlock: {} },
        ],
    };
    const progress = new TerritoryProgress(configureTerritoryMap(mapJson));
    assert.equal(progress.markServerCellPassed(1), true);
    assert.equal(progress.markServerCellPassed(1), false, '同格重复确认不重复计数');
    assert.equal(progress.serverPassedCellCount, 1);

    const claimedCalls: Array<{ chapter: number; index: number }> = [];
    const shownGoods: unknown[][] = [];
    let claimResolver: ((value: { index: number; goods: readonly unknown[] } | null) => void) | null = null;

    const model = new TerritoryModel({
        loader: {
            load: async () => ({
                mapJson,
                campaign: {
                    stages: [],
                    playerCardCount: 0,
                    idleRewardMaxHours: 12,
                    levelAutoStart: false,
                    patrolLevelIdByBattleId: new Map(),
                    monsterBoxGroups: new Map(),
                    chapterCollect: {
                        chapterId: 1,
                        chapterTitle: '第一章',
                        chapterName: '枯菌穹顶',
                        chapterCollectReward: DEFAULT_TIERS,
                    },
                },
                art: {} as never,
            }),
        },
        gateway: {
            fetchChapterCells: async () => ({ ok: true, state: { levelChapter: 1, unlockCells: [1, 2], passCells: [] } }),
            sendUnlockCell: () => TerritoryRequestStatus.Ok,
            sendPassCell: () => TerritoryRequestStatus.Ok,
            startBattle: async () => ({ ok: false, reason: TerritoryRequestStatus.failed }),
            sendIdleReward: () => TerritoryRequestStatus.Ok,
            sendSweep: () => TerritoryRequestStatus.Ok,
            sendUpMonsterBoxLv: () => TerritoryRequestStatus.Ok,
            clear: () => {},
        },
        store: createMemoryStore(),
        walletSeed: () => ({ silver: 100, stamina: 100 }),
        readServerWallet: () => ({ silver: 100, stamina: 100 }),
        availableChapters: [1],
        selectedChapter: 1,
    });

    const renders: ITerritoryRenderEvent['state'][] = [];
    const commands: ITerritoryCommandEvent['command'][] = [];
    const onRender = (e: ITerritoryRenderEvent): void => { renders.push(e.state); };
    const onCommand = (e: ITerritoryCommandEvent): void => { commands.push(e.command); };
    const listenerHost = {};
    EventMgr.instance.on(TerritoryViewEvent.Render, onRender, listenerHost);
    EventMgr.instance.on(TerritoryViewEvent.Command, onCommand, listenerHost);

    const controller = new TerritoryController(model, {
        context: createControllerContext(),
        roleCache: { subscribe: () => () => {} },
        cells: {} as never,
        schedule: () => () => {},
        chapterTitleRewards: {
            fetchClaimedIndexes: async () => [],
            claim: (chapter, index) => new Promise((resolve) => {
                claimedCalls.push({ chapter, index });
                claimResolver = resolve;
            }),
        },
        showClaimedRewards: (goods) => { shownGoods.push([...goods]); },
    });

    try {
        controller.start();
        await new Promise((r) => setTimeout(r, 20));
        // 首次全量快照不应触发 CellsPassed 命令
        assert.equal(commands.some((c) => c.kind === TerritoryViewCommand.CellsPassed), false);

        // 广播通过第 1 格（N=5，20% 门槛=1）→ 触发一次飞入命令且红点亮起
        model.applyPassCellsBro(1, [1]);
        const passCmds = commands.filter((c) => c.kind === TerritoryViewCommand.CellsPassed);
        assert.equal(passCmds.length, 1);
        if (passCmds[0].kind === TerritoryViewCommand.CellsPassed) {
            assert.deepEqual(passCmds[0].cellIds, [1]);
        }
        // 重复推送同格不重发
        model.applyPassCellsBro(1, [1]);
        assert.equal(commands.filter((c) => c.kind === TerritoryViewCommand.CellsPassed).length, 1);

        const beforeClaim = renders[renders.length - 1];
        assert.equal(beforeClaim.collectProgress.hasClaimable, true);
        assert.equal(beforeClaim.collectProgress.lowestClaimableTier?.index, 1);

        // 连续点击两次领奖：在途期间防连点，只发一次请求
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.ClaimChapterCollectReward } });
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.ClaimChapterCollectReward } });
        assert.equal(claimedCalls.length, 1);
        assert.deepEqual(claimedCalls[0], { chapter: 1, index: 1 });

        claimResolver?.({ index: 1, goods: [{ resId: 18011, number: 3 }] });
        await new Promise((r) => setTimeout(r, 10));

        const afterClaim = renders[renders.length - 1];
        assert.deepEqual(afterClaim.collectProgress.claimedIndexes, [1]);
        assert.equal(afterClaim.collectProgress.hasClaimable, false);
        assert.equal(shownGoods.length, 1);

        // 外部弹窗（ChapterSelectPanel）领第 2 档后，领地收集状态同步更新
        EventMgr.instance.emit(TerritoryUiEvent.ChapterTitleRewardClaimed, { chapterId: 1, indexes: [2] });
        const afterExternal = renders[renders.length - 1];
        assert.deepEqual(afterExternal.collectProgress.claimedIndexes, [1, 2]);
    } finally {
        controller.dispose();
        EventMgr.instance.offTarget(listenerHost);
    }
});

test('Model + Controller：多档可领时一次领完该章全部可领奖励（串行、在途防连点、合并飘奖）', async () => {
    const mapJson = {
        version: 1,
        mapKind: 'territoryChapter',
        id: 'collect-all-map',
        chapterId: 1,
        name: '枯菌穹顶',
        rows: 4,
        columns: 4,
        startCellId: 0,
        background: '',
        defaults: { silverCost: 0, staminaCost: 0, exploreSeconds: 0, combatPower: 0 },
        sites: [1, 2, 3, 4, 5].map((cellId) => ({
            id: `s${cellId}`, cellId, type: 'stage', configId: `${100 + cellId}`, footprint: [cellId], unlock: {},
        })),
    };
    const claimedCalls: Array<{ chapter: number; index: number }> = [];
    const shownGoods: unknown[][] = [];
    const resolvers: Array<(value: { index: number; goods: readonly unknown[] } | null) => void> = [];
    const model = new TerritoryModel({
        loader: {
            load: async () => ({
                mapJson,
                campaign: {
                    stages: [],
                    playerCardCount: 0,
                    idleRewardMaxHours: 12,
                    levelAutoStart: false,
                    patrolLevelIdByBattleId: new Map(),
                    monsterBoxGroups: new Map(),
                    chapterCollect: {
                        chapterId: 1,
                        chapterTitle: '第一章',
                        chapterName: '枯菌穹顶',
                        chapterCollectReward: DEFAULT_TIERS,
                    },
                },
                art: {} as never,
            }),
        },
        gateway: {
            fetchChapterCells: async () => ({ ok: true, state: { levelChapter: 1, unlockCells: [1, 2, 3], passCells: [] } }),
            sendUnlockCell: () => TerritoryRequestStatus.Ok,
            sendPassCell: () => TerritoryRequestStatus.Ok,
            startBattle: async () => ({ ok: false, reason: TerritoryRequestStatus.failed }),
            sendIdleReward: () => TerritoryRequestStatus.Ok,
            sendSweep: () => TerritoryRequestStatus.Ok,
            sendUpMonsterBoxLv: () => TerritoryRequestStatus.Ok,
            clear: () => {},
        },
        store: createMemoryStore(),
        walletSeed: () => ({ silver: 100, stamina: 100 }),
        readServerWallet: () => ({ silver: 100, stamina: 100 }),
        availableChapters: [1],
        selectedChapter: 1,
    });

    const renders: ITerritoryRenderEvent['state'][] = [];
    const onRender = (e: ITerritoryRenderEvent): void => { renders.push(e.state); };
    const listenerHost = {};
    EventMgr.instance.on(TerritoryViewEvent.Render, onRender, listenerHost);

    const controller = new TerritoryController(model, {
        context: createControllerContext(),
        roleCache: { subscribe: () => () => {} },
        cells: {} as never,
        schedule: () => () => {},
        chapterTitleRewards: {
            fetchClaimedIndexes: async () => [],
            claim: (chapter, index) => new Promise((resolve) => {
                claimedCalls.push({ chapter, index });
                resolvers.push(resolve);
            }),
        },
        showClaimedRewards: (goods) => { shownGoods.push([...goods]); },
    });

    try {
        controller.start();
        await new Promise((r) => setTimeout(r, 20));
        // N=5：档位分母 ceil(5×20/45/70/95%) = 1/3/4/5；通过 3 格 ⇒ 第 1、2 档同时可领
        model.applyPassCellsBro(1, [1, 2, 3]);
        const before = renders[renders.length - 1];
        assert.deepEqual(before.collectProgress.claimableIndexes, [1, 2]);

        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.ClaimChapterCollectReward } });
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.ClaimChapterCollectReward } });
        assert.deepEqual(claimedCalls, [{ chapter: 1, index: 1 }], '第一档在途时防连点且不并发发第二档');

        resolvers[0]({ index: 1, goods: [{ resId: 18011, number: 3 }] });
        await new Promise((r) => setTimeout(r, 10));
        assert.deepEqual(claimedCalls, [{ chapter: 1, index: 1 }, { chapter: 1, index: 2 }], '第一档成功后串行领第二档');
        assert.deepEqual(renders[renders.length - 1].collectProgress.claimedIndexes, [1]);
        assert.equal(shownGoods.length, 0, '全部领完前不飘奖');

        resolvers[1]({ index: 2, goods: [{ resId: 18012, number: 1 }] });
        await new Promise((r) => setTimeout(r, 10));
        const after = renders[renders.length - 1];
        assert.deepEqual(after.collectProgress.claimedIndexes, [1, 2]);
        assert.equal(after.collectProgress.hasClaimable, false);
        assert.deepEqual(shownGoods, [[{ resId: 18011, number: 3 }, { resId: 18012, number: 1 }]],
            '两档奖励合并为一次飘奖展示');
    } finally {
        controller.dispose();
        EventMgr.instance.offTarget(listenerHost);
    }
});

test('ArenaRoot.prefab：TopHud/ChapterCollectEntry 装配完整且 ExpandPlate 左锚点 scaleX=0', () => {
    const data = JSON.parse(readFileSync('assets/resources/ui/main/ArenaRoot.prefab', 'utf8')) as Array<Record<string, any>>;
    const mainPage = data.find((o) => o && o.chapterCollectEntry !== undefined);
    assert.ok(mainPage?.chapterCollectEntry, 'MainPage 未绑定 chapterCollectEntry');
    const entryComp = data[mainPage.chapterCollectEntry.__id__];
    assert.ok(entryComp, 'ChapterCollectEntryView 组件缺失');
    const requiredFields = [
        'entryButton', 'collapsedBg', 'collapsedBgOpacity', 'iconNode',
        'smallProgressRoot', 'smallProgressOpacity', 'smallProgressFill', 'redDot',
        'expandPlateNode', 'expandContentOpacity', 'chapterTitleLabel',
        'expandTileIcon', 'expandProgressFill', 'expandProgressLabel', 'expandRewardIcon',
    ];
    for (const field of requiredFields) {
        assert.ok(entryComp[field]?.__id__ !== undefined, `ChapterCollectEntryView.${field} 未绑定`);
    }
    const button = data[entryComp.entryButton.__id__];
    assert.equal(button._transition, 0, '入口按钮 transition 必须为 NONE');
    assert.equal(button._target, null, '入口按钮 target 必须为 null');

    const plateNode = data[entryComp.expandPlateNode.__id__];
    assert.equal(plateNode._lscale.x, 0, 'ExpandPlate 初始 scaleX 必须为 0');
    const plateUi = plateNode._components
        .map((ref: { __id__: number }) => data[ref.__id__])
        .find((c: { __type__: string }) => c.__type__ === 'cc.UITransform');
    assert.equal(plateUi._anchorPoint.x, 0, 'ExpandPlate 锚点必须左对齐（anchorX=0）');
});

test('ArenaRoot.prefab：章节入口与成长基金位置互换，入口左对齐名片、顶边距名片底框 5px', () => {
    const data = JSON.parse(readFileSync('assets/resources/ui/main/ArenaRoot.prefab', 'utf8')) as Array<Record<string, any>>;
    const node = (name: string) => data.find((o) => o && o.__type__ === 'cc.Node' && o._name === name);
    const comp = (n: Record<string, any> | undefined, type: string) => (n?._components ?? [])
        .map((ref: { __id__: number }) => data[ref.__id__])
        .find((c: { __type__: string }) => c.__type__ === type);
    const chapter = node('ChapterCollectEntry');
    const fund = node('FundEntry');
    const bg = node('PlayerCardBg');
    assert.ok(chapter && fund && bg, '缺少章节入口 / 成长基金 / 名片底框节点');
    const chapterUi = comp(chapter, 'cc.UITransform');
    const bgUi = comp(bg, 'cc.UITransform');
    assert.ok(chapterUi && bgUi);
    const chapterTop = chapter._lpos.y + chapterUi._contentSize.height / 2;
    const bgBottom = bg._lpos.y - bgUi._contentSize.height / 2;
    assert.equal(bgBottom - chapterTop, 5, '章节入口顶边必须距离名片底框 5px');
    const chapterLeft = chapter._lpos.x - chapterUi._contentSize.width / 2;
    const bgLeft = bg._lpos.x - bgUi._contentSize.width / 2;
    assert.equal(chapterLeft, bgLeft, '章节入口左侧必须与名片左侧对齐');
    assert.ok(fund._lpos.y < chapter._lpos.y, '两者位置必须交换：章节入口在上、成长基金在下');
    assert.equal(fund._lpos.y, -256, '成长基金落到章节入口原来的纵向位置');
    const widget = comp(chapter, 'cc.Widget');
    assert.equal(widget._top, 131, 'Widget top 与节点位置一致（5px 口径）');
    assert.equal(widget._left, 19, 'Widget left 与名片左侧对齐一致');
});

test('随机格仅解锁不加进度，通关广播后飞入一次', async () => {
    const randomBundle = {
        ...bundle,
        mapJson: {
            ...mapJson,
            randomSites: { triggerSilver: 10, rewardPoolId: '2001', candidateCells: [4, 5], maxActive: 1 },
        },
    };
    const gateway = createFakeGateway({
        fetch: { ok: true, state: { levelChapter: 1, rewardState: 0, unlockCells: [], passCells: [] } },
    });
    gateway.gateway.unlockCell = async () => ({ ok: true, unlockedCellIds: [4, 5] });
    const h = createHarness({
        loader: createFakeLoader(randomBundle),
        gateway,
        store: createFakeStore({ silver: 500, stamina: 100 }),
    });
    const passed: number[][] = [];
    h.presenter.onOutput((event) => {
        if (event.kind === TerritoryModelOutput.CellsPassed) passed.push([...event.cellIds]);
    });
    h.presenter.start();
    await flush();
    const passedBefore = buildTerritoryViewState(h.presenter.state).collectProgress.passedCells;
    h.presenter.selectRandomResource(4);
    await flush();
    assert.deepEqual(passed, [], '仅解锁不触发通关反馈');
    assert.equal(h.presenter.state.progress?.isOwned(4), true);
    assert.equal(h.presenter.state.progress?.isOwned(5), true);
    const passedAfter = buildTerritoryViewState(h.presenter.state).collectProgress.passedCells;
    assert.equal(passedAfter, passedBefore);
    h.presenter.applyPassCellsBro(1, [4, 5, 4]);
    h.presenter.applyPassCellsBro(1, [4, 5]);
    assert.deepEqual(passed, [[4, 5]]);
    assert.equal(buildTerritoryViewState(h.presenter.state).collectProgress.passedCells, passedBefore + 2);
});

test('战斗/探索本地结算不提前加进度，服务端确认后飞入一次', async () => {
    const battle = {
        chapterId: 1,
        cellId: 372,
        levelId: 20001,
        status: TERRITORY_BATTLE_STATUS.Victory,
        startedAt: Date.now() - 1000,
        resolvedAt: Date.now(),
    };
    const gateway = createFakeGateway({
        fetch: {
            ok: true,
            state: { levelChapter: 1, rewardState: 0, unlockCells: [367, 372], passCells: [367] },
        },
    });
    const h = createHarness({
        loader: createFakeLoader({
            ...bundle,
            mapJson: asyncRepeatMap,
            campaign: { stages: [asyncRepeatStage], playerCardCount: 3, idleRewardMaxHours: 8, levelAutoStart: true },
        }),
        gateway,
        store: createFakeStore({ battle }),
    });
    const passed: number[][] = [];
    h.presenter.onOutput((event) => {
        if (event.kind === TerritoryModelOutput.CellsPassed) passed.push([...event.cellIds]);
    });
    h.presenter.start();
    await flush(20);
    h.presenter.fastTick(Date.now() + 24 * 3600 * 1000);
    assert.equal(h.presenter.state.progress?.isOwned(372), true, '探索结算后战斗格变为已通过');
    assert.deepEqual(passed, []);
    assert.equal(buildTerritoryViewState(h.presenter.state).collectProgress.passedCells, 1);
    h.presenter.applyPassCellsBro(1, [372]);
    h.presenter.applyPassCellsBro(1, [372]);
    assert.deepEqual(passed, [[372]]);
    assert.equal(buildTerritoryViewState(h.presenter.state).collectProgress.passedCells, 2);
});
