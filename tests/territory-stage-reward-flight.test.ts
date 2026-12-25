import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
    TERRITORY_HERO_FLIGHT_SECONDS,
    TERRITORY_HERO_FLIGHT_STAGGER,
    TERRITORY_STAGE_REWARD_FLIGHT_SPEED_PX,
    territoryHeroFlightArriveAt,
    territoryHeroFlightFx,
    territoryHeroFlightSecondsAtSpeed,
    territoryHeroFlightTotalSeconds,
} from '../assets/script/app/territory/view/TerritoryHeroReward';
import { loadTerritoryMapViewClass } from './helpers/territory-map-view-sandbox';

const src = (path: string): string => readFileSync(path, 'utf8');
const body = (path: string): string => src(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

// ============================================================
// 2026-12-24：关卡首通奖励飞行（320px/s、全程 100% 不透明、引导/弹窗低优先级）
// ============================================================

test('速度 320px/s：单枚时长 = 距离 ÷ 320，错峰总时长与到达时刻按新时长算', () => {
    assert.equal(TERRITORY_STAGE_REWARD_FLIGHT_SPEED_PX, 320);
    assert.equal(territoryHeroFlightSecondsAtSpeed(320), 1);
    assert.equal(territoryHeroFlightSecondsAtSpeed(640), 2);
    assert.equal(territoryHeroFlightSecondsAtSpeed(960, 320), 3);
    // 距离 / 速度非法回退固定时长 0.62s
    assert.equal(territoryHeroFlightSecondsAtSpeed(0), TERRITORY_HERO_FLIGHT_SECONDS);
    assert.equal(territoryHeroFlightSecondsAtSpeed(NaN), TERRITORY_HERO_FLIGHT_SECONDS);
    assert.equal(territoryHeroFlightSecondsAtSpeed(-10), TERRITORY_HERO_FLIGHT_SECONDS);
    assert.equal(territoryHeroFlightSecondsAtSpeed(640, 0), TERRITORY_HERO_FLIGHT_SECONDS);

    assert.equal(territoryHeroFlightArriveAt(0, 4, 2), 2);
    assert.equal(territoryHeroFlightArriveAt(3, 4, 2), 3 * TERRITORY_HERO_FLIGHT_STAGGER + 2);
    assert.equal(territoryHeroFlightTotalSeconds(4, 2), 2 + 3 * TERRITORY_HERO_FLIGHT_STAGGER);
    assert.equal(territoryHeroFlightArriveAt(0, 4, 0), TERRITORY_HERO_FLIGHT_SECONDS, '非法时长回退');
});

test('粒子全程不透明度 100%：整段每个采样点 opacity 恒为 1，区间按传入时长收口', () => {
    const seconds = 2;
    for (let t = 0; t < seconds; t += 0.05) {
        const fx = territoryHeroFlightFx(t, 0, 4, seconds);
        assert.ok(fx, `${t}s 仍在飞行中`);
        assert.equal(fx.opacity, 1, `${t}s 不透明度必须保持 100%`);
        assert.ok(fx.scale >= 0.7 && fx.scale <= 1);
    }
    assert.ok(territoryHeroFlightFx(1.99, 0, 4, seconds));
    assert.equal(territoryHeroFlightFx(seconds, 0, 4, seconds), null, '到点即收起，无尾段淡出');
    // 旧 0.62s 的自定义时长之外不再有帧
    assert.equal(territoryHeroFlightFx(TERRITORY_HERO_FLIGHT_SECONDS, 0, 4), null);
});

test('飞行视图按 origin→target 距离求时长，落地通知按新到达时刻只播一次', () => {
    const flight = body('assets/script/app/territory/view/TerritoryHeroFlight.ts');
    assert.match(flight, /this\.flightSeconds = territoryHeroFlightSecondsAtSpeed\(territoryHeroFlightDistance\(origin, target\)\)/,
        '时长按起点到终点直线距离 ÷ 320px/s');
    assert.match(flight, /this\.arrivedAt = territoryHeroFlightArriveAt\(0, this\.count, this\.flightSeconds\)/,
        '到达时刻使用按速度算出的单枚时长');
    assert.match(flight, /this\.totalSeconds = territoryHeroFlightTotalSeconds\(this\.count, this\.flightSeconds\)/,
        '整批总时长同步使用新时长');
    assert.match(flight, /writeTerritoryHeroFlightFx\(elapsed, index, this\.count, frame, this\.flightSeconds\)/,
        '写入帧进度必须传入同一单枚时长');
});

test('视图：引导/弹窗占屏时首通奖励飞行让路压入队列，解除后补播同一条飞行链路', () => {
    const ViewClass = loadTerritoryMapViewClass();
    const view: any = Object.create(ViewClass.prototype);
    view.deferredStageRewardFlights = [];
    view.stageRewardView = {
        setArt: () => undefined,
        sync: () => [{ cellId: 247, frame: { uuid: 'reward-icon-frame' } }],
    };
    const played: Array<{ cellId: number; entries: readonly any[] }> = [];
    view.playHeroRewardFlight = (cellId: number, entries: readonly any[]) => {
        played.push({ cellId, entries });
        return true;
    };
    view.isCellOpened = () => true;
    const makeInput = (blocked: boolean, frame: any = { uuid: 'reward-icon-frame' }) => ({
        art: { stageRewardArt: {} },
        stageRewards: [{ cellId: 247, levelId: 1005, icon: '奖励_铜币_1档', quality: 3 }],
        layout: { points: new Map() },
        revealedCells: [247],
        progress: { isAreaPassed: () => true },
        rewardFlightBlocked: blocked,
        __frame: frame,
    });
    assert.equal(view.hasDeferredStageRewardFlights(), false);

    // 引导对话 / 弹窗占屏：不起播，只记下离场图标帧
    view.syncStageRewards(makeInput(true));
    assert.equal(played.length, 0, '占屏时不得抢播');
    assert.equal(view.hasDeferredStageRewardFlights(), true);
    assert.equal(view.deferredStageRewardFlights.length, 1);
    assert.equal(view.deferredStageRewardFlights[0].cellId, 247);

    // 占屏解除：补播同一格、同一帧，并清空队列（只播一次）
    const pendingFrame = view.deferredStageRewardFlights[0].frame;
    view.playDeferredStageRewardFlights();
    assert.equal(played.length, 1);
    assert.equal(played[0].cellId, 247);
    assert.equal(played[0].entries.length, 1);
    assert.equal(played[0].entries[0].frame, pendingFrame, '补播复用离场那一刻的图标帧');
    assert.equal(view.hasDeferredStageRewardFlights(), false);
    view.playDeferredStageRewardFlights();
    assert.equal(played.length, 1, '空队列不重复补播');

    // 无占用：同帧直接起播（与绿色地块生成同帧）
    view.syncStageRewards(makeInput(false));
    assert.equal(played.length, 2);
    assert.equal(view.hasDeferredStageRewardFlights(), false);
});

test('视图：首通奖励离场帧缺失不压队列也不起播；换章 / 销毁清空待补播队列', () => {
    const ViewClass = loadTerritoryMapViewClass();
    const view: any = Object.create(ViewClass.prototype);
    view.deferredStageRewardFlights = [];
    view.stageRewardView = {
        setArt: () => undefined,
        sync: () => [{ cellId: 247, frame: null }],
    };
    const played: any[] = [];
    view.playHeroRewardFlight = (cellId: number, entries: readonly any[]) => {
        played.push({ cellId, entries });
        return true;
    };
    view.isCellOpened = () => true;
    view.syncStageRewards({
        art: { stageRewardArt: {} },
        stageRewards: [{ cellId: 247, levelId: 1005, icon: '奖励_铜币_1档', quality: 3 }],
        layout: { points: new Map() },
        revealedCells: [247],
        progress: { isAreaPassed: () => true },
        rewardFlightBlocked: true,
    });
    assert.equal(view.hasDeferredStageRewardFlights(), false);
    assert.equal(played.length, 0);

    view.deferredStageRewardFlights.push({ cellId: 247, frame: { uuid: 'x' } });
    const reset = body('assets/script/app/territory/view/TerritoryMapView.ts');
    const resetBody = reset.slice(reset.indexOf('private resetChapterPresentation(): void'));
    assert.ok(resetBody.includes('this.deferredStageRewardFlights.length = 0;'), '换章必须清空待补播');
    const destroyBody = reset.slice(reset.indexOf('protected onDestroy(): void'));
    assert.ok(destroyBody.includes('this.deferredStageRewardFlights.length = 0;'), '销毁必须清空待补播');
});

test('页面：首通飞行前接线宿主 / 终点 / 落地受击抖动，并把占用信号传入渲染', () => {
    const page = body('assets/script/app/main/MainTerritoryMap.ts');
    const render = page.slice(page.indexOf('private renderAll(): void'), page.indexOf('this.mapView.renderMap({'));
    assert.ok(render.includes('if (hasStageRewards) this.prepareStageRewardFlight();'),
        '只在有首通展示位时准备（renderMap 之前）');
    assert.match(page, /rewardFlightBlocked: hasStageRewards && this\.isRewardFlightBlocked\(\)/,
        '把引导 / 弹窗占用作为渲染输入传给视图');
    const prepare = page.slice(page.indexOf('private prepareHeroRewardFlight(): void'));
    assert.match(prepare, /mountRewardFxLayer\(this\.rewardFxRoot\(\)\)/, '先挂顶层奖励宿主');
    assert.match(prepare, /setHeroRewardTargetWorld\(this\.heroTabWorldPositionOf\(heroButton\)\)/, '终点取角色页签 icon 世界坐标');
    assert.match(prepare, /if \(heroButton\?\.isValid\) heroButton\.playHitFeedback\(\)/, '落地让角色 icon 受击抖动');

    const blocked = page.slice(page.indexOf('private isRewardFlightBlocked(): boolean'));
    assert.match(blocked, /hasBlockingPopupOpen\(\)/, '弹窗占屏时让路');
    assert.match(blocked, /guideDialogActiveProvider/, '引导对话占屏时让路');
    // 更新循环里补播被压下的队列（引导 / 弹窗解除后）
    const update = page.slice(page.indexOf('update(dt: number): void'), page.indexOf('private startBattleIntro(): boolean'));
    assert.ok(update.includes('this.flushDeferredRewardFlight();'), 'update 必须尝试补播让路队列');
    assert.ok(update.indexOf('this.flushDeferredRewardFlight();') < update.indexOf('const prelude = this.battlePrelude;'),
        '补播放在战斗过场之前，且方法自身检查 prelude/intro');
    const flush = page.slice(page.indexOf('private flushDeferredRewardFlight(): void'));
    assert.match(flush, /hasDeferredStageRewardFlights\(\)/, '无待补播不做事');
    assert.match(flush, /if \(this\.isRewardFlightBlocked\(\)\) return;/, '仍被占用时继续等');
    assert.match(flush, /playDeferredStageRewardFlights\(\)/, '解除后补播');
});

test('引导占屏信号：GuideDialogView.isShowing → GuideComposition → 领地页 provider 全程接线', () => {
    const dialog = body('assets/script/app/guide/ui/GuideDialogView.ts');
    const showing = dialog.slice(dialog.indexOf('isShowing(): boolean'));
    assert.match(showing, /node\.active !== true/, '节点未激活不算在屏');
    assert.match(showing, /node\.activeInHierarchy !== false/, '整条节点链可见才算在屏');

    const guide = body('assets/script/app/bootstrap/guide/GuideComposition.ts');
    assert.match(guide, /isGuideDialogShowing\(\): boolean/);
    assert.match(guide, /this\.view\?\.isShowing\?\.\(\) === true/, '读真源视图的 isShowing');

    const tabs = body('assets/script/app/bootstrap/main/MainTabsComposition.ts');
    const sync = tabs.slice(tabs.indexOf('private syncGuideHost('), tabs.indexOf('private syncGuideHost(') + 1600);
    assert.match(sync, /setPageHost/, '非领地页仍复用同一 GuideComposition（不丢状态）');
    assert.match(sync, /if \(!isTerritory\) return;/, '只在领地主页注入占用 provider');
    assert.match(sync, /setGuideDialogActiveProvider\?\.\(\(\) => this\.guide\?\.isGuideDialogShowing\?\.\(\) === true\)/,
        '领地页实时读引导对话是否在屏');

    const page = body('assets/script/app/bootstrap/main/MainPageComposition.ts');
    assert.match(page, /setGuideDialogActiveProvider\(provider: \(\(\) => boolean\) \| null\): void/);
    assert.match(page, /this\.territoryView\?\.setGuideDialogActiveProvider\(provider\)/);

    const territory = body('assets/script/app/main/MainTerritoryMap.ts');
    assert.match(territory, /setGuideDialogActiveProvider\(provider: \(\(\) => boolean\) \| null\): void/);
    assert.match(territory, /this\.guideDialogActiveProvider = provider;/);
    assert.match(territory, /this\.guideDialogActiveProvider = null;/, '销毁清 provider');
});
