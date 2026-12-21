import { readTerritorySource } from './helpers/territory-source';
import * as territoryViewUtilSandbox from '../assets/script/app/territory/view/TerritoryViewUtil';
import { loadTerritoryStationPresentation } from './helpers/territory-map-view-sandbox';
import * as territoryMapZoomModule from '../assets/script/app/territory/model/TerritoryMapZoom';
import * as territoryConditionBubbleModule from '../assets/script/app/territory/model/TerritoryConditionBubble';
import { isTerritoryBattleSite, isTerritoryChestSite, TERRITORY_FIXED_CHEST_ART_SCALE } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { stationRenderWithProjection } from './helpers/territory-map-view-sandbox';
import * as mvcEvents from '../assets/script/app/territory/application/TerritoryEvents';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
    MAP_MARKER_BUBBLE_FRAME_PASSED_PATH,
    MAP_MARKER_BUBBLE_FRAME_PENDING_PATH,
} from '../assets/script/app/common/MapMarkerBadge';
import { assetPath } from './helpers/asset-paths';
import * as territoryLevelBubbleModule from '../assets/script/app/territory/model/TerritoryLevelBubble';
import * as territoryTapShakeModule from '../assets/script/app/territory/model/TerritoryTapShake';
import * as territoryNodeUIModule from '../assets/script/app/territory/model/TerritoryNodeUI';
import * as territoryPreviewCinemaModule from '../assets/script/app/territory/view/TerritoryPreviewCinema';
import * as territoryCostShortfallModule from '../assets/script/app/territory/model/TerritoryCostShortfall';
import * as territoryUnlockTransitionModule from '../assets/script/app/territory/view/TerritoryUnlockTransition';
import * as territoryBattleApproachModule from '../assets/script/app/territory/view/TerritoryBattleApproach';
import * as territoryPatrolPassedCellsModule from '../assets/script/app/territory/model/TerritoryMonsterPatrol';
import * as territoryLockShakeModule from '../assets/script/app/territory/model/TerritoryLockShake';
import * as territoryMapBackgroundModule from '../assets/script/app/territory/model/TerritoryMapBackground';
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
// 原地割草机间歇动画（第 237 批）：`TerritoryMapView` 新 import 的 69023 判据，纯模型零 cc ⇒ 真模块。
import * as territoryMowerIdleModule from '../assets/script/app/territory/model/TerritoryMowerIdle';
// 领地红战斗地块外墙（2026-12-18，§268）：`TerritoryMapView` 新 import 的纯模型 ⇒ 真模块。
import * as territoryBattleWallModule from '../assets/script/app/territory/model/TerritoryBattleWall';
import * as hexGridLayoutModule from '../assets/script/core/hex/HexGridLayout';

/**
 * 领地图纸「地皮 + 格面框」的判据（2026-10-16 山猫需求）。
 *
 * ## 口径原文
 *
 * 「未解锁用 `img_land_02`，通关用 `img_land_01`；Boss 解锁在格子上放 `frame_01`，
 *   异步关卡解锁 `frame_04`，宝箱用 `fram_02`；frame 是放在立体格子上；
 *   通关了，frame 要去掉，用 `img_land_01`。」
 *
 * 逐条落成的实现口径：
 * | 格子状态 | 地皮 | 格面框 |
 * |---|---|---|
 * | **未解锁（被前置卡住）** | **`tileGray`（`img_land_03` 灰地皮，2026-12-14 第 209 批）** | **无** + 承载格白锁 |
 * | **可激活（显示银币 / 体力）· 随机格 / 固定资源宝箱 / 关卡 / 首领 / 异步 / 巡逻宝箱** | `tileLocked`（`img_land_02` 红台面；固定资源格 2026-12-16 第 250 批、随机格第 252 批改回红） | **无**（第 216 批撤掉第 201 批的红 `frame_01`） |
 * | 已解锁未通关 · 中立格 | `tileLocked`（`img_land_02` 红台面） | 无 |
 * | 已解锁未通关 · 首领 / 普通关卡 / 异步关卡 / 巡逻宝箱 | `tileLocked`（`img_land_02` 红台面） | **无**（2026-12-18 起与「待激活」统一为纯红台面，红 `frame_01` 全退役） |
 * | 已解锁未通关 · 固定资源宝箱 | `tileLocked`（`img_land_02` 红台面） | **无**（2026-12-16 第 253 批：蓝罩 `fram_02` 会把红台染灰蓝，撤掉） |
 * | **已通关 / 已领取** | **`tileCleared`（`img_land_01` 草地）** | **无** |
 *
 * 2026-12-02 换图：地皮 126×117 → **128×126**、格面框 124×92 → **126×95**，且「锁住的格」
 * 从「换一张整块灰地皮」改成「在格面框那层压一张灰」—— 新美术只给了格面（126×95 半透明），
 * 塞进地皮槽会让格面比邻居低 15px、2.5D 侧壁整块消失。状态语义一字未改。
 *
 * 2026-12-14 第 209 批：美术交了三张**同构**地皮（绿 `img_land_01` / 红 `img_land_02` / 灰
 * `img_land_03`，均 128×126、台面 95 + 侧壁 31，alpha 轮廓逐行一致）⇒「被卡住」回到**地皮层**，
 * `frame_04` 那层灰面退役（不再加载）。灰格与邻居同高同厚度，比一层覆盖图干净；语义仍一字未改。
 *
 * 2026-12-14 第 212 批用户：「消耗银币可激活的状态下的随机格和固定格改成绿色地块」——
 * 地皮多出第四档：**可花银币激活的资源格**（`randomSites.candidateCells` + `fixedResource` 宝箱）
 * 从红台面改吃 `tileCleared`。
 *
 * 2026-12-16 第 250 批用户：「需要消耗银币激活 或者体力通过的固定格 也是显示红色，通过后再显示绿色」——
 * **固定资源宝箱改回红台面**（未通过一律红、通过 `isOwned` 后才草地）。
 *
 * 2026-12-16 第 252 批用户：「随机格也一起改成"未通过红色"」——
 * **随机资源格也改回红台面**：可激活 / 已解锁未领均 `tileLocked`，`passed`（已开启）后才草地。
 * 至此第 212 批「可激活资源格即绿」整体作废：绿台面只代表 `passed`（通关 / 领取 / 开启）。
 *
 * ⚠️ 这张表是**行为**口径，只能用 vm 桩跑真 `paintHexes` 验；源码正则只能当补充。
 * 早先「一张灰图 + 三色 tint」的实现整段删了，反向断言会挡住它回流。
 */

const MAP_VIEW_PATH = 'assets/script/app/territory/view/TerritoryMapView.ts';
const ASSETS_PATH = 'assets/script/app/territory/application/TerritoryPageAssets.ts';
const BUILDING_DIR = assetPath('image/buildings');

/** 剥掉注释再匹配（规则 104：注释里为解释"为什么不能这么写"会带上被禁的写法）。 */
const stripComments = (source: string): string =>
    source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ── 行为判据：用 vm 桩跑真 paintHexes ──────────────────────────────────

interface ICellState {
    readonly unlocked: ReadonlySet<number>;
    readonly owned: ReadonlySet<number>;
    readonly areaPassed: ReadonlySet<number>;
}

let cachedHexItemClass: any = null;

/** 格子节点 + 挂接真 `TerritoryHexItem` 组件（地皮与格面框统一由组件方法写入）。 */
function makeHexCell(frameSprite?: ReturnType<typeof makeFrameSprite>) {
    const component = {
        spriteFrame: null as unknown,
        enabled: false,
        color: { r: 0, g: 0, b: 0, a: 0, equals: () => false },
        contentSize: { width: 0, height: 0 },
        setContentSize(this: { contentSize: { width: number; height: number } }, w: number, h: number) {
            this.contentSize = { width: w, height: h };
        },
    };
    const item = new cachedHexItemClass();
    const node = {
        active: false,
        getComponent: (Type?: unknown) => (Type === cachedHexItemClass ? item : component),
    };
    item.node = node;
    item.groundSprite = component;
    item.groundTransform = component;
    if (frameSprite) {
        item.frameNode = frameSprite.node;
        item.frameSprite = frameSprite;
        item.frameTransform = frameSprite;
    }
    return { node, component };
}

/** 格面框的 Sprite：`applyHexFrame` 会读 `sprite.node.active` 与 `sprite.node.getComponent(UITransform)`。 */
function makeFrameSprite() {
    const sprite: {
        spriteFrame: unknown; enabled: boolean;
        contentSize: { width: number; height: number };
        setContentSize: (w: number, h: number) => void;
        node: { active: boolean; getComponent: () => unknown };
    } = {
        spriteFrame: null,
        enabled: false,
        contentSize: { width: 0, height: 0 },
        setContentSize(w: number, h: number) { sprite.contentSize = { width: w, height: h }; },
        node: { active: false, getComponent: () => sprite },
    };
    return sprite;
}

