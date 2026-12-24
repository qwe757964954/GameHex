import { isTerritoryBattleSite, isTerritoryChestSite, isTerritoryModelBuildingId, TERRITORY_FIXED_CHEST_ART_SCALE } from '../../assets/script/app/territory/model/TerritoryMapConfig';
import * as hexGridLayoutModule from '../../assets/script/core/hex/HexGridLayout';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as mvcEvents from '../../assets/script/app/territory/application/TerritoryEvents';
import * as territoryBattleApproachModule from '../../assets/script/app/territory/view/TerritoryBattleApproach';
import * as territoryChestBubbleModule from '../../assets/script/app/territory/model/TerritoryChestBubble';
import * as territoryConditionBubbleModule from '../../assets/script/app/territory/model/TerritoryConditionBubble';
import * as territoryHexSpawnModule from '../../assets/script/app/territory/view/TerritoryHexSpawnCurve';
import * as territoryCostShortfallModule from '../../assets/script/app/territory/model/TerritoryCostShortfall';
import * as territoryLevelBubbleModule from '../../assets/script/app/territory/model/TerritoryLevelBubble';
import * as territoryTapShakeModule from '../../assets/script/app/territory/model/TerritoryTapShake';
import * as territoryNodeUIModule from '../../assets/script/app/territory/model/TerritoryNodeUI';
import * as territoryPreviewCinemaModule from '../../assets/script/app/territory/view/TerritoryPreviewCinema';
import * as territoryUnlockTransitionModule from '../../assets/script/app/territory/view/TerritoryUnlockTransition';
import * as territoryLockShakeModule from '../../assets/script/app/territory/model/TerritoryLockShake';
import * as territoryGuideShakeModule from '../../assets/script/app/territory/model/TerritoryGuideShake';
import * as territoryMapBackgroundModule from '../../assets/script/app/territory/model/TerritoryMapBackground';
// 相机缩放（第 126 批）：合并 / 夹取 / 锚点钉住全是纯函数、零 `cc` ⇒ 给**真模块**。
// 桩里抄一份 0.6 / 1.2 会让"改区间"改成两处只改一处也一起绿。
import * as territoryMapZoomModule from '../../assets/script/app/territory/model/TerritoryMapZoom';
import * as territoryMapLayoutModule from '../../assets/script/app/territory/model/TerritoryMapLayout';
// 序列帧建筑清单（木马玩具 `69006` 的「点一次播几轮」）：给**真模块** ——
// 用例要按真值断言「站点格不给点播 / 装饰格给 2 轮」，桩里抄一份数字就会两边各改一半也一起绿。
import * as territorySeriesBuildingModule from '../../assets/script/app/territory/model/TerritorySeriesBuilding';
// 原地割草机（69023）的间歇动画时间轴（2026-12-15）：`syncStations` 随机格按它给 content 标 `mowerIdle`
// ⇒ 给**真模块**（判据 / 周期与视图同源）。
import * as territoryMowerIdleModule from '../../assets/script/app/territory/model/TerritoryMowerIdle';
// 战斗地块城墙（2026-12-18 §268）：纯模型、零 `cc` ⇒ 真模块（格分组 / 摆放几何与视图同源）。
import * as territoryBattleWallModule from '../../assets/script/app/territory/model/TerritoryBattleWall';
// 「这一格站模型」的唯一谓词（3 开头建筑 id / 预告卡牌形象，2026-12-14 第 198 批）：
// `TerritoryStationPresentation` 用它决定「不长宝箱小图标」⇒ 给**真模块**，
// 抄一份「startsWith('3')」会让号段改了口径、用例还绿。
import * as territoryBonusCardModule from '../../assets/script/app/territory/model/TerritoryBonusCard';
// 关卡营地「未通过 / 已通过」两态外观白名单（纯表、零 cc）⇒ 给**真模块**：
// 抄一份 id 会让「白名单换了建筑，用例还绿」。
import * as territoryBuildingVariantModule from '../../assets/script/app/territory/model/TerritoryBuildingVariant';
import * as territoryBuildingLiftModule from '../../assets/script/app/territory/model/TerritoryBuildingLift';
// 装饰树「格内散落」（69010~69013）：纯模型、零 `cc` ⇒ 给**真模块** —— 用例按真噪声断言
// 「颗数 1~3 / 大小 0.95~1.1 / 都在格面内」，桩里抄一份就等于用例自己跟自己对答案。
import * as territoryDecorationScatterModule from '../../assets/script/app/territory/model/TerritoryDecorationScatter';
import * as territoryMonsterBoxAuraModule from '../../assets/script/app/territory/model/TerritoryMonsterBoxAura';
// 巡逻宝箱预告判据（2026-12-15 挪到 model 层，供模型与视图同源）⇒ 给**真模块**。
import * as territoryMonsterPatrolModule from '../../assets/script/app/territory/model/TerritoryMonsterPatrol';
import * as territoryHeroRewardModule from '../../assets/script/app/territory/view/TerritoryHeroReward';
import * as territoryCameraBoundsModule from '../../assets/script/app/territory/model/TerritoryCameraBounds';
import * as territoryViewUtilModule from '../../assets/script/app/territory/view/TerritoryViewUtil';
import { buildTerritoryStationStates } from '../../assets/script/app/territory/application/TerritoryViewState';

