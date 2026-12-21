import { mapInputWithProjection } from './helpers/territory-map-view-sandbox';
import { stationRenderWithProjection } from './helpers/territory-map-view-sandbox';
import * as mvcEvents from '../assets/script/app/territory/application/TerritoryEvents';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as MapMarkerBadge from '../assets/script/app/common/MapMarkerBadge';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as territoryLevelBubbleModule from '../assets/script/app/territory/model/TerritoryLevelBubble';
import * as territoryConditionBubbleModule from '../assets/script/app/territory/model/TerritoryConditionBubble';
import * as territoryTapShakeModule from '../assets/script/app/territory/model/TerritoryTapShake';
import * as territoryNodeUIModule from '../assets/script/app/territory/model/TerritoryNodeUI';
import * as territoryPreviewCinemaModule from '../assets/script/app/territory/view/TerritoryPreviewCinema';
import { loadTerritoryMapViewClass } from './helpers/territory-map-view-sandbox';
import * as territoryCostShortfallModule from '../assets/script/app/territory/model/TerritoryCostShortfall';
import * as territoryBattleApproachModule from '../assets/script/app/territory/view/TerritoryBattleApproach';
import * as territoryChestBubbleModule from '../assets/script/app/territory/model/TerritoryChestBubble';
// 巡逻宝箱 4 档模型图（2026-11-20）：纯常量 + 纯函数，给**真模块**（抄一份路径拼法会两边各改一半）。
import * as territoryMonsterBoxSpecModule from '../assets/script/app/territory/model/TerritoryMonsterBoxSpec';
// 序列帧建筑清单（2026-12-02，篝火 69009）：与 `TerritoryMonsterBoxSpec` 同理，给**真模块**。
import * as territorySeriesBuildingModule from '../assets/script/app/territory/model/TerritorySeriesBuilding';
// 关卡营地「未通过 / 已通过」两态外观白名单（纯表、零 cc）⇒ 给**真模块**：
// 抄一份 id 会让「白名单换了建筑，用例还绿」。
import * as territoryBuildingVariantModule from '../assets/script/app/territory/model/TerritoryBuildingVariant';
import * as territoryBuildingLiftModule from '../assets/script/app/territory/model/TerritoryBuildingLift';
// 装饰树「格内散落」（69010~69013）：纯模型、零 `cc` ⇒ 给**真模块**（桩里抄一份颗数/倍率等于自证）。
import * as territoryDecorationScatterModule from '../assets/script/app/territory/model/TerritoryDecorationScatter';
// 镜头居中格的「引导抖动」（第 102 批）：`TerritoryMapView` 自己 import 了这个纯模型，
// 沙盒的白名单漏了它 ⇒ 整片 `Unexpected dependency: ../model/TerritoryGuideShake`。
import * as territoryGuideShakeModule from '../assets/script/app/territory/model/TerritoryGuideShake';
import * as territoryMonsterBoxAuraModule from '../assets/script/app/territory/model/TerritoryMonsterBoxAura';
import * as territoryLockShakeModule from '../assets/script/app/territory/model/TerritoryLockShake';
import * as territoryMapBackgroundModule from '../assets/script/app/territory/model/TerritoryMapBackground';
// 原地割草机间歇动画（第 237 批）：`TerritoryPageAssets` 新 import 的帧数常量，纯模型零 cc ⇒ 给真模块。
import * as characterEmote from '../assets/script/app/territory/model/TerritoryCharacterEmote';
import * as territoryMowerIdleModule from '../assets/script/app/territory/model/TerritoryMowerIdle';
// 领地红战斗地块外墙（2026-12-18，§268）：`TerritoryPageAssets` 与 `TerritoryMapView` 新 import 的纯模型 ⇒ 真模块。
import * as territoryBattleWallModule from '../assets/script/app/territory/model/TerritoryBattleWall';
import * as territoryStageRewardModule from '../assets/script/app/territory/model/TerritoryStageReward';