function loadMapView() {
    const source = readFileSync(MAP_VIEW_PATH, 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        experimentalDecorators: true,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
    } }).outputText;
    const moduleExports: Record<string, unknown> = {};
    const ccStub = {
        _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
        Component: class {},
        // `paintHexes` 把地皮色写回绝对白 ⇒ 桩要提供 `Color.WHITE`。
        Color: { WHITE: { r: 255, g: 255, b: 255, a: 255 } },
        Material: class {},
        Sprite: class { static SizeMode = { CUSTOM: 0, TRIMMED: 1, RAW: 2 }; static Type = { SIMPLE: 0 }; },
        UITransform: class {},
        UIOpacity: class {},
        Node: class {},
        Prefab: class {},
        instantiate: () => null,
    };
    const siblingCache = new Map<string, Record<string, unknown>>();
    const loadSibling = (name: string): Record<string, unknown> => {
        const cached = siblingCache.get(name);
        if (cached) return cached;
        const out: Record<string, unknown> = {};
        siblingCache.set(name, out);
        const raw = readFileSync(`assets/script/app/territory/view/${name}.ts`, 'utf8');
        const transpiled = ts.transpileModule(raw, { compilerOptions: {
            experimentalDecorators: true,
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
        } }).outputText;
        runInNewContext(transpiled, { exports: out, require: requireId });
        return out;
    };
    const requireId = (id: string): unknown => {
            if (id === './TerritoryStationPresentation') return loadTerritoryStationPresentation();
            if (id === './TerritoryHexGridPool') return loadSibling('TerritoryHexGridPool');
            if (id === './TerritoryGhostLayer') return loadSibling('TerritoryGhostLayer');
            if (id === './TerritoryRewardFxCoordinator') return loadSibling('TerritoryRewardFxCoordinator');
            if (id === './TerritoryHexItem') {
                const mod = loadSibling('TerritoryHexItem');
                cachedHexItemClass = mod.TerritoryHexItem;
                return mod;
            }
            if (id === 'cc') return ccStub;
            if (id.endsWith('/HexGridLayout')) {
                // 给**真模块**：视图新增 `HEX_GRID_FACE_CENTER_LIFT`（格面框落点 15.5）后，
                // 手写桩少了它就会写成 `setPosition(0, undefined, 0)` ⇒ 静默 NaN。
                return hexGridLayoutModule;
            }
            // `bottomAnchor` 判定（69008~69015 底部对齐）由 TerritoryMapView 调用，
            // 桩里必须给函数，否则 `undefined is not a function`；本夹具只关心地皮/格面 ⇒ 恒 false。
            if (id === './TerritoryStationView') {
                // `setConditionSpawnScale`：「未解锁 → 可激活」的 1s 过渡会往站点视图写价格系数，
                // 桩上必须有这个方法，否则锁一消失就 `is not a function`（真视图在
                // `TerritoryStationView` 里，曲线由 `territory-unlock-transition` 单测）。
                return { TerritoryStationView: class { setConditionSpawnScale() {} }, territoryUsesBottomAnchor: () => false };
            }
            if (id === './TerritoryResourceGainView') return { TerritoryResourceGainView: class {} };
            if (id === './TerritoryMonsterPatrolView') return { TerritoryMonsterPatrolView: class {} };
            if (id === './TerritoryBossGuardView') return { TerritoryBossGuardView: class { sync() {} clear() {} } };

            if (id === './TerritoryChestRescueHeroView') return { TerritoryChestRescueHeroView: class { sync() {} clear() {} modelTopOffset(): number | null { return null; } modelTopAnchor(): { x: number; y: number } | null { return null; } step() {} hasVisuals = false; hasVisual(): boolean { return false; } playPop(): boolean { return false; } setPopSettledHandler(): void {} } };
            if (id === './TerritoryCharacterEmoteView') return { TerritoryCharacterEmoteView: class { hasActive = false; setArt() {} clear() {} play(): boolean { return false; } step() {} } };
            if (id === './TerritoryStageRewardView') return { TerritoryStageRewardView: class { hasCells = false; setArt() {} sync() { return []; } clear() {} step() {} } };
            if (id === './TerritoryConditionBubbleView') return { TerritoryConditionBubbleView: class { sync() {} clear() {} applyAlternation() {} } };
            if (id === './TerritoryChestRescueBubbleView') return { TerritoryChestRescueBubbleView: class { sync() {} step() {} clear() {} } };
            // 喷发粒子（2026-10-16 row17）：夹具只关心地皮 / 格面框，给个空壳即可。
            if (id === './TerritoryGainBurst') return {
                TerritoryGainBurst: class {},
            };
            if (id.endsWith('/TerritoryResourceGain')) return {
                TERRITORY_GAIN_STACK_GAP_PX: 40,
                TERRITORY_GAIN_START_LIFT_PX: 40,
                TERRITORY_SILVER_RES_ID: 7,
                TERRITORY_STAMINA_RES_ID: 9,
            };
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
                    gold: 'gold', locked: 'locked', cleared: 'cleared', owned: 'owned',
                    danger: 'danger', exploring: 'exploring', available: 'available',
                    randomConditionText: 'red', randomAvailableText: 'white',
                },
                TERRITORY_STATION_STATE: {
                    Owned: 'owned', Exploring: 'exploring', Available: 'available', Locked: 'locked',
                },
                territoryStationTint: () => 'gold',
                territoryBossTint: () => 'danger',
                territoryUnboundTint: () => 'async-brown',
            };
            if (id.endsWith('/TerritoryTexts')) return {
                TERRITORY_TEXTS: { pendingConfig: '待配置', lockBadge: '锁' },
                TERRITORY_UNBOUND_TYPE_NAMES: {
                    stage: '关卡', boss: '首领', asyncPvp: '异步', fixedResource: '资源据点', bonus: '奖励据点',
                },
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
            // `isTerritoryChestSite` 也是运行时值（宝箱 = 固定据点 + 巡逻宝箱），缺了直接报
            // `undefined is not a function`。
            if (id === '../model/TerritoryMapConfig') return {
                isTerritoryBattleSite,
                isTerritoryChestSite,
                // 2026-12-15 紫箱体量：`TerritoryStationPresentation.buildScaleOf` 运行时读它。
                TERRITORY_FIXED_CHEST_ART_SCALE,
                TERRITORY_SITE_TYPE: {
                    Stage: 'stage', Boss: 'boss', AsyncPvp: 'asyncPvp',
                    FixedResource: 'fixedResource', Bonus: 'bonus', PatrolChest: 'patrolChest',
                },
            };
            // 内容层留白（2026-10-21）：`syncContentSize` 现在把「地图包围盒 + 四周留白」写进
            // 内容层，留白归 `TerritoryMapLayout` 统一算。本用例不校验尺寸，桩只保证宽度高度可用。
            if (id.endsWith('/TerritoryMapLayout')) return {
                // 2026-10-27：`contentPaddingBottom` 的初值直接取这个常量、偏移取它的一半，
                // 桩缺了会让字段变 `undefined`（尺寸算出 NaN，用例看着"莫名其妙整片红"）。
                TERRITORY_MAP_CONTENT_PADDING: 300,
                // 2026-10-27：顶部留白也是运行时值（`(bottom − top)/2` 决定内容层偏移），
                // 桩缺了同样会让偏移变 NaN ⇒ 一并给 0。
                TERRITORY_MAP_CONTENT_PADDING_TOP: 0,
                territoryMapContentShiftY: (padding = 300, top = 0) => (padding - top) / 2,
                territoryMapContentSize: (layout: { width: number; height: number }) => ({
                    width: layout.width,
                    height: layout.height,
                }),
            };
            // 相机缩放（第 126 批）：合并 / 夹取 / 锚点钉住都是零 `cc` 纯函数 ⇒ 给**真模块**
            // （桩里抄一份区间就会出现"改了两处只改一处也绿"）。
            if (id.endsWith('/TerritoryMapZoom')) return territoryMapZoomModule;
            // 开箱表演 / 点击反馈（2026-10-22）：`TerritoryMapView` 新增的两个表现层，
            // 与本用例关注的渲染分支无关 ⇒ 给空壳（它们的曲线在 `territory-chest-animation`
            // / `territory-tap-feedback` 里单独测）。
            if (id === './TerritoryChestView') return { TerritoryChestView: class {} };
            if (id === './TerritoryTapFeedback') return { TerritoryTapFeedback: class {} };
            // 新地块生成（2026-10-22）：只影响地皮的**透明度与缩放**，不改地皮 / 格面框的
            // 选图判据 ⇒ 空壳（曲线在 `territory-hex-spawn` 里单独测）。六个成员都要在，
            // 因为 `TerritoryMapView` 的 `syncGrid` / `syncFlip` / `applyHexSpawnFade` 都会调。
            if (id === './TerritoryHexSpawn') return {
                TerritoryHexSpawn: class {
                    isPlaying() { return false; }
                    play() { return false; }
                    opacityOf() { return null; }
                    stop() {}
                    reset() {}
                    step() { return false; }
                },
            };
            if (id === '../view/TerritoryHexSpawnCurve' || id === './TerritoryHexSpawnCurve') return {
                territoryHexSpawnDelays: () => new Map<number, number>(),
                territoryHexSpawnBatchSeconds: () => 0,
            };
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
            // 海面波光两层（2026-12-10）：MapView 在 `MapBackground` 下多挂了两层流动光带。
            // 本用例只验地块帧，波光只写材质 uniform ⇒ 空壳。
            if (id === './TerritorySeaWavesView') return {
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
            // 未解锁云的**格位集合**（2026-10-23）：MapView 多了一条来自 model 的**值导入**
            // （`territoryCloudCells`），不只是 class。本用例的判据与云无关 ⇒ 给空集合
            // （视图那边全是空壳，没人读这些常量）。
            if (id === '../view/TerritoryCloud' || id === './TerritoryCloud') return {
                territoryCloudCells: () => [],
                TERRITORY_CLOUD_SCALE: 1,
                TERRITORY_CLOUD_ART_OFFSET_Y: -21,
            };
            // 通关换色（2026-10-23 第三轮）：`TerritoryMapView` 又多了一条表现层依赖。
            // 它只影响**换色那两层的缩放 / 透明度**，不改地皮与格面框的选图判据
            // ⇒ 空壳（曲线在 `territory-hex-recolor` 里单独测）。
            // 六个成员按 MapView 实际调用面补齐：step / stop / reset / isPlaying / play / hideGround。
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
            if (id === '../view/TerritoryHexRecolorCurve' || id === './TerritoryHexRecolorCurve') return {
                territoryHexRecolorDelays: () => new Map<number, number>(),
            };
            //  事件走 `EventMgr` 全局中控（组件侧 emit、页面侧 on 都经它）。
            if (id.includes('event/EventMgr')) {
                return { EventMgr: { instance: { emit() {}, on() {}, offTarget() {} } } };
            }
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
            if (id === '../model/TerritoryChestHint') return {
                TERRITORY_CHEST_HINT_SECONDS: 1.5,
                territoryChestHintBounceOffset: () => 0,
                territoryChestHintCell: () => null,
                territoryPrerequisiteChestCell: () => null,
            };
            // 锁住的地块「点一下摇锁」（2026-11-30）与页面级地形底图（2026-12-01）：都是零 `cc` 纯函数，
            // 给**真模块**（专项在 `territory-lock-shake` / `territory-page-background`）。
            // 这里给退化桩也不影响本文件判据，但会掩盖「视图新加了 import 却没接上」这类问题。
            if (id === '../model/TerritoryLockShake') return territoryLockShakeModule;
            if (id === '../model/TerritoryMapBackground') return territoryMapBackgroundModule;
            // 序列帧建筑清单（木马玩具 69006）：syncStations 按 buildingId 查「点一次播几轮」。
            if (id === '../model/TerritorySeriesBuilding') return territorySeriesBuildingModule;
// 关卡营地两态外观（69004 暗版 / 亮版）：纯表 ⇒ 真模块。
if (id === '../model/TerritoryBuildingVariant') return territoryBuildingVariantModule;
            if (id === '../model/TerritoryBuildingLift') return territoryBuildingLiftModule;
            if (id === '../model/TerritoryDecorationScatter') return territoryDecorationScatterModule;
            // 「银币 / 体力够不够」的纯函数（2026-11-03）：给**真模块**，颜色判据不在这里验
            // （专项在 `territory-wallet-shortfall`），但退化成"永远够"会让颜色断言假绿。
            if (id === '../model/TerritoryCostShortfall') return territoryCostShortfallModule;
            // 「未解锁 → 可激活」的 1s 过渡曲线（2026-11-09）：纯函数、零 cc ⇒ 给**真模块**。
            if (id === '../view/TerritoryUnlockTransition' || id === './TerritoryUnlockTransition') return territoryUnlockTransitionModule;
            // 随机格「飞向英雄按钮」（2026-11-10 需求 ②）：本夹具不演这段，给个空壳即可。
            if (id === './TerritoryHeroFlight') return { TerritoryHeroFlight: class {} };
        if (id === '../model/TerritoryGuideShake') return territoryGuideShakeModule;
                        if (id === './TerritoryCameraRig') {
                return { TerritoryCameraRig: class { isActive = false; capture() { this.isActive = true; } apply() {} restore() { this.isActive = false; } } };
            }
            if (id === './TerritoryViewUtil') return territoryViewUtilSandbox;
            if (id === './TerritoryBossGuardView') return { TerritoryBossGuardView: class {} };
            if (id === './TerritoryChestRescueHeroView') return { TerritoryChestRescueHeroView: class { modelTopOffset(): number | null { return null; } modelTopAnchor(): { x: number; y: number } | null { return null; } } };
            if (id === './TerritoryConditionBubbleView') return { TerritoryConditionBubbleView: class { sync() {} clear() {} applyAlternation() {} } };
            if (id === './TerritoryChestRescueBubbleView') return { TerritoryChestRescueBubbleView: class { sync() {} step() {} clear() {} } };
            if (id === '../model/TerritoryConditionBubble') return territoryConditionBubbleModule;
            if (id === '../model/TerritoryMowerIdle') return territoryMowerIdleModule;
            if (id === '../model/TerritoryBattleWall') return territoryBattleWallModule;
            if (id === './TerritoryCharacterEmoteView') return { TerritoryCharacterEmoteView: class { hasActive = false; setArt() {} clear() {} play(): boolean { return false; } step() {} } };
            if (id === './TerritoryStageRewardView') return { TerritoryStageRewardView: class { hasCells = false; setArt() {} sync() { return []; } clear() {} step() {} } };throw new Error(`Unexpected dependency: ${id}`);
    };
    runInNewContext(code, {
        exports: moduleExports,
        require: requireId,
    });
    return moduleExports.TerritoryMapView as new () => Record<string, unknown>;
}