/** 旧渲染夹具使用最小进度桩；仍由真实投影生成 Controller 提供的发布数据。 */
export function mapInputWithProjection(input: any): any {
    if (input.stationStates) return input;
    const progress = input.progress;
    return { randomResourceOpenableCells: [], pendingRandomResourceCells: [], ...input, stationStates: buildTerritoryStationStates({
        ...input,
        progress: {
            isCellUnlocked: id => progress.isCellUnlocked(id),
            isOwned: id => progress.isOwned(id),
            isAreaPassed: id => progress.isAreaPassed?.(id) ?? false,
            isDisabled: id => progress.isDisabled?.(id) ?? false,
            explorationAt: id => progress.explorationAt?.(id) ?? null,
            checkUnlock: (id, power) => progress.checkUnlock?.(id, power) ?? { ok: true },
        },
    }) };
}

export function stationRenderWithProjection(_view?: unknown): (...args: any[]) => any {
    const { stationRenderOf } = loadTerritoryStationPresentation();
    return (site, input, ...args) => stationRenderOf(site,
        mapInputWithProjection({ ...input, map: { ...input.map, sites: [site] } }), ...args);
}

/**
 * 把 `TerritoryMapView.ts` 装进 `vm` 沙箱（桩表**只此一份**）。
 *
 * 谁要跑地图视图的渲染分支（随机格 / 站点格 / 颜色判据）都从这里拿类，
 * 别再各自抄一份 190 行的桩表 —— 抄一份就是"新增 import 时只补了一边"，
 * 另一边以 `Unexpected dependency` 红给你看。
 *
 * ⚠️ 新增 MapView 的 import 时**必须**在这里补桩，否则所有引用者一起红。
 */