test('locked sites show only the silver icon and amount, and random sites hide the caption after opening', () => {
    const MapView = loadTerritoryMapViewClass() as new () => {

        createStation: (target: unknown) => unknown;
        syncStations: (input: unknown) => void;
    };
    const mapView = new MapView();
    const rendered = new Map<number, Record<string, unknown>>();
    mapView.createStation = (target: { cellId: number }) => ({
        setMapPosition() {},
        render(content: Record<string, unknown>) { rendered.set(target.cellId, content); },
    });
    const silverIcon = { name: 'silver icon' };
    const randomBuilding = { name: 'random building' };
    let opened = false;
    mapView.syncStations(mapInputWithProjection({
        map: { startCellId: 0, sites: [], defaults: { staminaCost: 5 },
            randomSites: { candidateCells: [4, 5], triggerSilver: 399 } },
        layout: { points: new Map([[4, { x: 10, y: 20 }], [5, { x: 30, y: 40 }]]) },
        randomResourceOpenableCells: [4],
        revealedCells: [4],
        pendingRandomResourceCells: [],
        progress: { isCellUnlocked: () => opened },
        art: { randomSilverIcon: silverIcon, randomResource: randomBuilding },
    }));
    assert.equal(rendered.size, 1);
    assert.equal(rendered.get(4)?.icon, null);
    assert.equal(rendered.get(4)?.conditionIcon, silverIcon);
    assert.equal(rendered.get(4)?.isCondition, true);
    assert.equal(rendered.get(4)?.conditionTextColor, 'white');
    assert.equal(rendered.get(4)?.caption, '399');
    assert.equal(rendered.get(4)?.interactive, true);
    mapView.syncStations(mapInputWithProjection({
        map: { startCellId: 0, sites: [], defaults: { staminaCost: 5 },
            randomSites: { candidateCells: [4, 5], triggerSilver: 399 } },
        layout: { points: new Map([[4, { x: 10, y: 20 }]]) },
        randomResourceOpenableCells: [4], revealedCells: [4], pendingRandomResourceCells: [4],
        progress: { isCellUnlocked: () => false },
        art: { randomSilverIcon: silverIcon, randomResource: randomBuilding },
    }));
    assert.equal(rendered.get(4)?.isLoading, true);
    assert.equal(rendered.get(4)?.caption, '');
    assert.equal(rendered.get(4)?.interactive, false);
    opened = true;
    // ⚠️ 2026-10-10 口径：随机格建筑是**逐格**配的（`randomSites.buildingIds[cellId]`）——
    // 4 号格配了 69006、5 号格**没配** ⇒ 前者显示对应建筑、后者只显示绿色地块（icon = null）。
    // 早期断言的是「开启后一律显示那张固定建筑图」（`art.randomResource`），已作废。
    const perCellBuilding = { name: '69006 building' };
    mapView.syncStations(mapInputWithProjection({
        map: { startCellId: 0, sites: [], defaults: { staminaCost: 5 },
            randomSites: { candidateCells: [4, 5], triggerSilver: 399, buildingIds: { 4: '69006' } } },
        layout: { points: new Map([[4, { x: 10, y: 20 }], [5, { x: 30, y: 40 }]]) },
        randomResourceOpenableCells: [], revealedCells: [4, 5], pendingRandomResourceCells: [],
        progress: { isCellUnlocked: (cellId: number) => cellId === 4 },
        // ⚠️ 键必须是**数字**：表里 buildId 是数字、地图 JSON 里是字符串 `"69006"`，
        // 不Number 归一就是查不到 ⇒ 表现为「配了 id 但外观没变」，零报错。
        art: { randomSilverIcon: silverIcon, randomResource: randomBuilding,
            buildFrames: new Map([[69006, perCellBuilding]]) },
    }));
    assert.equal(rendered.get(4)?.icon, perCellBuilding,
        '配了 buildingIds 的开启格显示该格自己的建筑（键经Number 归一后查表）');
    assert.equal(rendered.get(4)?.interactive, false);
    // 已开启（奖励已发、没有奖励可领取）：不再显示消耗条件，改用「已通关」绿。
    assert.equal(rendered.get(4)?.isCondition, false);
    assert.equal(rendered.get(4)?.caption, '');
    assert.equal(rendered.get(4)?.tint, 'cleared');
    assert.equal(rendered.get(5)?.conditionIcon, silverIcon);
    assert.equal(rendered.get(5)?.conditionTextColor, 'red');
    assert.equal(rendered.get(5)?.interactive, true);

    // 没配 buildingIds 的开启格 ⇒ **绿色地块、没有建筑图**（山猫 2026-10-10 口径）。
    opened = true;
    mapView.syncStations(mapInputWithProjection({
        map: { startCellId: 0, sites: [], defaults: { staminaCost: 5 },
            randomSites: { candidateCells: [4, 5], triggerSilver: 399 } },
        layout: { points: new Map([[4, { x: 10, y: 20 }], [5, { x: 30, y: 40 }]]) },
        randomResourceOpenableCells: [], revealedCells: [4, 5], pendingRandomResourceCells: [],
        // 两格都已开启（要验的是「没配 id 的**开启**格长什么样」）
        progress: { isCellUnlocked: () => true },
        art: { randomSilverIcon: silverIcon, randomResource: randomBuilding, buildFrames: new Map() },
    }));
    assert.equal(rendered.get(5)?.icon, null, '没配建筑 id 的开启格不画建筑');
    assert.equal(rendered.get(5)?.tint, 'cleared', '它表现为绿色地块（已通关色调）');

    const fixedSite = { id: 'fixed', type: 'fixedResource', cellId: 1,
        unlock: { silverCost: 10, staminaCost: 1 } };
    const renderFixed = stationRenderWithProjection(mapView);
    const fixedArt = { fixedResource: { name: 'chest' }, randomSilverIcon: silverIcon };
    const locked = renderFixed(fixedSite, {
        stageByCell: new Map(), siteOpenableCells: [1], pendingFixedResourceCells: [], art: fixedArt,
        progress: { isCellUnlocked: () => false, isOwned: () => false },
    });
    assert.equal(locked.icon, null);
    assert.equal(locked.isCondition, true);
    assert.equal(locked.conditionIcon, silverIcon);
    assert.equal(locked.caption, '10');
    const unlocking = renderFixed(fixedSite, {
        stageByCell: new Map(), siteOpenableCells: [1], pendingFixedResourceCells: [1], art: fixedArt,
        progress: { isCellUnlocked: () => false, isOwned: () => false },
    });
    assert.equal(unlocking.interactive, false);
    assert.equal(unlocking.isLoading, true);
    assert.equal(unlocking.caption, '');
    const unlocked = renderFixed(fixedSite, {
        stageByCell: new Map(), siteOpenableCells: [], pendingFixedResourceCells: [], art: fixedArt,
        progress: { isCellUnlocked: () => true, isOwned: () => false },
    });
    assert.equal(unlocked.icon, fixedArt.fixedResource);
    assert.equal(unlocked.interactive, true);
    assert.equal(unlocked.isLoading, false);
    const claiming = renderFixed(fixedSite, {
        stageByCell: new Map(), siteOpenableCells: [], pendingFixedResourceCells: [1], art: fixedArt,
        progress: { isCellUnlocked: () => true, isOwned: () => false },
    });
    assert.equal(claiming.isLoading, true);
    assert.equal(claiming.badge, '');
    assert.equal(claiming.interactive, false);
    // 已解锁未领取：保持「可领取」绿（available）。
    assert.equal(unlocked.tint, 'gold');
    const passed = renderFixed(fixedSite, {
        stageByCell: new Map(), siteOpenableCells: [], pendingFixedResourceCells: [], art: fixedArt,
        progress: { isCellUnlocked: () => true, isOwned: () => true },
    });
    assert.equal(passed.interactive, false);
    // 已领取（已通关）：不再显示解锁消耗条件，改用「已通关」绿。
    assert.equal(passed.isCondition, undefined);
    assert.equal(passed.tint, 'cleared');
    // 🔴 2026-10-12 口径：已领取的宝箱格**彻底清空**（山猫「已经获得宝箱格子，隐藏宝箱」）——
    // icon / caption / badge 三者全空，只剩绿色地块。
    // ⚠️ 不能只清 icon：`TerritoryStationView.render` 里 `hasBuilding = icon !== null`，
    //icon 为 null 会让 captionSprite / captionLabel / badgeLabel 三者 active 全变 true
    //⇒ 反而多出「固定资源点」底条 + 「已领取」角标。守卫见 `territory-two-step-render.test.ts`。
    assert.equal(passed.icon, null, '已领取 ⇒ 宝箱图必须藏掉');
    assert.equal(passed.caption, '', '已领取 ⇒ 名称底条文字也要清空（只清 icon 会让它冒出来）');
    assert.equal(passed.badge, '', '已领取 ⇒ 不再有「已领取」角标');

    // 🔴 2026-11-09 用户（配图：紫框圈住一格「银币 + 红色 15」）：「前置地块未解锁，展示的
    // 也是锁 icon，不是银币 + 显示红色的 UI」。
    // 前置宝箱（fixedResource）**解锁了却没点开**这一种，旧口径是「后继格银币数字染红」
    // （山猫 2026-10-21）—— 那是**没有锁的红字**，玩家读成"钱不够"。现在整条判据上移到
    // 模型侧 `TerritoryProgress.isPrerequisitePending` ⇒ 进 `lockBlockedCells` ⇒
    // 画锁 + `syncStations` 把 `isCondition` 置 false 摘掉整条价格。
    // 所以 `stationRenderOf` 这一层**不再**为它染红，红字只留给真的缺钱。
    const dependentOnFixed = { id: 'bonus-2', type: 'bonus', cellId: 2, footprint: [2],
        unlock: { requiredCells: [1], silverCost: 20, staminaCost: 1 } };
    const prereqFixedMap = {
        startCellId: 0,
        sites: [{ ...fixedSite, footprint: [1] }],  // 前置宝箱格（真实配置 footprint 恒有）
        defaults: { staminaCost: 5 },
        randomSites: { candidateCells: [], triggerSilver: 0 },
    };
    const renderDependent = stationRenderWithProjection(mapView);
    const prereqInput = {
        map: prereqFixedMap, stageByCell: new Map(), siteOpenableCells: [2],
        pendingFixedResourceCells: [], art: fixedArt,
    };
    const beforeClaim = renderDependent(dependentOnFixed, {
        ...prereqInput,
        progress: { isCellUnlocked: (cell: number) => cell === 1, isOwned: () => false },
    });
    assert.equal(beforeClaim.conditionTextColor, 'white',
        '前置宝箱未领取不再把银币数字染红（改由模型侧上锁）');
    assert.equal(beforeClaim.interactive, true, '锁只改画法，解锁照常可点');
    const afterClaim = renderDependent(dependentOnFixed, {
        ...prereqInput,
        progress: { isCellUnlocked: (cell: number) => cell === 1, isOwned: (cell: number) => cell === 1 },
    });
    assert.equal(afterClaim.conditionTextColor, 'white', '前置宝箱已领取 ⇒ 后继格数字回白');

    const asyncSite = { id: 'asyncPvp_372', type: 'asyncPvp', cellId: 372,
        configId: '20001', unlock: { silverCost: 10, staminaCost: 1 } };
    const asyncArt = { asyncPvp: { name: 'async pvp building' } };
    const asyncLocked = renderFixed(asyncSite, {
        stageByCell: new Map(), siteOpenableCells: [], pendingFixedResourceCells: [], art: asyncArt,
        progress: { isCellUnlocked: () => false, isOwned: () => false, isAreaPassed: () => false },
    });
    const asyncUnlocked = renderFixed(asyncSite, {
        stageByCell: new Map([[372, { isBoss: false, stage: 4 }]]),
        siteOpenableCells: [], pendingFixedResourceCells: [], art: asyncArt,
        progress: { isCellUnlocked: () => true, isOwned: () => false, isAreaPassed: () => false },
    });
    assert.equal(asyncLocked.tint, 'locked', '未解锁异步据点沿用现有条件红色');
    assert.equal(asyncUnlocked.tint, 'danger', '已解锁异步据点使用与 Boss 相同的红色');
    assert.equal(asyncUnlocked.interactive, true, '已解锁状态仍保留据点交互');
    for (const content of [unlocked, asyncUnlocked]) {
        assert.equal(content.caption, '', '已解锁站点不显示名称');
        assert.equal(content.badge, '', '已解锁站点不显示状态角标');
    }
    for (const type of ['stage', 'boss']) {
        const content = renderFixed({ ...asyncSite, type }, {
            stageByCell: new Map([[372, { isBoss: type === 'boss', stage: 5 }]]),
            pendingFixedResourceCells: [], art: asyncArt,
            progress: { isCellUnlocked: () => true, isOwned: () => false, isAreaPassed: () => false,
                explorationAt: () => 0, checkUnlock: () => ({ ok: true }) },
        });
        assert.equal(content.caption, '', `${type} 无建筑时不显示兜底名称`);
        assert.equal(content.badge, '', `${type} 无建筑时不显示状态角标`);
        assert.equal(content.interactive, true, `${type} 保留点击功能`);
    }

    // 🔴 2026-10-16 山猫「异步战点也要跟 Boss 一样，通关 / 解锁都是有建筑 id 才显示建筑」：
    // 没配 buildingId 的异步据点**不再画建筑**（此前会回退到 `art.asyncPvp` 那张 type 图，
    // 于是 chapter_01 里 12 个没配 id 的异步据点全都长成同一个「敌方主城」外观，零报错）。
    assert.equal(asyncUnlocked.icon, null,
        '异步据点没配 buildingId ⇒ 不画建筑（对齐 Boss 口径，只留格面框 + 文案）');

    // 配了 buildingId ⇒ 画 build 表里那一张（`69002` = territory_async_pvp_v1）。
    const asyncWithId = renderFixed({ ...asyncSite, buildingId: '69002' }, {
        stageByCell: new Map([[372, { isBoss: false, stage: 4 }]]),
        siteOpenableCells: [], pendingFixedResourceCells: [],
        art: { asyncPvp: asyncArt.asyncPvp, buildFrames: new Map([[69002, perCellBuilding]]) },
        progress: { isCellUnlocked: () => true, isOwned: () => false, isAreaPassed: () => false },
    });
    assert.equal(asyncWithId.icon, perCellBuilding,
        '配了 buildingId 的异步据点画 build 表那张（键经 Number 归一后查表）');
    // 表里查不到这个 id 时也不许回头吃 type 图 —— 与 Boss 同一条口径。
    const asyncUnknownId = renderFixed({ ...asyncSite, buildingId: '69999' }, {
        stageByCell: new Map([[372, { isBoss: false, stage: 4 }]]),
        siteOpenableCells: [], pendingFixedResourceCells: [],
        art: { asyncPvp: asyncArt.asyncPvp, buildFrames: new Map() },
        progress: { isCellUnlocked: () => true, isOwned: () => false, isAreaPassed: () => false },
    });
    assert.equal(asyncUnknownId.icon, null,
        'buildingId 在表里查不到 ⇒ 同样不画建筑，绝不回退 art.asyncPvp');

    // 🔴 2026-10-16：格子绘制从 `tintHexes`（一张灰图 + 三色染色）改成 `paintHexes`
    // （三张成品地皮三选一 + 格面框），桩跟着换名与新入参。
    // 2026-12-14 第 209 批：地皮写入收口到 `TerritoryHexItem.applyGroundFrame`
    // （`TerritoryHexGridPool.applyTileFrame` 只是转调）⇒ 桩必须带这个方法，
    // 否则 `itemOf(node)?.applyGroundFrame is not a function`（这条已经红了很久）。
    const hexComponent = {
        spriteFrame: null as unknown, enabled: true, color: { equals: () => true },
        groundFrame: null as unknown,
        applyGroundFrame(this: { groundFrame: unknown; spriteFrame: unknown }, frame: unknown) {
            this.groundFrame = frame;
            this.spriteFrame = frame;
        },
        // 格面框同理（`applyHexFrame` → `applyBorderFrame`）：桩没有框节点 ⇒ 真实现会早退，
        // 这里留个同形空方法即可，别让它掉进 `is not a function`。
        frameNode: null as unknown,
        frameSprite: null as unknown,
        applyBorderFrame(_frame: unknown): void {},
        contentSize: { width: 0, height: 0 },
        setContentSize(this: { contentSize: { width: number; height: number } }, w: number, h: number) {
            this.contentSize = { width: w, height: h };
        },
    };
    const visibleHex = { active: false, getComponent: () => hexComponent };
    const hiddenHex = { active: true, getComponent: () => {
        throw new Error('hidden hex should not need visual updates');
    } };
    const grid = mapView as unknown as {
        hexNodes: Map<number, typeof visibleHex | typeof hiddenHex>;
        paintHexes: (input: unknown) => void;
    };
    grid.hexNodes = new Map([[4, visibleHex], [5, hiddenHex]]);
    grid.paintHexes({
        revealedCells: [4], map: { startCellId: 0, sites: [], randomSites: { candidateCells: [4, 5] } },
        progress: { isOwned: () => false, isCellUnlocked: () => false, isAreaPassed: () => false },
        art: {
            tileLocked: null, tileCleared: null,
            frameBoss: null, frameStage: null, frameChest: null,
        },
    });
    assert.equal(visibleHex.active, true);
    assert.equal(hiddenHex.active, false);
});

