import type { Prefab, sp, SpriteFrame } from 'cc';
import type { IControllerResources } from '../../../framework/controller/ControllerBase';
import type { IZCBarracksInfoPresentation } from '../model/ZCBarracksInfo';
import type { ZCGameModel } from '../model/ZCGameModel';
import type { ZCBattlePresentationEvents, ZCGameRenderFrame } from '../model/ZCGameRenderFrame';
import type { ZCMatchConfig } from '../model/ZCMatchConfig';
import type { ZCSpawnSelection } from '../model/ZCSpawnSelection';
import type { IZCGameEntry } from './ZCGameEntry';

export type { IZCDamageStatsSeats, IZCDamageStatsUnit } from '../model/ZCDamageStats';

/** 确认框入参。文案由控制器给，弹窗层不写业务句子，避免同一句话多处各维护一份。*/
export interface IZCBattleConfirmOptions {
    readonly content: string;
    readonly title?: string;
    readonly sureText?: string;
    readonly cancelText?: string;
}

/** 阻塞式确认弹窗端口；底层 Popup 实例与开关竞态留在组合层。*/
export interface IZCBattleDialogPort {
    confirm(options: IZCBattleConfirmOptions): Promise<boolean>;
    cancel(): void;
}

/** 展示适配器持有的单局资源表；视图只读，补载结果原位合并。*/
export interface IZCBattlePresentationArt {
    readonly unitVisualPrefabs: ReadonlyMap<string, Prefab>;
    /** 主角皮肤骨架（按 `CmdBattleUnitInfo.skinId` 索引）；缺省回落默认 `1001` 预制体。*/
    readonly captainSkinSkeletons?: ReadonlyMap<number, sp.SkeletonData>;
    readonly cardArtFrames: ReadonlyMap<string, SpriteFrame>;
    readonly legendRoleArtFrames: ReadonlyMap<string, SpriteFrame>;
    readonly buildingFramesByCardId: ReadonlyMap<string, SpriteFrame>;
    readonly buildingFrames: ReadonlyMap<string, SpriteFrame>;
    /**
     * 主城专属外观（`pvpCard` 主城行的 `buildIcon`），没配时为 null。
     *
     * 主城被 `isHqCard` 摘出卡组、格的 `cardId` 恒 `null`，`buildingFramesByCardId` 里不会有它。
     * 优先级：本字段 → `buildingFrames['hq-base']`。
     */
    readonly hqFrame?: SpriteFrame | null;
    readonly legendPortraitFrames: ReadonlyMap<string, SpriteFrame>;
    /** 大招通报预制体；给读函数而不是值，因为 `presentationArt` 会一次性快照，而它是异步加载的。*/
    readonly skillAnnouncePrefab?: () => Prefab | null;
}

/** 只暴露渲染会读取的模型查询，禁止组件通过展示引用推进规则。*/
export type IZCBattleRenderModel = Pick<ZCGameModel, 'snapshot' | 'mapConfig' | 'owners' | 'defenceWaveProgress' | 'remainingSeconds' | 'territoryCountOf' | 'artifactChargeFull' | 'artifactCooldownDuration' | 'artifactMaxStored' | 'unitCap'>;
export interface IZCBattleView {
    readonly dragMoved: boolean;
    applyUnitPrefab(unitId: string, prefab: Prefab): void;
    /**
     * 按需补载到货的技能特效 prefab 回填（路径 = `effectVisualPrefabs` 的 key）。
     *
     * 与 `applyUnitPrefab` 成对：本局美术清单按后端英雄名单过滤，名单外的兵（兵营产兵 / 波次 /
     * GM 加兵）缺模型与特效，模型走 `RequestUnitArt` 补，特效靠这条。
    */
    applyEffectPrefab(path: string, prefab: Prefab): void;
    initialize(entry: IZCGameEntry, resources: IControllerResources, model: IZCBattleRenderModel | null, selection: ZCSpawnSelection | null): void;
    startPlaying(model: IZCBattleRenderModel, config: ZCMatchConfig, selection: ZCSpawnSelection, frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void;
    renderBattle(model: IZCBattleRenderModel, frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents, mode: 'all' | 'dynamic' | 'static'): void;
    renderSpawnSelection(selection: ZCSpawnSelection, hints: boolean): void;
    /**
     * 推进结算演出，`true` = 还在演（调用方先别弹结算）。
     *
     * 模型入参只在起手那一帧用来把最终血量刷进塔防首领条，之后结算期不再回读模型。
    */
    advanceSettlementPresentation(model: IZCBattleRenderModel, frame: ZCGameRenderFrame, dt: number): boolean;
    flashSpawn(message: string): void;
    flashInsufficientGold(): void;
    /**
     * 本地玩家神器发动成功时播一次全屏水浪（`pvpArtifact` 69001「希瓦的守护」）。
     *
     * 只有玩家自己会调它：敌方释放同一个神器时不放动画（改出神器横栏 + 伤害飘字），
     * 所以这里没有「保留正在播的那一层」这类参数。
     * 可选：纯表现，用例夹具与未接 UI 的入口不必实现；实现方是 `ZCGameHUDView.playArtifactWater`。
     */
    playArtifactWater?(): void;
    resetCamera(): void;
    /**
     * 1-1 战场教学的镜头：`overview` = 拉到全景并停住（4-3 缩放教学 / 4-4 规则播报），
     * `release` = 推回对局机位（玩家点掉 4-4 的对话框，正式开局）。
     *
     * 可选：纯表现，用例夹具与未接 UI 的入口不必实现；实现方是 `ZCGameHUDView.setTutorialCamera`。
     */
    setTutorialCamera?(mode: 'overview' | 'release'): void;
    /**
     * 1-1 战场教学的 `4-4`：把全盘**可占领**的地块一起套白色呼吸边（点地块抽卡的教学）。
     *
     * 可选：纯表现，用例夹具与未接 UI 的入口不必实现；实现方是 `ZCGameRenderWorld.setClaimableTileHighlight`。
     * 开 / 关跟着引导步 `4-4` 走：台词只有一句 ⇒ 点掉它转 `4-5` 的那一拍同步收。
     */
    setClaimableTileHighlight?(on: boolean): void;
    /** 点击兵营：在战斗 HUD 左上角展开兵营信息（数据由模型层装配）。*/
    showBarracksInfo(info: IZCBarracksInfoPresentation): void;
    /** 点击非兵营格 / 退出时收起兵营信息。*/
    hideBarracksInfo(): void;
}
/** 服务只提供外部能力，流程状态与释放句柄仍由运行期持有。*/
export interface IZCBattleRuntimeServices {
    readonly audio?: {
        readonly playSound: (key: string) => void;
    };
    readonly art: {
        loadUnitPrefab(path: string): Promise<Prefab | null>;
        /** 同 `loadUnitPrefab`，语义上给技能特效用（bundle 路由走 `bundleForPath`）。*/
        loadEffectPrefab(path: string): Promise<Prefab | null>;
    };
    readonly dialogs: IZCBattleDialogPort;
    readonly clock: {
        schedule(callback: () => void, seconds: number): () => void;
    };
    /**
     * 屏幕中央飘字（吐司）出口，真实实现是 `common/Toast.show`。
     *
     * 注入而不是直接 import：`Toast` 顶层 `import 'cc'`，而 application 层的运行期依赖图必须
     * 保持 cc-free，否则 `tests/helpers/battle-runtime.ts` 里 import 本控制器的用例会整份加载失败。
     * 装配点在 `BattleComposition.createRuntimeServices`；不注入就静默丢弃。
     */
    readonly toast?: (message: string) => void;
    failed(error: unknown): void;
}