test('章节战斗站点气泡显示章节-关卡（连字符不留空格），未解锁条件格与资源点不带气泡', () => {
    const View = loadMapView();
    const view = new View();
    Object.assign(view, { stationIconOf: () => ({ name: 'building' }), stateOf: () => 'available' });
    const render = stationRenderWithProjection(view);
    let unlocked = true;
    const input = {
        stageByCell: new Map([[1, { chapterId: 3, stage: 12 }]]),
        art: { randomSilverIcon: {}, levelBubbleFrame: { name: 'frame_01' } }, siteOpenableCells: [1], pendingFixedResourceCells: [],
        map: { sites: [] },
        progress: { isCellUnlocked: () => unlocked, isOwned: () => false, isAreaPassed: () => false },
    };
    for (const type of ['stage', 'boss', 'asyncPvp']) {
        const site = { cellId: 1, type, configId: '10012', unlock: { silverCost: 399, requiredCells: [] } };
        unlocked = true;
        // 2026-10-28 按美术效果图对齐：`1-1` 连字符两侧**没有空格**，
        // 字距交给 `MAP_MARKER_BADGE_SPACING_X`，不能再往字符串里塞空格。
        // 🔴 同日第二轮：**异步据点不写编号，写 `PVP`** —— 它可重复挑战，
        //    编号会被读成"第 12 关，打一次就过"（详见 `TERRITORY_ASYNC_PVP_BUBBLE_TEXT`）。
        assert.equal(render(site, input).levelBubble, type === 'asyncPvp' ? 'PVP' : '3-12',
            '主线/首领显示章节-关卡；异步据点固定 PVP');
        assert.equal(render(site, input).levelBubbleFrame, input.art.levelBubbleFrame);
        unlocked = false;
        const locked = render(site, input);
        assert.equal(locked.levelBubble, undefined);
        assert.equal(locked.isCondition, true);
    }
    unlocked = true;
    assert.equal(render({ cellId: 1, type: 'fixedResource' }, input).levelBubble, undefined);
});

test('气泡底图必须按通关状态分色：未通关红 frame_02 / 已通关蓝 frame_03，且都能在磁盘上找到', () => {
    // 🔴 2026-10-29 10:11 用户（附截图圈出蓝色 `1-2`）：「需要区分未通关关卡的气泡 icon 底色是红色」。
    // 2026-10-28 16:23 那句「改回蓝色」说的是**已通关那颗变绿**，不是要所有气泡同色。
    assert.equal(MAP_MARKER_BUBBLE_FRAME_PENDING_PATH, 'image/spawn-region/frame_02/spriteFrame',
        '未通关必须是红色那张（spawn-region 下的 frame_02）');
    assert.equal(MAP_MARKER_BUBBLE_FRAME_PASSED_PATH, 'image/spawn-region/frame_03/spriteFrame',
        '已通关保持蓝色那张（spawn-region 下的 frame_03）');
    assert.notEqual(MAP_MARKER_BUBBLE_FRAME_PASSED_PATH, MAP_MARKER_BUBBLE_FRAME_PENDING_PATH,
        '两档必须不同图，否则「通没通过」在气泡上分不出来');
    for (const path of [MAP_MARKER_BUBBLE_FRAME_PASSED_PATH, MAP_MARKER_BUBBLE_FRAME_PENDING_PATH]) {
        assert.match(path, /^image\/spawn-region\/frame_0[123]\/spriteFrame$/,
            '必须落在 spawn-region 下 —— image/buildings/ 里同名的是首领的红色六边形格面框');
        const png = `assets/bundles/battle/${path.replace('/spriteFrame', '')}.png`;
        assert.equal(existsSync(png), true, `美术切图缺失：${png}`);
    }
});

test('气泡底图按「通没通过」二选一：未通关红、已通关蓝，红图缺失回退蓝图', () => {
    const View = loadMapView();
    const view = new View();
    Object.assign(view, { stationIconOf: () => ({ name: 'building' }), stateOf: () => 'available' });
    const render = stationRenderWithProjection(view);
    const blue = { name: 'frame_03' };
    const red = { name: 'frame_02' };
    let passed = false;
    const base = {
        stageByCell: new Map([[1, { chapterId: 1, stage: 3 }]]),
        art: { randomSilverIcon: {}, levelBubbleFrame: blue, levelBubblePendingFrame: red },
        siteOpenableCells: [1], pendingFixedResourceCells: [],
        map: { sites: [] },
        // 2026-10-28：判据是**区域口径**（`isAreaPassed`）。同一 `configId` 的兄弟格共享通关状态，
        // 按 `isCellUnlocked` 判会出现「一格通关、兄弟格还红」。
        progress: { isCellUnlocked: () => true, isOwned: () => false, isAreaPassed: () => passed },
    };
    const site = { cellId: 1, type: 'stage', configId: '10001', unlock: { silverCost: 0, requiredCells: [] } };
    assert.equal(render(site, base).levelBubbleFrame, red, '未通关 ⇒ 红色底图');
    passed = true;
    assert.equal(render(site, base).levelBubbleFrame, blue, '已通关 ⇒ 蓝色底图');
    passed = false;
    const noRed = { ...base, art: { ...base.art, levelBubblePendingFrame: undefined } };
    assert.equal(render(site, noRed).levelBubbleFrame, blue,
        '红色底图没加载到时必须回退蓝图 —— 不能让这一格连编号都没有');
});

test('已通关的关卡仍然可点（要能打开领地关卡信息弹窗）', () => {
    const View = loadMapView();
    const view = new View();
    Object.assign(view, { stationIconOf: () => ({ name: 'building' }), stateOf: () => 'available' });
    const render = stationRenderWithProjection(view);
    const base = (pending: boolean) => ({
        stageByCell: new Map([[1, { chapterId: 1, stage: 3 }]]),
        art: { randomSilverIcon: {}, levelBubbleFrame: { name: 'frame_01' },
            levelBubblePendingFrame: { name: 'frame_02' } },
        siteOpenableCells: [], pendingFixedResourceCells: pending ? [1] : [],
        map: { sites: [] },
        progress: { isCellUnlocked: () => true, isOwned: () => true, isAreaPassed: () => true },
    });
    // 🔴 2026-10-28 用户：「点击已通过的关卡也可以打开【领地关卡信息弹窗】」。
    // 以前这里是 `claimed ? isAsyncPvp : true` ⇒ 打完的 stage/boss 直接不可点，点建筑毫无反应。
    for (const type of ['stage', 'boss', 'asyncPvp']) {
        const site = { cellId: 1, type, configId: '10001', unlock: { silverCost: 0, requiredCells: [] } };
        assert.equal(render(site, base(false)).interactive, true,
            `已通关的 ${type} 必须仍可点，否则关卡信息弹窗打不开`);
    }
    // 唯一不可点的情况：请求在途（防连点）。
    const stage = { cellId: 1, type: 'stage', configId: '10001', unlock: { silverCost: 0, requiredCells: [] } };
    assert.equal(render(stage, base(true)).interactive, false, '请求在途时必须禁掉，防连点');
});

test('气泡层排在透明站点命中层之后，避免相邻行抢走编号点击', () => {
    const View = loadMapView();
    const view = new View();
    let badgeIndex = 4;
    Object.assign(view, {
        stationHitLayer: { getSiblingIndex: () => 5 },
        stationBadgeLayer: { getSiblingIndex: () => badgeIndex, setSiblingIndex: (index: number) => { badgeIndex = index; } },
    });
    (view as unknown as { getStationLayers(): unknown }).getStationLayers();
    assert.equal(badgeIndex, 5, '从前方移除并插入原 hitIndex 后，气泡层位于命中层之上');
});

const TILE_LOCKED = { name: 'img_land_02', originalSize: { width: 128, height: 126 } };
const TILE_CLEARED = { name: 'img_land_01', originalSize: { width: 128, height: 126 } };
/** 被前置卡住的整块灰地皮：`img_land_03`（2026-12-14 第 209 批，128×126 带侧壁，**是地皮**）。 */
const TILE_GRAY = { name: 'img_land_03', originalSize: { width: 128, height: 126 } };
/** 主线连接路橙色地皮：`img_land_04`（素材＝占城玩法橙色 `img_land_02`，128×126 同构）。 */
const TILE_ROAD = { name: 'img_land_04', originalSize: { width: 128, height: 126 } };
const FRAME_BOSS = { name: 'frame_01', originalSize: { width: 126, height: 95 } };
/** 夹具里用 `frame_03` 只为和首领那张区分开（证明走的是槽位、不是同一张图）；
 *  真机 `frameStage` 加载的是 `frame_01` —— 见 `TerritoryPageAssets`。 */
const FRAME_STAGE = { name: 'frame_03', originalSize: { width: 126, height: 95 } };
const FRAME_CHEST = { name: 'fram_02', originalSize: { width: 126, height: 95 } };