test('territory art loads the existing silver icon for random conditions', async () => {
    const source = readFileSync('assets/script/app/territory/application/TerritoryPageAssets.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
    } }).outputText;
    const moduleExports: Record<string, unknown> = {};
    runInNewContext(code, {
        exports: moduleExports,
        require: (id: string) => {
            if (id === 'cc') return { JsonAsset: class {}, SpriteFrame: class {} };
            // 资源加载取消判据：`TerritoryPageAssets` 顶部静态 import，本用例不演取消 ⇒ 恒未取消。
            if (id === '../../../core/asset/ResourceLoadQueue') return { isResourceLoadCancelled: () => false };
            if (id.endsWith('/MapMarkerBadge')) return MapMarkerBadge;
            // ⚠️ `loadTerritoryBattleArt` 内部会顺带加载建筑表（`loadBuildFrames`），
            // 而 build 表在**remoteRef bundle** ⇒ 必须走 `RefUtil`，不是 `AssetService`。
            // 这个 import 是 2026-10-10 加的（此前报 `Bundle resources doesn't contain build`）。
            //
            // 桩返回**真实形态**（`RefUtil.getRefAllAsync` 已把 `{c:1,k,v}` 列式还原成行对象数组），
            // 顺带让本用例顺带验到「build 表读得通、且读出来的贴图被 load 过」。
            if (id === '../../../framework/ref/RefUtil') return {
                RefUtil: {
                    instance: {
                        getRefAllAsync: async () => ([
                            { buildId: 69003, buildType: 3, buildresource: 'image/territory/buildings/territory_boss_v1' },
                        ]),
                    },
                },
            };
            if (id === '../../ArtPaths') return {
                BUILDING_ART_ROOT: 'image/buildings',
                COMMON_ART_ROOT: 'image/common',
                RESOURCE_ICON_ART_ROOT: 'icons/resource',
                TERRITORY_ART_ROOT: 'image/territory',
                TERRITORY_BUILDING_ART_ROOT: 'image/territory/buildings',
                spriteFramePath: (root: string, name: string) => `${root}/${name}/spriteFrame`,
                spriteFramePathOf: (path: string) => `${path}/spriteFrame`,
            };
            // 开箱表演 / 点击反馈（2026-10-22）：`TerritoryMapView` 新增的两个表现层，
            // 与本用例关注的渲染分支无关 ⇒ 给空壳（它们的曲线在 `territory-chest-animation`
            // / `territory-tap-feedback` 里单独测）。
            if (id === './TerritoryChestView') return { TerritoryChestView: class {} };
            if (id === './TerritoryTapFeedback') return { TerritoryTapFeedback: class {} };
            if (id === '../application/TerritoryEvents') return mvcEvents;
            // 宝箱提示气泡 / 前置宝箱跳动（2026-11-02）：本用例关注的分支与它无关 ⇒ 给「不挂气泡、
            // 不跳」的退化桩（三条规则在 `territory-chest-hint` 里按**真模块**测）。
            // 气泡文案真源（2026-11-02 起搬进 model）：直接给**真模块**，别抄一份拼法 ——
            // 抄一遍就等于两边各改一半也能一起绿。
            if (id === '../model/TerritoryLevelBubble') return territoryLevelBubbleModule;
            if (id === '../model/TerritoryTapShake') return territoryTapShakeModule;
            // 「一个节点只在一块地上长 UI」的分组判据（2026-11-09）：给**真模块** ——
            // 退化成空集合会让「兄弟格被隐掉」的断言假绿，抄一份分组规则又会两边各改一半。
            if (id === '../model/TerritoryNodeUI') return territoryNodeUIModule;
            // 「预告首领关」过场的时间轴（2026-11-09）：给**真模块**（纯函数、零 cc）。
            // 退化成空实现会让「什么时候推镜 / 什么时候放开压住格」的断言无从断言。
            if (id === '../view/TerritoryPreviewCinema' || id === './TerritoryPreviewCinema') return territoryPreviewCinemaModule;
            // 战斗过场曲线（2026-11-02）：纯函数、与本文件判据无关 ⇒ 给真模块，别抄一份常量。
            if (id === '../view/TerritoryBattleApproach' || id === './TerritoryBattleApproach') return territoryBattleApproachModule;
            // 2026-11-02 整页过场：地图视图新增的云盖层依赖。这组用例不演过场 ⇒ 给个空壳，
            // 千万别写 `throw` 兜底就完事（新增 import 必须同步补桩，见 `Unexpected dependency`）。
            if (id === './TerritoryBattleCover') {
                return { TerritoryBattleCover: class { setFrame() {} build() { return false; } apply() {} clear() {} destroy() {} dispose() {} } };
            }
            // 宝箱气泡底图 / 排版常量（2026-11-02 换 `frame_04`）⇒ 给真模块。
            if (id === '../model/TerritoryChestBubble') return territoryChestBubbleModule;
            if (id === '../model/TerritoryLevelBubble') return territoryLevelBubbleModule;
            if (id === '../model/TerritoryChestHint') return {
                TERRITORY_CHEST_HINT_SECONDS: 1.5,
                territoryChestHintBounceOffset: () => 0,
                territoryChestHintCell: () => null,
                territoryPrerequisiteChestCell: () => null,
            };
            // 锁住的地块「点一下摇锁」（2026-11-30）与页面级地形底图（2026-12-01）：零 `cc` 纯函数，
            // 给**真模块**；本文件只验随机格渲染，不在这里断言这两段。
            if (id === '../model/TerritoryLockShake') return territoryLockShakeModule;
            if (id === '../model/TerritoryMapBackground') return territoryMapBackgroundModule;
            // 「银币 / 体力够不够」的纯函数（2026-11-03）：给**真模块**，颜色判据不在这里验
            // （专项在 `territory-wallet-shortfall`），但退化成"永远够"会让颜色断言假绿。
            if (id === '../model/TerritoryCostShortfall') return territoryCostShortfallModule;
            // 随机格「飞向英雄按钮」（2026-11-10 需求 ②）：本夹具不演这段，给个空壳即可。
            if (id === './TerritoryHeroFlight') return { TerritoryHeroFlight: class {} };
            // 巡逻宝箱模型图的路径函数（2026-11-20）：给**真模块**，路径拼错时这一条一起红。
            if (id === '../model/TerritoryMonsterBoxSpec') return territoryMonsterBoxSpecModule;
            if (id === '../model/TerritorySeriesBuilding') return territorySeriesBuildingModule;
// 关卡营地两态外观（69004 暗版 / 亮版）：纯表 ⇒ 真模块。
if (id === '../model/TerritoryBuildingVariant') return territoryBuildingVariantModule;
            if (id === '../model/TerritoryBuildingLift') return territoryBuildingLiftModule;
            // 起始格（初始基地）美术口径：纯常量、零 cc ⇒ 给真值（2026-12-14 第 205 批）。
            if (id === '../model/TerritoryStartBuilding') return {
                TERRITORY_START_BUILD_ID: 69001,
                TERRITORY_START_FALLBACK_ART: 'base_main',
                TERRITORY_START_BUILD_RESOURCE: 'image/buildings/base_main',
            };
            if (id === '../model/TerritoryDecorationScatter') return territoryDecorationScatterModule;
            // 巡逻宝箱 3/4 级光环的档位映射（2026-12-03）：纯函数、零 cc ⇒ 真模块。
            if (id === '../model/TerritoryMonsterBoxAura') return territoryMonsterBoxAuraModule;
        if (id === '../model/TerritoryGuideShake') return territoryGuideShakeModule;
            if (id === '../model/TerritoryConditionBubble') return territoryConditionBubbleModule;
            if (id === '../model/TerritoryCharacterEmote') return characterEmote;
            if (id === '../model/TerritoryMowerIdle') return territoryMowerIdleModule;
            if (id === '../model/TerritoryBattleWall') return territoryBattleWallModule;
            if (id === '../model/TerritoryStageReward') return territoryStageRewardModule;
            throw new Error(`Unexpected dependency: ${id}`);
        },
    });
    const loadArt = moduleExports.loadTerritoryBattleArt as (
        assets: { load: (path: string) => Promise<{ path: string }>; has: () => Promise<boolean> },
        backgroundPath: string,
    ) => Promise<{
        randomSilverIcon: { path: string };
        levelBubbleFrame: { path: string };
        levelBubblePendingFrame: { path: string };
        frameBoss: { path: string };
        frameStage: { path: string };
    }>;
    const paths: string[] = [];
    const art = await loadArt({ load: async (path) => {
        paths.push(path);
        return { path };
    }, has: async () => true }, '');
    assert.equal(art.randomSilverIcon.path, 'icons/resource/图标_铜币/spriteFrame');
    // 🔴 2026-10-29 10:11 用户（附截图圈出蓝色 `1-2`）：「需要区分未通关关卡的气泡 icon 底色是红色」。
    //    已通关蓝 `frame_03` / 未通关红 `frame_02`；两张都必须是 spawn-region 下的 94×45 气泡图。
    assert.equal(art.levelBubbleFrame.path, 'image/spawn-region/frame_03/spriteFrame', '气泡=蓝色底图，不能误用红色六边形同名图');
    assert.equal(art.levelBubblePendingFrame.path, 'image/spawn-region/frame_02/spriteFrame',
        '未通关槽位必须是 spawn-region 那张红图，不许落回 image/buildings/ 的同名六边形');
    // 2026-10-28 山猫：**未通过的普通关卡，地表要和 Boss 一致（红）**，紫框 frame_03 退役。
    assert.equal(art.frameBoss.path, 'image/buildings/frame_01/spriteFrame', '首领 = 红框');
    assert.equal(art.frameStage.path, 'image/buildings/frame_01/spriteFrame',
        '普通关卡必须与首领同框（红）；回退成 frame_03 就是"地表又变紫了"');
    assert.equal(paths.includes('image/buildings/frame_03/spriteFrame'), false,
        '紫框 frame_03 已退役，不该再被加载（多加载一份 = 白白占显存 + 口径回流）');
    assert.equal(paths.includes('image/territory/buildings/territory_random_resource_v1/spriteFrame'), true);
    // 顺带验 build 表那一路：RefUtil 桩给了 `69003` ⇒ 对应贴图必须真的被 load 过。
    // 否则「RefUtil 桩写了、但代码压根没走到查表那条路」也会绿。
    assert.equal(paths.includes('image/territory/buildings/territory_boss_v1/spriteFrame'), true,
        'build 表里的贴图路径应被 load（buildresource 是完整 resources 路径，只补 /spriteFrame）');
});

