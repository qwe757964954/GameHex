/**
 * 2026-12-17 用户：「其他已通过的关卡不展示气泡，只展示最新一个已通过的气泡，
 * 以及还未通过的关卡的气泡」。
 *
 * 判据分两层：
 * ① 最新已通过关卡 = 主线 stage/boss 里 `isAreaPassed` 且关卡序号最大的一关；
 * ② `stationRenderOf` 对「已通过且不是最新」的关卡不写编号气泡文案；
 *    未通过的关卡（含预告）照旧显示；最新已通过关卡保留蓝色气泡。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { territoryLatestPassedStageLevelId } from '../assets/script/app/territory/model/TerritoryLevelBubble';
import { stationRenderWithProjection } from './helpers/territory-map-view-sandbox';

const BLUE_FRAME = { name: 'frame_03' };
const RED_FRAME = { name: 'frame_02' };

function siteOf(cellId: number, type = 'stage', buildingId = '69003') {
    return {
        cellId, type, configId: String(10000 + cellId), buildingId,
        footprint: [cellId], unlock: { silverCost: 35, staminaCost: 1, requiredCells: [] },
    };
}

function stageOf(levelId: number, stage: number) {
    return { levelId, stage, chapterId: 2, isBoss: false };
}

test('最新已通过关卡：按关卡序号取最大；没通过返回 0；关闭格 / 非主线站点不算', () => {
    const sites = [
        siteOf(328), siteOf(213), siteOf(214),
        siteOf(900, 'asyncPvp'), siteOf(901, 'patrolChest'),
    ];
    const stageByCell = new Map([
        [328, stageOf(20001, 1)], [213, stageOf(20002, 2)], [214, stageOf(20003, 3)],
        [900, stageOf(90001, 20)], [901, stageOf(90002, 21)],
    ]);
    const progress = (passed: number[], disabled: number[] = []) => ({
        isAreaPassed: (cellId: number) => passed.includes(cellId),
        isDisabled: (cellId: number) => disabled.includes(cellId),
    });
    assert.equal(territoryLatestPassedStageLevelId(sites, stageByCell, progress([328, 213])), 20002,
        '1-1 / 1-2 通过 ⇒ 最新是 1-2');
    assert.equal(territoryLatestPassedStageLevelId(sites, stageByCell, progress([328, 213, 214])), 20003);
    assert.equal(territoryLatestPassedStageLevelId(sites, stageByCell, progress([])), 0, '还没通关 ⇒ 0');
    assert.equal(territoryLatestPassedStageLevelId(sites, stageByCell, progress([328, 213, 214], [214])), 20002,
        '被关闭的 1-3 不算');
    assert.equal(territoryLatestPassedStageLevelId(sites.slice(3), stageByCell, progress([900, 901])), 0,
        '异步据点 / 巡逻宝箱不进主线关卡链');
    assert.equal(territoryLatestPassedStageLevelId(undefined, stageByCell, progress([213])), 0);
    assert.equal(territoryLatestPassedStageLevelId(sites, undefined, progress([213])), 0);
});

function renderPassedOrPending(opts: {
    levelId: number; stage: number; passed: boolean; unlocked: boolean;
    latestPassedLevelId: number; type?: string; preview?: boolean;
}): Record<string, any> {
    const site = siteOf(213, opts.type ?? 'stage');
    const input = {
        stageByCell: new Map([[213, stageOf(opts.levelId, opts.stage)]]),
        art: {
            randomSilverIcon: {}, chestIcon: null,
            buildFrames: new Map([[69003, { originalSize: { width: 128, height: 128 } }]]),
            levelBubbleFrame: BLUE_FRAME, levelBubblePendingFrame: RED_FRAME,
        },
        previewCells: opts.preview ? [213] : [],
        siteOpenableCells: [213],
        pendingFixedResourceCells: [],
        map: { sites: [] },
        progress: {
            isCellUnlocked: () => opts.unlocked,
            isOwned: () => false,
            isAreaPassed: () => opts.passed,
        },
    };
    return stationRenderWithProjection()(site, input, null, undefined, opts.latestPassedLevelId) as Record<string, any>;
}

test('已通过的旧关卡收起编号气泡；最新已通过关卡保留蓝色气泡', () => {
    const old = renderPassedOrPending({
        levelId: 20001, stage: 1, passed: true, unlocked: true, latestPassedLevelId: 20002,
    });
    assert.equal(old.levelBubble, undefined, '更早的已通过关卡不展示气泡');
    assert.equal(old.levelBubbleFrame, BLUE_FRAME, '底图帧保留（视图按文案为空收起整颗气泡）');
    const latest = renderPassedOrPending({
        levelId: 20002, stage: 2, passed: true, unlocked: true, latestPassedLevelId: 20002,
    });
    assert.equal(latest.levelBubble, '2-2', '最新已通过关卡保留编号气泡');
    assert.equal(latest.levelBubbleFrame, BLUE_FRAME);
});

test('未通过关卡（已解锁 / 预告红色气泡）照旧显示，不受最新已通过影响', () => {
    const unlocked = renderPassedOrPending({
        levelId: 20003, stage: 3, passed: false, unlocked: true, latestPassedLevelId: 20002,
    });
    assert.equal(unlocked.levelBubble, '2-3');
    assert.equal(unlocked.levelBubbleFrame, RED_FRAME);
    const preview = renderPassedOrPending({
        levelId: 20003, stage: 3, passed: false, unlocked: false, latestPassedLevelId: 20002, preview: true,
    });
    assert.equal(preview.levelBubble, '2-3', '预告中的未通过关卡仍有红色编号气泡');
    assert.equal(preview.levelBubbleFrame, RED_FRAME);
});

test('接线：syncStations 每轮算一次最新已通过 levelId 并透传给 stationRenderOf', () => {
    const mapView = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
    assert.match(mapView, /territoryLatestPassedStageLevelId\(\s*input\.map\.sites, input\.stageByCell, input\.progress,?\s*\)/,
        '要在 syncStations 统一算一次（不逐格重扫）');
    assert.match(mapView, /stationRenderOf\(site, input, chestHintCell, mutedCells, latestPassedStageLevelId\)/,
        '最新已通过 levelId 必须传给站点渲染');
    const presentation = readFileSync('assets/script/app/territory/view/TerritoryStationPresentation.ts', 'utf8');
    assert.match(presentation, /hidePassedStageBubble = !isAsyncPvp && claimed && latestPassedStageLevelId > 0/,
        '只隐藏主线已通过且不是最新的关卡气泡');
    assert.match(presentation, /levelBubble: pvpClearBadge \|\| hidePassedStageBubble\s*\? undefined : territoryLevelBubbleText\(site, stage\)/);
});