/** 一张含全部状态的图：起始格 / 四种站点 × 解锁与否 / 通关与否 / 随机格 / 中立格 / 未探索格。 */
function paintSampleMap(options: {
    /** 逐格「被前置卡住」（模型侧 `lockBlockedCells`）；不传 = 一个都不卡。 */
    lockBlockedCells?: number[];
    /** 锁格的灰地皮；`null` = 美术没交（验降级）。 */
    tileGray?: unknown;
} = {}) {
    const MapView = loadMapView();
    const mapView = new MapView();
    const cells = new Map<number, ReturnType<typeof makeHexCell>>();
    const frames = new Map<number, ReturnType<typeof makeFrameSprite>>();
    for (const cellId of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
        const frame = makeFrameSprite();
        frames.set(cellId, frame);
        cells.set(cellId, makeHexCell(frame));
    }
    (mapView as { hexNodes: Map<number, unknown> }).hexNodes =
        new Map(Array.from(cells, ([id, cell]) => [id, cell.node]));

    const state: ICellState = {
        // 2=首领已解锁 / 5=普通关卡已解锁 / 6=异步已解锁 / 7=宝箱已解锁未领 / 9=奖励据点已解锁 / 10=随机格已开启
        unlocked: new Set([2, 5, 6, 7, 9, 10]),
        // 8=宝箱已领取
        owned: new Set([8]),
        // 4=首领已通关（区域口径）
        areaPassed: new Set([4]),
    };
    const sites = [
        { id: 'boss_2', type: 'boss', cellId: 2, unlock: {} },
        // 3 号首领故意带一块 footprint([12])：chapter_02 起一关就是 5~10 格，模型只把锚点格
        // 列进 `lockBlockedCells` ⇒ 置灰必须自己铺开 footprint，否则整片里只灰一格。
        { id: 'boss_3', type: 'boss', cellId: 3, unlock: {}, footprint: [12] },
        { id: 'boss_4', type: 'boss', cellId: 4, unlock: {} },
        { id: 'stage_5', type: 'stage', cellId: 5, unlock: {} },
        { id: 'async_6', type: 'asyncPvp', cellId: 6, unlock: {} },
        { id: 'chest_7', type: 'fixedResource', cellId: 7, unlock: {} },
        { id: 'chest_8', type: 'fixedResource', cellId: 8, unlock: {} },
        { id: 'bonus_9', type: 'bonus', cellId: 9, unlock: {} },
    ];
    (mapView as { paintHexes: (input: unknown) => void }).paintHexes({
        revealedCells: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        map: {
            startCellId: 1,
            sites,
            randomSites: { candidateCells: [10, 11] },
        },
        progress: {
            isCellUnlocked: (id: number) => state.unlocked.has(id),
            isOwned: (id: number) => state.owned.has(id),
            isAreaPassed: (id: number) => state.areaPassed.has(id),
        },
        art: {
            tileLocked: TILE_LOCKED, tileCleared: TILE_CLEARED,
            tileGray: options.tileGray === null ? null : options.tileGray ?? TILE_GRAY,
            frameBoss: FRAME_BOSS, frameStage: FRAME_STAGE,
            frameChest: FRAME_CHEST,
        },
        lockBlockedCells: options.lockBlockedCells ?? [],
    });
    return { cells, frames };
}

test('★★★未通关格用 img_land_02、已通关格用 img_land_01（起始格按通关算）', () => {
    const { cells } = paintSampleMap();
    const tileOf = (id: number) => cells.get(id)!.component.spriteFrame;
    // 起始格 = 我方基地 ⇒ 草地。
    assert.equal(tileOf(1), TILE_CLEARED, '起始格必须按已通关渲染（草地）');
    // 已解锁未通关的战斗 / 据点格、中立空地 ⇒ 红台面。
    for (const cellId of [2, 3, 5, 6, 7, 9, 12]) {
        assert.equal(tileOf(cellId), TILE_LOCKED, `cell ${cellId} 未通关 ⇒ img_land_02`);
    }
    // 已通关 / 已领取 / 随机格已开启 ⇒ 草地。
    assert.equal(tileOf(4), TILE_CLEARED, '已通关首领 ⇒ 草地');
    assert.equal(tileOf(8), TILE_CLEARED, '已领取宝箱 ⇒ 草地');
    assert.equal(tileOf(10), TILE_CLEARED, '随机格开启即算通关 ⇒ 草地');
    // 2026-12-16 第 252 批：可花银币激活的**随机格**也改回红台面（第 216 批起不叠红框）。
    assert.equal(tileOf(11), TILE_LOCKED, '随机格可激活 ⇒ 红台面');
});

/**
 * 需求（2026-11-10 用户，配图圈住一片未解锁地块 + 灰色色块）：
 * 「未解锁的地块整个地块图片都置灰，等待切换成可激活的状态（银币 icon + 数字）时再重新加载颜色」。
 * 2026-12-02 美术只给格面那层灰（126×95），当时改成「压灰面」；2026-12-14 第 209 批补了
 * **带侧壁的完整灰地皮**（`img_land_03`）⇒「置灰」回到地皮层。三条口径一条没变：
 *  1. **整片灰** —— 判据是逐格的 `lockBlockedCells`，不是"一个节点一把锁"的收敛集合：
 *     7 格的首领节点只有承载格画锁，但 7 格都换灰地皮（只灰一格会读成"这格特殊"）。
 *  2. **通关 / 已解锁 / pending 不灰** —— 灰只是"被前置卡住"的表现，别把已开的格也换灰。
 *  3. **锁一消失就换回红台面** —— `lockBlockedCells` 少一格，那一格下一帧地皮换回
 *     `tileLocked`（红）并叠上站点自己的框；锁标的 1s 放大-缩小负责那一拍的动感。
 */
test('★★★被前置卡住的格整片换灰地皮（img_land_03）且不叠框，解锁那一刻换回红台面', () => {
    const tileOf = (painted: ReturnType<typeof paintSampleMap>, id: number) =>
        painted.cells.get(id)!.component.spriteFrame;
    const frameOf = (painted: ReturnType<typeof paintSampleMap>, id: number) =>
        painted.frames.get(id)!.spriteFrame;

    // 2=已解锁首领 / 3=未解锁首领 / 4=已通关首领 / 11=未开启随机格 / 12=中立格，全部塞进"被卡住"。
    const locked = paintSampleMap({ lockBlockedCells: [2, 3, 4, 11, 12] });
    for (const cellId of [3, 11, 12]) {
        assert.equal(tileOf(locked, cellId), TILE_GRAY,
            `cell ${cellId} 被前置卡住 ⇒ 整块换灰地皮（2026-12-14 第 209 批）`);
        assert.equal(frameOf(locked, cellId), null,
            `cell ${cellId} 灰地皮上不许再叠红框（读起来像"这里能打"）`);
    }
    assert.equal(frameOf(locked, 2), null,
        '已解锁 ⇒ 不灰，纯红台面一格框不叠（2026-12-18 与待激活样式统一，红框退役）');
    assert.equal(tileOf(locked, 2), TILE_LOCKED, '已解锁未通关 ⇒ 红台面');
    assert.equal(frameOf(locked, 4), null, '已通关 ⇒ 草地优先，灰地皮与框都不许留');
    assert.equal(tileOf(locked, 4), TILE_CLEARED, '已通关 ⇒ 草地');
    assert.equal(tileOf(locked, 5), TILE_LOCKED, '没被卡住的已解锁格 ⇒ 红台面');

    // footprint 铺开：只把锚点格 3 列进 `lockBlockedCells`，它的 footprint 格 12 也得换灰。
    const footprint = paintSampleMap({ lockBlockedCells: [3] });
    assert.equal(tileOf(footprint, 3), TILE_GRAY, '锚点格换灰');
    assert.equal(tileOf(footprint, 12), TILE_GRAY, 'footprint 里的空地跟着灰（否则整片只灰一格）');
    assert.equal(tileOf(footprint, 4), TILE_CLEARED, '别人的 footprint 不受牵连（4 是已通关 ⇒ 草地）');

    // 「重新加载颜色」：前置一满足，模型就不再把这格列进 `lockBlockedCells`。
    const unlockedNow = paintSampleMap({ lockBlockedCells: [] });
    for (const cellId of [3, 11]) {
        assert.equal(frameOf(unlockedNow, cellId), null,
            `cell ${cellId} 可激活 ⇒ 一格框都不叠（2026-12-14 第 216 批：红就是红、绿就是绿）`);
    }
    // 第 252 批：绿台面只给 `passed` —— 关卡与随机格可激活时都是红台面。
    assert.equal(tileOf(unlockedNow, 3), TILE_LOCKED, '可激活的关卡 ⇒ 红台面');
    assert.equal(tileOf(unlockedNow, 11), TILE_LOCKED, '可激活的随机格 ⇒ 红台面（第 252 批）');
    // 12 是 boss_3 的 footprint 空地、且 boss_3 没 `configId` ⇒ 不进节点代表格映射，
    // 它既不是站点也不在「同一关」里，所以锁一摘就是一块干净红台面（不硬叠框）。
    assert.equal(frameOf(unlockedNow, 12), null, 'footprint 空地不属于任何节点 ⇒ 不叠框');
    assert.equal(tileOf(unlockedNow, 12), TILE_LOCKED, 'footprint 空地锁一摘就是红台面');
});

test('★★灰地皮取不到 ⇒ 退回红台面且不叠框（不能留空洞、更不能读成"能打"）', () => {
    const { cells, frames } = paintSampleMap({ lockBlockedCells: [3], tileGray: null });
    const cell = cells.get(3)!.component;
    assert.equal(cell.spriteFrame, TILE_LOCKED, '灰地皮缺失时锁格退回 img_land_02 红台面');
    assert.equal(cell.enabled, true);
    assert.equal(frames.get(3)!.spriteFrame, null, '退回红台面也不能补一张红框');
});