function loadTerritoryViewModule(entry: string, emit = (_event: string): void => {}): Record<string, any> {
    function loadViewModule(name: string): Record<string, unknown> {
        const source = readFileSync(`assets/script/app/territory/view/${name}.ts`, 'utf8');
        const code = ts.transpileModule(source, { compilerOptions: {
            experimentalDecorators: true,
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
        } }).outputText;
        const exports: Record<string, unknown> = {};
        runInNewContext(code, { exports, require: requireViewModule });
        return exports;
    }

    const presentation = loadViewModule('TerritoryStationPresentation');
    let hexGridPool: Record<string, unknown> | null = null;
    let hexItem: Record<string, unknown> | null = null;
    let ghostLayer: Record<string, unknown> | null = null;
    let rewardFxCoordinator: Record<string, unknown> | null = null;
    function requireViewModule(id: string): unknown {
        if (id === './TerritoryStationPresentation') return presentation;
        if (id === './TerritoryHexGridPool') return hexGridPool ??= loadViewModule('TerritoryHexGridPool');
        if (id === './TerritoryHexItem') return hexItem ??= loadViewModule('TerritoryHexItem');
        if (id === './TerritoryGhostLayer') return ghostLayer ??= loadViewModule('TerritoryGhostLayer');
        if (id === './TerritoryRewardFxCoordinator') return rewardFxCoordinator ??= loadViewModule('TerritoryRewardFxCoordinator');
            if (id === 'cc') return {
                _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
                Component: class {},
                // `paintHexes` 把地皮色写回绝对白（状态不再靠染色）⇒ 桩要提供 `Color.WHITE`。
                Color: { WHITE: { r: 255, g: 255, b: 255, a: 255 } },
                game: { totalTime: 0 },
                // 六边格池化：`buildHexNode` 会按 `Sprite.SizeMode.CUSTOM` 建兜底模板。
                UITransform: class { contentSize = { width: 0, height: 0 }; setContentSize(w = 0, h = 0) { this.contentSize = { width: w, height: h }; } },
                Sprite: class { static SizeMode = { CUSTOM: 0, TRIMMED: 1, RAW: 2 }; static Type = { SIMPLE: 0 }; trim = true; sizeMode = 0; enabled = true; spriteFrame: any = null; color: any = null; },
                UIOpacity: class { opacity = 255; },
                Material: class {},
                Prefab: class {},
                instantiate: () => null,
                // 2026-11-11：坐标换算的行为测试会走到 `new Vec3()`（宿主局部坐标），
                // 桩只需要可构造；真实矩阵由测试自己的假 UITransform 提供。
                Vec3: class { constructor(public x = 0, public y = 0, public z = 0) {} },
                // `mountRewardFxLayer` 的行为测试会真的建一个顶层节点；只覆盖它用到的方法。
                Node: class {
                    isValid = true;
                    layer = 0;
                    children: any[] = [];
                    parent: any = null;
                    siblingIndex = -1;
                    destroyed = 0;
                    active = true;
                    position = { x: 0, y: 0, z: 0 };
                    scale = { x: 1, y: 1, z: 1 };
                    worldScale = { x: 1, y: 1, z: 1 };
                    private readonly comps = new Map<unknown, any>();
                    constructor(public name = '') {}
                    setParent(parent: any) { this.parent = parent; parent.children.push(this); }
                    addChild(child: any) { child.setParent(this); }
                    setPosition(x = 0, y = 0, z = 0) { this.position = { x, y, z }; }
                    setWorldPosition() {}
                    setScale(x = 1, y = 1, z = 1) { this.scale = { x, y, z }; }
                    setWorldScale() {}
                    getChildByName(name: string) { return this.children.find(child => child.name === name) ?? null; }
                    getComponent(Type?: any) { return Type ? (this.comps.get(Type) ?? null) : null; }
                    addComponent(Type?: any) {
                        const comp = typeof Type === 'function' ? new Type() : { setContentSize() {} };
                        comp.isValid = true;
                        comp.node = this;
                        if (Type) this.comps.set(Type, comp);
                        return comp;
                    }
                    setSiblingIndex(index: number) { this.siblingIndex = index; }
                    destroy() { this.destroyed += 1; this.isValid = false; }
                },
            };
            if (id.endsWith('/HexGridLayout')) return hexGridLayoutModule;
            // 镜头推镜控制器（从 MapView 拆出的纯类）：沙箱不验镜头轨迹，给同形桩。
            if (id === './TerritoryCameraRig') {
                return {
                    TerritoryCameraRig: class {
                        isActive = false;
                        capture() { this.isActive = true; }
                        apply() {}
                        restore() { this.isActive = false; }
                    },
                };
            }
            // 视图小工具（dt 清洗 / 透明度写入 / 活跃表推进）：真实现可从 Node 直接加载。
            if (id === './TerritoryViewUtil') return territoryViewUtilModule;
            // 2026-10-15 起 MapView 不再 import `TerritoryMapConfig` 的运行时值
            // （两步式名单连同 `isTerritoryTwoStepCell` 已删除，关卡一律按站点类型判定）
            // ⇒ 这里不需要再给 TerritoryMapConfig 打桩。
            // `bottomAnchor` 判定（69008~69015 底部对齐）由 TerritoryMapView 调用，
            // 桩里必须给函数，否则 `undefined is not a function`；本夹具只关心文案 ⇒ 恒 false。
            if (id === './TerritoryStationView') {
                // `setConditionSpawnScale`：「未解锁 → 可激活」的 1s 过渡会往站点视图写价格系数，
                // 桩上必须有这个方法，否则锁一消失就 `is not a function`（真视图在
                // `TerritoryStationView` 里，曲线由 `territory-unlock-transition` 单测）。
                return { TerritoryStationView: class { setConditionSpawnScale() {} }, territoryUsesBottomAnchor: () => false,
                    TerritoryRandomResourceTarget: { RandomResource: 'randomResource' } };
        }
        if (id === './TerritoryResourceGainView') return { TerritoryResourceGainView: class {} };
        // 首领关守卫 / 宝箱救援英雄（2026-12 批次）：本夹具不演这两条，给空壳。
        if (id === './TerritoryBossGuardView') return { TerritoryBossGuardView: class {} };
        if (id === './TerritoryChestRescueHeroView') return {
            TerritoryChestRescueHeroView: class {
                hasVisuals = false;
                setPopSettledHandler(): void {}
                sync(): void {}
                clear(): void {}
                step(): void {}
                hasVisual(): boolean { return false; }
                playPop(): boolean { return false; }
                modelTopOffset(): number | null { return null; }
                modelTopAnchor(): { x: number; y: number } | null { return null; }
            },
        };
        // 角色点击表情（2026-12-17）：本夹具不验表情，给同形空壳。
        if (id === './TerritoryCharacterEmoteView') return {
            TerritoryCharacterEmoteView: class {
                hasActive = false;
                setArt(): void {}
                clear(): void {}
                play(): boolean { return false; }
                step(): void {}
            },
        };
        // 关卡空格首通奖励展示（2026-12-18）：本夹具只关心站点文案 / 层级，给同形空壳。
        if (id === './TerritoryStageRewardView') {
            return {
                TerritoryStageRewardView: class {
                    hasCells = false;
                    setArt(): void {}
                    sync(): any[] { return []; }
                    clear(): void {}
                    step(): void {}
                },
            };
        }
        if (id === './TerritoryChestRescueBubbleView') return {
            TerritoryChestRescueBubbleView: class { hasVisuals = false; sync() {} step() {} clear() {} },
        };
        // 本夹具不生成巡逻模型；真实位移和清理在 territory-monster-patrol 中验证。
        if (id === './TerritoryMonsterPatrolView') return { TerritoryMonsterPatrolView: class {} };
        // 随机格「飞向英雄按钮」（2026-11-10 需求 ②）：夹具只关心站点文案，给个空壳即可。
        if (id === './TerritoryHeroFlight') return { TerritoryHeroFlight: class {} };
        // 飞行时长 / 曲线真源（纯函数 + cc easing）：给真模块，避免桩里抄速度 / 时长。
        if (id === './TerritoryHeroReward') return territoryHeroRewardModule;
        if (id === '../model/TerritoryCameraBounds') return territoryCameraBoundsModule;
        // 喷发粒子（2026-10-16 row17）：夹具只关心站点文案，给个空壳即可。
        if (id === './TerritoryGainBurst') return {
            TerritoryGainBurst: class {},
        };
        // 飘字分流常量（银币 7 / 体力 9）与落点间距：夹具只关心站点文案，给空壳即可。
        if (id.endsWith('/TerritoryResourceGain')) return {
            TERRITORY_GAIN_STACK_GAP_PX: 40,
            TERRITORY_GAIN_START_LIFT_PX: 40,
            TERRITORY_SILVER_RES_ID: 7,
            TERRITORY_STAMINA_RES_ID: 9,
        };
        // 翻格表现（与对局共用曲线）：夹具只关心站点文案，给一个空壳即可。
        if (id === './TerritoryHexFlip') return {
            TerritoryHexFlip: class {
                setEffect() {}
                step() { return false; }
                play() { return false; }
                reset() {}
                isPlaying() { return false; }
            },
        };
        if (id === './TerritoryTheme') return {
            TERRITORY_COLORS: {
                gold: 'gold', locked: 'locked', cleared: 'cleared', danger: 'danger', randomConditionText: 'red',
                randomAvailableText: 'white',
            },
            TERRITORY_STATION_STATE: {
                Owned: 'owned', Exploring: 'exploring', Available: 'available', Locked: 'locked',
            },
            territoryStationTint: () => 'gold',
            territoryBossTint: () => 'danger',
            territoryUnboundTint: () => 'async-brown',
        };
        if (id.endsWith('/TerritoryTexts')) return {
            TERRITORY_TEXTS: {
                randomResource: '随机资源',
                openCost: (silver: number, stamina: number) => `${silver}银 ${stamina}体`,
            },
            TERRITORY_UNBOUND_TYPE_NAMES: { fixedResource: '固定资源点' },
        };
        // 事件契约：纯常量表，给桩（与 `view/TerritoryEvents.ts` 同值）。
        if (id === './TerritoryEvents') return {
            TERRITORY_EVENTS: {
                STATION_CLICK: 'territory:station-click',
                PREVIOUS_CHAPTER: 'territory:previous-chapter',
                NEXT_CHAPTER: 'territory:next-chapter',
                DETAIL_CLOSE: 'territory:detail-close',
                DETAIL_START: 'territory:detail-start',
            },
        };
        // MapView 按站点类型命名常量判定（2026-10-19 起），需运行时值桩。
        if (id === '../model/TerritoryMapConfig') return {
            isTerritoryBattleSite,
            // 宝箱口径（fixedResource + patrolChest）由真实模块提供：
            // 视图里 `stationRenderOf` / `isCellPassed` / `syncChestSpawnView` 都走它，
            // 桩里缺这个函数会直接 `undefined is not a function`。
            isTerritoryChestSite,
            // 「只展示模型」的装饰建筑 id（3 开头号段，2026-12-14 第 198 批）：
            // `stationRenderOf` 用它决定「不长宝箱小图标」，桩里缺了直接 TypeError。
            isTerritoryModelBuildingId,
            // 紫箱体量（2026-12-15「紫色宝箱按照红色宝箱大小调整」）：`buildScaleOf` 在空
            // `buildingId` 的固定资源宝箱上回退它，桩里缺了会让 `iconScale` 变成 `undefined`。
            TERRITORY_FIXED_CHEST_ART_SCALE,
            TERRITORY_SITE_TYPE: {
                Stage: 'stage', Boss: 'boss', AsyncPvp: 'asyncPvp',
                FixedResource: 'fixedResource', Bonus: 'bonus', PatrolChest: 'patrolChest',
            },
        };
        // 内容层留白与偏移补偿全是纯函数、零 `cc` ⇒ 直接复用真模块，避免桩里复制过时公式。
        if (id.endsWith('/TerritoryMapLayout')) return territoryMapLayoutModule;
        if (id.endsWith('/TerritoryMapZoom')) return territoryMapZoomModule;
        // 开箱表演 / 点击反馈（2026-10-22）：`TerritoryMapView` 新增的两个表现层，
        // 与本用例关注的渲染分支无关 ⇒ 给空壳（它们的曲线在 `territory-chest-animation`
        // / `territory-tap-feedback` 里单独测）。
        if (id === './TerritoryChestView') return { TerritoryChestView: class {} };
        if (id === './TerritoryTapFeedback') return { TerritoryTapFeedback: class {} };
        // 新地块生成（2026-10-22）：本用例只跑 `syncStations` 的「随机格用哪套图」分支，
        // 进场动画不参与判据 ⇒ 空壳（曲线在 `territory-hex-spawn` 里单独测）。
        if (id === './TerritoryHexSpawn') return {
            TerritoryHexSpawn: class {
                isPlaying() { return false; }
                play() { return false; }
                opacityOf() { return null; }
                stop() {}
                reset() {}
                step() { return false; }
                remainingSeconds() { return 0; }
            },
        };
        if (id === './TerritoryHexSpawnCurve') return territoryHexSpawnModule;
        // 未解锁云（2026-10-23）：`TerritoryMapView` 又多了一条表现层依赖。本用例关注的
        // 渲染分支与云无关（云的层序 / 帧序 / 消散在 `territory-cloud` 里单独测）⇒ 空壳，
        // 成员按 MapView 实际调用面补齐（`attach` / `setFrames` / `sync` / `step` / `reset`）。
        if (id === './TerritoryCloudView') return {
            TERRITORY_CLOUD_LAYER_NODE: 'CloudLayer',
            TerritoryCloudView: class {
                attach(): void {}
                setFrames(): void {}
                setKeepOutPoints(): void {}
                sync(): void {}
                step(): void {}
                reset(): void {}
            },
        };
        // 未解锁云的**格位集合**（2026-10-23）：MapView 多了一条来自 model 的**值导入**
        // （`territoryCloudCells`），不只是 class。本用例的判据与云无关 ⇒ 给空集合
        // （视图那边全是空壳，没人读这些常量）。
        if (id === './TerritoryCloud') return {
            territoryCloudCells: () => [],
            TERRITORY_CLOUD_SCALE: 1,
            TERRITORY_CLOUD_ART_OFFSET_Y: -21,
        };
        // 通关换色（2026-10-23 第三轮）：MapView 的又一条表现层依赖，与本用例关注的
        // 「随机格只显示银币图标 + 数量」无关 ⇒ 空壳（曲线在 `territory-hex-recolor` 里单独测）。
        if (id === './TerritoryHexRecolor') return {
            TERRITORY_HEX_RECOLOR_NEW_NODE: 'HexRecolorNew',
            TERRITORY_HEX_RECOLOR_OLD_NODE: 'HexRecolorOld',
            TerritoryHexRecolor: class {
                step(): void {}
                stop(): void {}
                reset(): void {}
                isPlaying() { return false; }
                play(): void {}
                hideGround(): void {}
            },
        };
        if (id === './TerritoryHexRecolorCurve') return {
            territoryHexRecolorDelays: () => new Map<number, number>(),
        };
        //  事件走 `EventMgr` 全局中控（组件侧 emit、页面侧 on 都经它）。
        if (id.includes('event/EventMgr')) {
            return { EventMgr: { instance: { emit, on() {}, offTarget() {} } } };
        }
        if (id === '../application/TerritoryEvents') return mvcEvents;
        // 宝箱提示气泡 / 前置宝箱跳动（2026-11-02）：本用例关注的分支与它无关 ⇒ 给「不挂气泡、
        // 不跳」的退化桩（三条规则在 `territory-chest-hint` 里按**真模块**测）。
        // 气泡文案真源（2026-11-02 起搬进 model）：直接给**真模块**，别抄一份拼法 ——
        // 抄一遍就等于两边各改一半也能一起绿。
        if (id === '../model/TerritoryLevelBubble') return territoryLevelBubbleModule;
        if (id === '../model/TerritoryTapShake') return territoryTapShakeModule;
        // 「一个节点只在一块地上长 UI」的分组判据（2026-11-09）：给**真模块** ——
        // 退化成「空集合」会让「兄弟格被隐掉」的断言假绿，抄一份分组规则又会两边各改一半。
        if (id === '../model/TerritoryNodeUI') return territoryNodeUIModule;
        // 「预告首领关」过场的时间轴（2026-11-09）：给**真模块**（纯函数、零 cc）。
        // 退化成空实现会让「什么时候推镜 / 什么时候放开压住格」的断言无从断言。
        if (id === './TerritoryPreviewCinema') return territoryPreviewCinemaModule;
        // 战斗过场曲线（2026-11-02）：纯函数、与本文件判据无关 ⇒ 给真模块，别抄一份常量。
        if (id === './TerritoryBattleApproach') return territoryBattleApproachModule;
        // 2026-11-02 整页过场：地图视图新增的云盖层依赖。这组用例不演过场 ⇒ 给个空壳，
        // 千万别写 `throw` 兜底就完事（新增 import 必须同步补桩，见 `Unexpected dependency`）。
        if (id === './TerritoryBattleCover') {
            return { TerritoryBattleCover: class { setFrame() {} build() { return false; } apply() {} clear() {} destroy() {} dispose() {} } };
        }
        // 宝箱气泡底图 / 排版常量（2026-11-02 换 `frame_04`）⇒ 给真模块。
        if (id === '../model/TerritoryChestBubble') return territoryChestBubbleModule;
        // 条件气泡（2026-12-11 第 186 批）：纯模型、零 cc ⇒ 同样给真模块
        //（交替相位 / 数字口径要真算，别用桩糊过去）。
        if (id === '../model/TerritoryConditionBubble') return territoryConditionBubbleModule;
        if (id === '../model/TerritoryChestHint') return {
            TERRITORY_CHEST_HINT_SECONDS: 1.5,
            territoryChestHintBounceOffset: () => 0,
            territoryChestHintCell: () => null,
            territoryPrerequisiteChestCell: () => null,
        };
        // 「银币 / 体力够不够」的纯函数（2026-11-03）：给**真模块**，颜色判据不在这里验
        // （专项在 `territory-wallet-shortfall`），但退化成"永远够"会让颜色断言假绿。
        if (id === '../model/TerritoryCostShortfall') return territoryCostShortfallModule;
        // 「未解锁 → 可激活」的 1s 过渡曲线（2026-11-09）：纯函数、零 cc ⇒ 给**真模块**。
        // 退化成一个常量会让「锁该缩到几倍 / 价格该不该已经长出来」这类断言失去意义。
        if (id === './TerritoryUnlockTransition') return territoryUnlockTransitionModule;
        // 锁住的地块「点一下摇锁」（2026-11-30）与页面级地形底图（2026-12-01）：都是零 `cc` 纯函数，
        // 给**真模块**（专项在 `territory-lock-shake` / `territory-page-background`）。
        if (id === '../model/TerritoryLockShake') return territoryLockShakeModule;
        if (id === '../model/TerritoryMapBackground') return territoryMapBackgroundModule;
        // 「这一格站模型」的唯一谓词（3 开头建筑 id / 预告卡牌形象）：给**真模块**。
        if (id === '../model/TerritoryBonusCard') return territoryBonusCardModule;
        // 序列帧建筑清单（木马玩具 `69006`）：`syncStations` 按 buildingId 查「点一次播几轮」。
        if (id === '../model/TerritorySeriesBuilding') return territorySeriesBuildingModule;
        if (id === '../model/TerritoryMowerIdle') return territoryMowerIdleModule;
        if (id === '../model/TerritoryBattleWall') return territoryBattleWallModule;
// 关卡营地两态外观（69004 暗版 / 亮版）：纯表 ⇒ 真模块。
if (id === '../model/TerritoryBuildingVariant') return territoryBuildingVariantModule;
        if (id === '../model/TerritoryBuildingLift') return territoryBuildingLiftModule;
        if (id === '../model/TerritoryDecorationScatter') return territoryDecorationScatterModule;
        // 巡逻宝箱 3/4 级光环的档位映射 / 地图侧局部缩放（2026-12-03）：纯函数、零 cc ⇒ 真模块。
        if (id === '../model/TerritoryMonsterBoxAura') return territoryMonsterBoxAuraModule;
        if (id === '../model/TerritoryMonsterPatrol') return territoryMonsterPatrolModule;
        // 镜头居中格的「引导抖动」（2026-12-03 第 102 批）：抖 1.5s → 歇 4s → 再抖。
        // 零 `cc` 纯函数 ⇒ 给**真模块**（退化成一个常量会让「间歇期必须归零」这类断言假绿）。
        // ⚠️ 它自己也 import 了 `TerritoryChestHint`（纵向曲线复用宝箱跳动那条），
        // 那份是真 Node 模块，与本文件上面那个"全 0 桩"互不影响。
        if (id === '../model/TerritoryGuideShake') return territoryGuideShakeModule;
        // 推镜控制器（从 MapView 拆出的纯类）：沙箱不验镜头轨迹，给同形桩（本文件另一处
        // `loadTerritoryStationPresentation` 的桩表里已有一份同样的，两处保持一致）。
        if (id === './TerritoryCameraRig') {
            return {
                TerritoryCameraRig: class {
                    isActive = false;
                    capture() { this.isActive = true; }
                    apply() {}
                    restore() { this.isActive = false; }
                },
            };
        }
        // BOSS 关承载格上的待机 spine（§129）：本夹具只关心地块 / 站点 / 抖动通道，
        // 要不要站 BOSS、站多大、气泡抬多高都在 `territory-boss-guard` 里按**真模块**测。
        // 桩必须给全调用面：`sync`（带 4 个参数）/ `clear` / `heightOf` / `topOf`
        // （编号气泡按「可见顶端」抬，见第 157 批）。
        if (id === './TerritoryBossGuardView') {
            return {
                TERRITORY_BOSS_GUARD_SCALE_MAX: 2,
                bossGuardVisibleTop: () => 0,
                TerritoryBossGuardView: class {
                    sync(): void {}
                    clear(): void {}
                    heightOf(): number { return 0; }
                    topOf(): number { return 0; }
                },
            };
        }
        if (id === './TerritoryChestRescueHeroView') {
            return {
                TerritoryChestRescueHeroView: class {
                    hasVisuals = false;
                    setPopSettledHandler(): void {}
                    sync(): void {}
                    clear(): void {}
                    step(): void {}
                    hasVisual(): boolean { return false; }
                    playPop(): boolean { return false; }
                    modelTopOffset(): number | null { return null; }
                    modelTopAnchor(): { x: number; y: number } | null { return null; }
                },
            };
        }
        if (id === './TerritoryCharacterEmoteView') {
            return {
                TerritoryCharacterEmoteView: class {
                    hasActive = false;
                    setArt(): void {}
                    clear(): void {}
                    play(): boolean { return false; }
                    step(): void {}
                },
            };
        }
        // 关卡空格首通奖励展示（2026-12-18）：本夹具只关心站点文案 / 层级，给同形空壳。
        if (id === './TerritoryStageRewardView') {
            return {
                TerritoryStageRewardView: class {
                    hasCells = false;
                    setArt(): void {}
                    sync(): any[] { return []; }
                    clear(): void {}
                    step(): void {}
                },
            };
        }
        // 锁住地块头顶的「解锁条件」气泡（2026-12-11 第 186 批，取代 182d 的进度条）：
        // 本夹具不验落点 / 数字（专项在 `territory-condition-bubble`），只要它不崩即可。
        if (id === './TerritoryConditionBubbleView') {
            return {
                TerritoryConditionBubbleView: class {
                    sync(): void {}
                    step(): void {}
                    clear(): void {}
                    applyAlternation(): void {}
                    hasVisuals = false;
                    /** 第 186d 批：解锁格飞来的地块图标 + 数字滚动；夹具里恒无动效。 */
                    hasAnimations = false;
                },
            };
        }
        // 海面波光两层（大波浪 / 细碎波光，2026-12-10）：本夹具只关心站点 / 地块渲染，
        // 波光走的是材质 uniform，节点层什么都不画 ⇒ 空壳即可（tiling / 漂移口径在
        // `territory-sea-waves` 里按**真模型**测）。
        if (id === './TerritorySeaWavesView') {
            return {
                TerritorySeaWavesView: class {
                    hasVisuals = false;
                    attach(): void {}
                    applyArt(): void {}
                    sync(): void {}
                    step(): void {}
                    reset(): void {}
                    dispose(): void {}
                },
            };
        }
        throw new Error(`Unexpected dependency: ${id}`);
    }

    return entry === 'TerritoryStationPresentation' ? presentation : loadViewModule(entry);
}

export function loadTerritoryStationPresentation(): Record<string, any> {
    return loadTerritoryViewModule('TerritoryStationPresentation');
}

export function loadTerritoryMapViewClass(emit?: (event: string) => void): any {
    return loadTerritoryViewModule('TerritoryMapView', emit).TerritoryMapView;
}