/**
 * 「银币不足 ⇒ 银币数字红；体力不足 ⇒ **体力**数字红」（用户 2026-11-03）。
 *
 * 核心是**对应**：体力不够时银币那颗必须保持白 —— 混成一个红等于告诉玩家"钱不够"，
 * 他会去攒错的东西。这里用随机格（银币消耗 `triggerSilver`）验银币那一侧；
 * 体力那一侧（宝箱气泡）由 `territory-wallet-shortfall` 的接线守卫钉住。
 */
test('★★★银币不够 ⇒ 银币数字红；体力不够（银币够）⇒ 银币数字白', () => {
    const MapView = loadTerritoryMapViewClass() as new () => {
        createStation: (target: unknown) => unknown;
        syncStations: (input: unknown) => void;
    };
    const mapView = new MapView();
    const rendered = new Map<number, Record<string, unknown>>();
    mapView.createStation = (target: { cellId: number }) => ({
        setMapPosition() {},
        render(content: Record<string, unknown>) { rendered.set(target.cellId, content); },
    });
    const silverIcon = { name: 'silver icon' };
    /** 4 号格：银币 399 / 体力 5（`defaults.staminaCost`）。`openable` 由调用方按"这一格能不能开"给。 */
    const render = (wallet: { silver: number; stamina: number }, openable: boolean): unknown => {
        rendered.clear();
        mapView.syncStations(mapInputWithProjection({
            map: { startCellId: 0, sites: [], defaults: { staminaCost: 5 },
                randomSites: { candidateCells: [4], triggerSilver: 399 } },
            layout: { points: new Map([[4, { x: 10, y: 20 }]]) },
            randomResourceOpenableCells: openable ? [4] : [],
            revealedCells: [4],
            pendingRandomResourceCells: [],
            progress: { isCellUnlocked: () => false },
            art: { randomSilverIcon: silverIcon },
            wallet,
        }));
        return rendered.get(4)?.conditionTextColor;
    };

    // ① 两项都够 ⇒ 白
    assert.equal(render({ silver: 399, stamina: 5 }, true), 'white', '刚好够付就不该红');
    // ② 银币不够 ⇒ 红（哪怕 `openable` 传了 true，钱包才是"够不够"的真源 ——
    //    两层判据不一致时宁可红：红是"付不起"，玩家看到的是实情）
    assert.equal(render({ silver: 398, stamina: 5 }, true), 'red', '银币差 1 也必须红');
    // ③ 体力不够、银币够 ⇒ **白**。这是本次需求的重点：不可开的原因是体力，
    //    不该把银币那颗染红。
    assert.equal(render({ silver: 1000, stamina: 0 }, false), 'white',
        '体力不足不该把银币数字染红（对应性）');
    // ④ 银币够、也没有体力问题，只是这格现在开不了（相邻没通 / 前置没打）⇒ 仍按旧读法红。
    assert.equal(render({ silver: 1000, stamina: 50 }, false), 'red', '其它原因开不了时数字仍是红');
});