test('★★锁只画一处、灰地皮却是整片：两条判据各取各的集合', () => {
    const code = stripComments(readFileSync(MAP_VIEW_PATH, 'utf8'));
    // 锁：收敛集合（`territoryNodeLockCells`，一个节点一把）。
    assert.match(code, /this\.nodeLockCells = territoryNodeLockCells\(input\.map\.sites, input\.lockBlockedCells\)/);
    // 灰：逐格集合（原样吃 `lockBlockedCells`），否则 7 格的首领节点只会灰掉一格。
    assert.match(code, /const blockedCells = new Set(<number>)?\(input\.lockBlockedCells \?\? \[\]\)/);
    // 还要铺开 footprint：chapter_02 起一关一块 5~10 格，只把锚点格置灰等于没做。
    assert.match(code, /for \(const cell of site\.footprint \?\? \[\]\) blockedCells\.add\(cell\)/);
    // 灰走**地皮槽位**（`tileGray`），取不到退回红台面；框层在灰格上必须是 `null`。
    assert.match(code, /greyCell\s*\?\s*input\.art\.tileGray \?\? input\.art\.tileLocked/,
        '灰要落 tileGray 地皮槽位，取不到才退红台面');
    // 灰必须**先判先赢**：卡住的格既没开过又在候选/站点里，排到「资源格 ⇒ 草地」之后就会全绿。
    assert.match(code, /const nextFrame = greyCell\s*\?\s*input\.art\.tileGray \?\? input\.art\.tileLocked\s*:\s*mainRoadCells\.has\(cellId\)/,
        '灰地皮要排在主线连接路与草地之前；主线连接路夹在灰与草地之间');
    assert.match(code, /mainRoadCells\.has\(cellId\)\s*\n?\s*\?\s*input\.art\.tileRoad \?\? input\.art\.tileCleared\s*\n?\s*:\s*passed\s*\n?\s*\?\s*input\.art\.tileCleared\s*\n?\s*:\s*input\.art\.tileLocked/,
        '主线连接路铺橙色 tileRoad（缺图退回草地）；绿台面只给 passed（通关 / 领取 / 随机格已开启）');
    assert.match(code, /const frame = greyCell\s*\?\s*null\s*:/,
        '灰格不许叠框（红框压在灰地皮上读成"这里能打"）');
    // 共用底座：`passed` / `pending` / 已解锁 / 已占领四条排除只写一份。
    assert.match(code, /private isStructurallyBlocked\(/);
    assert.equal((code.match(/isStructurallyBlocked\(/g) ?? []).length, 3,
        '定义 1 次 + 锁/灰两个调用点（多一处就是判据分裂的开始）');
});

test('★★★格面框全退役：2026-12-18 起红色地块统一用「待激活」纯红台面，一格框都不叠', () => {
    const { frames, cells } = paintSampleMap();
    const frameOf = (id: number) => frames.get(id)!.spriteFrame;
    const tileOf = (id: number) => cells.get(id)!.component.spriteFrame;
    // 已解锁未通关（首领 / 关卡 / 异步 / 固定宝箱 / 奖励据点）全部纯红无框，和「待激活」视觉一致。
    for (const cellId of [2, 5, 6, 7, 9]) {
        assert.equal(frameOf(cellId), null, `cell ${cellId} 已解锁未通关 ⇒ 与待激活同款纯红、不叠框`);
        assert.equal(frames.get(cellId)!.node.active, false, `cell ${cellId} 框节点要收起来`);
        assert.equal(tileOf(cellId), TILE_LOCKED, `cell ${cellId} 未通关 ⇒ 纯红 img_land_02`);
    }
});

test('★★★通关后 frame 必须去掉（需求原文：通关了，fram 要去掉）', () => {
    const { frames } = paintSampleMap();
    const frameOf = (id: number) => frames.get(id)!.spriteFrame;
    // 已通关的首领：`isAreaPassed` 为真 ⇒ 即便仍处于已解锁态也不能留框。
    assert.equal(frameOf(4), null, '已通关首领不得残留 frame_01');
    // 已领取的宝箱同理。
    assert.equal(frameOf(8), null, '已领取宝箱不得残留 fram_02');
    // 随机格已开启 ⇒ 不叠框（框只给四类战斗/宝箱站点）。
    assert.equal(frameOf(10), null, '随机资源格不叠格面框');
});

/**
 * 2026-12-14 第 216 批用户：
 * > 「所有地块可激活都不叠加颜色，红就是红，绿就是绿」
 *
 * 「可激活」= 前置满足、没花钱、这一格正显示「银币 icon + 数字」。这一档**一格框都不叠**：
 * 未通过 / 可激活一律靠红台面说话（随机格第 252 批、固定资源宝箱第 250 批起也是红），通过后才是草地。
 *
 * 第 201 批那条「要花钱就压红 `frame_01`」**作废** —— 红台面 + 红边就是"叠色"。
 * 被卡住的格仍走灰地皮（一格框都不叠），已通关仍是草地 + 无框。
 */
test('★★★可激活的格（前置满足、没花钱）⇒ 一格框都不叠：红就是红、绿就是绿', () => {
    // 这三格都没进 `lockBlockedCells`（不是"被前置卡住"），也都还没花钱 ⇒ 正显示银币价格。
    const { frames, cells } = paintSampleMap();
    const frameOf = (id: number) => frames.get(id)!.spriteFrame;
    const tileOf = (id: number) => cells.get(id)!.component.spriteFrame;
    assert.equal(frameOf(3), null, '可激活的首领 ⇒ 红台面说话，不叠框');
    assert.equal(frameOf(11), null, '可激活的随机格 ⇒ 红台面说话，不叠框');
    assert.equal(frameOf(12), null,
        'footprint 空地（不属于任何 configId 节点）⇒ 不叠框：它既不是站点也没价格');
    // 框节点必须真的收起来（`spriteFrame = null` + `node.active = false`），
    // 不许留一张上一次的图 —— 换章复用节点时那就是"幽灵红框"。
    assert.equal(frames.get(3)!.node.active, false, '没框就要把框节点收掉');
    assert.equal(frames.get(11)!.node.active, false, '没框就要把框节点收掉');
    // 已解锁未通关那一档 2026-12-18 起也统一为纯红无框（对照组）：和可激活/待激活一格不叠完全一致。
    assert.equal(frameOf(2), null, '已解锁未通关 ⇒ 与待激活同款纯红、不叠框');
    assert.equal(frames.get(2)!.node.active, false);
    // 地皮只认 `passed`（第 252 批）：可激活的关卡与随机格都是红台面。
    assert.equal(tileOf(3), TILE_LOCKED, '可激活的关卡 ⇒ 红台面');
    assert.equal(tileOf(11), TILE_LOCKED, '可激活的随机格 ⇒ 红台面');
});

/**
 * 2026-12-14 第 212 批用户：
 * > 「消耗银币可激活的状态下的随机格和固定格改成绿色地块」
 *
 * 范围（当场用选项定过）：初始为随机格（`randomSites.candidateCells`）与固定资源宝箱
 * （`type === fixedResource`）；关卡 / 首领 / 异步 / 巡逻宝箱可激活时**仍是红台面**。
 *
 * 2026-12-16 第 250 批：用户「需要消耗银币激活 或者体力通过的固定格 也是显示红色，通过后再显示绿色」⇒
 * 固定资源宝箱可激活时（900）也改回**红台面 + 无框**，只认通过后的 `passed`。
 *
 * 2026-12-16 第 252 批：用户「随机格也一起改成"未通过红色"」⇒ 随机格可激活时（11）同样**红台面 + 无框**；
 * 本夹具里 10 是「随机格已开启」（`isCellUnlocked` ⇒ `passed`）仍是草地。
 */
test('★★★可花银币激活的资源格：随机格与固定资源宝箱未通过均红台面（通过后才绿），关卡仍红', () => {
    // 本夹具里 7 是「宝箱已解锁未领」（红台面 + 蓝框，见下一条用例的 901），
    // 可激活的**固定资源宝箱**在 `chest_900` 那条里验。
    const { cells, frames } = paintSampleMap();
    const tileOf = (id: number) => cells.get(id)!.component.spriteFrame;
    const frameOf = (id: number) => frames.get(id)!.spriteFrame;

    // 11 = 未开启的随机格（可激活 ⇒ 红台面，不叠框）。
    assert.equal(tileOf(11), TILE_LOCKED, '随机格可激活 ⇒ 红台面');
    assert.equal(frameOf(11), null, '随机格可激活 ⇒ 不叠框（红就是红）');
    // 10 = 已开启的随机格 ⇒ 通过（`isCellUnlocked`）才草地。
    assert.equal(tileOf(10), TILE_CLEARED, '随机格已开启（passed）⇒ 草地');

    // 对照组：同样"可激活"但不是资源格 ⇒ 红台面（点下去是打仗，红读作"有敌人"）。
    assert.equal(tileOf(3), TILE_LOCKED, '可激活的首领 ⇒ 红台面');
    assert.equal(tileOf(5), TILE_LOCKED, '已解锁关卡 ⇒ 红台面');
    assert.equal(tileOf(6), TILE_LOCKED, '已解锁异步 ⇒ 红台面');
    assert.equal(tileOf(9), TILE_LOCKED, '奖励据点（bonus）不在资源格清单里 ⇒ 红台面');
    // 已解锁未领的固定宝箱 = 付完钱了 ⇒ 红台面（本批只动可激活这一档）。
    assert.equal(tileOf(7), TILE_LOCKED, '宝箱已激活未领取 ⇒ 红台面');
    // 已领取的宝箱照旧是草地（`passed` 那一档，与本批无关）。
    assert.equal(tileOf(8), TILE_CLEARED, '已领取宝箱 ⇒ 草地');
});

test('★★★固定资源宝箱：未通过（含可激活 / 已激活未领取）⇒ 红台面，领取通关后才绿', () => {
    const MapView = loadMapView();
    const mapView = new MapView();
    const cells = new Map<number, ReturnType<typeof makeHexCell>>();
    const frames = new Map<number, ReturnType<typeof makeFrameSprite>>();
    for (const cellId of [900, 901]) {
        const frame = makeFrameSprite();
        frames.set(cellId, frame);
        cells.set(cellId, makeHexCell(frame));
    }
    (mapView as { hexNodes: Map<number, unknown> }).hexNodes =
        new Map(Array.from(cells, ([id, cell]) => [id, cell.node]));
    (mapView as { paintHexes: (input: unknown) => void }).paintHexes({
        revealedCells: [900, 901],
        map: {
            startCellId: 999,
            // 900 未激活 / 901 已激活未领取：同一张 `fixedResource` 夹具，只差 `isCellUnlocked`。
            sites: [
                { id: 'chest_900', type: 'fixedResource', cellId: 900, unlock: {} },
                { id: 'chest_901', type: 'fixedResource', cellId: 901, unlock: {} },
            ],
            randomSites: { candidateCells: [] },
        },
        progress: {
            isCellUnlocked: (id: number) => id === 901,
            isOwned: () => false,
            isAreaPassed: () => false,
        },
        art: {
            tileLocked: TILE_LOCKED, tileCleared: TILE_CLEARED, tileGray: TILE_GRAY,
            frameBoss: FRAME_BOSS, frameStage: FRAME_STAGE, frameChest: FRAME_CHEST,
        },
        lockBlockedCells: [],
    });
    // 900 = 可激活（未付钱）：需要银币/体力激活的固定格也是红台面，通过后才绿（第 250 批）。
    assert.equal(cells.get(900)!.component.spriteFrame, TILE_LOCKED, '固定资源宝箱可激活 ⇒ 红台面');
    assert.equal(frames.get(900)!.spriteFrame, null, '可激活 ⇒ 不叠框（第 216 批：红就是红）');
    assert.equal(cells.get(901)!.component.spriteFrame, TILE_LOCKED, '已激活未领取 ⇒ 仍红台面');
    assert.equal(frames.get(901)!.spriteFrame, null,
        '固定资源宝箱已激活未领取 ⇒ 不叠框（第 253 批：未通过只显红台面，蓝罩会把红台染灰蓝）');
});

test('★★奖励据点（bonus）没有对应美术框 ⇒ 查不到就不叠，不许硬指一张', () => {
    const { frames } = paintSampleMap();
    assert.equal(frames.get(9)!.spriteFrame, null, 'bonus 不在 TERRITORY_SITE_FRAME 表里');
});

test('★★未探索格仍然整格隐藏（与旧 tintHexes 行为一致）', () => {
    const { cells, frames } = paintSampleMap();
    assert.equal(cells.get(13)!.node.active, false, '未 revealed 的格不显示');
    assert.equal(frames.get(13)!.node.active, false, '连框也不该被点亮');
});

test('★★地皮不再三色染色：颜色恒写绝对白，且尺寸跟帧走（128×126 不再被拉伸到 130×119）', () => {
    const { cells } = paintSampleMap();
    const cell = cells.get(2)!.component;
    assert.equal(cell.color.r, 255);
    assert.equal(cell.color.g, 255);
    assert.equal(cell.color.b, 255);
    // 🔴 尺寸必须等于帧的画布尺寸：钉死 130×119 会把新图（128×126）非等比拉伸，
    //    而格面框（126×95）是照实际格面画的 ⇒ 框会缩在格子中间。
    assert.deepEqual(cell.contentSize, { width: 128, height: 126 });
});

test('★★格面框全退役：框节点收起、不再写尺寸（无框可叠，避免残留幽灵红框）', () => {
    const { frames } = paintSampleMap();
    for (const cellId of [2, 5, 6, 7]) {
        assert.equal(frames.get(cellId)!.node.active, false, `cell ${cellId} 框节点收起`);
        assert.equal(frames.get(cellId)!.spriteFrame, null, `cell ${cellId} 框帧清空`);
    }
});

test('★★★格面框挂在「新台面中心」15.5，不是建筑那档 12.5（差 3px ⇒ 边缘对不齐）', () => {
    // 新地皮 128×126：台面 y = 0…95 ⇒ 台面中心比画布中心高 63 − 47.5 = 15.5。
    // `HEX_GRID_CONTENT_LIFT`(12.5) 是旧图（130×119 / 台面 90）量的，建筑与气泡仍用它；
    // 格面框沿用就低 3px：上沿露一条台面、下沿压到 31px 侧壁上（2026-12-07 现场：
    // 未解锁灰面 / 宝箱蓝面与邻居的边缘看起来「对不上」）。
    const layoutSrc = readFileSync('assets/script/core/hex/HexGridLayout.ts', 'utf8');
    assert.match(layoutSrc, /export const HEX_GRID_FACE_CENTER_LIFT = 15\.5;/,
        '台面中心常量丢了 ⇒ 框又会退回 12.5');
    assert.match(layoutSrc, /export const HEX_GRID_CONTENT_LIFT = 12\.5;/,
        '建筑 / 气泡那档不许跟着改（对局共用，动了会把对局一起抬 3px）');
    const code = stripComments(readFileSync('assets/script/app/territory/view/TerritoryHexItem.ts', 'utf8'));
    // 两条路径都在 TerritoryHexItem 收口：复位（resetForPool，prefab 实例化与池复用共用）与兜底构建（createFallback）。
    assert.match(code, /this\.frameNode\.setPosition\(0, HEX_GRID_FACE_CENTER_LIFT, 0\)/,
        'resetForPool 必须对齐 Frame 的台面中心位置');
    assert.match(code, /frameNode\.setPosition\(0, HEX_GRID_FACE_CENTER_LIFT, 0\)/,
        '代码兜底模板同口径');
    assert.doesNotMatch(code, /frameNode\.setPosition\(0, HEX_GRID_CONTENT_LIFT, 0\)/,
        '格面框不许退回建筑口径（12.5）');
    // 预制体与常量同值：编辑器里看到的落点要和运行时一致（否则改一次 prefab 就白改）。
    const prefabNodes = JSON.parse(readFileSync('assets/resources/ui/territory/TerritoryHex.prefab', 'utf8'));
    const framePrefab = (prefabNodes as { __type__: string; _name?: string; _lpos?: { y: number } }[])
        .find((node) => node.__type__ === 'cc.Node' && node._name === 'Frame');
    assert.ok(framePrefab, '预制体里找不到 Frame 节点');
    assert.equal(framePrefab._lpos!.y, 15.5, 'Frame 的 _lpos.y 必须等于 HEX_GRID_FACE_CENTER_LIFT');
});

// ── 源码守卫：口径别回流 / 美术别丢 ─────────────────────────────────────

test('★旧的三色 tint 口径不得回流（TERRITORY_COLORS.map* 与 tintHexes 都已删除）', () => {
    const code = stripComments(readFileSync(MAP_VIEW_PATH, 'utf8'));
    assert.doesNotMatch(code, /tintHexes/, 'drawMap 用的旧方法名已删除，回流说明染色口径又回来了');
    assert.doesNotMatch(code, /TERRITORY_COLORS\.map(Owned|Target|Neutral)/, '地皮不再染色');
    // 反向：新入口必须存在（否则上面两条会因为「整段函数被删」而假绿）。
    assert.match(code, /private paintHexes\(/);
    // 通关后摘框的口径必须写在代码里（不是靠数据巧合规避）。
    assert.match(code, /if \(passed\) return null;/);
});

test('★类型→框的映射表已清空：红框全部退役，固定宝箱与 bonus 不在表里', () => {
    const code = stripComments(readFileSync(MAP_VIEW_PATH, 'utf8'));
    assert.match(code, /const TERRITORY_SITE_FRAME[^=]*=\s*\{\s*\}/,
        'TERRITORY_SITE_FRAME 必须为空表（2026-12-18 红色地块统一待激活样式，一格框都不叠）');
    for (const entry of ['boss: \'frameBoss\'', 'stage: \'frameStage\'', 'asyncPvp: \'frameStage\'',
        'patrolChest: \'frameStage\'', 'fixedResource: \'frameChest\'', 'bonus: \'frame']) {
        assert.ok(!code.includes(entry), `TERRITORY_SITE_FRAME 不许残留：${entry}`);
    }
});

test('★★美术引用与磁盘：地皮三张 + 框两张都在、尺寸与代码口径一致（换图必须回来重算贴合）', () => {
    const source = readFileSync(ASSETS_PATH, 'utf8');
    // 名字逐字对照美术文件名 —— `fram_02` 少一个 e 是**美术的原始拼写**，别"顺手改对"。
    // 2026-12-02 换图：地皮 126×117 → 128×126、框 124×92 → 126×95（台面 95 高，框正好盖住）。
    // 2026-12-14 第 201 批：橙 `frame_02` 退役（异步据点改吃红 `frame_01`）⇒ 不再加载、不再断言。
    // 2026-12-14 第 209 批：地皮三态三张（绿 / 红 / 灰），`frame_04` 灰面退役 ⇒ 不再加载、不再断言。
    const expected: Record<string, [number, number]> = {
        img_land_01: [128, 126],
        img_land_02: [128, 126],
        img_land_03: [128, 126],
        frame_01: [126, 95],
        // 宝箱蓝框**仍是旧图 124×92**（这一批美术没重出它）⇒ 比新台面小 1~2px，
        // 表现为框比邻居略微缩进（半透明软边，肉眼几乎看不出）。等美术补 126×95 再改这里。
        fram_02: [124, 92],
    };
    for (const [name, [width, height]] of Object.entries(expected)) {
        assert.ok(source.includes(`spriteFramePath(BUILDING_ART_ROOT, '${name}')`),
            `TerritoryPageAssets 缺少美术引用：${name}`);
        const png = `${BUILDING_DIR}/${name}.png`;
        assert.ok(existsSync(png), `美术不在磁盘上：${png}`);
        // 读 PNG 头（IHDR）校验尺寸：尺寸一变，格面框与格子的贴合规口就要重算。
        const header = readFileSync(png).subarray(16, 24);
        assert.equal(header.readUInt32BE(0), width, `${name} 宽度变了 ⇒ 回来核对格面框贴合`);
        assert.equal(header.readUInt32BE(4), height, `${name} 高度变了 ⇒ 回来核对格面框贴合`);
    }
    // 紫框退役：2026-10-28 山猫要求「未通过的关卡地表与 Boss 一致（红）」⇒ 普通关卡改吃 `frame_01`。
    // 图还留在美术目录里，但**代码不许再引用** —— 否则"地表又变紫了"会静默回流。
    assert.doesNotMatch(stripComments(source), /'frame_03'/,
        '普通关卡已改用 frame_01 红框，紫框 frame_03 不该再被引用');
    // 更旧的「灰度图 + 三色 tint」地皮退役（2026-12-02）：图还留在美术目录
    // （`ZCGameHex` 等地方另有引用），但**领地这套不许再引用它**。
    assert.doesNotMatch(stripComments(source), /'img_land_01_gray'/,
        '领地地皮已按三态三张成品图，旧的灰度地皮不该再被引用');
    // `frame_04` 灰面退役（2026-12-14 第 209 批）：美术补了带侧壁的完整灰地皮 `img_land_03`
    // ⇒ 灰回到地皮槽位。框层再压灰会变成「灰地皮 + 灰半透明罩」双层，且框节点按 126×95 摆，
    // 与 128×126 的地皮错开。图还留在美术目录，只是不再加载。
    assert.doesNotMatch(stripComments(source), /'frame_04'/,
        '锁格已改用 img_land_03 灰地皮，frame_04 灰面不该再被引用');
    assert.doesNotMatch(stripComments(source), /frameLocked/,
        'frameLocked 槽位随灰面一起退役，别留一个永远为 null 的字段');
    assert.match(stripComments(source), /spriteFramePath\(BUILDING_ART_ROOT, 'img_land_03'\)/,
        '灰地皮必须真的被加载（只写槽位不加载 ⇒ 运行时恒 null、锁格退回红台面）');
    // 橙框退役（2026-12-14 第 201 批）：「异步据点的橙色也改成红色（和关卡一致）」
    // ⇒ `frame_02` 不再被领地引用，`frameAsyncPvp` 槽位一并删除；图还留在美术目录里。
    assert.doesNotMatch(stripComments(source), /'frame_02'/,
        '异步据点已改用红 frame_01，橙框 frame_02 不该再被引用');
    assert.doesNotMatch(stripComments(source), /frameAsyncPvp/,
        '槽位随橙框一起退役，别留一个永远为 null 的字段');
    assert.match(stripComments(source), /loadFrame\(assets, spriteFramePath\(BUILDING_ART_ROOT, 'fram_02'\)\)/,
        '宝箱蓝框必须仍在自己的那条 loadFrame 上（与红框不是一张图）');
});

// ── 2026-11-18：同一关卡节点的地块要一起换状态色 ────────────────────────────
//
// 用户原话（配图绿圈）：「绿圈部分的地块也是归属关卡地块，现在没有和归属相关的
// 地块状态同步变化，待解锁是灰色，可激活就应该变成红色了」。
// 现场 = chapter_01 的 1-1：327（stage、configId=10001、无 buildingId）与
// 328（同 configId、配了 69004 的承载格）是同一个节点的两格，brother 不跟着
// 承载格变色 ⇒ 一格灰一格褐、红框只挂在一格上。

const LEVEL_NODE_SITES = [
    { id: 'stage_327', type: 'stage', cellId: 327, configId: '10001', footprint: [327], unlock: {} },
    // 328 带一块 footprint(329)：chapter_02 起「一关 = 一个站点 + 5~10 格」的同型。
    { id: 'stage_328', type: 'stage', cellId: 328, configId: '10001',
        buildingId: '69004', footprint: [328, 329], unlock: {} },
    // 对照组：节点外的宝箱格，既不跟着别的节点置灰、也不该长出关卡红框。
    { id: 'chest_900', type: 'fixedResource', cellId: 900, footprint: [900], unlock: {} },
];

/** 复刻 1-1 节点，用**真 paintHexes** 渲染，返回每个格子的地皮与格面框。 */
function paintLevelNodeMap(options: {
    unlocked?: number[];
    owned?: number[];
    areaPassed?: number[];
    lockBlockedCells?: number[];
} = {}) {
    const MapView = loadMapView();
    const mapView = new MapView();
    const cells = new Map<number, ReturnType<typeof makeHexCell>>();
    const frames = new Map<number, ReturnType<typeof makeFrameSprite>>();
    for (const cellId of [327, 328, 329, 900]) {
        const frame = makeFrameSprite();
        frames.set(cellId, frame);
        cells.set(cellId, makeHexCell(frame));
    }
    (mapView as { hexNodes: Map<number, unknown> }).hexNodes =
        new Map(Array.from(cells, ([id, cell]) => [id, cell.node]));
    const unlocked = new Set(options.unlocked ?? []);
    const owned = new Set(options.owned ?? []);
    const areaPassed = new Set(options.areaPassed ?? []);
    (mapView as { paintHexes: (input: unknown) => void }).paintHexes({
        revealedCells: [327, 328, 329, 900],
        map: { startCellId: 999, sites: LEVEL_NODE_SITES, randomSites: { candidateCells: [] } },
        progress: {
            isCellUnlocked: (id: number) => unlocked.has(id),
            isOwned: (id: number) => owned.has(id),
            isAreaPassed: (id: number) => areaPassed.has(id),
        },
        art: {
            tileLocked: TILE_LOCKED, tileCleared: TILE_CLEARED, tileGray: TILE_GRAY,
            frameBoss: FRAME_BOSS, frameStage: FRAME_STAGE,
            frameChest: FRAME_CHEST,
        },
        lockBlockedCells: options.lockBlockedCells ?? [],
    });
    return { cells, frames };
}

test('★★★关卡节点代表格：兄弟格 / footprint 格都指向承载格，节点外的格不参与', () => {
    const byCell = territoryNodeUIModule.territoryNodeStateCellByCell(LEVEL_NODE_SITES as never);
    assert.equal(byCell.get(327), 328, '327（无建筑兄弟格）⇒ 用 328 的进度');
    assert.equal(byCell.get(328), 328, '承载格自己就是代表格');
    assert.equal(byCell.get(329), 328, 'footprint 格查不到站点 ⇒ 必须收敛到承载格，否则永远拿不到红框');
    assert.equal(byCell.has(900), false, '宝箱格不属于战斗节点 ⇒ 各格按自己判');
    // 多建筑节点各自承担 UI，不许被拧成一格。
    const multi = territoryNodeUIModule.territoryNodeStateCellByCell([
        { id: 'boss_1', type: 'boss', cellId: 1, configId: '20001', buildingId: '69001' },
        { id: 'boss_2', type: 'boss', cellId: 2, configId: '20001', buildingId: '69002' },
    ] as never);
    assert.equal(multi.size, 0, '组内每格都有建筑 ⇒ 不收敛，保持逐格判');
});

test('★★★整片一起置灰：组内任一格被卡住，兄弟格与 footprint 格一起补进灰集合', () => {
    const extra = territoryNodeUIModule.territoryNodeGreyCells(
        LEVEL_NODE_SITES as never, new Set([328]));
    assert.deepEqual(Array.from(extra).sort((a, b) => a - b), [327, 329],
        '🔴 只灰模型列出来的那一格 ⇒ 截图里「承载格灰、绿圈格褐」');
    assert.equal(extra.has(328), false, '入参里已有的不重复返回');
    assert.equal(extra.has(900), false, '节点外的宝箱格不跟着别人置灰');
    assert.equal(territoryNodeUIModule.territoryNodeGreyCells(
        LEVEL_NODE_SITES as never, new Set([900])).size, 0,
        '只有节点外的格被卡住时整片不动（不误伤关卡）');
    assert.equal(territoryNodeUIModule.territoryNodeGreyCells(
        LEVEL_NODE_SITES as never, new Set()).size, 0);
    // 与状态代表格同一条边界：多建筑节点各自承担 UI，不整片摊灰。
    const multi = [
        { id: 'boss_1', type: 'boss', cellId: 1, configId: '20001', buildingId: '69001' },
        { id: 'boss_2', type: 'boss', cellId: 2, configId: '20001', buildingId: '69002' },
    ];
    assert.equal(territoryNodeUIModule.territoryNodeGreyCells(
        multi as never, new Set([1])).size, 0);
});

test('★★★待解锁：1-1 的三格一起压灰（承载格被卡住也带得动兄弟格 / footprint 格）', () => {
    const { cells, frames } = paintLevelNodeMap({ lockBlockedCells: [328] });
    for (const cellId of [327, 328, 329]) {
        assert.equal(cells.get(cellId)!.component.spriteFrame, TILE_GRAY,
            `cell ${cellId} 属于 1-1 ⇒ 待解锁时整片换灰地皮，不许留一块红台面`);
        assert.equal(frames.get(cellId)!.spriteFrame, null,
            `cell ${cellId} 灰地皮上不许叠框`);
    }
    // 900 是节点外的宝箱格：不跟着压灰（它没被卡住），可激活 ⇒ 红台面 + 一格框都不叠（第 250 批）。
    assert.equal(frames.get(900)!.spriteFrame, null,
        '节点外的宝箱格可激活 ⇒ 不叠框（第 216 批）');
    assert.equal(cells.get(900)!.component.spriteFrame, TILE_LOCKED,
        '节点外的固定资源宝箱可激活 ⇒ 红台面（2026-12-16 第 250 批：固定格未通过显示红色）');
});

test('★★★已解锁未通关：三格一起换回红台面，与待激活一致不叠框（2026-12-18 红框退役）', () => {
    const { cells, frames } = paintLevelNodeMap({ unlocked: [328] });
    for (const cellId of [327, 328, 329]) {
        assert.equal(cells.get(cellId)!.component.spriteFrame, TILE_LOCKED,
            `cell ${cellId} 解锁那一刻跟着换回颜色`);
        assert.equal(frames.get(cellId)!.spriteFrame, null,
            `cell ${cellId} 已解锁未通关 ⇒ 与待激活同款纯红、不叠框`);
        assert.equal(frames.get(cellId)!.node.active, false);
    }
    assert.equal(frames.get(900)!.spriteFrame, null,
        '节点外的宝箱格可激活 ⇒ 不叠框');
    assert.equal(cells.get(900)!.component.spriteFrame, TILE_LOCKED,
        '节点外的固定资源宝箱仍是可激活态 ⇒ 红台面（第 250 批）');
});

test('★★★通关后整片一起转草地且不叠框（区域口径）', () => {
    const { cells, frames } = paintLevelNodeMap({ unlocked: [328], areaPassed: [328] });
    for (const cellId of [327, 328, 329]) {
        assert.equal(cells.get(cellId)!.component.spriteFrame, TILE_CLEARED,
            `cell ${cellId} 同区域通关 ⇒ 草地`);
        assert.equal(frames.get(cellId)!.spriteFrame, null,
            `cell ${cellId} 通关了 frame 要去掉`);
        assert.equal(frames.get(cellId)!.node.active, false);
    }
});

test('★★paintHexes 的状态判据必须走节点代表格，不许退回逐格读进度', () => {
    const code = stripComments(readFileSync(MAP_VIEW_PATH, 'utf8'));
    assert.match(code, /territoryNodeStateCellByCell\(input\.map\.sites\)/,
        '节点状态代表格要在 paintHexes 里现算（换章才不会拿旧索引）');
    assert.match(code, /territoryNodeGreyCells\(input\.map\.sites, blockedCells\)/,
        '整片置灰要在铺开 footprint 之后补节点维度');
    assert.match(code, /const stateCellId = stateCellByCell\.get\(cellId\) \?\? cellId/,
        '拿不到节点映射时退化为逐格（老图 / 非节点格零改动）');
    assert.match(code, /isCellPassed\(stateCellId, input, siteByCell, candidateCells, patrolPassedCells\)/,
        '通关判定按节点代表格 + 巡逻区整片通过集合，否则同一关里一格草一格泥');
    assert.match(code, /const patrolPassedCells = input\.patrolPassedCells \?\? EMPTY_CELL_SET/,
        '巡逻区已通过集合按发布帧取，缺省用模块级空集合（不许每帧 new Set）');
    assert.match(code, /hexFrameOf\(stateCellId, input, siteByCell, passed\)/,
        '框按节点代表格判，否则兄弟格 / footprint 格永远不叠框');
    assert.match(code, /applyHexFrame\(cellId, /,
        '框仍写回当前格（不是写三遍到承载格）');
});

test('★TerritoryPresenter 的默认 art 字面量必须与接口同步（漏字段会静默退成 undefined）', () => {
    const presenter = readTerritorySource('assets/script/app/territory/application/TerritoryModel.ts');
    for (const field of ['tileLocked', 'tileCleared', 'tileGray', 'tileRoad', 'frameBoss', 'frameStage', 'frameChest']) {
        assert.match(presenter, new RegExp(`${field}: null`), `Presenter 默认 art 缺字段：${field}`);
    }
    assert.doesNotMatch(stripComments(presenter), /\btile: null/, '旧的单张 tile 字段已删除');
});

// ── 2026-11-19：巡逻宝箱怪「未挑战成功」要和普通关卡地块一致 ─────────────────
//
// 用户原话：「1.激活后的地块是红色的 2.巡逻的宝箱怪和战斗内的其他玩家卡牌一样
// 叠加暗色和红色描边 3.战斗胜利后这个形象取消叠加，回复正常的颜色，地块同理」。
// 本文件只验地块那两条（形象在 territory-patrol-look.test.ts）。
//
// 现场株型与 chapter_01 一致：巡逻区每个 cellId 各是一个 site、footprint 单格、
// 同 site.id / 同 battleId 组成一片（31 个站点、5 片）。
const PATROL_SITES = [
    { id: 'wave_a', type: 'patrolChest', cellId: 401, footprint: [401], battleId: 60001, patrolId: 50021, unlock: {} },
    { id: 'wave_a', type: 'patrolChest', cellId: 402, footprint: [402], battleId: 60001, unlock: {} },
    { id: 'wave_b', type: 'patrolChest', cellId: 403, footprint: [403], battleId: 60002, patrolId: 50005, unlock: {} },
    // 对照组：普通关卡（红框槽位）与普通宝箱（2026-12-16 第 253 批起不叠蓝框）都不许被这次改动带跑。
    { id: 'stage_1', type: 'stage', cellId: 404, configId: '10001', footprint: [404], unlock: {} },
    { id: 'chest_1', type: 'fixedResource', cellId: 405, footprint: [405], unlock: {} },
];
const PATROL_CELL_IDS = [401, 402, 403, 404, 405];

function paintPatrolMap(options: {
    unlocked?: number[]; owned?: number[]; passedCells?: ReadonlySet<number>;
} = {}) {
    const MapView = loadMapView();
    const mapView = new MapView();
    const cells = new Map<number, ReturnType<typeof makeHexCell>>();
    const frames = new Map<number, ReturnType<typeof makeFrameSprite>>();
    for (const id of PATROL_CELL_IDS) {
        const frame = makeFrameSprite();
        frames.set(id, frame);
        cells.set(id, makeHexCell(frame));
    }
    (mapView as { hexNodes: Map<number, unknown> }).hexNodes =
        new Map(Array.from(cells, ([id, cell]) => [id, cell.node]));
    const unlocked = new Set(options.unlocked ?? []);
    const owned = new Set(options.owned ?? []);
    (mapView as { paintHexes: (input: unknown) => void }).paintHexes({
        revealedCells: PATROL_CELL_IDS,
        map: { startCellId: 999, sites: PATROL_SITES, randomSites: { candidateCells: [] } },
        progress: {
            isCellUnlocked: (id: number) => unlocked.has(id),
            isOwned: (id: number) => owned.has(id),
            isAreaPassed: (id: number) => owned.has(id),
        },
        art: {
            tileLocked: TILE_LOCKED, tileCleared: TILE_CLEARED, tileGray: TILE_GRAY,
            frameBoss: FRAME_BOSS, frameStage: FRAME_STAGE,
            frameChest: FRAME_CHEST,
        },
        patrolPassedCells: options.passedCells,
        lockBlockedCells: [],
    });
    return { cells, frames };
}

test('★★★巡逻宝箱激活未通关 ⇒ 与普通关卡一致：纯红台面无框（2026-12-18 红框退役）', () => {
    const { cells, frames } = paintPatrolMap({ unlocked: PATROL_CELL_IDS });
    for (const cellId of [401, 402, 403]) {
        assert.equal(cells.get(cellId)!.component.spriteFrame, TILE_LOCKED,
            `cell ${cellId} 未通关 ⇒ 泥土`);
        assert.equal(frames.get(cellId)!.spriteFrame, null,
            `cell ${cellId} 已激活未挑战成功 ⇒ 与待激活同款纯红、不叠框`);
        assert.equal(frames.get(cellId)!.node.active, false);
    }
    assert.equal(frames.get(404)!.spriteFrame, null, '普通关卡已解锁未通关同样纯红无框');
    assert.equal(frames.get(405)!.spriteFrame, null,
        '普通宝箱已激活未领也不叠框（第 253 批：未通过纯红台面）');
});

test('★★★巡逻宝箱还没解锁 ⇒ 一格框都不叠，红台面说话（第 216 批）', () => {
    // 2026-12-14 第 201 批曾让这一档挂红 frame_01；第 216 批用户「所有地块可激活都不叠加颜色」⇒ 撤掉。
    const { cells, frames } = paintPatrolMap({ unlocked: [404, 405] });
    for (const cellId of [401, 402, 403]) {
        assert.equal(frames.get(cellId)!.spriteFrame, null,
            `cell ${cellId} 可激活 ⇒ 不叠框（红就是红）`);
        assert.equal(frames.get(cellId)!.node.active, false, `cell ${cellId} 框节点要收起来`);
        assert.equal(cells.get(cellId)!.component.spriteFrame, TILE_LOCKED,
            `cell ${cellId} 可激活 ⇒ 红台面（巡逻是战斗格）`);
    }
});

test('★★★挑战成功 ⇒ 整片一起转草地并摘红框，另一片与对照格不受影响', () => {
    const passedCells = territoryPatrolPassedCellsModule.territoryPatrolPassedCells(
        PATROL_SITES as never, { isOwned: (id: number) => id === 401 });
    assert.deepEqual(Array.from(passedCells).sort((a, b) => a - b), [401, 402]);
    // 只 owned 了 401：逐格 isOwned 会让 402 留在泥土 + 红框，整片通过集合才修得好。
    const { cells, frames } = paintPatrolMap({
        unlocked: PATROL_CELL_IDS, owned: [401], passedCells,
    });
    for (const cellId of [401, 402]) {
        assert.equal(cells.get(cellId)!.component.spriteFrame, TILE_CLEARED,
            `cell ${cellId} 同片胜利 ⇒ 草地`);
        assert.equal(frames.get(cellId)!.spriteFrame, null,
            `cell ${cellId} 胜利 ⇒ 红框摘掉`);
        assert.equal(frames.get(cellId)!.node.active, false);
    }
    assert.equal(cells.get(403)!.component.spriteFrame, TILE_LOCKED,
        '另一片 battleId 不同 ⇒ 仍是待挑战泥土');
    assert.equal(frames.get(403)!.spriteFrame, null,
        '另一片已解锁未通关 ⇒ 同样纯红无框（2026-12-18 红框退役）');
    assert.equal(frames.get(405)!.spriteFrame, null,
        '固定资源宝箱已激活未领 ⇒ 无框（第 253 批），不受巡逻区通关影响');
});

test('★★源码守卫：patrolChest 源表不许再映射红框（2026-12-18 红框全退役）', () => {
    const code = stripComments(readFileSync(MAP_VIEW_PATH, 'utf8'));
    assert.doesNotMatch(code, /patrolChest: 'frameStage'/,
        '红框退役后 patrolChest 不许再配红框（否则巡逻格又和待激活不是同一种红）');
    assert.doesNotMatch(code, /patrolChest: 'frameChest'/,
        '蓝 fram_02 是「待领取的宝箱」，不是「待挑战的怪」');
    assert.match(code, /if \(patrolPassedCells\.has\(cellId\)\) return true;/,
        '巡逻区整片通过要排在站点查询之前（footprint 格查不到站点也要吃到）');
});

// ── 2026-12-15：主线连接路（初始生成点 + 已通过主线关卡 + 连接路）铺橙色 `img_land_04` ──
//
// 用户口径：
// 1. 初始生成点与已通过的主线关卡（战斗 id 10001 起顺延）用橙色地块连起来，路宽 1 格，
//    同长多路优先大 id 格子；普通关卡只染主建筑格、boss 关整块地块染橙；路延伸到未通过红格处停止；
// 2. 只动主线关卡：巡逻宝箱、PVP 异步据点不改色；
// 3. 未通过关卡的地块颜色规则保持不变（仍红台面 / 可激活资源格仍绿）。

function paintRoadMap(options: {
    mainRoadCells?: ReadonlySet<number>;
    tileRoad?: unknown;
    lockBlockedCells?: number[];
} = {}) {
    const MapView = loadMapView();
    const mapView = new MapView();
    // 1=初始生成点（已通过）/ 2=已通过主线关卡 / 3=被前置卡住的格（灰优先）/ 4=已解锁未通关的已通过路连接格
    // / 5=已通过但不在连接路（对照）/ 6=未通过（对照）。
    const ids = [1, 2, 3, 4, 5, 6];
    const cells = new Map<number, ReturnType<typeof makeHexCell>>();
    const frames = new Map<number, ReturnType<typeof makeFrameSprite>>();
    for (const cellId of ids) {
        const frame = makeFrameSprite();
        frames.set(cellId, frame);
        cells.set(cellId, makeHexCell(frame));
    }
    (mapView as { hexNodes: Map<number, unknown> }).hexNodes =
        new Map(Array.from(cells, ([id, cell]) => [id, cell.node]));
    const unlocked = new Set([1, 2, 4, 5]);
    const owned = new Set([1, 2, 5]);
    const passed = new Set([1, 2, 5]);
    (mapView as { paintHexes: (input: unknown) => void }).paintHexes({
        revealedCells: ids,
        map: {
            startCellId: 1,
            sites: [
                { id: 'stage_2', type: 'stage', cellId: 2, configId: '10001', footprint: [2], unlock: {} },
                { id: 'stage_6', type: 'stage', cellId: 6, configId: '10002', footprint: [6], unlock: {} },
            ],
            randomSites: { candidateCells: [] },
        },
        progress: {
            isCellUnlocked: (id: number) => unlocked.has(id),
            isOwned: (id: number) => owned.has(id),
            isAreaPassed: (id: number) => passed.has(id),
        },
        art: {
            tileLocked: TILE_LOCKED, tileCleared: TILE_CLEARED, tileGray: TILE_GRAY,
            tileRoad: options.tileRoad === null ? null : options.tileRoad ?? TILE_ROAD,
            frameBoss: FRAME_BOSS, frameStage: FRAME_STAGE, frameChest: FRAME_CHEST,
        },
        mainRoadCells: options.mainRoadCells ?? new Set([1, 2, 3, 4]),
        lockBlockedCells: options.lockBlockedCells ?? [3],
    });
    return { cells, frames };
}

test('★★★主线连接路格铺橙色 tileRoad（img_land_04），其余照旧绿/红', () => {
    const { cells, frames } = paintRoadMap();
    const tileOf = (id: number) => cells.get(id)!.component.spriteFrame;
    assert.equal(tileOf(1), TILE_ROAD, '初始生成点在连接路集合里 ⇒ 橙色');
    assert.equal(tileOf(2), TILE_ROAD, '已通过主线关卡 ⇒ 橙色');
    assert.equal(tileOf(4), TILE_ROAD, '已解锁未通关的连接路格 ⇒ 也铺橙色（它本来就是路）');
    assert.equal(frames.get(1)!.spriteFrame, null, '连接路格不叠框');
    assert.equal(frames.get(2)!.spriteFrame, null, '已通关关卡不叠框');
    assert.equal(tileOf(5), TILE_CLEARED, '不在连接路集合的已通过格 ⇒ 仍草地（不扩散变橙）');
    assert.equal(tileOf(6), TILE_LOCKED, '未通过关卡仍红台面（未通过规则不变）');
});

test('★★★灰地皮优先于主线连接路：被前置卡住的格不被染成橙色', () => {
    // 3 在 mainRoadCells 里同时被 lockBlockedCells 卡住（isStructurallyBlocked 成立）⇒ 必须灰。
    const { cells, frames } = paintRoadMap();
    assert.equal(cells.get(3)!.component.spriteFrame, TILE_GRAY,
        '卡住的格优先铺灰地皮，不许被连接路判据抢走');
    assert.equal(frames.get(3)!.spriteFrame, null, '灰地皮不叠框');
});

test('★★主线连接路地皮缺图 ⇒ 退回草地（不能退回红色读成"未通过"）', () => {
    const { cells } = paintRoadMap({ tileRoad: null });
    assert.equal(cells.get(1)!.component.spriteFrame, TILE_CLEARED, '缺图退回草地绿');
    assert.equal(cells.get(2)!.component.spriteFrame, TILE_CLEARED);
});

test('★★源码守卫：tileRoad 真的被加载且指向 img_land_04', () => {
    const code = stripComments(readFileSync(ASSETS_PATH, 'utf8'));
    assert.match(code, /spriteFramePath\(BUILDING_ART_ROOT, 'img_land_04'\)/,
        'img_land_04 只写槽位不加载 ⇒ 运行时恒 null 退回草地，玩家看不到橙色路');
    const viewCode = stripComments(readFileSync(MAP_VIEW_PATH, 'utf8'));
    assert.match(viewCode, /const mainRoadCells = input\.mainRoadCells \?\? EMPTY_CELL_SET/,
        '缺省要用模块级空集合（paintHexes 每帧全量跑，别在循环里 new Set）');
});