/**
 * 🔴 2026-11-05 山猫：「上锁下方的银币与字就不要显示了」。
 *
 * 锁 + 价格并排会读成「交钱就能开」，与锁的语义（被前置/相邻卡住）矛盾。
 * 实现走 `isCondition = false` —— `TerritoryStationView.render` 里它同时关掉
 * `captionSprite`（银币图标）与 `captionLabel`（数量）两个节点。
 */
test('a lock-blocked cell hides both the silver icon and the amount', () => {
    const MapView = loadTerritoryMapViewClass() as new () => {
        createStation: (target: unknown) => unknown;
        syncStations: (input: unknown) => void;
    };
    const mapView = new MapView();
    const rendered = new Map<number, Record<string, unknown>>();
    mapView.createStation = (target: { cellId: number }) => ({
        setMapPosition() {},
        render(content: Record<string, unknown>) { rendered.set(target.cellId, content); },
    });
    const silverIcon = { name: 'silver icon' };
    mapView.syncStations(mapInputWithProjection({
        map: { startCellId: 0, sites: [], defaults: { staminaCost: 5 },
            randomSites: { candidateCells: [4, 5], triggerSilver: 399 } },
        layout: { points: new Map([[4, { x: 10, y: 20 }], [5, { x: 30, y: 40 }]]) },
        // 4 现在能开、5 被相邻条件卡住。
        randomResourceOpenableCells: [4],
        lockBlockedCells: [5],
        revealedCells: [4, 5],
        pendingRandomResourceCells: [],
        progress: { isCellUnlocked: () => false },
        art: { randomSilverIcon: silverIcon },
    }));
    // 能开的格照旧：银币图标 + 数量。
    assert.equal(rendered.get(4)?.isCondition, true);
    assert.equal(rendered.get(4)?.caption, '399');
    // 上锁的格：整条条件摘掉（`isCondition=false` ⇒ 两个节点都关）。
    assert.equal(rendered.get(5)?.isCondition, false);
    assert.equal(rendered.get(5)?.caption, '');
});
