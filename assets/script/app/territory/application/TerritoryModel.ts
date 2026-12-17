import type { TerritoryRandomCellOpenCheck } from '../../../core/territory/TerritoryRandomResourceRules';
import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import {
    canClaimTerritoryRandomResource,
    canOpenTerritoryRandomCell,
    selectTerritoryRandomResourceCell,
} from '../../../core/territory/TerritoryRandomResourceRules';
import {
    buildTerritoryHud,
    buildTerritoryLevelInfo,
    buildTerritoryLevelTip,
    buildTerritoryPlayerStage,
    buildTerritoryInventorySummary,
    buildTerritoryIdleRewardNames,
} from './TerritoryProjection';
import type { ZCBattleStart } from '../../battle/BattleStartModel';
import {
    chapterCellBattleParams,
    chapterTreasureBattleParams,
    ZC_BATTLE_TYPE_CHAPTER,
} from '../../battle/BattleStartModel';
import { TERRITORY_BATTLE_STATUS } from '../model/TerritoryBattleStatus';
import type { TerritoryCampaignStage } from '../model/TerritoryCampaignConfig';
import type { TerritoryGradeProModifier } from '../model/TerritoryCampaignConfig';
import {
    TERRITORY_IDLE_REWARD_MAX_HOURS_FALLBACK,
    TERRITORY_LEVEL_AUTO_START_FALLBACK,
} from '../model/TerritoryCampaignConfig';
import type { ITerritoryCellState } from '../model/TerritoryCellBitSet';
import { territoryRevealedCells } from '../model/TerritoryCellReveal';
import { territoryPreviewCells } from '../model/TerritoryPreview';
import type { ITerritoryPreviewRule } from '../model/TerritoryPreviewConfig';
import {
    EMPTY_CHEST_RESCUE_RULES,
    rescueRuleOfCell,
    type ITerritoryChestRescueRule,
} from '../model/TerritoryChestRescueConfig';
import type { ITerritoryChapterChest } from '../model/TerritoryTreasureChests';
import { type ITerritoryGrantedReward, readTerritoryGrantedRewards } from '../model/TerritoryGrantedReward';
import { type TerritoryIdleRewardGain, type TerritoryIdleRewardSource, initializeTerritoryIdleRewards } from '../model/TerritoryIdleReward';
import { type TerritoryMapConfig, type TerritorySite, configureTerritoryMap, isTerritoryBattleSite, isTerritoryChestSite, isTerritoryModelRewardId, TERRITORY_SITE_TYPE, TERRITORY_SILVER_CHEST_REWARD_ID } from '../model/TerritoryMapConfig';
import { buildTerritoryBonusCards, territoryCellHostsModel } from '../model/TerritoryBonusCard';
import { type ITerritoryMapLayout, buildTerritoryMapLayout } from '../model/TerritoryMapLayout';
import type { ITerritoryMapCamera } from '../model/TerritoryMapZoom';
import { territoryPatrolAnchorCell, territoryPatrolChestPreview } from '../model/TerritoryMonsterPatrol';
import { type ITerritoryMonsterBox, withTerritoryMonsterBox } from '../model/TerritoryMonsterBox';
import { type ITerritoryPrerequisiteFocus, territoryPrerequisiteFocus } from '../model/TerritoryPrerequisite';
import { type TerritoryProgressData, TerritoryProgress, normalizeTerritoryChapter } from '../model/TerritoryProgress';
import { buildTerritoryMonsterBoxDetail, type ITerritoryMonsterBoxAttempt, type ITerritoryMonsterBoxDetailContent } from '../model/TerritoryMonsterBoxDetail';
import { type ITerritoryMonsterBoxGroup, gradeByLevelIdOf, lowestGradeOf } from '../model/TerritoryMonsterBoxConfig';
import {
    territoryMonsterBoxItemCountsMapper,
    territoryMonsterBoxSettleReadoutOf,
    type ITerritoryMonsterBoxSettleReadout,
} from '../model/TerritoryMonsterBoxSettle';
import type { TerritoryGuardMonster } from '../model/TerritoryCampaignConfig';
import { TERRITORY_REQUEST_STATUS, type TerritoryRequestFailure, TerritoryRequestStatus, type TerritoryRequestTransportFailure } from '../model/TerritoryRequestStatus';
import { WRITE_TIMEOUT_MS } from '../../net/Timeouts';
import { reportGuideComplete, requestGuideEventStep } from '../../guide/application/GuideEvents';
import { LINEUP_GUIDE_CELL_ID, LINEUP_GUIDE_DIALOG } from '../../guide/model/GuideLineupConfig';
import type {
    TerritoryBattleRecord,
    TerritoryBeginBattleResult,
    TerritoryChapterSave,
    TerritoryIdleRewardSaveResult,
    TerritoryWallet,
} from '../model/TerritorySaveStore';
import { applyTerritoryStageUnlocks, bindTerritoryBattleStages, bindTerritoryPatrolStages, bindTerritoryStages, chapterFinalBossCell, expandBindingsToAreaSites, findCurrentTerritoryLevel, findHighestPassedTerritoryLevel, territoryChapterCompletion, type TerritoryChapterCompletion } from '../model/TerritoryStageBinding';
import type {
    TerritoryCellFetchResult,
    TerritoryIdleRewardResult,
    TerritoryMonsterBoxUpgradeResult,
    TerritoryStartBattleResult,
    TerritoryWriteResult,
} from './TerritoryCellRepository';
import type { ITerritoryBattleArt } from './TerritoryPageAssets';
import { TerritoryModelOutput } from './TerritoryEvents';
import {
    TERRITORY_DEFAULT_PLAYER_COUNT,
    TERRITORY_TEXTS,
} from '../model/TerritoryTexts';

export { TerritoryModelOutput };

// ============================================================
// 端口
// ============================================================

/** 一章的加载产物；loader 内部允许碰 cc / RefUtil，Controller 只消费结构。 */
export interface ITerritoryChapterBundle {
    readonly mapJson: unknown;
    readonly campaign: {
        readonly stages: TerritoryCampaignStage[];
        readonly playerCardCount: number;
        readonly idleRewardMaxHours: number;
        /** `gameConfig.chapterLevelAutoStartConfig`：首次激活关卡地块是否自动进战斗。 */
        readonly levelAutoStart: boolean;
        /** 巡逻宝箱组 id → 关卡 id（`monsterBox.monsterBoxId → monsterBox.monsterBoxLevel`）。 */
        readonly patrolLevelIdByBattleId: ReadonlyMap<number, number>;
        /** 巡逻宝箱组 id → 该组全部等级行（升级消耗 / 成功率 / 失败上限 / 奖励池）。 */
        readonly monsterBoxGroups: ReadonlyMap<number, ITerritoryMonsterBoxGroup>;
        /**
         * 关卡 id → 守护怪（`levelInfo.levelMonsterGroup` → `monsterCard.headIcon`）。
         *
         * 可选：老夹具 / 老 bundle 不带它 ⇒ 守护怪只留 prefab 占位图（不阻断面板）。
         */
        readonly monsterGroupByLevelId?: ReadonlyMap<number, readonly TerritoryGuardMonster[]>;
        /**
         * 道具箱 `boxResId → 开出几件`（`itemBoxPro` 的行数）。
         *
         * 巡逻宝箱胜利读条的分母 / 实际值都要拿它把「箱」折成「件」。
         * 可选：老夹具 / 老 bundle 不带 ⇒ 每条按 1 件算。
         */
        readonly itemBoxItemCounts?: ReadonlyMap<number, number>;
        /**
         * `territoryPreview`（地块预告表）的全部规则。
         *
         * 可选：老夹具 / 老 bundle 不带 ⇒ 回退「第 1 关 + 全部首领」的旧推导。
         */
        readonly previewRules?: readonly ITerritoryPreviewRule[];
        /**
         * `monsterBoxRescue`（救援宝箱表）：`cellId → 该格的救援配置`。
         *
         * 可选：老夹具 / 老 bundle 不带 ⇒ 没有救援格（气泡 / 引导 / 跳出主角全不生效）。
         */
        readonly chestRescueRules?: ReadonlyMap<number, ITerritoryChestRescueRule>;
        /**
         * 本章「战斗奖励」可能掉落的宝箱（`X-新宝箱配置` 的宝箱配置 + 队列配置）。
         *
         * 可选：老夹具 / 老 bundle 不带 ⇒ 异步据点弹窗的「战斗奖励」整块留空。
         */
        readonly treasureChests?: readonly ITerritoryChapterChest[];
    };
    readonly art: ITerritoryBattleArt;
}

/** 章节数据加载（地图 JSON + campaign + 美术）。 */
export interface ITerritoryChapterLoader {
    /** 地图 JSON 拉不到（≠ 单张美术缺失）返回 null，调用方展示加载失败。 */
    load(chapterId: number): Promise<ITerritoryChapterBundle | null>;
}

/** 写请求的发送结果：只描述「有没有发出去」，不携带回包。 */
export type TerritorySendStatus = TerritoryRequestStatus.Ok | TerritoryRequestTransportFailure;

/** 写回包没到 / 没发出去时，回灌给 Model 的失败态（成功态是各协议的 result）。 */
export interface ITerritoryWriteFailure {
    readonly failed: TerritoryRequestFailure;
}

/** 写请求种类：与回包一一对应，Controller 用它把 Rsp 回灌到对应的 `apply*Rsp`。 */
export enum TERRITORY_WRITE_KIND {
    Unlock = 'unlock',
    Pass = 'pass',
    Sweep = 'sweep',
    IdleReward = 'idleReward',
    MonsterBox = 'monsterBox',
}

/**
 * 写请求协议名 → 写票种类。
 *
 * 传输层只报得出「哪条**协议**失败」（`NetworkRequest.fErrorCallback` 带的是请求名），
 * 要把这次失败认领到对应的在途票上，只能在 Model 这一层做一次映射 ——
 * 与 `TerritoryController` 的 `apply*Rsp` 一一对应，两边都加协议时要一起改。
 */
const TERRITORY_WRITE_KIND_BY_REQUEST: Readonly<Record<string, TERRITORY_WRITE_KIND>> = {
    CmdCityChapterUnlockCellReqMsg: TERRITORY_WRITE_KIND.Unlock,
    CmdCityChapterPassCellReqMsg: TERRITORY_WRITE_KIND.Pass,
    CmdCityChapterSweepReqMsg: TERRITORY_WRITE_KIND.Sweep,
    CmdCityChapterIdleRewardReqMsg: TERRITORY_WRITE_KIND.IdleReward,
    CmdCityChapterUpMonsterBoxLvReqMsg: TERRITORY_WRITE_KIND.MonsterBox,
};

/** 两步式资源点用到的文案组（`handleUnlockThenPass` 的入参原样带进票里）。 */
type TerritoryWriteTexts = Readonly<{
    unlocked: string;
    unlockFailed: string;
    claimed: string;
    claimFailed: string;
}>;

/** 一条在途写请求；回包 / 超时 / 离线都靠它收尾。 */
interface ITerritoryWriteTicket {
    readonly id: number;
    readonly kind: TERRITORY_WRITE_KIND;
    readonly cellId: number;
    readonly pending: Set<number> | null;
    readonly loadId: number;
    readonly requestId: number;
    readonly exitBusy: (() => void) | null;
    readonly sentAt: number;
    /** 回包落地；`true` = 下一段流程接管 loading（解锁 → 开战）。 */
    readonly handle: (result: unknown, ticket: ITerritoryWriteTicket) => boolean;
}

/** 写请求的回调句柄（不走 Promise：只发不等，靠事件通道或 `WRITE_TIMEOUT_MS` 超时收口）。 */

/** 从回灌结果里取失败态；`null` = 这是正常回包。 */
function readWriteFailure(result: unknown): TerritoryRequestFailure | null {
    if (!result || typeof result !== 'object') return null;
    if ('failed' in result) return (result as ITerritoryWriteFailure).failed;
    return 'reason' in result ? (result as { readonly reason: TerritoryRequestFailure }).reason : null;
}

/**
 * 回灌结果是不是「服务端业务回包 `succ = 0`」（巡逻宝箱摇奖本身失败）。
 *
 * 与 `applyWriteError` 那条 `CmdTips` 拒单旁路区分开：后者回灌的是 `{ failed: 'rejected' }`，
 * 只代表请求没被受理（银币不足 / 金币不足 / 已达失败上限等），不是一次摇奖失败。
 */
function isMonsterBoxRollRejected(result: unknown, failure: TerritoryRequestFailure): boolean {
    return failure === TERRITORY_REQUEST_STATUS.rejected
        && !!result && typeof result === 'object' && !('failed' in result);
}

/**
 * 服务端格子网关；运行时直接传现有 TerritoryCellRepository 实例（结构匹配）。
 *
 * 写请求是**只发不等**：`sendXxx` 返回发送状态，回包由网络事件通道
 * （`GameNet.addEvent('CmdCityChapterXxxRspMsg')`）回灌到 `applyXxxRsp`。
 * 查询与开战仍保留 Promise：前者是加载顺序的一部分，后者走公共的 `BattleStartService`。
 */
export interface ITerritoryCellGateway {
    fetchChapterCells(
        chapterId: number, maxCell: number,
    ): Promise<TerritoryCellFetchResult>;
    /** 解锁格子；回包 `CmdCityChapterUnlockCellRspMsg` → `applyUnlockRsp`。 */
    sendUnlockCell(chapterId: number, cellId: number): TerritorySendStatus;
    /** 探索到期占领后上报通关；回包 `CmdCityChapterPassCellRspMsg` → `applyPassRsp`。 */
    sendPassCell(chapterId: number, cellId: number): TerritorySendStatus;
    /** Boss 关开战：请求战斗信息（`CmdStartBattleReqMsg`），**不走**通关上报。 */
    startBattle(
        battleType: number,
        battleParams: readonly string[],
    ): Promise<TerritoryStartBattleResult>;
    /**
     * 领挂机奖励（`CmdCityChapterIdleRewardReqMsg`）；回包 → `applyIdleRewardRsp`。
     *
     * 回包 `tlCmdGoods` 是**服务端实际发放**的物品，必须原样展示；
     * `idleTime` 是新的挂机起点（秒），写回本地账本的只有它，不再本地掷骰结算。
     */
    sendIdleReward(): TerritorySendStatus;
    /**
     * 章节扫荡（`CmdCityChapterSweepReqMsg { levelChapter, cellId, times }`）；回包 → `applySweepRsp`。
     *
     * 回包 `succ === 1` 才算成功，`tlCmdGoods` 是实际发放。
     * `times` 是**扫荡倍率**（协议缺省 1，档位见 `HJ_SWEEP_GEARS`）：服务端按
     * `倍率 × 单次消耗` 扣体力、按倍率发奖 —— 客户端只透传，不做本地结算。
     */
    sendSweep(chapterId: number, cellId: number, times: number): TerritorySendStatus;
    /**
     * 升级怪物宝箱（`CmdCityChapterUpMonsterBoxLvReqMsg { levelChapter, cellId }`）；回包 → `applyMonsterBoxRsp`。
     *
     * 消耗由服务端按当前等级扣，客户端不预扣、也不本地 `lv + 1`；
     * 回包 `monsterBoxInfo` 才是新等级（字段缺失时 `monsterBox` 为 `null`，见仓储注释）。
     */
    sendUpMonsterBoxLv(chapterId: number, cellId: number): TerritorySendStatus;
    clear(): void;
}

/** 本地存档端口；落盘实现见 TerritorySaveStoreAdapter。 */
export interface ITerritoryChapterStore {
    load(chapterId: number, walletSeed: TerritoryWallet): TerritoryChapterSave;
    saveProgress(
        chapterId: number,
        progress: TerritoryProgressData,
        source: TerritoryChapterSave,
    ): TerritoryChapterSave;
    saveWallet(chapterId: number, wallet: TerritoryWallet, source: TerritoryChapterSave): TerritoryChapterSave;
    saveMonsterBoxFailCounts?(
        chapterId: number,
        counts: Readonly<Record<string, number>>,
        source: TerritoryChapterSave,
    ): TerritoryChapterSave;
    settleIdleRewards(
        chapterId: number,
        sources: readonly TerritoryIdleRewardSource[],
        maxHours: number,
        now: number,
        source: TerritoryChapterSave,
    ): TerritoryIdleRewardSaveResult;
    beginBattle(
        chapterId: number,
        request: {
            cellId: number;
            levelId: number;
            silverCost: number;
            staminaCost: number;
        },
        source: TerritoryChapterSave,
    ): TerritoryBeginBattleResult;
    clearBattle(chapterId: number, source: TerritoryChapterSave): TerritoryChapterSave;
    /**
     * 把「这一局打赢的关卡」记成账号级的已通关（跨章节，见 `TerritorySaveStore.markLevelsPassed`）。
     *
     * 为什么不让页面按 `owned` 扫地解决：巡逻宝箱的格子**只进 `unlockCells`、不进 `passCells`**
     * （见 `TerritoryProgress.isPrerequisiteComplete` 的口径），它靠本地 `startExplore` 收地，
     * 而那条路会被前置 / 服务端快照挡掉；一旦没落成 owned，`isAreaPassed` 恒 false，
     * 绑在这一格上的关卡（60001 这类巡逻关）就永远算不上通关 —— 角色页签的解锁门槛正是它。
     * 所以「打赢」这一拍直接落账，与收地结果脱钩。
     *
     * 可选：老夹具 / 老存档端口没实现时不记（等价于旧行为）。
     */
    markLevelsPassed?(levelIds: readonly number[]): void;
}

// ============================================================
// 输出（页面实现）
// ============================================================

/** navigateToBattle 收到的就是现 ProcedureManager.navigate 的 { pve: … } 里的 pve。 */
export interface ITerritoryBattleNavParams {
    /** 进入战斗前的领地相机快照（页面在开战前写入；随战斗入口 → 回城参数原样带回，见 `ITerritoryMapCamera`）。 */
    readonly territoryCamera?: ITerritoryMapCamera;
    readonly levelId: number;
    readonly chapterId: number;
    readonly stage: number;
    readonly territoryCellId: number;
    readonly mode: TerritoryCampaignStage['mode'];
    readonly enemyName: string;
    readonly enemyCardIds: number[];
    readonly enemyTeamCardIds: readonly (readonly number[])[];
    readonly playerCount: number;
    readonly hpRate: number;
    readonly attackRate: number;
    /** `levelInfo.openGrideTime`：本关翻地块频率（秒），对局内用它压 NPC 翻地块的速度。 */
    readonly openGrideTime: number;
    /**
     * `levelInfo.gradeProModifier`：NPC 翻地块抽卡的品质权重乘数。
     * 缺省 ⇒ 不调整（塔防关卡 / 该列留空的关卡）。
     */
    readonly gradeProModifier?: TerritoryGradeProModifier;
    readonly waves: ReadonlyArray<{
        readonly waveId: number;
        readonly showAtSeconds: number;
        readonly monsterId?: number;
        readonly pvpCardId: number;
        readonly monsterCount: number;
        readonly hpRate: number;
        readonly attackRate: number;
        /** 塔防 BOSS 波（每组最后一波）：HUD 大血条与胜负判定都用它。 */
        readonly isBoss: boolean;
        /** `defenceModWave.monsterSize`：1 普通 / 2 BOSS，对局内当怪物模型缩放倍率。 */
        readonly monsterSize: number;
    }>;
}

/** NavigateToBattle 事件载荷：pve 为现 ProcedureManager.navigate 的 { pve: … } 里的 pve。 */
export interface ITerritoryNavigateBattlePayload {
    readonly pve: ITerritoryBattleNavParams;
    readonly battle?: ZCBattleStart;
    /**
     * 这次是不是「**首次解锁 ⇒ 自动进战斗**」。
     *
     * `true` ⇒ 页面先播一段镜头推进过场 + 弹「遭遇敌人，即将开始战斗」，过场结束再跳战斗页。
     * 只有 `handleUnlockThenBattle` 会置真：两条入口里，`handleBattleStationStart`
     * 是玩家在弹窗里自己按的「开始战斗」，那一下他早就在等跳转了，不能再拖 1.2 秒。
     */
    readonly approach?: boolean;
    /**
     * 普通关（`mode = 'match'`）交给**匹配页**发开战请求用的 `CmdStartBattleReqMsg.battleParams`
     * （`[子类型, 章节id, 格子id]`，见 `battleParamsFor`）。
     *
     * 「点击关卡后没有进到匹配界面，直接进了战场」
     * + 「boss 关卡（塔防类模式）不进匹配界面」⇒ 普通关要先过匹配页，而匹配页本来就会自己发
     * 开战请求。领地这边再发一次就是同一关两个 battleId，所以改由匹配页发、这里只传参数。
     * 首领关（`defence`）走的是"先拿 battleId 再直进战场"，这一项为 `undefined`。
     */
    readonly battleParams?: readonly string[];
}

/** ShowTip 事件载荷。 */
export interface ITerritoryShowTipPayload {
    readonly text: string;
}

/**
 * ShowRewards 事件载荷。
 *
 * @param originCellId 奖励来自哪一格（资源点领取 / 随机格开启 ⇒ 那一格的 `cellId`；
 * 挂机产出按关卡结算、**没有格子** ⇒ `null`）。页面用它决定飘字落点
 * （`null` 时回落到起始格），见 `TerritoryResourceGain` 的口径说明。
 */
export interface ITerritoryShowRewardsPayload {
    readonly rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[];
    readonly originCellId?: number | null;
    readonly options?: ITerritoryRewardPresentation;
}

/**
 * SetBusy 事件载荷：写请求在途 `busy=true`（全屏遮挡，防快速点击重复发包），
 * 全部结束后 `busy=false`；文案由 Controller 按操作类型给出（`TERRITORY_TEXTS.busy*`）。
 */
export interface ITerritorySetBusyPayload {
    readonly busy: boolean;
    readonly text?: string;
    /**
     * `true` = 这次写请求是**首次解锁直开**（解锁成功即开战，`approach` 那一路）。
     *
     * 其余开战请求在 `busy` 那一刻就把整页过场演起来了（云合拢、
     * 静止等回包）；而这一路要在回包之后先播「关卡地块生成 → 镜头推进 + 提示条」，
     * 云必须**最后**才盖上来。页面据此在 busy 阶段**不**起演过场。
     */
    readonly approach?: boolean;
}

/**
 * 发奖时**用哪套表现**（§1）。
 *
 * · `chest`（默认）：资源点 / 宝箱类格子 —— 先播开箱表演，播完再结算；
 * · `burst`：**随机资源格** —— 不播开箱，直接在格子上喷一把资源图标
 * （沿用宝箱中档的粒子喷射表现，个数按奖励量分级，见 `territoryBurstCountForTotal`）。
 *
 * **这是玩法口径**（哪种格子该放全屏表演），
 * 页面只该负责"怎么演"。将来多一种格子，也在这里加一个枚举值即可。
 */
export interface ITerritoryRewardPresentation {
    readonly chest?: boolean;
    /**
     * `true` = **银币宝箱**（`rewardId = 1023` / `coinBox` 蓝银金属箱）的独立打开动画
     * 「不要用卡牌宝箱的打开动画，因为他们的图标不一致」。
     *
     * 页面收到后**不播** `playChestOpen`（那是黄铜藤蔓箱 `chest_seq_*` 的三档全屏表演），
     * 改为让地图上那颗 `coinBox` icon 放大 → 缩小 → 消失。
     *
     * 判据由 Controller 按 `site.rewardId` 给，页面不自己判格子类型 —— 与 `chest: false`
     * 同一条「玩法口径由 Model 指定」的分工。缺省 `false` = 卡牌碎片宝箱 / 其它来源，保持原样。
     */
    readonly silverChest?: boolean;
    /**
     * `true` = **跳过开箱表演**，只播「卡牌碎片飞向底栏英雄按钮」那一小段，随后照常交奖励。
     *
     * 用户口径（2026-12-14 第 199 批）：
     * > 「银币足够，点击就直接跳过宝箱动画，播放卡牌碎片粒子动画即可。」
     *
     * 「站模型」的格子（`3` 开头的装饰建筑 id / 预告表配了卡牌形象 —— 判据见
     * `model/TerritoryBonusCard.territoryCellHostsModel`）**没有宝箱可开**：模型本身就是这一格的外观，
     * 再盖一段 `chest_seq_*` 全屏表演既遮模型、又与「不显示宝箱 icon」的口径打架。
     *
     * 与 `chest: false`（随机格喷射）不是一回事：那条走的是「格心喷一把资源图标」，
     * 这条只有飞向英雄按钮的碎片，且奖励交接链路与开箱完全一致（照旧进奖励弹窗）。
     */
    readonly shards?: boolean;
    /**
     * `true` = **强制弹奖励窗**，即使全部是钱包类（银币 / 体力）。
     *
     * 默认分流（`splitTerritoryRewards`）会把银币 / 体力剥去飘字、其余弹窗 ——
     * 那是给「格子产出」设计的。挂机征收要的是「点一下就看到服务端发了什么」，
     * 产出常常只有银币 / 体力，不强制弹就什么都看不到。
     */
    readonly popup?: boolean;
    /**
     * **巡逻宝箱**打掉之后回主页那一次结算的读条数据（比例 / 档位 / 文案 / 颜色）。
     *
     * 只在这一条路上有值：`applyStoredBattleResult` 认出「这一格是巡逻宝箱 + 这一局赢了
     * + 战斗回包带了物品」时算出来，页面据此在开箱表演上叠一条进度条。
     *
     * `undefined` = 普通固定格宝箱（不画条）；`null` = 是巡逻宝箱但分母算不出来
     * （`monsterBox` 池子缺失）⇒ **只播开箱、不建条**。
     */
    readonly monsterBoxSettle?: ITerritoryMonsterBoxSettleReadout | null;
}

const EMPTY_CELL_ARRAY: readonly number[] = [];

/** 没有守护怪配置时的空表（老 bundle / 老夹具）；**共用一个实例**，别每次 new。 */
const EMPTY_GUARD_MONSTERS: ReadonlyMap<number, readonly TerritoryGuardMonster[]> = new Map();

/** 没有 `itemBoxPro` 时的空表（老 bundle / 老夹具）：每条奖励按 1 件折算。 */
const EMPTY_ITEM_BOX_ITEM_COUNTS: ReadonlyMap<number, number> = new Map();

/** 没有地块预告表（老 bundle / 老夹具）：`TerritoryPreview` 据此回退旧推导。 */
const EMPTY_PREVIEW_RULES: readonly ITerritoryPreviewRule[] = [];

/** 没有宝箱队列配置（老 bundle / 老夹具）：异步据点弹窗的「战斗奖励」整块留空。 */
const EMPTY_TREASURE_CHESTS: readonly ITerritoryChapterChest[] = [];

export interface ITerritoryModelPorts {
    readonly loader: ITerritoryChapterLoader;
    readonly gateway: ITerritoryCellGateway;
    readonly store: ITerritoryChapterStore;
    readonly walletSeed: () => TerritoryWallet;
    readonly readServerWallet: () => TerritoryWallet | null;
    /**
     * 服务端章节级挂机起点（**秒**）；`null` = 还没拿到。
     *
     * 真源是 `TerritoryChapterInfoRepository.instance.current.idleTime`
     * （账号级单例，登录后拉一次 + Bro 覆盖）—— Model 不自己发 `CmdCityChapterInfoReqMsg`，
     * 否则每进一次领地页就多一条重复请求（日志里出现过两条）。
     */
    readonly readServerIdleTimeSeconds?: () => number | null;
    /**
     * 把领奖回包的新起点写回账号级快照（`TerritoryChapterInfoRepository`）。
     *
     * 服务端只在领奖 rsp 里给新 `idleTime`，不保证再推 `CmdCityChapterInfoBroMsg`；
     * 不写回的话征收弹窗 / 主城金币车的计时会停在旧值（领完仍显示满格）。
     */
    readonly writeServerIdleTimeSeconds?: (seconds: number) => void;
    readonly availableChapters: readonly number[];
    /**
     * 本次进图的章节，战斗返回优先取出战章，普通进页取服务端选择。
     *
     * 0 / 缺省 / 不在 {@link availableChapters} 内 ⇒ 从第一个可切章节开始。
     */
    readonly selectedChapter?: number;
}

/**
 * 起始章节优先使用入口指定的可切章节，其次第一个可切章节（兜底 1）。
 *
 * 本地不再记「上次章节」：那与 `ChapterInfo.selectChapter` 重复，且换设备 / 重装后会
 * 与服务端的账号选择分叉。服务端给了个不可切的章（配置还没跟上）时不能把玩家卡在空地图。
 */
export function resolveInitialTerritoryChapter(
    selectedChapter: number | undefined,
    availableChapters: readonly number[],
): number {
    return selectedChapter !== undefined && availableChapters.includes(selectedChapter)
        ? selectedChapter
        : availableChapters[0] ?? 1;
}

/**
 * 两步式资源点的解锁 / 通关文案。
 *
 * 解锁与领取成功都不再提示：开箱表演已经表达结果，深色提示条反而遮挡地图。
 */
const FIXED_RESOURCE_TWO_STEP_TEXTS = {
    unlocked: '',
    unlockFailed: TERRITORY_TEXTS.fixedResourceUnlockFailed,
    claimed: '',
    claimFailed: TERRITORY_TEXTS.fixedResourceClaimFailed,
} as const;

// ============================================================
// 视图状态
// ============================================================

/**
 * 「巡逻宝箱」详情（纯数据；**图标由页面按等级 / `resId` 解析**，Model 不碰资源）。
 *
 * 与 `ITerritoryLevelInfoContent` 同一口径：Model 只给数字和文案，
 * 页面装配成 `TerritoryMonsterBoxPanel.ITerritoryMonsterBoxContent` 时再补 `SpriteFrame`。
 */
export type ITerritoryMonsterBoxDetail = ITerritoryMonsterBoxDetailContent;

export interface ITerritoryDetailState {
    readonly open: boolean;
    /**
     * 异步据点的「玩家关卡」弹窗内容（`null` = 当前选中的不是异步据点）。
     *
     * 与 `content` **互斥**：同一个 `detailSite` 只会走其中一条渲染路径，
     * 页面按「playerStage 有值就用玩家关卡弹窗，否则用通用详情弹窗」选面板。
     */
    readonly playerStage: ITerritoryPlayerStageContent | null;
    /** 关卡/首领据点的「关卡界面」内容（`null` = 当前选中的不是关卡型站点）。 */
    readonly levelInfo: ITerritoryLevelInfoContent | null;
    /** 「关卡提示」内容；非 `null` = 提示弹窗开着（压在关卡界面上面）。 */
    readonly levelTip: ITerritoryLevelTipContent | null;
    /**
     * 「巡逻宝箱」详情（`null` = 当前选中的不是巡逻宝箱格）。
     *
     * 与上面三个**互斥**：巡逻宝箱点一下就弹详情（不再直接解锁 / 开战），
     * 弹窗里的「开始挑战」再走 `battle` intent → `requestBattle` →
     * `handleBattleStationStart`（解锁 / 扣费 / 开战都在那里面判）。
     */
    readonly monsterBox: ITerritoryMonsterBoxDetail | null;
}

/** 「关卡界面」里一格掉落（图标由页面按 `resId` 解析）。 */
export interface ITerritoryLevelDrop {
    readonly resId: number;
    readonly amount: number;
}

/** 「关卡界面」呈现数据（蓝湖「关卡界面」设计稿）。 */
export interface ITerritoryLevelInfoContent {
    readonly levelId: number | null;
    readonly title: string;
    /** 有没有「敌军提示」可看（没有就隐藏右上角感叹号，别让玩家点出一个空面板）。 */
    readonly hasTip: boolean;
    readonly objective: string;
    readonly occupy: string;
    readonly drops: readonly ITerritoryLevelDrop[];
    /** 推荐文案；空串 = 整行隐藏。 */
    readonly recommend: string;
    readonly fightCaption: string;
    readonly fightEnabled: boolean;
    readonly staminaCost: number;
}

/**
 * 「关卡提示」里一个敌军卡位。
 *
 * `description` 是**逐个敌人**的说明（`pvpCard.description`）——
 * 蓝湖设计稿里描述框显示的是**当前选中那个敌人**的技能描述，
 * 不是所有敌人拼在一起（拼在一起在超过 3 个敌人时会撑爆描述框）。
 */
export interface ITerritoryLevelTipEnemy {
    /** `pvpCard.headIcon` 路径；空串 = 没有头像。 */
    readonly headIcon: string;
    readonly name: string;
    /** 该敌人的技能描述；空串 = 描述框显示占位文案。 */
    readonly description: string;
}

/** 「关卡提示」呈现数据。 */
export interface ITerritoryLevelTipContent {
    readonly title: string;
    readonly enemies: readonly ITerritoryLevelTipEnemy[];
    /**
     * 描述框的**兜底**文案（所有敌人都没有描述时用）。
     * 正常路径是「选中敌人的 `description`」，这个字段只在全员无描述时兜底。
     */
    readonly description: string;
}

/**
 * 异步据点「玩家关卡」弹窗的呈现数据。
 *
 * 字段对齐蓝湖「玩家关卡」设计稿：标题木牌 + 两块内容（据点描述 / 战斗奖励）+ 侦查/开战双按钮。
 * 两个按钮各带一份**体力**消耗 —— 数值全部来自配置与存档，视图不自己造数。
 *
 * 2026-12-10 起两块内容换源：原来两条都是「占据奖励」（第一条固定写「获得 1 个卡牌宝箱」、
 * 第二条铺关卡的 `idleReward`），现在第一条是**关卡表的目标描述**、第二条是**本章可能掉落的宝箱**。
 */
export interface ITerritoryPlayerStageContent {
    readonly title: string;
    /** 「据点描述」：`levelInfo.idleDesc`；空串 = 整行隐藏。 */
    readonly description: string;
    /** 「战斗奖励」：本章掉落池里的宝箱（图标 + 格子下方写宝箱名）。 */
    readonly chests: readonly ITerritoryChapterChest[];
    /** 「侦查」按钮的**体力**消耗。 */
    readonly scoutCost: number;
    /** 「开始战斗」按钮的**体力**消耗（= 关卡表的 `levelCost`，与主线「关卡界面」同源）。 */
    readonly fightCost: number;
    readonly fightCaption: string;
    readonly fightEnabled: boolean;
}

/** 领地章节 HUD 的纯呈现数据；主城地图宿主不渲染这组字段。 */
export interface ITerritoryHudRender {
    readonly chapterText: string;
    readonly walletText: string;
    readonly walletHighlight: boolean;
    readonly inventoryText: string;
    readonly hintText: string;
    readonly previousEnabled: boolean;
    readonly nextEnabled: boolean;
    readonly nextCaption: string;
}

export interface ITerritoryViewState {
    readonly ready: boolean;
    readonly idleRewardStartedAt: number | null;
    readonly idleRewardMaxHours: number;
    readonly chapterId: number;
    readonly map: TerritoryMapConfig | null;
    readonly layout: ITerritoryMapLayout;
    readonly art: ITerritoryBattleArt;
    readonly progress: TerritoryProgress | null;
    /**
     * 本章的怪物宝箱（`CmdCityChapterCellInfoRspMsg.monsterBoxInfos`），按格子号升序。
     *
     * 这是**服务端权威**的宝箱等级：升级回包会把新等级并进来（见
     * `ITerritoryCellGateway.upMonsterBoxLv`），客户端不本地 +1。
     * 视图侧不要直接 `find` —— `buildTerritoryStationStates` 已按格子号建好查询表。
     */
    readonly monsterBoxes: readonly ITerritoryMonsterBox[];
    readonly revealedCells: readonly number[];
    /**
     * **提前披露**的格：第 1 关开局就露、通过第 1 关露首领 1、通过首领 1 露首领 2。
     *
     * 口径全在 `model/TerritoryPreview`（序列 = 第 1 关 + 每个首领，链式触发，整关 footprint）。
     * 这些格**已经并进** {@link revealedCells}，这里单独再给一份是为了让视图知道
     * 「哪几格要画建筑虚影」—— 只看 `revealedCells` 分不出"正常露出"与"提前披露"。
     *
     * 披露 ≠ 能开：解锁/扣银币那条链只认前置与钱包，与这份集合无关。
     */
    readonly previewCells: readonly number[];
    readonly siteOpenableCells: readonly number[];
    /**
     * 「被**前置**卡住、现在开不了」的格 —— 未解锁锁标（`icon_lock`）只认这一份。
     *
     * · 站点格：`TerritoryProgress.isPrerequisitePending`
     * 包括前置格未满足、累计翻开数不足，以及前置宝箱「解锁了但没点开」；
     * · 随机候选格：`canOpenTerritoryRandomCell` 判 `needsNeighbor`（四周没有已开启格）。
     *
     * **不含「银币 / 体力不够」**（「只有这种才需要上锁」，配图是
     * 「PVP 关卡通关后解锁」那种被前置卡住的格）。缺钱是钱包问题，价格数字变红才是它的表达 ——
     * 把缺钱也上锁，玩家每花一笔银子就会看见整图上锁。
     * 与 {@link siteOpenableCells} **互补**：进了这里的格一定不在可开启集合里（反之亦然），
     * 守卫见 `tests/territory-presenter-resource.test.ts`「never overlaps cells that can be opened」。
     */
    readonly lockBlockedCells: readonly number[];
    readonly stageByCell: ReadonlyMap<number, TerritoryCampaignStage>;
    /**
     * 巡逻宝箱「救援」表（`monsterBoxRescue`）：`cellId → 这一格的救援配置`。
     *
     * 只给两处消费：详情弹窗（`monsterBoxDetail`）与地图上的救援主角形象
     * （`buildTerritoryChestRescueHeroes`）。空表 ⇒ 所有宝箱都与老章节行为一致。
     */
    readonly chestRescueRules: ReadonlyMap<number, ITerritoryChestRescueRule>;
    /**
     * 本章的地块预告规则（`territoryPreview` 表解析结果，见 `TerritoryPreviewConfig`）。
     *
     * 只给两处消费：`previewCells` 的披露链（`previewCellsNow`）与
     * 预告格上的卡牌形象（`buildTerritoryBonusCards` 读 `previewCardId`）。
     * 可选：老快照 / 沙箱夹具不带这个字段时按「没有卡牌格」处理，不许带崩整页。
     */
    readonly previewRules?: readonly ITerritoryPreviewRule[];
    readonly randomResourceCells: readonly number[];
    readonly randomResourceOpenableCells: readonly number[];
    readonly pendingRandomResourceCells: readonly number[];
    readonly pendingFixedResourceCells: readonly number[];
    /** 升级怪物宝箱在途的格子：视图据此禁用按钮（连点会被 `runCellWrite` 挡，但按钮别留在可点态）。 */
    readonly pendingMonsterBoxCells: readonly number[];
    /**
     * 「胜利通过」收进来的格子（打完关卡 / 战斗胜利后新归我的那几格）。
     *
     * 只用来**挑动画节奏**：这批格子在 `TerritoryHexSpawn` 里走更重的那一档
     * （更长、带过冲、错峰更分明），普通的"云散开 / 解锁一片"仍是轻档。
     * 「胜利通过的地块动画节奏感需要比普通的地块生成动画更强，更明显」。
     */
    readonly victoryClaimCells: readonly number[];
    /**
     * 本次 `loadChapter` 读到的**「战斗胜利」格**（一次性边沿，只给掉落宝箱动画挑起飞点）。
     *
     * 与 {@link victoryClaimCells} **不同源**：异步 PVP / 关卡胜利由服务端在战斗结束时
     * 直接下发 `passCells`，`loadChapter` 先 `mergeServerState` 把格子落成 `owned`，
     * 再走 `applyStoredBattleResult` 时 `startExplore` 必然被 `checkUnlock` 的
     * `owned.has(cellId)` 挡掉 ⇒ 本地探索零收地 ⇒ `victoryClaimCells` 恒空。
     * 所以「这局战斗打赢了」必须直接认**存档里的战斗结果**，而不是收地结果。
     *
     * 可选：老快照 / 测试夹具不带这个字段时按「没边沿」处理，不许带崩整页。
     */
    readonly victoryBattleCells?: readonly number[];
    /**
     * 当前钱包（银币 / 体力）的只读快照 —— 供地图判「这颗消耗数字够不够」。
     *
     * 「体力不足或银币不足时，对应的数字 UI 显示红色」。
     * 只读语义：视图拿它做**比较**，不在这里扣钱（扣费真源是 `TerritorySaveStore`）。
     */
    readonly wallet: Readonly<TerritoryWallet>;
    /**
     * 本章是否**已通关**（= 通过本章最后一个首领关卡，见 {@link chapterCompletion}）。
     *
     * 给地图用：通关那一刻要演「整章云散」「完成章节云层消散的动画没有了」。
     * 与 `hud.nextEnabled` **不同源**：后者还要 `hasNextChapter`（最后一章没有下一章，
     * 但同样该散雾），所以不能拿它反推。
     */
    readonly chapterCleared: boolean;
    /**
     * 「本章刚刚通关、云散还没演」—— **一次性**信号（发出去一拍就消费掉）。
     *
     * 与 {@link chapterCleared} 分开是为了区分「边沿」和「电平」：散雾只给首次通关演，
     * 切回一个早就通了的章节时 `chapterCleared` 依然为真，但这里是 `false`
     * ⇒ 地图直接把雾收掉、不演（「通过的动画只有首次通关章节播放，
     * 切换章节后获取到通过状态也不用播放」）。
     */
    readonly chapterClearPending: boolean;
    /**
     * 主线连接路覆盖的格子（初始生成点 + 已通过的主线关卡 + 其间的连接路）。
     * 由 `buildTerritoryViewState` 按当前进度同拍算出，供地图把地皮改铺橙色 `img_land_04`。
     */
    readonly mainRoadCells?: ReadonlySet<number>;
    readonly hud: ITerritoryHudRender | null;
    readonly detail: ITerritoryDetailState;
}

interface TerritoryStageView {
    site: TerritorySite;
    stage: TerritoryCampaignStage;
}

interface ITerritoryChapterContext {
    readonly map: TerritoryMapConfig;
    readonly progress: TerritoryProgress;
    saveState: TerritoryChapterSave;
    serverCellStateCache: ITerritoryCellState | null;
    readonly stages: TerritoryStageView[];
    readonly stageByCell: Map<number, TerritoryCampaignStage>;
    /** 巡逻宝箱组配置（monsterBox 表）：面板的消耗 / 成功率 / 奖励池全按它取。 */
    monsterBoxGroups: ReadonlyMap<number, ITerritoryMonsterBoxGroup>;
    /** 关卡 id → 守护怪（`levelInfo.levelMonsterGroup`）：宝箱面板的守护怪头像。 */
    readonly monsterGroupByLevelId: ReadonlyMap<number, readonly TerritoryGuardMonster[]>;
    /** 道具箱 `boxResId → 开出几件`：巡逻宝箱胜利读条把「箱」折成「件」用（老夹具为空 ⇒ 按 1 件）。 */
    readonly itemBoxItemCounts: ReadonlyMap<number, number>;
    /**
     * `territoryPreview`（地块预告表）：提前露出哪几格、等谁解锁。
     *
     * 空数组 = 没配表 ⇒ `model/TerritoryPreview` 回退「第 1 关 + 全部首领」的旧推导。
     */
    readonly previewRules: readonly ITerritoryPreviewRule[];
    /**
     * `monsterBoxRescue`（救援宝箱表）：`cellId → 该格的救援配置`。
     *
     * 空表 = 没有救援格（气泡 / 强制引导 / 跳出主角全不生效）。
     */
    readonly chestRescueRules: ReadonlyMap<number, ITerritoryChestRescueRule>;
    /** 本章「战斗奖励」宝箱池：异步据点弹窗第二块按它铺格（图标 + 宝箱名）。 */
    readonly treasureChests: readonly ITerritoryChapterChest[];
    readonly layout: ITerritoryMapLayout;
    readonly art: ITerritoryBattleArt;
    readonly playerCardCount: number;
    readonly idleRewardMaxHours: number;
    readonly levelAutoStart: boolean;
    randomResourceCells: number[];
}

interface ITerritoryChapterPushes {
    readonly chapterId: number;
    readonly passCells: Set<number>;
    cellInfo: ITerritoryCellState | null;
}

/**
 * 章节地图状态与规则；输出仅通过实例订阅交给 Controller。
 *
 * 持有地图配置 / 玩家进度 / 本地存档与服务端格子端口，对页面暴露 intent 方法和一个视图状态。
 * **不 import cc / 其他 app feature**：所有副作用（导航、提示、奖励弹层、存档落盘、
 * 资源加载、网络）都经端口进入，因此本类可以在 Node 下直接单测。
 *
 * 章节上下文原子替换，加载期推送与交互版本检查沿用既有规则。
 * Controller 负责同步消息入口的订阅存续，退出调用 dispose 作废异步任务。
 */
export type TerritoryModelOutputEvent =
    | { readonly kind: TerritoryModelOutput.Changed; readonly isInitialCellSync?: boolean }
    | { readonly kind: TerritoryModelOutput.Navigate; readonly payload: ITerritoryNavigateBattlePayload }
    | { readonly kind: TerritoryModelOutput.Tip; readonly payload: ITerritoryShowTipPayload }
    | { readonly kind: TerritoryModelOutput.Rewards; readonly payload: ITerritoryShowRewardsPayload }
    | { readonly kind: TerritoryModelOutput.Busy; readonly payload: ITerritorySetBusyPayload }
    /**
     * 玩家主动切章（点章节按钮 / 章节选择弹窗）⇒ 页面播「镜头上移、新章居中」的转场。
     * 自动推进不发这条（见 `announceChapterSwitch`）。
     */
    | { readonly kind: TerritoryModelOutput.ChapterSwitch; readonly fromChapterId: number; readonly toChapterId: number }
    /**
     * 镜头挪到这一格。当前唯一发出者：点击时前置没满足 ⇒ 指着卡住你的那格。
     *
     * `notice` = 到位后再抖一下（视图侧选宝箱跳 / 地块整块抖）。回城 / 快速寻敌不带它。
     */
    | { readonly kind: TerritoryModelOutput.FocusCell; readonly cellId: number; readonly notice?: boolean };

export class TerritoryModel {
    private readonly outputs = new Set<(output: TerritoryModelOutputEvent) => void>();

    onOutput(listener: (output: TerritoryModelOutputEvent) => void): () => void {
        this.outputs.add(listener);
        return () => { this.outputs.delete(listener); };
    }

    private publish(output: TerritoryModelOutputEvent): void {
        for (const listener of this.outputs) listener(output);
    }

    private currentChapterId: number;
    private chapter: ITerritoryChapterContext | null = null;
    /**
     * 服务端章节级挂机起点（毫秒）；`null` = 还没拿到（没拉过 `ChapterInfo`、离线、或刚切章）。
     *
     * 这是**服务端权威**的起点，优先级高于本地 per-level 账本
     * `idleRewardAtByLevel`（后者是接入协议前自造的：每个据点独立计时）。
     * 接入后 UI 计时看它，账本只在离线兜底时用。
     */
    private serverIdleTimeMs: number | null = null;
    private loadingPushes: ITerritoryChapterPushes | null = null;
    private get map() { return this.chapter ? this.chapter.map : null; }
    private get progress() { return this.chapter ? this.chapter.progress : null; }
    private get saveState() { return this.chapter ? this.chapter.saveState : null; }
    private get stages() { return this.chapter ? this.chapter.stages : []; }
    private get stageByCell() { return this.chapter ? this.chapter.stageByCell : new Map<number, TerritoryCampaignStage>(); }
    private get layout(): ITerritoryMapLayout {
        return this.chapter ? this.chapter.layout : { points: new Map(), width: 0, height: 0, paintOrder: [] };
    }
    private get art() { return this.chapter ? this.chapter.art : this.emptyArt; }
    private get playerCardCount() { return this.chapter ? this.chapter.playerCardCount : 0; }
    /** `gameConfig.chapterLevelAutoStartConfig`（1 开 / 0 关）；章节未加载时按缺省（开）。 */
    private get levelAutoStart(): boolean {
        return this.chapter ? this.chapter.levelAutoStart : TERRITORY_LEVEL_AUTO_START_FALLBACK;
    }

    private get idleRewardMaxHours() {
        return this.chapter?.idleRewardMaxHours ?? TERRITORY_IDLE_REWARD_MAX_HOURS_FALLBACK;
    }
    private get randomResourceCells() { return this.chapter ? this.chapter.randomResourceCells : []; }
    private requireChapter(): ITerritoryChapterContext {
        if (!this.chapter) throw new Error('Territory chapter is not loaded');
        return this.chapter;
    }
    private readonly emptyArt: ITerritoryBattleArt = {
        background: null,
        levelBubbleFrame: null,
        levelBubblePendingFrame: null,
        pvpBubbleAvatarFrame: null,
        pvpBubbleLevelFrame: null,
        // 宝箱提示气泡里的体力 icon（地图还没加载时页面会用这套空图，别让类型少一项）。
        staminaIcon: null,
        // 地皮三态（未通关红 / 已通关草 / **被前置卡住的灰**）+ 四张格面框（首领红 / 普通关卡红 /
        // 异步红 / 宝箱蓝），口径见 `TerritoryMapView.paintHexes`。
        // 灰地皮取不到 ⇒ 锁着的格退回红台面且不叠框（不空不裂）。
        tileLocked: null,
        tileCleared: null,
        tileGray: null,
        // 主线连接路橙色地皮（`img_land_04`）；缺图退回草地，见 `model/TerritoryMainRoad`。
        tileRoad: null,
        // 前沿空锁格的锁标（`image/territory/icon_lock`）；空图 ⇒ 锁格只显示泥土台面。
        lockIcon: null,
        frameBoss: null,
        frameStage: null,
        frameChest: null,
        start: null,
        stage: null,
        boss: null,
        asyncPvp: null,
        fixedResource: null,
        randomResource: null,
        randomSilverIcon: null,
        chestIcon: null,
        bonus: null,
        header: null,
        navButton: null,
        actionButton: null,
        // 空表 = 一个建筑 id 都查不到⇒ 视图全部退回按 `site.type` 取图（旧行为）。
        buildFrames: new Map(),
        // 空表 = 所有建筑单态（未通过的关卡也画亮版），与引入两态外观之前逐像素一致。
        buildBeforeFrames: new Map(),
        // 空表 = 所有建筑倍率按 1（与引入 buildSize 之前完全一致）。
        buildScales: new Map(),
        // 空表 = 巡逻宝箱锚点格不画模型（与引入这批图之前的表现一致），不是报错路径。
        patrolChestFrames: new Map(),
        patrolChestIconScale: 1,
    };
    private startingBattle = false;
    /**
     * 开战流程已接手，后续关详情关闭不应作废这次请求。
     *
     * 玩家点开始战斗后，过场会关闭弹窗并触发 closeDetail，
     * 若按普通取消递增交互号，开战回包会被判过期丢弃。
     * keepBattleRequest 置真后由开战收尾统一复位；过场期间输入已锁定。
     */
    private battleHandoff = false;
    private pendingFixedResourceCells = new Set<number>();
    private pendingRandomResourceCells = new Set<number>();
    private pendingMonsterBoxCells = new Set<number>();
    /**
     * 最近一次**巡逻宝箱升级摇奖**的回包结果（给面板演「黄条停在绿区/灰区」）。
     *
     * 只存一条：面板开演时记住当时的 `seq`，回包带更大的 `seq` 才算「这一轮的结果」。
     * 等级真值不在这里 —— 仍在 `serverCellStateCache.monsterBoxes`（服务端快照）。
     */
    private monsterBoxAttempt: ITerritoryMonsterBoxAttempt | null = null;
    private monsterBoxAttemptSeq = 0;
    /**
     * 这一轮的结果提示是不是「已经被服务端顶掉了」。
     *
     * 结果 toast 改在动画演完才弹（见 `notifyMonsterBoxRollSettled`），而那时
     * `silentWriteTip` 早已随 `finishWrite` 复位。若错误包（`CmdTips`）已经说过原因，
     * 这里记下来，演完就不再补第二条。
     */
    private monsterBoxTipSuppressed = false;
    /** 巡逻宝箱升级失败次数（cellId → 失败次数）。升级成功或等级变化时清零。 */
    private readonly monsterBoxFailCounts = new Map<number, number>();
    /** 在途写请求票（只发不等；回包 / 超时都从这里收尾）。 */
    private readonly writeTickets: ITerritoryWriteTicket[] = [];
    private writeTicketSeq = 0;
    /**
     * 本次写失败**已由服务端 `CmdTips` 说过原因** ⇒ `showTip` 跳过，别补第二条。
     *
     * `rejected` 有两个来源，不能一刀切：
     *  · `CmdTips` 错误包（`ConnectedNetState` 走 `onReject`）⇒ 服务端已经弹了原因；
     *  · `Rsp { succ: 0 }`（正常回包，只是业务拒绝）⇒ 服务端没弹过，客户端必须自己提示。
     * 只有前一条（`applyWriteError`）会置位，作用域限定在一次 `finishWrite` 的 handle 调用里，
     * 由 `applyWriteError` 的 `finally` 复位 —— 不做「一次性消耗」，避免 handle 不提示时
     * 把标志留给下一次正常提示。
     */
    private silentWriteTip = false;
    /** 已补发过解锁的待通关格（按章去重，避免每个 60 秒拍都重发一遍）。 */
    private readonly reportedPassUnlocks = new Set<number>();
    private reportedPassLoadId = -1;
    /**
     * 上一次结算里**「胜利通过」收进来的格子**（只给动画挑节奏用，不参与玩法判定）。
     *
     * 每次 `settleProgress` 重算：它是"这一批该重播"的一次性信号，不是账本。
     */
    private victoryClaimCells: number[] = [];
    /** 已读到胜利存档、还没被 `settleProgress` 兑现过一次（见 `applyStoredBattleResult`）。 */
    private victoryPending = false;
    /**
     * 本次加载读到的「战斗胜利」格（§3.54，11-23 修）。
     *
     * 只由 `applyStoredBattleResult` 从**战斗结算存档**写入，与 `victoryClaimCells`
     * 的「本地探索收地」彻底分家；`loadChapter` / `dispose` 清，天然一局一次。
     */
    private victoryBattleCells: number[] = [];
    /**
     * 「本章**刚刚**通关、整章云散还没演过」—— 一次性信号，只随状态发出去一拍。
     *
     * 与 `chapterCleared` 是**两回事**：那个是持久状态（这一章通没通），这个是**边沿**
     * （这一次停留里是不是刚打通）。散雾是一段庆祝演出，只有首次通关才配播 ——
     * 按状态起演的话，切回一个早就通了的章节、或者存档里就通着的章节，进页面第一帧就要
     * 演一遍（「通过的动画只有首次通关章节播放，切换章节后获取到通过
     * 状态也不用播放」）。
     *
     * 只在本页实例里判「看着它从没通变成通」：本页一进来它就已经通着（`wasComplete` 为真）
     * ⇒ 永远不置位，跨会话/跨页面自然也不会重演，不需要额外落盘。
     */
    private chapterClearPending = false;
    /**
     * 当前交互号。**每次「换了目标格」才递增**（见 `beginInteraction`），回包靠它对号：
     * 号变了 = 玩家早已切走，结果不属于当前交互 ⇒ 不记账、不提示。
     * 管辖范围是**全部单格写请求**（解锁 / 通关 / 开战 / 随机格），不只是战斗。
     */
    private interactionId = 0;
    /** 当前交互的目标格；`null` = 没有进行中的交互（下一次点击必然开新号）。 */
    private interactionCell: number | null = null;
    /** 玩家写请求在途数；> 0 时全屏 loading 遮挡（引用计数，多请求并发只显一层）。 */
    private busyCount = 0;
    private readonly busyReleases = new Set<() => void>();
    private reportingLoadId: number | null = null;
    private loadId = 0;
    private chapterProgressSync: { focusInteractionId: number | null } | null = null;
    private resultNotice = '';
    private detailStage: TerritoryCampaignStage | null = null;
    private detailSite: TerritorySite | null = null;
    /** 「关卡提示」是否开着（压在关卡界面上的二级弹窗，关它不影响下面的面板）。 */
    private levelTipOpen = false;
    /** Boss 关最近一次 `CmdStartBattleReqMsg` 成功回包的战斗信息（battleId/seed）。 */
    private bossBattleStart: { readonly battleId: string; readonly seed: string } | null = null;
    /**
     * `state` 的脏标记缓存：`emitStateChange` 作废，下次读 `state` 重算一次。
     *
     * 页面每次 `StateChange` 都全量 `renderAll()`，`renderAll` 一轮里会多次读 `state`
     * （`renderMap` 取一批字段、`renderDetail` 再取 `detail`）。无缓存时每读一次就重算
     * `territoryRevealedCells` + 对全部 sites 跑 `checkUnlock` + 对全部随机候选格跑
     * `randomResourceOpenCheck`（各自 O(sites)/O(candidates) 线性扫描），`fastTick` 每秒一拍、
     * 连点写请求一次操作 emit 3~4 次，成本叠得很快。
     *
     * 缓存还顺带保证**同一轮渲染内 `state` 返回同一对象**：`MainTerritoryMap` 异步补图标后
     * 用 `this.presenter.state.detail.levelInfo !== content` 判「选中项还是不是发起时那条」，
     * 靠的就是对象身份稳定；每次新建会让这个比较恒成立（永远 return、不重开），缓存修正了它。
     * 失效时机齐全：所有改 map/progress/saveState/detail 的路径最终都走 `emitStateChange`
     * （类注释「页内刷新只有这一个通知通道」）。
     */
    private stateCache: ITerritoryViewState | null = null;
    /**
     * 一次状态构建内复用的「已推进到位的格」缓冲（`collectSettledCells`：
     * owned ∪ 已解锁的非战斗格）。随机候选格逐格判 `needsNeighbor` 时共用这一份。
     */
    private readonly cachedOpenedSet = new Set<number>();

    constructor(private readonly ports: ITerritoryModelPorts) {
        this.currentChapterId = resolveInitialTerritoryChapter(
            ports.selectedChapter, ports.availableChapters);
        // 页面在 start 前注册消息，首次加载也要接住这一小段窗口里的推送。
        this.loadingPushes = { chapterId: this.currentChapterId, passCells: new Set(), cellInfo: null };
    }

    // ============================================================
    // 生命周期
    // ============================================================

    start(): void {
        void this.loadChapter(this.currentChapterId);
    }

    /** CmdRole 缓存更新后调用；只有服务端余额能覆盖本地钱包。 */
    refreshWalletFromServer(emit = true): void {
        if (!this.map || !this.saveState) return;
        const wallet = this.ports.readServerWallet();
        if (!wallet || !Number.isSafeInteger(wallet.silver) || wallet.silver < 0
            || !Number.isSafeInteger(wallet.stamina) || wallet.stamina < 0) return;
        if (wallet.silver === this.saveState.wallet.silver
            && wallet.stamina === this.saveState.wallet.stamina) return;
        this.requireChapter().saveState = this.ports.store.saveWallet(this.map.chapterId, wallet, this.saveState);
        if (emit) this.emitStateChange();
    }

    /** 断线重连后静默同步当前章格子快照，不重新加载地图资源与配置表。 */
    refreshCurrentChapterCells(): void {
        const chapter = this.chapter;
        if (!chapter) return;
        const chapterId = chapter.map.chapterId;
        const loadId = this.loadId;
        void this.mergeServerState(chapterId, loadId, true);
    }

    dispose(): void {
        this.loadId += 1;
        this.chapter = null;
        this.loadingPushes = null;
        this.chapterProgressSync = null;
        this.stateCache = null;
        this.cancelInteraction();
        this.battleHandoff = false;
        // 页面销毁后实例不再复用，但清掉更安全（防止同一实例被重新 start 时带着旧胜利标记）。
        this.victoryClaimCells = [];
        this.victoryPending = false;
        this.victoryBattleCells = [];
        // 写请求在途时页面被销毁 ⇒ 撤掉本页面贡献的每层 loading（enterBusy 的 show
        // 与这里逐次 hide 配对）。不清理会留下全屏遮罩：`LoadingPopup` 引用计数不为 0
        // 永不关闭，遮罩上的 `BlockInputEvents` 常驻吞点击，其他页面「点不动」。
        for (const release of this.busyReleases) release();
        // 在途票一并清空：回包再晚到也不会落到已销毁的实例上（`apply*Rsp` 找不到票即忽略）。
        this.writeTickets.length = 0;
        this.pendingFixedResourceCells.clear();
        this.pendingRandomResourceCells.clear();
        this.pendingMonsterBoxCells.clear();
        // 摇奖结果也作废：页面已销毁，下次进来不该重放上一局的黄条
        this.monsterBoxAttempt = null;
        // busy 释放通知完成后，再解除实例输出订阅。
        this.outputs.clear();
    }

    /** Boss 关最近一次开战请求成功返回的战斗信息；未开战过为 `null`。 */
    get lastBossBattleStart(): Readonly<{ battleId: string; seed: string }> | null {
        return this.bossBattleStart;
    }

    // ============================================================
    // intents
    // ============================================================

    /**
     * 快速寻敌：选中**当前章节关卡链上「推进到的那一关」**（选点真源 `findCurrentTerritoryLevel`），
     * 返回定位格给视图滚屏。
     *
     * 「跳到当前章节地图上最新一个未通过的关卡，如果没有未通过的关卡，
     * 就打开已通过的关卡」—— 所以目标从「Boss」放宽成「整条关卡链」，全部通关才退回最高关。
     * 只开详情，**不**走点击站点的解锁 / 开战流程；镜头仍是既有的 `focusCell` 命令链，一行没动。
     */
    focusCurrentLevel(): number | null {
        if (this.startingBattle || this.busyCount > 0 || this.pendingRandomResourceCells.size > 0) return null;
        if (!this.map || !this.progress || this.map.chapterId !== this.currentChapterId) {
            this.showTip(TERRITORY_TEXTS.loadingChapter);
            return null;
        }
        if (this.chapterProgressSync) {
            this.chapterProgressSync.focusInteractionId = this.interactionId;
            return null;
        }
        const target = findCurrentTerritoryLevel(this.map.sites, this.stageByCell, this.progress);
        if (!target) {
            this.closeDetail();
            this.showTip(TERRITORY_TEXTS.noLevelTarget);
            return null;
        }
        this.cancelInteraction();
        this.detailSite = target.site;
        this.detailStage = target.stage;
        this.levelTipOpen = false;
        this.emitStateChange();
        return target.site.cellId;
    }

    /**
     * 点击一个普通站点（关卡 / 首领 / 异步据点 / 资源点）。
     *
     * @returns **这次点击是否被受理**（`false` = 在途 / 未 reveal / 被防连点拦掉）。
     * 注意是"已受理"不是"已成功"：解锁、开战都是异步发请求。
     * 新手引导 5-1 用它决定要不要上报 `siteTap` —— 拿不到这个返回值就会在
     * "点了没反应的格子"上误推进。
     */
    selectSite(site: TerritorySite): boolean {
        // 写入防重闸：在途请求未完成时直接忽略，避免同一帧连击发起重复写请求。
        // 必须在 beginInteraction 之前判断，防止切换交互序号导致在途回包被作废。
        //
        // 🔴 这条闸以及下面的「没露出来」都是**静默 return**（用户 12-08 报的「引导点不动也没有报错」）：
        // 不发请求、不弹 tip，玩家只能看到点了没反应。宁可在控制台留一行原因，也不要让它无声无息 ——
        // 判「有没有发请求」看抓包里有没有 `CmdCityChapterUnlockCellReqMsg`，没发就是这里拦的。
        const blockedBy = this.loadingPushes ? '章节推送还在加载中'
            : this.busyCount > 0 ? `有写请求在途（busy=${this.busyCount}）`
                : this.pendingFixedResourceCells.size > 0
                    ? `固定资源格在途（${Array.from(this.pendingFixedResourceCells).join(',')}）`
                    : this.pendingRandomResourceCells.size > 0
                        ? `随机格在途（${Array.from(this.pendingRandomResourceCells).join(',')}）`
                        : '';
        if (blockedBy) {
            console.warn(`[TerritoryModel] 点击地块 ${site.cellId} 被拦下：${blockedBy}`);
            return false;
        }
        // 先行换号：**点哪个格子**就是玩家的最新意图，哪怕这一格还没露出 / 点不动。
        // 在途的旧回包必须作废（否则会出现「点 A 在途 → 点了点不动的 B → A 的回包把界面解锁了」）。
        // 同一格连点是 no-op，所以「连点同一格仍要记账」的那两条用例不受影响。
        this.beginInteraction(site.cellId);
        if (!this.progress || !this.map) {
            console.warn(`[TerritoryModel] 点击地块 ${site.cellId} 被拦下：章节还没加载完`);
            return false;
        }
        if (!territoryRevealedCells(this.map, this.progress, this.previewCellsNow()).includes(site.cellId)) {
            // 压在云下的格子（前置还没打赢）：模型侧不认，视图却已经画出来了 —— 只在控制台说明。
            console.warn(`[TerritoryModel] 点击地块 ${site.cellId} 被拦下：这一格还没揭示（压在云下）`);
            return false;
        }
        // 巡逻格**两拍**：第一下花银币激活（只换地块，不弹面板），第二下才展开详情；
        // 开战由详情里的挑战按钮触发。
        //
        // 2026-12-15：**已提前披露形象**的巡逻宝箱（关卡预告已立出宝箱模型 +「救救我」气泡）
        // 不再两拍 —— 玩家已经见过形象、解锁条件（前置已通 + 银币够）也满足 ⇒ 点一下直接
        // 「解锁 + 展开详情」（回包成功后由 `openPatrolBoxAfterUnlock` 开面板，等级等补拉快照）。
        // 判据与视图同源（`model/TerritoryMonsterPatrol.territoryPatrolChestPreview`）。
        if (site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            this.levelTipOpen = false;
            if (this.progress.isOwned(site.cellId)) {
                this.detailSite = null;
                this.detailStage = null;
                this.emitStateChange();
                return true;
            }
            if (!this.progress.isCellUnlocked(site.cellId)) {
                this.detailSite = null;
                this.detailStage = null;
                const openAfterUnlock = territoryPatrolChestPreview(site, this.previewCellsNow());
                void this.handleUnlockOnly(site, TERRITORY_TEXTS.stageUnlocked, openAfterUnlock);
                return true;
            }
            this.detailSite = site;
            this.detailStage = this.stageByCell.get(site.cellId) ?? null;
            this.emitStateChange();
            return true;
        }
        if (this.isBattleSite(site) && this.pendingFixedResourceCells.has(site.cellId)) {
            console.warn(`[TerritoryModel] 点击地块 ${site.cellId} 被拦下：这一格的写请求还在途`);
            return false;
        }
        // 关卡、首领和异步据点统一先解锁展示建筑；已解锁后再次点击打开各自详情。
        //
        // 「点建筑就开始」是**所有关卡**的行为，不是 327/328 的特例。
        // 早前这里只有 `bossStage?.isBoss || isTerritoryTwoStepCell(site.cellId)`（硬编码 `[327,328]`）
        // ⇒ 关卡 2（configId 10002，cells 288/309/310）既不 isBoss 也不在名单里
        // ⇒ 落到下面的详情面板分支，表现为「点建筑没反应、只能弹面板」。
        // 判据：**站点类型**决定走哪条路，`isBoss`（= `levelMod === 2`）与是否绑到 campaign
        // 都不是准入条件 —— 找不到战斗配置时走 `handleUnlockOnly`，不会发空请求。
        //（`stageByCell` 已把主线与 asyncPvp 的同区域格子都填上 stage，见 `loadChapter`。）
        if (this.isBattleSite(site)) {
            // 「当关卡地块未解锁时（显示银币和数字 ui 时），点击地块消耗银币，
            // 播放地块切换成关卡地块的动画（与其他新生成的地块动画一致），**不要**直接改成点击银币
            // 弹出【领地关卡弹窗】」。
            //
            // ⇒ 锁着的格子点一下 = **花银币解锁**（校验前置 / 银币 / 体力 → `CmdCityChapterUnlockCellReqMsg`
            // → `markCellsUnlocked`），界面**不弹**；战斗站点解锁成功后**立刻发开战**
            // （含 asyncPvp，见下面那段口径）—— 只解锁的只剩绑不到 campaign 行的格子。
            // 解锁动画由视图侧按「刚解锁」的 diff 播（与其它新露出格子同一套 `hexSpawn`）。
            //
            // 判据必须 **`isCellUnlocked || isAreaPassed`**（与 `isCellActivated` 同源）：
            // 只判 `isCellUnlocked` 会让「区域已通关、但本格没单独解锁」的格子反复走解锁请求。
            if (!this.progress.isCellUnlocked(site.cellId) && !this.progress.isAreaPassed(site.cellId)) {
                this.detailSite = null;
                this.detailStage = null;
                this.levelTipOpen = false;
                this.emitStateChange();
                const lockedStage = this.stageByCell.get(site.cellId) ?? null;
                // 「**只有解锁那一次**直开，之后仍弹窗」。
                // ⇒ 锁着的格子点一下 = 花银币解锁 → 解锁成功**立刻**发 `CmdStartBattleReqMsg`
                // 进战斗，中途不弹关卡界面；解锁过（或区域已通关）的格子照旧走下面的详情分支。
                // ⇒ 判据就在这条 `if` 里，**不要**再按 `isOwned` / 是否打过二次分流：
                // 「未通关」不是「该直开」的条件，不然玩家退出战斗后再点它又是直开、永远看不到关卡界面。
                // 「触发异步据点也是直接进入战斗」：直开名单从
                // 主线关卡（stage / boss）扩到**全部战斗站点**（含 asyncPvp）。
                // 已解锁 / 已通关的 asyncPvp 仍走下面 `detailSite = site` ⇒
                // `BigMapPlayerLevelPanel` 的侦查 / 占领奖励 / 双按钮完整保留，
                // 被跳过的只是「花银币解锁那一次」的弹窗。
                // 绑不到 campaign 行时 `lockedStage = null` ⇒ 退回「只解锁」，不会发空请求。
                // 开关是 `gameConfig.chapterLevelAutoStartConfig`（1 开 / 0 关，策划表口径），
                // 关掉之后这里退回「点一下只解锁」的老行为 —— 判据只在 `selectSite` 这一处，
                // 别在 `handleUnlockThenBattle` 里再判一遍（两处判据迟早不一致）。
                if (this.levelAutoStart && lockedStage && this.isAutoStartSite(site)) {
                    void this.handleUnlockThenBattle(site, lockedStage);
                    return true;
                }
                void this.handleUnlockOnly(site, TERRITORY_TEXTS.stageUnlocked);
                return true;
            }
            // 已解锁（或区域已通关）才弹窗：异步据点展示侦查/战斗，其余展示关卡界面。
            this.detailSite = site;
            this.detailStage = this.stageByCell.get(site.cellId) ?? null;
            this.levelTipOpen = false;
            this.emitStateChange();
            return true;
        }
        // 只剩**固定资源据点**走「解锁 → 通关」（`CmdCityChapterPassCellReqMsg`）。
        // 关卡（`stage` / `boss`）已在上面那条分支 return 掉 —— 给关卡发通关会被服务端
        // 回「章节格子非资源类型」（早期实机踩过），别把这两条路合并。
        // `patrolChest` 也在上面单独分流掉了；这里仍用宝箱判定而不是写死 `fixedResource`，
        // 是为了以后再加宝箱类型时自动落到这条领奖路径，不用回来补。
        if (isTerritoryChestSite(site)) {
            this.detailSite = null;
            this.detailStage = null;
            this.emitStateChange();
            void this.handleUnlockThenPass(site, FIXED_RESOURCE_TWO_STEP_TEXTS);
            return true;
        }
        this.detailSite = site;
        this.detailStage = this.stageByCell.get(site.cellId) ?? null;
        this.emitStateChange();
        return true;
    }

    /**
     * 点随机资源格：校验通过就发起翻格。
     *
     * @returns **这一下有没有真的开始翻**（`false` = 在途 / 不是候选格 / 银币·体力·相邻格不满足 / 已开启）。
     * 新手引导 `2-1`（翻第 1 块地）/ `6-1`（翻新地块）用它决定要不要上报 `tileFlipped`；原先无条件上报会让
     * "钱不够点一下"也算翻了一格。
     */
    selectRandomResource(cellId: number): boolean {
        const chapter = this.chapter;
        if (this.loadingPushes || this.busyCount > 0 || this.pendingRandomResourceCells.size > 0 || !chapter) {
            // 与 `selectSite` 同一类静默闸（见那里的注释）：不发请求也不弹 tip，只留一行控制台原因。
            const blockedBy = this.loadingPushes ? '章节推送还在加载中'
                : !chapter ? '章节还没加载完'
                    : this.busyCount > 0 ? `有写请求在途（busy=${this.busyCount}）`
                        : `随机格在途（${Array.from(this.pendingRandomResourceCells).join(',')}）`;
            console.warn(`[TerritoryModel] 翻格 ${cellId} 被拦下：${blockedBy}`);
            return false;
        }
        const candidateCells = chapter.map.randomSites?.candidateCells;
        if (!candidateCells || !candidateCells.includes(cellId)) {
            console.warn(`[TerritoryModel] 翻格 ${cellId} 被拦下：不在本章随机格候选池里`);
            return false;
        }
        // 资源 / 相邻格 / 已开启的校验提前到入口：`openRandomResourceCell` 里还会再判一次（幂等），
        // 但那一次发生在"已经开始翻"之后，拿不到结果给调用方。
        if (!this.tryRandomResourceOpen(cellId)) return false;
        this.beginInteraction(cellId);
        this.detailSite = null;
        this.detailStage = null;
        this.emitStateChange();
        void this.openRandomResourceCell(cellId);
        return true;
    }

    /**
     * 随机格开启校验（条件 + 失败提示）。
     *
     * 抽出来是为了让 `selectRandomResource`（给引导返回值）和 `openRandomResourceCell`
     * （真正发请求前的最后一道闸）共用同一份判据，避免两处迟早不一致。
     */
    private tryRandomResourceOpen(cellId: number): boolean {
        const check = this.randomResourceOpenCheck(cellId);
        if (check.ok) return true;
        if ('reason' in check && check.reason !== 'alreadyOpen' && check.reason !== 'notCandidate') {
            const reason = check.reason === 'silver' ? TERRITORY_TEXTS.silverNotEnough
                : check.reason === 'stamina' ? TERRITORY_TEXTS.staminaNotEnough
                    : TERRITORY_TEXTS.randomNeedsNeighbor;
            this.showTip(reason);
        } else if ('reason' in check) {
            // 「已开启 / 不是候选」按设计不弹 tip（重复点同一格不该刷屏），但引导期间
            // 它同样表现为"点了没反应" ⇒ 至少留一行控制台原因。
            console.warn(`[TerritoryModel] 翻格 ${cellId} 被拦下：${check.reason}`);
        }
        return false;
    }

    closeDetail(): void {
        // 过场接手的关详情 ≠ 玩家放弃（见 `battleHandoff` 的注释）：
        // 这时候**不能**换交互号，否则在途的开战回包会被 `runCellWrite` 判成过期丢掉，
        // 过场就只能等 `hold` 超时再把自己撤掉 —— 玩家看到的是「雾停住，然后退回领地」。
        if (this.battleHandoff) this.battleHandoff = false;
        else if (this.pendingRandomResourceCells.size === 0) this.cancelInteraction();
        this.detailSite = null;
        this.detailStage = null;
        this.levelTipOpen = false;
        this.emitStateChange();
    }

    /**
     * 「整页过场已经接手这次开战」—— 接下来由程序关掉的详情**不算玩家放弃**。
     *
     * 页面在 `startBattleIntro()` 里、关弹窗**之前**发这条：`busy`（开战中）起演、
     * 回包到达、跳转，这三段之间玩家按下的「开始战斗」都还是有效意图。
     * 真正的玩家放弃仍然走 `closeDetail`（点空白 / 关闭按钮），照旧作废迟到回包。
     */
    keepBattleRequest(): void {
        this.battleHandoff = true;
    }

    /**
     * 战斗流程没接手（预加载失败 / 路由没注册 / 被别的切换顶掉）⇒ 复位在途态。
     *
     * 不复位的话 `startingBattle` 会永远停在真：`requestBattle` 第一道 `if (this.startingBattle) return`
     * 把「开始战斗」变成死按钮，本地存档里那笔扣费也再没有第二次机会。
     */
    cancelBattleStart(): void {
        this.battleHandoff = false;
        this.startingBattle = false;
        this.emitStateChange();
    }

    /** 关卡界面的感叹号 → 打开「关卡提示」（只对关卡型站点有效）。 */
    openLevelTip(): void {
        if (!this.detailSite) return;
        // 没有敌军就没有提示可看（与感叹号的显隐口径一致）
        const tipContent = this.levelTipContent();
        if (!tipContent || !tipContent.enemies.length) return;
        this.levelTipOpen = true;
        this.emitStateChange();
    }

    /** 关掉「关卡提示」，关卡界面留着。 */
    closeLevelTip(): void {
        if (!this.levelTipOpen) return;
        this.levelTipOpen = false;
        this.emitStateChange();
    }

    /** 当前详情是否满足真正发起开战的条件（不含未解锁仅解锁兜底或资源不足）。 */
    canRequestBattle(): boolean {
        const site = this.detailSite;
        const stage = this.detailStage;
        if (this.loadingPushes || this.busyCount > 0 || this.startingBattle
            || !site || !stage || !this.map || !this.saveState || !this.progress) {
            return false;
        }
        if (this.isBattleSite(site) || site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            if (this.pendingFixedResourceCells.has(site.cellId)) return false;
            if (!this.progress.isCellUnlocked(site.cellId) && !this.progress.isAreaPassed(site.cellId)) {
                return false;
            }
        }
        return this.saveState.wallet.stamina >= stage.staminaCost;
    }

    requestBattle(): void {
        const site = this.detailSite;
        const stage = this.detailStage;
        // 与 `selectSite` 同一条闸：别的写请求在途时再发一条，回包只能靠「最新一条」认领，
        // 结果会记到这次点击的格子上（同格重发则叠一层 loading）。
        if (this.loadingPushes || this.busyCount > 0
            || !site || !this.map || !this.saveState || !this.progress) return;
        if (this.startingBattle) return;
        // 站点可达性（解锁/通关/花费）全部由 `handleBattleStationStart` 自己判 ——
        // 这里再拦一次会把「需要先解锁」的关卡挡成静默 return（弹窗点了没反应）。
        // 绑不到 campaign 行 ⇒ 无从开战（没有 battleParams 语义），退回纯解锁那一步。
        // 这条兜底原来在 `selectSite` 里，关卡改成「先弹界面」后挪到这里。
        if (!stage) {
            if (site.type === TERRITORY_SITE_TYPE.Stage || site.type === TERRITORY_SITE_TYPE.Boss) {
                void this.handleUnlockOnly(site);
            }
            return;
        }
        if (this.isBattleSite(site) || site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            if (this.pendingFixedResourceCells.has(site.cellId)) return;
            void this.handleBattleStationStart(site, stage);
            return;
        }
        void this.startBattle(site, stage);
    }

    /**
     * 战斗站点两步式：与两步式**资源点**同交互骨架，但第二步**不发** `CmdCityChapterPassCellReqMsg`，
     * 改为发 `CmdStartBattleReqMsg` 请求战斗信息
     * （`battleType = ZC_BATTLE_TYPE_CHAPTER`（1002，**固定**章节战斗类型）、
     * `battleParams = [子类型, 章节id, 格子id]`（子类型 = 1 格子战斗，见
     * `chapterCellBattleParams`）—— 关卡身份靠 `格子id` 定位，不是 battleType）。
     */
    private async handleBattleStationStart(
        site: TerritorySite,
        stage: TerritoryCampaignStage,
    ): Promise<void> {
        const progress = this.progress;
        const map = this.map;
        if (!progress || !map) return;
        // 「已通过的关卡重复挑战仍需要消耗体力」——
        // 主线**普通关卡**打完不再是"只能看不能打"：再点开弹窗照样是「开始战斗」，
        // 再打一次照样走 `CmdStartBattleReqMsg`（格子战斗子类型 1），体力由服务端按
        // `stage.staminaCost` 结算。所以这里**没有**「已通关 ⇒ 直接 return」那道守卫；
        // `isAreaPassed` 只用来**跳过解锁**（这一片区域都归玩家了，不必再发 `unlockCell`）。
        // 别把它加回来：加了之后弹窗里的「开始战斗」就是死按钮（点了毫无反应）。
        const isAreaPassed = progress.isAreaPassed(site.cellId);
        if (!progress.isCellUnlocked(site.cellId) && !isAreaPassed) {
            // 第一步：解锁并展示建筑，**不发**战斗请求。
            // 守卫（revealed / pending / canAffordUnlock）、竞态号、按回包数组记账、在途帧与收尾渲染，
            // 全部与 `handleUnlockOnly` 是**同一份实现** —— 这里早前是一份逐字复制的副本，
            // 两份一起维护（改一边漏一边 = 「只在某种站点类型复现」的 bug）。
            await this.handleUnlockOnly(site, TERRITORY_TEXTS.bossUnlocked);
            return;
        }
        // 第二步：已解锁 → `CmdStartBattleReqMsg`，成功才进入战斗。
        //
        // `battleType` 是**固定 1002**（章节战斗类型），**不是** `site.configId` ——
        // battleType 表达「打哪一类战斗」，下面还嵌了一层**子类型**占 `battleParams[0]`（1 = 格子战斗），
        // 关卡身份由 `battleParams[2]` 的格子 id 定位（定）。
        // 早期误传 `configId`（每关不同，如 10001）⇒ 服务端按未知类型处理，点 Boss 关没反应。
        //
        // 也不做 `configId` 整数校验了：它已不参与这条请求，缺了不该拦住开战
        //（缺的是 `cellId`，而那来自站点本身，一定有）。
        //
        // 防连点：同一格**开战请求还在飞** ⇒ 别再发一次（`runCellWrite` 里第一道 pending 判重；
        // 全屏 loading 是主防线，这里是代码层第二道）。
        //
        // 不再用「这一格已经拿到 battleId」（`bossBattleStart`）当判据：那是**上一次开战**的
        // 全局单值记录，navigate 后已消费并清空（见 `beginBattle`），拿它拦重复点击会把
        // 已通关格（asyncPvp 可重复挑战）在本章节里**永久锁死**；也不能用 `isOwned` 拦
        // （开战后到结算回报前本地不是 owned，拦不住连点，见下）。
        // ：「点击关卡后没有进到匹配界面，直接进了战场」
        // ⇒ **普通关（`mode = match`）不在这里发开战请求**：它要先过匹配界面，
        // 而匹配页本来就会自己发 `CmdStartBattleReqMsg`（`MatchingController.requestBattle`）。
        // 领地只负责扣费 + 把 `battleParams` 交出去；这里再发一次 = 同一关两个 battleId。
        // 同日补充：「boss 关卡（塔防类模式的关卡）不进匹配界面」
        // ⇒ `mode = defence` 没有匹配这一步，仍然先拿 battleId 再直进战场。
        // 两条分支的判据就是 `stage.mode`，别按 `isBoss` / 站点类型另判一遍（两处判据迟早不一致）。
        if (stage.mode === 'match') {
            // 防连点靠 `navigateToBattle` 关详情（这一支**同步**落定、没有在途请求可拦），
            // 不靠 `startingBattle`：那个闩是给"等回包"用的，普通关没有回包可等，
            // 立起来反而要等页面发 `cancelBattleStart` 才解开（页面没播过场时永远解不开）。
            this.beginBattle(site, stage);
            return;
        }
        await this.runCellWrite(
            site.cellId, this.pendingFixedResourceCells, TERRITORY_TEXTS.busyBattle,
            () => this.ports.gateway.startBattle(
                ZC_BATTLE_TYPE_CHAPTER,
                this.battleParamsFor(site, map.chapterId),
            ),
            (result) => this.applyBattleStart(site, stage, result),
        );
    }

    /**
     * 巡逻宝箱上报后端用的格子：同 `site.id` 组里**带 `patrolId` 的那一格**。
     *
     * 怪物配置（`monsterCard.id`）绑在那一格上，服务端按 `cellId` 找配置 ⇒
     * 「同片任一格命中（解锁 / 开战）都把它传给后端」。非巡逻宝箱返回自己。
     */
    private patrolReportCell(site: TerritorySite): number {
        return territoryPatrolAnchorCell(site, this.map?.sites ?? []);
    }

    /**
     * `CmdStartBattleReqMsg` 的 `battleParams = [子类型, 章节id, 格子id]`。
     *
     * 弹窗里的「开始战斗」与「解锁那一次直开」共用这一份口径 —— 两条入口
     * 早前各拼一遍（`handleBattleStationStart` / 新增的一键路径），漏一条就是
     * 「某种入口点进去服务端说配置错误」。
     */
    private battleParamsFor(site: TerritorySite, chapterId: number): readonly string[] {
        // 巡逻宝箱：优先按**服务端快照里这只宝箱的 cellId**（`monsterBoxInfos`）上报。
        // 服务端按该格存宝箱等级（`lv` 决定打 60001 / 60002 哪一关）并把它当宝箱配置的定位格；
        // 本地地图锚点（带 `patrolId` 的格）会因「锚点收进片区中心」挪位（如 267 → 246），
        // 与服务端记录格不一致时传过去服务端找不到宝箱配置 ⇒ `CmdTips` 610「配置错误」。
        // 快照没有这只宝箱时才退回地图锚点（同片兄弟格兜底见 `monsterBoxForSite`）。
        if (site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            const boxCellId = this.monsterBoxForSite(site)?.cellId;
            return chapterCellBattleParams(chapterId, boxCellId ?? this.patrolReportCell(site));
        }
        if (site.type !== TERRITORY_SITE_TYPE.AsyncPvp) {
            // 主线 stage / boss 恒为格子战斗子类型 1，不参与下面的分流。
            return chapterCellBattleParams(chapterId, site.cellId);
        }
        // asyncPvp（异步据点）的子类型按**服务端确认的通关状态**分流（细化）：
        // 未通关（首次挑战）→ 子类型 1（格子战斗 `chapterCellBattleParams`）；
        // 已通关（重复挑战）→ 子类型 2（宝箱战斗 `chapterTreasureBattleParams`）。
        // 判据必须用 `isServerOwned`（快照 `passCells` 权威）而非 `isOwned`：本地旧档残留 /
        // 离线结算未上报会让 owned 领先服务端 ⇒ 没打过的格也传 2，服务端回「配置错误」；
        // 而「一律传 1」又会把已通关格按主线关卡判定拒掉。两个方向都实测踩过。
        return this.progress?.isServerOwned(site.cellId)
            ? chapterTreasureBattleParams(chapterId, site.cellId)
            : chapterCellBattleParams(chapterId, site.cellId);
    }

    /**
     * 开战回包的统一收尾：失败只提示；成功记下战斗信息并进战斗。
     *
     * `result = null` = **这一局没走服务端开战**（普通关交给匹配页发请求），
     * 直接扣费进匹配。别把它当成失败：失败是 `{ ok: false }`。
     */
    private applyBattleStart(
        site: TerritorySite,
        stage: TerritoryCampaignStage,
        result: TerritoryStartBattleResult | null,
        /** `true` = 首次解锁直开，页面对这次跳转播一段「遭遇敌人」过场（见 payload 的 `approach`）。 */
        approach = false,
    ): void {
        if (result && !result.ok) {
            // 服务端没认这一局 ⇒ 过场会由页面的 `tip` 收掉，接管窗口在这里先关。
            this.battleHandoff = false;
            this.showTip(TERRITORY_TEXTS.bossBattleStartFailed);
            return;
        }
        // `result?.ok` 缩窄成"有 battle"的那一支；别写成 `result.battle`（联合类型上取不到）。
        const battle = result?.ok ? result.battle : undefined;
        if (battle) this.bossBattleStart = { battleId: battle.battleId, seed: battle.seed };
        this.beginBattle(site, stage, battle, approach);
    }

    /**
     * 锁着的战斗站点格（关卡 / 首领 / **异步据点**）：**解锁成功即开战**（不弹详情面板）。
     *
     * 「只有解锁那一次直开、之后仍弹窗」——
     * 所以这条入口只在 `!isCellUnlocked && !isAreaPassed` 时被 `selectSite` 调到；
     * 解锁过（或区域已通关）的格子照旧走详情弹窗那条路，不会自动开战。
     *
     * 两个请求**共用一具骨架**：一次 pending 登记、一层 loading、一个交互号。
     * 解锁走「只发不等」的写票；回包落地后由同一条 `handle` 把 loading 直接交给
     * `startBattleChained` 串行开战 —— 两次独立登记会让 loading 在中间归零闪一下，
     * 而且第二段若取新交互号，中途点别的格就作废不掉这条开战。
     */
    private async handleUnlockThenBattle(
        site: TerritorySite,
        stage: TerritoryCampaignStage,
    ): Promise<void> {
        const map = this.map;
        const progress = this.progress;
        if (!map || !progress) return;
        // 已占领 = 这一片已经打过了（`selectSite` 的锁态判据已排掉，这里再挡一次纯防御）。
        if (progress.isOwned(site.cellId)) return;
        if (!territoryRevealedCells(map, progress, this.previewCellsNow()).includes(site.cellId)) return;
        // 解锁前的「前置满足 + 钱包够」与 `handleUnlockOnly` 同一条校验（失败自带提示）。
        if (!this.canAffordUnlock(site)) return;
        this.beginWrite(TERRITORY_WRITE_KIND.Unlock, site.cellId, this.pendingFixedResourceCells,
            TERRITORY_TEXTS.busyBattle,
            () => this.ports.gateway.sendUnlockCell(map.chapterId, this.patrolReportCell(site)),
            (result, ticket) => {
                if (readWriteFailure(result)) {
                    this.showTip(TERRITORY_TEXTS.bossUnlockFailed);
                    return false;
                }
                const write = result as { readonly unlockedCellIds?: readonly number[];
                    readonly rewards?: readonly ITerritoryGrantedReward[] };
                if (write.rewards?.length) this.showRewards(write.rewards, site.cellId);
                // 按**回包给的数组**逐格记账（服务端一次解锁整片区域），与 `handleUnlockOnly` 同口径。
                progress.markCellsUnlocked(write.unlockedCellIds ?? [], site.cellId);
                this.persistProgress();
                this.refreshWalletFromServer(false);
                if (stage.mode === 'match') {
                    // 普通关交给匹配页发开战请求；这里只做解锁即开战的交接。
                    this.applyBattleStart(site, stage, null, true);
                    return false;
                }
                void this.startBattleChained(site, stage, ticket);
                return true;
            },
            // busy 那一刻**不要**让页面把云盖上来 —— 这一路要先看
            // 「① 关卡地块生成 → ② 镜头推进 + 提示条 → ③ 云层过场」。
            true,
        );
    }

    /**
     * 只解锁、不发通关（硬编码两步式关卡**绑不到 stage** 时的兜底）。
     *
     * 两步式名单里的格子是「关卡」，第二步该开战。
     * `stageByCell` 走 `expandBindingsToAreaSites`（同区域格子共享关卡），
     * 所以**同 `configId` 的格子都能拿到 stage** —— 这一条退化成纯防御：
     * 万一 `configId` 在 `levelInfo` 里真的查不到（表改了 / 行被删），
     * `bossStage === null` ⇒ 无从开战，此时**只解锁**。
     *
     * 此时**只做解锁**，绝不退回 `CmdCityChapterPassCellReqMsg` ——
     * 服务端会回「章节格子非资源类型」并拒绝（实测过）。
     */
    private async handleUnlockOnly(
        site: TerritorySite,
        unlockedText: string = TERRITORY_TEXTS.bossUnlocked,
        /** `true` = 巡逻宝箱已提前披露形象，解锁成功后直接展开详情（一次点击口径，2026-12-15）。 */
        openPatrolBox = false,
    ): Promise<void> {
        const progress = this.progress;
        const map = this.map;
        if (!progress || !map || progress.isOwned(site.cellId)
            || progress.isCellUnlocked(site.cellId)
            || this.pendingFixedResourceCells.has(site.cellId)) return;
        if (!territoryRevealedCells(map, progress, this.previewCellsNow()).includes(site.cellId)) return;
        if (!this.canAffordUnlock(site)) return;
        this.beginWrite(TERRITORY_WRITE_KIND.Unlock, site.cellId, this.pendingFixedResourceCells,
            TERRITORY_TEXTS.busyUnlock,
            // 巡逻宝箱：请求发「带 `patrolId` 的那一格」（怪物配置绑在那格），
            // 在途标记/回包记账仍按玩家点的这一格 —— 转圈还在手指底下。
            () => this.ports.gateway.sendUnlockCell(map.chapterId, this.patrolReportCell(site)),
            result => {
                if (readWriteFailure(result)) {
                    this.showTip(TERRITORY_TEXTS.bossUnlockFailed);
                    return false;
                }
                const write = result as { readonly unlockedCellIds?: readonly number[];
                    readonly rewards?: readonly ITerritoryGrantedReward[] };
                // 按**回包给的数组**逐格记账：服务端一次解锁整片区域（请求 327 → 回 [327,328]），
                // 只记请求那一格 ⇒ 同区域其余格界面上仍是锁态。
                progress.markCellsUnlocked(write.unlockedCellIds ?? [], site.cellId);
                this.persistProgress();
                this.refreshWalletFromServer(false);
                // 🔴 巡逻宝箱：未提前披露形象时仍按旧口径「花银币**只做激活**（地块动画换成宝箱），
                // **不顺手弹面板** —— 玩家再点一下地块才展开详情」（用户 2026-12-09 第 2 条）。
                //
                // 2026-12-15：**已披露形象**（`openPatrolBox`）的巡逻宝箱改为一次点击直接展开：
                // 关卡预告已提前立出宝箱模型 +「救救我」气泡，玩家已见过形象、解锁条件也满足，
                // 再让玩家多点一下没有收益。解锁回包没有宝箱等级，仍要补一次章节快照，
                // 等快照落地再开面板（否则会先按 0 级画一帧）。
                if (site.type === TERRITORY_SITE_TYPE.PatrolChest && progress.isCellUnlocked(site.cellId)) {
                    if (openPatrolBox) {
                        this.openPatrolBoxAfterUnlock(site, map.chapterId, this.loadId);
                    } else if (!this.monsterBoxForSite(site)?.lv) {
                        void this.mergeServerState(map.chapterId, this.loadId);
                    }
                }
                if (write.rewards?.length) this.showRewards(write.rewards, site.cellId);
                this.showTip(unlockedText);
                return false;
            },
        );
    }

    /**
     * 巡逻宝箱解锁成功后展开详情（已提前披露形象 ⇒ 一次点击口径，2026-12-15）。
     *
     * 宝箱等级的真源是章节快照（`monsterBoxInfos`），解锁回包本身不带等级：
     * 缺等级时先补拉一次 `mergeServerState`，等快照落地再开面板 —— 否则面板会按
     * `lv = 0` 画一帧（奖励 / 守护怪全空、等级文案错）。快照失败仍无等级时保留旧两拍兜底
     * （不自动开），玩家再点一次已解锁的格仍能打开。
     * 等快照期间玩家若切了章节 / 点了别的站点（`detailSite` 被占），不抢焦点。
     */
    private openPatrolBoxAfterUnlock(site: TerritorySite, chapterId: number, loadId: number): void {
        const open = (): void => {
            if (loadId !== this.loadId) return;
            if (!this.map || this.map.chapterId !== chapterId) return;
            if (this.detailSite !== null && this.detailSite.cellId !== site.cellId) return;
            this.detailSite = site;
            this.detailStage = this.stageByCell.get(site.cellId) ?? null;
            this.levelTipOpen = false;
            this.emitStateChange();
        };
        if (this.monsterBoxForSite(site)?.lv) {
            open();
            return;
        }
        void this.mergeServerState(chapterId, loadId).then(() => {
            if (!this.monsterBoxForSite(site)?.lv) return;
            open();
        });
    }

    /**
     * 升级怪物宝箱（`CmdCityChapterUpMonsterBoxLvReqMsg { levelChapter, cellId }`）。
     *
     * 与解锁 / 领取的区别：**消耗由服务端按当前等级判**（协议不带消耗、也不带奖励），
     * 客户端只拦两件事：
     * ① 本章快照里压根没有这一格的宝箱 ⇒ 不发（发出去只会被拒，还白弹一次失败提示）；
     * ② 同一格已有在途升级 ⇒ `runCellWrite` 的 pending 判重挡住。
     *
     * 等级真源是回包的 `monsterBoxInfo`，**不本地 `lv + 1`**；回包给 `succ = 1` 却没带
     * 合法条目时（`monsterBox === null`）不猜等级，直接重拉一次章节快照。
     * 服务端明确拒绝（`rejected`）同样重拉：本地快照可能已经过时（别处升过级）。
     */
    async upgradeMonsterBox(cellId: number): Promise<void> {
        const context = this.chapter;
        if (!context || this.loadingPushes || this.busyCount > 0 || this.pendingMonsterBoxCells.has(cellId)) return;
        const map = context.map;
        const snapshot = context.serverCellStateCache;
        if (!snapshot || !snapshot.monsterBoxes.some(box => box.cellId === cellId)) {
            console.warn(`[TerritoryModel] 第 ${map.chapterId} 章格子 ${cellId} 不在怪物宝箱快照里，跳过升级`);
            return;
        }
        const chapterId = map.chapterId;
        const loadId = this.loadId;
        this.beginInteraction(cellId);
        this.beginWrite(TERRITORY_WRITE_KIND.MonsterBox, cellId, this.pendingMonsterBoxCells,
            TERRITORY_TEXTS.busyUpgradeMonsterBox,
            () => this.ports.gateway.sendUpMonsterBoxLv(chapterId, cellId),
            result => {
                const failure = readWriteFailure(result);
                // 与 `mergeServerState` 同口径：非 strict 下 `!result.ok` 收窄不生效，判失败用失败态。
                if (failure) {
                    // 只有服务端回包 `succ = 0`（摇奖本身失败）才计入摇奖失败保底次数。
                    // `CmdTips` 拒单（银币不足 / 金币不足 / 已达失败上限）是没扣费也没摇奖的拦截，
                    // 不能被当成一次失败 —— 否则本地次数会先于服务端涨满、提前切金币并误导后续提示；
                    // 离线 / 超时同样不改本地保底计数，防止与真源漂移。
                    if (isMonsterBoxRollRejected(result, failure)) {
                        this.recordMonsterBoxFail(cellId);
                    }
                    this.noteMonsterBoxAttempt(cellId, false);
                    // 只有服务端明确拒绝才重拉：离线 / 超时时重拉会把本地已有的快照再打一次空请求。
                    if (failure === TERRITORY_REQUEST_STATUS.rejected) void this.mergeServerState(chapterId, loadId);
                    return false;
                }
                const box = (result as { readonly monsterBox?: ITerritoryMonsterBox | null }).monsterBox ?? null;
                if (!box) {
                    // 「升级成功但等级未知」：服务端已经改了，别报失败也别猜，重拉取权威值。
                    this.resetMonsterBoxFail(cellId);
                    this.noteMonsterBoxAttempt(cellId, true);
                    void this.mergeServerState(chapterId, loadId);
                    return false;
                }
                this.resetMonsterBoxFail(cellId);
                this.noteMonsterBoxAttempt(cellId, true);
                const latest = context.serverCellStateCache;
                if (latest && latest.levelChapter === chapterId) {
                    context.serverCellStateCache = {
                        ...latest,
                        monsterBoxes: withTerritoryMonsterBox(latest.monsterBoxes, box),
                    };
                }
                // 提示同样留到演完（`notifyMonsterBoxRollSettled` 会读这里的快照等级）
                return false;
            },
        );
    }

    /**
     * 记一条摇奖结果（`seq` 递增）。
     *
     * 面板只认「比开演时更大」的序号 ⇒ 换格子、重复点、重开弹窗都不会把旧结果当成本轮结果重放。
     * 状态发布由 `finishWrite` 的 `emitStateChange` 统一负责，这里不额外发。
     */
    private noteMonsterBoxAttempt(cellId: number, success: boolean): void {
        this.monsterBoxAttemptSeq += 1;
        this.monsterBoxAttempt = { cellId, seq: this.monsterBoxAttemptSeq, success };
        // 演完才提示 ⇒ 那一刻 `silentWriteTip` 已经复位，现在就得把「服务端说过原因」记下来
        this.monsterBoxTipSuppressed = this.silentWriteTip;
    }

    /**
     * 摇奖演完 ⇒ 落地结果提示。
     *
     * 为什么不在回包那一刻弹：回包 100~300ms 就到了，而宝箱要演 1.2s + 顿 + 褪白，
     * 提示比换图先出现等于剧透。面板收尾时发 `monsterBoxRollSettled`，这里再按结果取文案。
     *
     * **成功从 2026-11-25 起不弹 toast**：改成面板在屏幕正中播一次 spine「升级成功」
     * （`ui/territory/TerritoryMonsterBoxUpgradeFx` 的 `shengji`）。视图演到了就带
     * `fxPlayed = true` 进来，这里什么都不做；只有**特效没演成**（预制缺失 / 加载失败 /
     * 弹窗正在关闭）才退回原来那两句文案 —— 两份反馈不能同时出现，也不能都没有。
     *
     * 失败始终是 toast（字特效只表达「成功了」）。
     */
    notifyMonsterBoxRollSettled(cellId: number, fxPlayed = false): void {
        const attempt = this.monsterBoxAttempt;
        if (!attempt || attempt.cellId !== cellId) return;
        if (this.monsterBoxTipSuppressed) return;
        if (!attempt.success) {
            this.showTip(TERRITORY_TEXTS.monsterBoxUpgradeFailed);
            return;
        }
        // 字特效已经演了 ⇒ 不能再补一条 toast（「字刚演完又弹一条『已升至 N 级』」）
        if (fxPlayed) return;
        // 退路：成功文案优先带等级（服务端回包 / 重拉后的快照），拿不到等级只说「升级成功」——
        // 不本地 `lv + 1`，也不猜。
        const boxes = this.chapter?.serverCellStateCache?.monsterBoxes ?? null;
        const box = boxes?.find(item => item.cellId === cellId) ?? null;
        this.showTip(box ? TERRITORY_TEXTS.monsterBoxUpgraded(box.lv) : TERRITORY_TEXTS.monsterBoxUpgradeSucceeded);
    }

    private hydrateMonsterBoxFailCounts(counts: Readonly<Record<string, number>> | undefined): void {
        this.monsterBoxFailCounts.clear();
        if (!counts) return;
        for (const [key, value] of Object.entries(counts)) {
            const cellId = Number(key);
            const count = Number(value);
            if (Number.isInteger(cellId) && Number.isInteger(count) && count > 0) {
                this.monsterBoxFailCounts.set(cellId, count);
            }
        }
    }

    private persistMonsterBoxFailCounts(): void {
        const chapter = this.chapter;
        if (!chapter || !this.ports.store.saveMonsterBoxFailCounts) return;
        const record: Record<string, number> = {};
        for (const [cellId, count] of this.monsterBoxFailCounts) {
            if (count > 0) record[String(cellId)] = count;
        }
        chapter.saveState = this.ports.store.saveMonsterBoxFailCounts(
            chapter.map.chapterId,
            record,
            chapter.saveState,
        );
    }

    getMonsterBoxFailCount(cellId: number): number {
        return this.monsterBoxFailCounts.get(cellId) ?? 0;
    }

    recordMonsterBoxFail(cellId: number): void {
        const count = (this.monsterBoxFailCounts.get(cellId) ?? 0) + 1;
        this.monsterBoxFailCounts.set(cellId, count);
        this.persistMonsterBoxFailCounts();
    }

    resetMonsterBoxFail(cellId: number): void {
        if (this.monsterBoxFailCounts.has(cellId)) {
            this.monsterBoxFailCounts.delete(cellId);
            this.persistMonsterBoxFailCounts();
        }
    }

    /**
     * 两步式资源点：先解锁展示建筑，下一次点击请求通关。
     *
     * 只用于资源点；战斗站点走 `handleBattleStationStart`，不能发通关请求。
     */
    private async handleUnlockThenPass(
        site: TerritorySite,
        texts: TerritoryWriteTexts,
    ): Promise<void> {
        const progress = this.progress;
        const map = this.map;
        if (!progress || !map || progress.isOwned(site.cellId)) return;
        const isUnlocked = progress.isCellUnlocked(site.cellId);
        if (!isUnlocked) {
            if (!territoryRevealedCells(map, progress, this.previewCellsNow()).includes(site.cellId)) return;
            if (!this.canAffordUnlock(site)) return;
        }
        const kind = isUnlocked ? TERRITORY_WRITE_KIND.Pass : TERRITORY_WRITE_KIND.Unlock;
        this.beginWrite(kind, site.cellId, this.pendingFixedResourceCells,
            isUnlocked ? TERRITORY_TEXTS.busyPass : TERRITORY_TEXTS.busyUnlock,
            () => (isUnlocked
                ? this.ports.gateway.sendPassCell(map.chapterId, site.cellId)
                : this.ports.gateway.sendUnlockCell(map.chapterId, site.cellId)),
            result => {
                if (readWriteFailure(result)) {
                    this.showTip(isUnlocked ? texts.claimFailed : texts.unlockFailed);
                    return false;
                }
                if (isUnlocked) return this.applyFixedResourcePass(site, texts, result);
                const write = result as { readonly unlockedCellIds?: readonly number[];
                    readonly rewards?: readonly ITerritoryGrantedReward[] };
                progress.markCellsUnlocked(write.unlockedCellIds ?? [],
                    write.unlockedCellIds === undefined ? site.cellId : undefined);
                this.persistProgress();
                this.refreshWalletFromServer(false);
                // 空串表示这次不提示；资源点解锁与领取都只靠开箱表演反馈。
                if (texts.unlocked) this.showTip(texts.unlocked);
                // rewardId 以 3 开头（第 1 章 332 / 249 = 3001 / 3002，2026-12-15 第 232 批）：
                // 模型站在格上、不展示宝箱，点击一次就连着通关直接播奖励 —— 不留在「已解锁待领」那一拍。
                // 在本回调里同步登记第二段写票：第一段 loading 引用计数尚未释放，中间不闪。
                if (isTerritoryModelRewardId(site.rewardId)
                    && progress.isCellUnlocked(site.cellId)) {
                    this.requestFixedResourcePass(site, texts, map.chapterId);
                }
                return false;
            },
        );
    }

    /** 已解锁的固定资源点：发通关请求（两步式的第二步 / rewardId 3 开头的链式第二步共用）。 */
    private requestFixedResourcePass(
        site: TerritorySite,
        texts: TerritoryWriteTexts,
        chapterId: number,
    ): void {
        this.beginWrite(TERRITORY_WRITE_KIND.Pass, site.cellId, this.pendingFixedResourceCells,
            TERRITORY_TEXTS.busyPass,
            () => this.ports.gateway.sendPassCell(chapterId, site.cellId),
            result => this.applyFixedResourcePass(site, texts, result),
        );
    }

    /** 固定资源点通关回包落地：记通过、刷钱包、提示，并按站点口径展示奖励。 */
    private applyFixedResourcePass(
        site: TerritorySite,
        texts: TerritoryWriteTexts,
        result: unknown,
    ): boolean {
        if (readWriteFailure(result)) {
            this.showTip(texts.claimFailed);
            return false;
        }
        const write = result as { readonly rewards?: readonly ITerritoryGrantedReward[] };
        this.progress?.markCellPassed(site.cellId);
        this.persistProgress();
        this.refreshWalletFromServer(false);
        if (texts.claimed) this.showTip(texts.claimed);
        this.showFixedResourceRewards(site, write.rewards);
        // 激活 332 格后播「更换阵容」引导（§232）。排在奖励展示之后：奖励演出窗口 / 奖励弹窗
        // 开着时引导层让位，关掉那一拍组合层会重画（`ChestPresentation` / 弹窗栈变化）。
        if (site.cellId === LINEUP_GUIDE_CELL_ID) requestGuideEventStep(LINEUP_GUIDE_DIALOG);
        return false;
    }

    /** 固定资源点奖励的展示路由：银币箱独立动画 / 站模型格只飞卡牌碎片 / 其余默认开箱。 */
    private showFixedResourceRewards(
        site: TerritorySite,
        rewards: readonly ITerritoryGrantedReward[] | undefined,
    ): void {
        if (!rewards?.length) return;
        // 银币宝箱走独立打开动画；卡牌碎片宝箱仍走默认开箱表演。
        // 判据只认配表口径 `site.rewardId`，回包奖励内容会随概率变化。
        if (site.rewardId === TERRITORY_SILVER_CHEST_REWARD_ID) {
            this.showRewards(rewards, site.cellId, { silverChest: true });
        } else if (this.isModelRewardCell(site)) {
            // 站模型 ⇒ 这一格没有宝箱可开：跳过开箱表演，只飞卡牌碎片（第 199 批）。
            this.showRewards(rewards, site.cellId, { shards: true });
        } else {
            this.showRewards(rewards, site.cellId);
        }
    }

    /**
     * 这一格「**没有宝箱可开**」—— 站的是模型（`3` 开头建筑 id / `3` 开头 rewardId / 预告表配了卡牌形象）。
     *
     * 用户口径（2026-12-14 第 199 批）：「银币足够，点击就直接跳过宝箱动画，
     * 播放卡牌碎片粒子动画即可。」判据与第 198 批「不长宝箱小图标」同一个函数
     * （{@link territoryCellHostsModel}）—— 两个表现必须同源，否则会出现
     * 「没有宝箱图标、却照样演开箱」的半截状态。
     */
    private isModelRewardCell(site: TerritorySite): boolean {
        const rules = this.chapter?.previewRules ?? EMPTY_PREVIEW_RULES;
        const cards = rules.length
            ? buildTerritoryBonusCards(rules, this.previewCellsNow())
            : undefined;
        return territoryCellHostsModel(site.buildingId, cards, site.cellId, site.rewardId);
    }

    /**
     * 解锁前的「前置满足 + 钱包够」统一校验（失败时自行弹提示并返回 false）。
     *
     * **全文件唯一口径**：点击路径（`handleBattleStationStart` / `handleUnlockOnly` /
     * `handleUnlockThenPass`）用带提示的默认模式；`buildState` 判「哪些格子显示成可解锁」
     * 走 `silent = true` —— 两边必须同源，否则会分裂成「界面显示能点、点下去弹银子不够」
     * 或反过来「钱够了却不显示可点」。
     *
     * `combatPower` 传 `Number.MAX_SAFE_INTEGER`：战力门槛已被架空（见 `checkUnlock`），
     * 这里显式表达「不因战力拦截」，与原三处行为一致。
     */
    private canAffordUnlock(site: TerritorySite, silent = false): boolean {
        const chapter = this.chapter;
        if (!chapter) return false;
        const progress = chapter.progress;
        const wallet = chapter.saveState.wallet;
        const check = progress.checkUnlock(site.cellId, Number.MAX_SAFE_INTEGER);
        if (!check.ok) {
            if ('reason' in check && !silent) {
                // 前置没满足 ⇒ 除提示外，还要把镜头指到**卡住你的那一格**（2026-12-07 需求：
                // 「镜头移动到对应的地块，并将其居中；播放对应的宝箱抖动动画或地块抖动动画」）。
                // 只有这一种 reason 有"对应的格"：战力不足 / 在探索 / 已占领 / 缺钱都指不出目标。
                const focus = check.reason === TERRITORY_TEXTS.prerequisiteNotOwned
                    ? this.prerequisiteFocus(site)
                    : null;
                this.showTip(focus?.text || this.unlockBlockTip(check.reason, site));
                // `silent` 的调用方是 `buildState`（每秒判「哪些格显示成可解锁」）⇒ 不能发命令，
                // 否则镜头会被状态刷新一直拽走。
                if (focus) {
                    this.publish({ kind: TerritoryModelOutput.FocusCell, cellId: focus.cellId, notice: true });
                }
            }
            return false;
        }
        // 显示侧仍挂着「未解锁」锁标的格（唯一口径 `isPrerequisitePending`）：
        // 例如前置宝箱已解锁未领取 —— `checkUnlock` 放行（服务端允许直接解锁），但画面上
        // 这一格是灰地皮 + 锁。点击只能弹未解锁提示，**不许**发 unlock/pass 把这一格
        // 解锁（rewardId 3 开头还会顺手通关变绿地），否则锁标与点击结果自相矛盾
        // （2026-12-15 用户：「未解锁的地块，点击 1 次后会变成绿色的地块；点击应该只有未解锁提示不能改变状态」）。
        if (progress.isPrerequisitePending(site.cellId)) {
            if (!silent) {
                const focus = this.prerequisiteFocus(site, progress.unclaimedFixedPrerequisites(site.cellId));
                this.showTip(focus?.text || TERRITORY_TEXTS.notUnlocked);
                if (focus) {
                    this.publish({ kind: TerritoryModelOutput.FocusCell, cellId: focus.cellId, notice: true });
                }
            }
            return false;
        }
        const shortfall = wallet.silver < site.unlock.silverCost ? TERRITORY_TEXTS.silverNotEnough
            : wallet.stamina < site.unlock.staminaCost ? TERRITORY_TEXTS.staminaNotEnough
                : '';
        if (!shortfall) return true;
        if (!silent) this.showTip(shortfall);
        return false;
    }

    /**
     * 把 `checkUnlock` 的失败原因翻成**玩家看得懂的那句话**。
     *
     * 只有「前置没满足」需要改写：原来一律弹「前置领地尚未占领」，
     * 而玩家真正需要知道的是**卡在哪一块** —— 是几号关卡没打，还是哪只宝箱没打开。
     * 其余 reason（战力不足 / 已在探索 / 已占领…）本来就够具体，原样返回。
     */
    private unlockBlockTip(reason: string, site: TerritorySite): string {
        if (reason !== TERRITORY_TEXTS.prerequisiteNotOwned) return reason;
        return this.prerequisiteBlockText(site);
    }

    /**
     * 「先打完 1-1 关卡」还是「先把宝箱点开」—— 拼给玩家看的那一句。
     *
     * 只负责取数据（未满足的前置格 + 地图 + 关卡表），选哪一格 / 拼法与口径全在
     * `model/TerritoryPrerequisite.territoryPrerequisiteFocus`（纯函数，按真数据单测）。
     * 叫不出名字（前置是不属于任何站点的普通地块）⇒ 退回通用文案。
     */
    private prerequisiteBlockText(target: TerritorySite): string {
        const focus = this.prerequisiteFocus(target);
        return focus?.text || TERRITORY_TEXTS.prerequisiteNotOwned;
    }

    /**
     * 点击被前置挡住时该指的那一格（文案 + 镜头 + 抖动形态一次算好）。
     *
     * 与 {@link prerequisiteBlockText} 同源：同一个纯函数、同一份 未满足前置格 列表，
     * 所以「提示说哪一关」与「镜头飞到哪一格」永远是同一格。
     *
     * @param blockerCellIds 明确的未满足前置格；缺省读 `prerequisiteBlockers`（显示侧
     * 「已解锁未领取的前置宝箱」只进 `unclaimedFixedPrerequisites`、不进那里，调用时显式传）。
     */
    private prerequisiteFocus(
        target: TerritorySite,
        blockerCellIds?: readonly number[],
    ): ITerritoryPrerequisiteFocus | null {
        const progress = this.progress;
        const map = this.map;
        if (!progress || !map) return null;
        return territoryPrerequisiteFocus(
            blockerCellIds ?? progress.prerequisiteBlockers(target.cellId), map.sites, this.stageByCell,
            this.patrolChestNames(),
        );
    }

    /**
     * 巡逻宝箱组 id → 标题（`monsterBox.monsterBoxName`）。
     *
     * 只给「被巡逻宝箱挡住」的前置提示用：提示里点名「通过 怪物宝箱1-1 解锁」，
     * 而不是笼统的「前置宝箱未打开」。空标题不收（留给纯函数退回通用那句）。
     * 35 组量级，点到被挡的格子时才建一次，不缓存也不用进 `buildState`。
     */
    private patrolChestNames(): ReadonlyMap<number, string> {
        const groups = this.chapter?.monsterBoxGroups;
        const names = new Map<number, string>();
        if (!groups) return names;
        for (const [id, group] of groups) {
            if (group.name) names.set(id, group.name);
        }
        return names;
    }

    /** 走「解锁 → 开战」的站点类型：关卡 / 首领 / 异步据点（资源点与纯装饰不算）。 */
    private isBattleSite(site: TerritorySite): boolean {
        return isTerritoryBattleSite(site);
    }

    /**
     * 「花银币解锁那一次就立刻开战」的站点名单。
     *
     * 与 {@link isBattleSite} 语义不同：那边管能否发开战请求，这边管要不要跳过弹窗。
     * 两张名单当前相同；以后某个战斗站点需要保留弹窗时只改这里。
     */
    private isAutoStartSite(site: TerritorySite): boolean {
        return this.isBattleSite(site);
    }

    /**
     * @param openedCells 预算好的「已推进到位的格」（`collectSettledCells`：owned ∪ 已解锁的**非战斗**格）。
     * 不传时就地计算，供单次点击（`openRandomResourceCell`）用；`state` 里对每个候选格批量判时传入
     * 同一份，免得每格都重建一次全集。
     *
     * 🔴 这里**不用** `collectOpenedCells`（owned ∪ unlocked）：花银币解锁、还没打过的关卡格
     * 不该算「四周已开启」—— 它后面的随机候选格连揭示都没有（见 `territoryRevealedCells`），
     * 这里若仍判"可开"，`前往`（`territoryHomeFocusCell`）就会把镜头挪到一朵云上。
     */
    private randomResourceOpenCheck(
        cellId: number,
        openedCells?: readonly number[] | ReadonlySet<number>,
    ): TerritoryRandomCellOpenCheck {
        const chapter = this.chapter;
        if (!chapter) return { ok: false, reason: 'notCandidate' };
        const map = chapter.map;
        const progress = chapter.progress;
        const wallet = chapter.saveState.wallet;
        if (!map.randomSites) {
            return { ok: false, reason: 'notCandidate' };
        }
        if (!openedCells) {
            const settled = new Set<number>();
            progress.collectSettledCells(settled);
            openedCells = settled;
        }
        return canOpenTerritoryRandomCell({
            cellId,
            rows: map.rows,
            columns: map.columns,
            candidateCells: map.randomSites.candidateCells,
            openedCells,
            silver: wallet.silver,
            stamina: wallet.stamina,
            silverCost: map.randomSites.triggerSilver,
            staminaCost: map.defaults.staminaCost,
        });
    }

    private async openRandomResourceCell(cellId: number): Promise<void> {
        const map = this.map;
        const progress = this.progress;
        if (!map || !progress) return;
        // 与入口共用同一份判据（见 `tryRandomResourceOpen`）：入口已经判过一次，
        // 这里再判是为了覆盖"请求排队期间状态变了"的情况，不会重复弹提示。
        if (!this.tryRandomResourceOpen(cellId)) return;
        const chapterId = map.chapterId;
        this.beginWrite(TERRITORY_WRITE_KIND.Unlock, cellId, this.pendingRandomResourceCells, null,
            () => this.ports.gateway.sendUnlockCell(chapterId, cellId),
            result => {
                const failure = readWriteFailure(result);
                if (failure) {
                    // 超时不代表服务端没执行：先按快照核对，核对完仍没解锁才提示（与旧实现同序）。
                    if (failure === TERRITORY_REQUEST_STATUS.failed) {
                        void this.mergeServerState(chapterId, this.loadId).then(() => {
                            if (!progress.isCellUnlocked(cellId)) this.showTip(TERRITORY_TEXTS.randomOpenFailed);
                        });
                    } else if (!progress.isCellUnlocked(cellId)) {
                        this.showTip(TERRITORY_TEXTS.randomOpenFailed);
                    }
                    return false;
                }
                const write = result as { readonly unlockedCellIds?: readonly number[];
                    readonly rewards?: readonly ITerritoryGrantedReward[] };
                // 随机格「解锁即通关」：服务端在解锁回包时已发奖，没有通关请求。
                // 只记 unlockable ⇒ 地图底色仍是泥地（未通关）；必须同时记 owned，
                // 地块才会立即变草地（`img_land_01`），与已领取的固定资源点同口径。
                // 注意不进 pendingPasses —— 随机格永不发 CmdCityChapterPassCellReqMsg。
                const openedCellIds = write.unlockedCellIds?.length ? write.unlockedCellIds : [cellId];
                // 首次翻格（本账号一个格子都还没有）⇒ 这次走**奖励弹窗**而不是"只喷资源"。
                // 只在**第一格**破例，后续翻格仍按原口径走喷资源。
                const firstCellEver = progress.ownedCells.length === 0;
                progress.markCellsUnlocked(write.unlockedCellIds ?? [], cellId);
                progress.markCellsPassed(openedCellIds);
                this.persistProgress();
                this.refreshWalletFromServer(false);
                // 不补「已开启」轻提示：随机格是解锁即发奖，格子上喷出的资源已经承担反馈。
                // `{ chest: false }` = 不弹奖励窗（随机池发的是道具，走 settleRewards 会被全判进 popup）。
                if (write.rewards?.length) {
                    this.showRewards(write.rewards, cellId, { chest: false, ...(firstCellEver ? { popup: true } : {}) });
                }
                return false;
            },
        );
    }

    // ============================================================
    // 只发不等的写通道
    // ============================================================

    private hasWriteTicketOf(kind: TERRITORY_WRITE_KIND): boolean {
        for (let i = 0; i < this.writeTickets.length; i += 1) {
            if (this.writeTickets[i].kind === kind) return true;
        }
        return false;
    }

    private monsterBoxForSite(site: TerritorySite): ITerritoryMonsterBox | null {
        const boxes = this.chapter?.serverCellStateCache?.monsterBoxes ?? [];
        const direct = boxes.find(box => box.cellId === site.cellId);
        if (direct?.lv) return direct;
        // 同一巡逻区的宝箱记录可以只挂在服务端交互锚点上。
        const anchorCell = this.patrolReportCell(site);
        const anchor = boxes.find(box => box.cellId === anchorCell);
        if (anchor?.lv) return anchor;
        // 整片巡逻区共用一个宝箱组：服务端记录也可能挂在同片任意一格（历史锚点 246/267 挪格、
        // 或按被解锁的那一格记账）。不兜底会在 lv=0 下算空奖励池 / 守护怪 / 升级入口。
        if (site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            const groupCells = new Set<number>([site.cellId, anchorCell]);
            for (const item of this.map?.sites ?? []) {
                if (item.type === TERRITORY_SITE_TYPE.PatrolChest && item.id === site.id) groupCells.add(item.cellId);
            }
            const sibling = boxes.find(box => groupCells.has(box.cellId) && box.lv > 0);
            if (sibling) return sibling;
        }
        return direct ?? anchor ?? null;
    }

    /**
     * 写请求**没等到成功回包**（服务端拒绝 / 断线 / 取消）：当场按失败收尾。
     *
     * 为什么需要这条旁路：服务端拒绝时下发的是 `CmdTips` 而不是对应的 `Rsp` ——
     * `ConnectedNetState` 只把那条 `NetworkRequest` 置为 rejected，**不派发 Rsp 事件**，
     * 所以 `apply*Rsp` 一条都收不到，只能干等 `fastTick` 的 5 秒硬超时。
     * 实测日志：`CmdTips { 前置地块未解锁 }` 20ms 就到，全屏 loading 转到 5723ms 才收。
     *
     * `server_error` = 服务端明确拒绝（`CmdTips` 已弹过提示，`handle` 里的提示会再补一条，
     * 与超时路径一致）；其余 reason（`timeout` / `cancelled`）按普通失败处理。
     */
    applyWriteError(requestName: string, reason: string): void {
        const kind = TERRITORY_WRITE_KIND_BY_REQUEST[requestName];
        if (!kind) return;
        // 同 kind 没有在途票（回包已经到过 / 已超时收尾）⇒ `finishNewest` 自己会忽略。
        if (!this.hasWriteTicketOf(kind)) return;
        // `server_error` = 服务端拒绝：`CmdTips` 已经把原因说给玩家了，handle 里别再补一条
        // （Toast 是排队播的，两条会连播 3 秒多）。其余 reason 没有服务端提示，照旧由 handle 提示。
        const rejected = reason === 'server_error';
        const failed = rejected ? TERRITORY_REQUEST_STATUS.rejected : TERRITORY_REQUEST_STATUS.failed;
        console.warn(`[TerritoryModel] ${requestName} 未确认（${reason}），按 ${failed} 当场收尾`);
        this.silentWriteTip = rejected;
        try {
            this.finishNewest(kind, { failed });
        } finally {
            this.silentWriteTip = false;
        }
    }

    /** 解锁回包（`CmdCityChapterUnlockCellRspMsg`）。 */
    applyUnlockRsp(result: TerritoryWriteResult | ITerritoryWriteFailure): void {
        this.finishNewest(TERRITORY_WRITE_KIND.Unlock, result);
    }

    /** 通关回包（`CmdCityChapterPassCellRspMsg`）。 */
    applyPassRsp(result: TerritoryWriteResult | ITerritoryWriteFailure): void {
        this.finishNewest(TERRITORY_WRITE_KIND.Pass, result);
    }

    /** 扫荡回包（`CmdCityChapterSweepRspMsg`）。 */
    applySweepRsp(result: TerritoryWriteResult | ITerritoryWriteFailure): void {
        this.finishNewest(TERRITORY_WRITE_KIND.Sweep, result);
    }

    /** 领挂机奖励回包（`CmdCityChapterIdleRewardRspMsg`，到达即成功）。 */
    applyIdleRewardRsp(result: TerritoryIdleRewardResult | ITerritoryWriteFailure): void {
        this.finishNewest(TERRITORY_WRITE_KIND.IdleReward, result);
    }

    /** 升级怪物宝箱回包（`CmdCityChapterUpMonsterBoxLvRspMsg`）。 */
    applyMonsterBoxRsp(result: TerritoryMonsterBoxUpgradeResult | ITerritoryWriteFailure): void {
        this.finishNewest(TERRITORY_WRITE_KIND.MonsterBox, result);
    }

    /**
     * 登记一条「只发不等」的写请求：在途票 → loading → 发送；回包到了交给 `handle` 落地。
     * `handle` 返回 `true` 表示下一段流程接管 loading（解锁 → 开战），中间不闪。
     */
    private beginWrite(kind: TERRITORY_WRITE_KIND, cellId: number, pending: Set<number> | null,
        busyText: string | null, send: () => TerritorySendStatus,
        handle: (result: unknown, ticket: ITerritoryWriteTicket) => boolean, approachBusy = false): void {
        if (pending) {
            if (pending.has(cellId)) return;
            pending.add(cellId);
        }
        const ticket: ITerritoryWriteTicket = {
            id: ++this.writeTicketSeq, kind, cellId, pending,
            loadId: this.loadId, requestId: this.interactionId,
            exitBusy: busyText === null ? null : this.enterBusy(busyText, approachBusy),
            sentAt: Date.now(), handle,
        };
        this.writeTickets.push(ticket);
        this.emitStateChange();
        const status = send();
        if (status === TerritoryRequestStatus.Ok) return;
        this.finishWrite(ticket.id, {
            failed: status === TerritoryRequestStatus.Offline ? TERRITORY_REQUEST_STATUS.offline : TERRITORY_REQUEST_STATUS.failed,
        });
    }

    /** 同类请求并发时只有**最新一条**交互有效；没有在途票 ⇒ 迟到 / 不属于本页的回包，直接忽略。 */
    private finishNewest(kind: TERRITORY_WRITE_KIND, result: unknown): void {
        for (let index = this.writeTickets.length - 1; index >= 0; index--) {
            const ticket = this.writeTickets[index];
            if (ticket.kind === kind) {
                this.finishWrite(ticket.id, result);
                return;
            }
        }
    }

    /** 收尾：配对撤 loading、清 pending、竞态作废，回包交给登记时的 `handle`。 */
    private finishWrite(ticketId: number, result: unknown): void {
        let index = -1;
        for (let i = 0; i < this.writeTickets.length; i += 1) {
            if (this.writeTickets[i].id === ticketId) {
                index = i;
                break;
            }
        }
        if (index < 0) return;
        const ticket = this.writeTickets.splice(index, 1)[0];
        if (ticket.pending) ticket.pending.delete(ticket.cellId);
        if (ticket.loadId !== this.loadId || ticket.requestId !== this.interactionId) {
            // 丢弃是**正常**路径（玩家确实切走了），但不该无迹可寻 —— 这条日志救过一次过场空等。
            const chapterId = this.map ? this.map.chapterId : '?';
            console.info(
                `[TerritoryModel] 第 ${chapterId} 章格子 ${ticket.cellId} 的写回包被竞态作废`
                + `（交互号 ${ticket.requestId} → ${this.interactionId}），结果不记账`,
            );
            if (ticket.exitBusy) ticket.exitBusy();
            if (ticket.loadId === this.loadId) this.emitStateChange();
            return;
        }
        let chained = false;
        try { chained = ticket.handle(result, ticket); }
        finally {
            // 链式流程（解锁 → 开战）把这一层 loading 交给下一段，避免中间闪一下。
            if (!chained && ticket.exitBusy) ticket.exitBusy();
            if (ticket.loadId === this.loadId) this.emitStateChange();
        }
    }

    /**
     * 解锁成功后接着开战（首次解锁直开）：开战仍走公共 `BattleStartService` 的 Promise，
     * loading 由解锁那一层直接交给这里，中间不闪。
     */
    private async startBattleChained(site: TerritorySite, stage: TerritoryCampaignStage,
        ticket: ITerritoryWriteTicket): Promise<void> {
        const chapterId = this.map ? this.map.chapterId : 0;
        try {
            const result = await this.ports.gateway.startBattle(
                ZC_BATTLE_TYPE_CHAPTER, this.battleParamsFor(site, chapterId),
            );
            if (ticket.loadId !== this.loadId || ticket.requestId !== this.interactionId) {
                console.info(`[TerritoryModel] 第 ${chapterId} 章格子 ${site.cellId} 的开战回包被竞态作废`);
                return;
            }
            this.applyBattleStart(site, stage, result, true);
        } finally {
            if (ticket.exitBusy) ticket.exitBusy();
            if (ticket.loadId === this.loadId) this.emitStateChange();
        }
    }

    /**
     * 单格服务端写请求的**统一骨架**：登记 pending → 渲染在途帧 → 发请求 → 竞态校验 → 收尾。
     *
     * 四个入口（解锁 / 解锁+通关 / 开战 / 随机格）原来各写一份逐字相同的十二行。
     *
     * 「什么算过期回包」由**入口**决定，不在这里分叉：`beginInteraction` 只在换了目标格时递增
     * 交互号，所以同一格连点的在途请求不会被自己作废、切到别的格才会。
     *
     * - `requestId` 必须在 **await 之前**取（入口 `beginInteraction` 已递增过）。
     * - 收尾渲染放在 `finally` 里（见下），竞态丢弃的 `return` 也能让界面退出在途帧。
     */
    private async runCellWrite<T>(
        cellId: number,
        pending: Set<number>,
        busyText: string | null,
        request: () => Promise<T>,
        handle: (result: T) => void,
        /** `true` = 这一路是首次解锁直开：busy 阶段只弹加载条，过场交给页面在回包后排。 */
        approachBusy = false,
    ): Promise<void> {
        if (pending.has(cellId)) return;
        const loadId = this.loadId;
        const requestId = this.interactionId;
        pending.add(cellId);
        this.emitStateChange();
        const exitBusy = busyText === null ? null : this.enterBusy(busyText, approachBusy);
        try {
            const result = await request();
            if (loadId !== this.loadId || requestId !== this.interactionId) {
                // 这里静默 `return` 过一次实机事故：过场接手时关掉关卡界面
                // ⇒ `closeDetail` 换交互号 ⇒ 开战回包被当成过期丢掉 ⇒ 没有 `navigate`
                // ⇒ 过场干等 3 秒再复位。控制台里只有「收到开战回包」，看不出后半段没发生。
                // 丢弃是**正常**路径（玩家确实切走了），但不该无迹可寻。
                const chapterId = this.map ? this.map.chapterId : '?';
                console.info(
                    `[TerritoryModel] 第 ${chapterId} 章格子 ${cellId} 的写回包被竞态作废`
                    + `（交互号 ${requestId} → ${this.interactionId}），结果不记账`,
                );
                return;
            }
            handle(result);
        } finally {
            pending.delete(cellId);
            if (exitBusy) exitBusy();
            // 收尾渲染必须在 `finally` 里，不能写在 try 之后：竞态丢弃（`return`）会跳过 try
            // 之后那行 ⇒ `stateCache` 不作废 ⇒ 界面继续读「pending 还在」的旧 state，
            // 按钮停在禁用帧点不动（随机格被丢弃后 `pendingRandomResourceCells`
            // 仍是 [4]）。只收尾当前章节任务，已取消任务不再发布状态。
            if (loadId === this.loadId) this.emitStateChange();
        }
    }

    /**
     * 进入「玩家发起的服务端写请求」时段：全屏 loading 遮挡防连点，直到退出函数被调用。
     *
     * 必须在 **await 之前、所有前置校验通过之后** 调用 —— 校验失败（资源不足 / 不可解锁）不发
     * 请求就不弹遮挡；同一帧内 enter 后立即 exit（校验分支 return）时 loading 来不及渲染，玩家无感。
     * 返回的退出函数幂等，引用计数让「两步式的一次操作」全程只显一层 loading。
     */
    private enterBusy(text: string, approach = false): () => void {
        const release = () => {
            // 正常结束和宿主退出消费同一份释放动作，避免迟到 finally 重复撤回遮罩。
            if (!this.busyReleases.delete(release)) return;
            this.busyCount -= 1;
            // 每次 exit 都 hide（与 enterBusy 的 show 严格配对）：`LoadingPopup` 自身是
            // 全局引用计数（show +1 / hide -1、归零才关）。「归零才 hide」在**两个写请求并发**
            // 时（A show 后 B show ⇒ _refCount=2，A exit 不 hide，B exit 归零只 hide 一次 ⇒
            // 残留 1）会让全屏遮罩常驻 —— 遮罩上的 `BlockInputEvents` 会吞掉地图所有点击，
            // 表现为「刚解锁的宝箱再点没反应」。每次 hide 配对后：并发 ⇒ 2→1→0 正常关闭。
            this.setBusy(false);
        };
        this.busyCount += 1;
        this.busyReleases.add(release);
        this.setBusy(true, text, approach);
        return release;
    }

    /** 显式取消：作废在途交互（关详情 / 切章节 / 快速寻敌 / dispose）。 */
    private cancelInteraction(): void {
        this.interactionId += 1;
        this.startingBattle = false;
        this.interactionCell = null;
    }

    /**
     * **全文件唯一的换号入口**：递增交互号并把目标格一起记下，返回新号。
     *
     * 别在别处裸写 `++this.interactionId` —— 换号不同步 `interactionCell` 会让两个状态脱节：
     * 号已经变了，但记录里还「停在这一格」⇒ 下一次点同一格会被 `beginInteraction` 判成
     * no-op（同格连点）⇒ **既不作废在途请求，也不清 `startingBattle`**，界面停在在途帧。
     * （`startBattle` 早前就是这么裸写的，与 `beginInteraction` 形成两条不一致的递增路径。）
     */
    private nextInteraction(cellId: number): number {
        this.interactionId += 1;
        this.interactionCell = cellId;
        this.startingBattle = false;
        // 换了目标格 ⇒ 上一次「开战接管」肯定已经过期，别把它留给下一次关详情。
        this.battleHandoff = false;
        return this.interactionId;
    }

    /**
     * 点击入口的交互门闩：**只有换了目标格才开新交互号**。
     *
     * 连点同一格不能递增 —— 递增会把**自己刚发出的**那条请求的回包判成「过期」，
     * 表现是「点了没反应」（`tests/territory-presenter-resource.test.ts` 的
     * 「fixed resource keeps one pending request and records success…」与
     * 「random candidate keeps one pending request…」钉的就是这个）。
     * 切到别的格才算新交互：旧格的迟到回包不记账、不提示
     * 「re-clicking a stage while its unlock is in flight cancels the stale attempt」。
     *
     * 早前这里是「每次点击无条件 `cancelInteraction()`」，于是同一格连点也换号，
     * 两类站点的语义被迫在 `runCellWrite` 里用参数分叉 —— 那是把矛盾塞进骨架。
     * 差异其实只在**这里**：要不要把「同格重复点击」当成新交互。
     */
    private beginInteraction(cellId: number): void {
        if (this.interactionCell === cellId) return;
        this.nextInteraction(cellId);
    }

    /**
     * 开战：先问服务端解锁这格，成功（或网络不可用 fail-open）才扣本地资源进战斗。
     *
     * - `rejected` = 服务端权威说不行 ⇒ 停，按钮恢复，给提示。
     * - `offline` / `failed` = 不知道 ⇒ 按本地规则继续（战斗结果随后走 passCell 补报）。
     * 反过来（先扣费再问）会在拒绝时白扣银币体力，本地存档是唯一副本，要不回来。
     */
    private async startBattle(site: TerritorySite, stage: TerritoryCampaignStage): Promise<void> {
        const chapter = this.chapter;
        if (!chapter) return;
        const map = chapter.map;
        const progress = chapter.progress;
        // 走 `nextInteraction` 而不是裸 `++this.interactionId`：换号必须同步 `interactionCell`，
        // 否则下一次点同一格会被 `beginInteraction` 判成「同格连点」⇒ 作废不了这条在途请求。
        this.nextInteraction(site.cellId);
        this.startingBattle = true;
        this.emitStateChange();

        if (progress.isCellUnlocked(site.cellId)) {
            this.beginBattle(site, stage);
            return;
        }

        this.beginWrite(TERRITORY_WRITE_KIND.Unlock, site.cellId, null, TERRITORY_TEXTS.busyBattle,
            () => this.ports.gateway.sendUnlockCell(map.chapterId, site.cellId),
            result => {
                const failure = readWriteFailure(result);
                // 解锁失败只有 `rejected` 停手；离线 / 超时按本地继续（战斗结果随后补报）。
                if (failure === TERRITORY_REQUEST_STATUS.rejected) {
                    this.startingBattle = false;
                    this.showTip(TERRITORY_TEXTS.unlockRejected);
                    return false;
                }
                if (failure) {
                    console.warn(`[TerritoryModel] 第 ${map.chapterId} 章格子 ${site.cellId}`
                        + ` 解锁请求未确认（${failure}），按本地继续`);
                } else {
                    const write = result as { readonly unlockedCellIds?: readonly number[];
                        readonly rewards?: readonly ITerritoryGrantedReward[] };
                    progress.markCellsUnlocked(write.unlockedCellIds ?? [], site.cellId);
                    if (write.rewards?.length) this.showRewards(write.rewards, site.cellId);
                }
                this.beginBattle(site, stage);
                return false;
            },
        );
    }

    /** 解锁已确认（或网络不可用决定放行）之后，真正扣资源 + 进战斗。 */
    private beginBattle(
        site: TerritorySite,
        stage: TerritoryCampaignStage,
        battle?: ZCBattleStart,
        /** `true` = 首次解锁直开，页面据此先播「遭遇敌人」过场再跳转。 */
        approach = false,
    ): void {
        if (!this.map || !this.saveState) return;
        const needsUnlockSilver = !this.progress?.isCellUnlocked(site.cellId)
            && !this.progress?.isAreaPassed(site.cellId)
            && !this.progress?.isOwned(site.cellId);
        const begin = this.ports.store.beginBattle(this.map.chapterId, {
            cellId: site.cellId,
            levelId: stage.levelId,
            silverCost: needsUnlockSilver ? site.unlock.silverCost : 0,
            staminaCost: stage.staminaCost,
        }, this.saveState);
        this.requireChapter().saveState = begin.save;
        if (!begin.ok) {
            const reason = 'reason' in begin ? begin.reason : TERRITORY_TEXTS.resourceNotEnoughFallback;
            this.bossBattleStart = null;
            this.startingBattle = false;
            // 本地扣费没过 ⇒ 这一局压根没开：过场由 `tip` 收掉，接管窗口同步关。
            this.battleHandoff = false;
            this.showTip(reason);
            this.emitStateChange();
            return;
        }
        this.emitStateChange();
        // 普通关（`mode = match`）要先过匹配界面，而开战请求由匹配页发 ⇒ 把参数交出去。
        // 首领关（`defence`）在这一步已经拿到 `battle`（battleId / 单元），不需要再带。
        const battleParams = stage.mode === 'match'
            ? this.battleParamsFor(site, this.map.chapterId)
            : undefined;
        const enemyCardIds: number[] = [];
        for (let i = 0; i < stage.enemies.length; i += 1) {
            const cardId = stage.enemies[i].pvpCardId;
            if (cardId) enemyCardIds.push(cardId);
        }
        const waves: ITerritoryBattleNavParams['waves'][number][] = [];
        for (let i = 0; i < stage.waves.length; i += 1) {
            const wave = stage.waves[i];
            if (wave.pvpCardId) {
                waves.push({
                    waveId: wave.waveId,
                    showAtSeconds: wave.showAtSeconds,
                    monsterId: wave.monsterId,
                    pvpCardId: wave.pvpCardId,
                    monsterCount: wave.monsterCount,
                    hpRate: wave.hpRate,
                    attackRate: wave.attackRate,
                    isBoss: wave.isBoss,
                    monsterSize: wave.monsterSize,
                });
            }
        }
        this.navigateToBattle({
            levelId: stage.levelId,
            chapterId: stage.chapterId,
            stage: stage.stage,
            territoryCellId: site.cellId,
            mode: stage.mode,
            enemyName: stage.isBoss ? `第 ${stage.stage} 关首领` : `第 ${stage.stage} 关守军`,
            enemyCardIds,
            enemyTeamCardIds: stage.enemyTeamCardIds,
            playerCount: TERRITORY_DEFAULT_PLAYER_COUNT,
            hpRate: stage.hpRate,
            attackRate: stage.attackRate,
            openGrideTime: stage.openGrideTime,
            gradeProModifier: stage.gradeProModifier,
            waves,
        }, battle, approach, battleParams);
    }

    switchChapter(offset: number): void {
        const index = this.ports.availableChapters.indexOf(this.currentChapterId);
        const nextChapter = this.ports.availableChapters[index + offset];
        if (nextChapter === undefined || nextChapter === this.currentChapterId) return;
        if (offset > 0) {
            const completion = this.chapterCompletion();
            if (!completion.complete) {
                this.showTip(TERRITORY_TEXTS.requireChapterComplete());
                return;
            }
        }
        this.announceChapterSwitch(nextChapter);
        void this.loadChapter(nextChapter, false);
    }

    /**
     * 章节选择弹窗选章：按 `chapterId` 直接切（`switchChapter` 只够「翻一页」）。
     *
     * 门槛与「往后翻」一致：目标章排位在当前章之后、且当前章未通关 ⇒ 只出提示、不切章；
     * 往回选旧章不设门槛（既有行为，见 `switchChapter` 的 `offset > 0` 分支）。
     */
    selectChapter(chapterId: number): void {
        const chapters = this.ports.availableChapters;
        if (chapterId === this.currentChapterId || !chapters.includes(chapterId)) return;
        if (chapters.indexOf(chapterId) > chapters.indexOf(this.currentChapterId)) {
            const completion = this.chapterCompletion();
            if (!completion.complete) {
                this.showTip(TERRITORY_TEXTS.requireChapterComplete());
                return;
            }
        }
        this.announceChapterSwitch(chapterId);
        void this.loadChapter(chapterId, false);
    }

    /**
     * 告诉页面「这一次换章是**玩家点的章节按钮**」⇒ 播「镜头上移、新章居中」的转场。
     *
     * 只有玩家点了才播「玩家只能通过章节按钮播放切换动画」：
     * 自动推进（通关后 `advanceCompletedChapter`）走的是另一条路，那里**不发**这条命令，
     * 页面就不会演转场 —— 两条路径的差别就在这里，不靠"猜这次是不是自动"。
     *
     * 时机在 `loadChapter` **之前**：页面要先把云合拢，新图才有地方"升进来"。
     * 加载失败时模型会把 `chapterId` 退回旧章，页面看到"章号没变"就当没这回事收场。
     */
    private announceChapterSwitch(toChapterId: number): void {
        this.publish({ kind: TerritoryModelOutput.ChapterSwitch, fromChapterId: this.currentChapterId, toChapterId });
    }

    private advanceCompletedChapter(): void {
        if (this.loadingPushes || !this.chapterCompletion().complete) return;
        const index = this.ports.availableChapters.indexOf(this.currentChapterId);
        const nextChapter = index >= 0 ? this.ports.availableChapters[index + 1] : undefined;
        if (nextChapter !== undefined) void this.loadChapter(nextChapter);
    }

    /**
     * 「这一拍通关了」⇒ 置位一次性演出信号（{@link chapterClearPending}）。
     *
     * 判据必须是**前后对比**（`wasComplete` 是这一拍动手**之前**取的），不能是"现在通没通"：
     * 那个是持久状态，切回旧章一进页面就成立。而且比完要赶在 `emitStateChange` **之前**
     * ——状态是随这次广播发出去的，晚一拍页面就收不到置位（下一拍起又都是 false）。
     *
     * @param wasComplete 这一拍开始**之前**的通关态（各调用点已经取好的那个局部量）
     */
    private noteChapterJustCleared(wasComplete: boolean): void {
        if (wasComplete) return;
        if (!this.chapterCompletion().complete) return;
        this.chapterClearPending = true;
    }

    /** 1 秒拍：仅在有探索进行时工作；探索到期且无新占领时早退（与旧 tickProgress 口径一致）。 */
    fastTick(now: number): void {
        // 只发不等的写请求靠这里兜超时：回包没到也要退出在途帧（服务端可能已执行）。
        if (this.writeTickets.length > 0) {
            for (let i = this.writeTickets.length - 1; i >= 0; i--) {
                const ticket = this.writeTickets[i];
                if (!ticket) continue;
                const elapsed = now - ticket.sentAt;
                if (elapsed < WRITE_TIMEOUT_MS) continue;
                // 超时按协议种类 + 格子 + 实际等待时长留痕：只报「点了没反应」查不出是哪条请求。
                console.warn(`[TerritoryModel] ${ticket.kind} 回包超时（等待 ${Math.round(elapsed)}ms，格子 ${ticket.cellId}），按失败收尾`);
                this.finishWrite(ticket.id, { failed: TERRITORY_REQUEST_STATUS.failed });
            }
        }
        if (this.loadingPushes || !this.progress || !this.progress.activeExplorations.length) return;
        const wasComplete = this.chapterCompletion().complete;
        if (!this.settleProgress(now).length) return;
        this.ensureRandomResources();
        this.persistProgress();
        this.noteChapterJustCleared(wasComplete);
        this.emitStateChange();
        if (!wasComplete) this.advanceCompletedChapter();
    }

    /** 60 秒拍：刷新探索和随机资源；挂机产出留到点击征收时领取。 */
    slowTick(now: number): void {
        if (this.loadingPushes) return;
        const wasComplete = this.chapterCompletion().complete;
        const claimed = this.settleProgress(now);
        const randomChanged = this.ensureRandomResources();
        if (claimed.length || randomChanged) {
            this.persistProgress();
            this.noteChapterJustCleared(wasComplete);
            this.emitStateChange();
        }
        void this.reportPendingPasses();
        if (!wasComplete) this.advanceCompletedChapter();
    }

    // ============================================================
    // 章节加载
    // ============================================================

    private async loadChapter(chapterId: number, autoAdvance = true): Promise<void> {
        const { loader, gateway, store } = this.ports;
        const pushes: ITerritoryChapterPushes = this.loadId === 0
            && this.loadingPushes
            && this.loadingPushes.chapterId === chapterId
            ? this.loadingPushes
            : { chapterId, passCells: new Set(), cellInfo: null };
        this.loadingPushes = pushes;
        const loadId = ++this.loadId;
        const keepFocus = autoAdvance && this.chapterProgressSync?.focusInteractionId === this.interactionId;
        this.cancelInteraction();
        this.chapterProgressSync = { focusInteractionId: keepFocus ? this.interactionId : null };
        this.battleHandoff = false;
        for (const ticket of this.writeTickets) ticket.exitBusy?.();
        this.writeTickets.length = 0;
        this.pendingFixedResourceCells = new Set<number>();
        this.pendingRandomResourceCells = new Set<number>();
        this.pendingMonsterBoxCells = new Set<number>();
        this.monsterBoxAttempt = null;
        this.monsterBoxTipSuppressed = false;
        this.monsterBoxFailCounts.clear();
        // 上一章的胜利标记不能漏到新章：否则新章第一次普通生成也会被当成「胜利通过」放大播。
        this.victoryClaimCells = [];
        this.victoryPending = false;
        this.victoryBattleCells = [];
        // 通关演出的待播信号同理：它只属于"刚刚打通的那一章"，新章有它自己的命。
        this.chapterClearPending = false;
        // 切章节必须清上一章的开战记录：它是「防连点重发开战请求」的判据，
        // 不清的话换章后点新章的关卡会被当成「已经开过战」而永远拒绝。
        this.bossBattleStart = null;
        // 失败回退用：`currentChapterId` 下面会先切到新章，加载失败要退回旧章
        //（否则 map 还是旧章、currentChapterId 已是新章，页面按新章号渲染旧地图，状态错乱）。
        const previousChapterId = this.chapter ? this.chapter.map.chapterId : this.currentChapterId;
        this.currentChapterId = chapterId;
        // Repository 不得复用旧章快照；Controller 旧上下文只留作加载失败回退。
        gateway.clear();
        this.startingBattle = false;
        this.resultNotice = '';
        this.detailStage = null;
        this.detailSite = null;
        this.levelTipOpen = false;
        this.emitStateChange();

        let bundle: ITerritoryChapterBundle | null;
        try {
            bundle = await loader.load(chapterId);
        } catch (error) {
            // 这里混着两件相反的事：真加载失败，和「页面 scope 已释放 / 本章已被别的章取代」。
            // 后者是收尾——退出领地页、进战斗、切章都会发生，按失败报红、弹「检查关卡与怪物卡牌
            // 配置」会把正常退出变成一条假故障（控制台里就是 `ResourceLoadCancelledError`）。
            if (loadId !== this.loadId) return;
            if (isResourceLoadCancelled(error)) {
                // 只收在途标记：不碰章节号、不弹提示、也不做寻敌（页面可能已经在拆了）。
                this.loadingPushes = null;
                this.chapterProgressSync = null;
                return;
            }
            console.error('[TerritoryModel] 领地数据加载失败', error);
            this.showTip(TERRITORY_TEXTS.loadFailed);
            this.currentChapterId = previousChapterId;
            this.loadingPushes = null;
            this.emitStateChange();
            this.finishChapterProgressSync(loadId);
            return;
        }
        if (loadId !== this.loadId) return;
        if (bundle == null) {
            this.showTip(TERRITORY_TEXTS.loadFailed);
            this.currentChapterId = previousChapterId;
            this.loadingPushes = null;
            this.emitStateChange();
            this.finishChapterProgressSync(loadId);
            return;
        }

        const { mapJson, campaign, art } = bundle;
        const rawMap = configureTerritoryMap(mapJson);
        // 巡逻宝箱的 battleId 为宝箱组 id，需通过 monsterBoxLevel 映射到 levelInfo.levelId。
        const patrolLevelIdByBattleId = bundle.campaign.patrolLevelIdByBattleId;
        let sourceSites: TerritorySite[] = rawMap.sites;
        if (patrolLevelIdByBattleId && patrolLevelIdByBattleId.size > 0) {
            sourceSites = [];
            for (let i = 0; i < rawMap.sites.length; i++) {
                const site = rawMap.sites[i];
                if (site.type !== TERRITORY_SITE_TYPE.PatrolChest || site.battleId === undefined) {
                    sourceSites.push(site);
                } else {
                    const levelId = patrolLevelIdByBattleId.get(site.battleId);
                    sourceSites.push(levelId === undefined ? site : { ...site, patrolLevelId: levelId });
                }
            }
        }
        const sourceMap: TerritoryMapConfig = (sourceSites === rawMap.sites) ? rawMap : {
            ...rawMap,
            sites: sourceSites,
        };
        const bindings = bindTerritoryStages(sourceMap.sites, campaign.stages);
        const battleBindings = bindTerritoryBattleStages(sourceMap.sites, campaign.stages);
        // 巡逻宝箱按各自的 `battleId` 绑关卡行（`levelInfo` 里 60001… 那批
        // `levelType=4 / chapterStage=0` 的巡逻关）。只喂 `stageByCell`，**不**进
        // `bindings`（线性推进链）与 `applyTerritoryStageUnlocks`：巡逻区的前置仍由
        // 地图 JSON 的 `requiredCells` 决定。
        const patrolBindings = bindTerritoryPatrolStages(sourceMap.sites, campaign.stages);
        // `stageByCell` 喂的是**扩散后**的表：同一 `configId` 的全部站点
        // 都挂上本区域的关卡 ⇒ 「同区域但排在第二个」的格子（cellId 328）不再查不到 stage，
        // 不会误弹「站点配置待补齐 / 当前 PVP-关卡表中没有可绑定关卡」——
        // 实际 `configId` 配了、`levelInfo.json` 里也有那一行，只是被去重踢掉了。
        const stageByCell = expandBindingsToAreaSites(sourceMap.sites, [...battleBindings, ...patrolBindings]);
        const playableMap = applyTerritoryStageUnlocks(sourceMap, bindings);
        const finalSites: TerritorySite[] = [];
        for (let i = 0; i < playableMap.sites.length; i++) {
            const site = playableMap.sites[i];
            if (site.type === TERRITORY_SITE_TYPE.PatrolChest) {
                finalSites.push(site);
                continue;
            }
            const stage = stageByCell.get(site.cellId);
            if (stage) {
                finalSites.push({
                    ...site,
                    unlock: {
                        ...site.unlock,
                        // 只覆盖体力；`exploreSeconds`（通关后「探索中」倒计时）留在**地图配置**里，
                        // 不能被 `levelInfo.openGrideTime` 带过来 —— 那一列只管战斗内 NPC 翻地块的频率。
                        staminaCost: stage.staminaCost,
                    },
                });
            } else {
                finalSites.push(site);
            }
        }
        const map: TerritoryMapConfig = {
            ...playableMap,
            sites: finalSites,
        };
        const saveState = store.load(map.chapterId, this.ports.walletSeed());
        const context: ITerritoryChapterContext = {
            map,
            progress: new TerritoryProgress(map, saveState.progress),
            saveState,
            serverCellStateCache: null,
            // 章节完成度分母用去重 bindings，同区域扩散表只用于逐格展示。
            stages: bindings.map(({ site, stage }) => ({ site, stage })),
            stageByCell,
            monsterBoxGroups: bundle.campaign.monsterBoxGroups,
            monsterGroupByLevelId: bundle.campaign.monsterGroupByLevelId ?? EMPTY_GUARD_MONSTERS,
            itemBoxItemCounts: bundle.campaign.itemBoxItemCounts ?? EMPTY_ITEM_BOX_ITEM_COUNTS,
            previewRules: bundle.campaign.previewRules ?? EMPTY_PREVIEW_RULES,
            chestRescueRules: bundle.campaign.chestRescueRules ?? EMPTY_CHEST_RESCUE_RULES,
            treasureChests: bundle.campaign.treasureChests ?? EMPTY_TREASURE_CHESTS,
            layout: buildTerritoryMapLayout(map),
            art,
            playerCardCount: campaign.playerCardCount,
            idleRewardMaxHours: campaign.idleRewardMaxHours,
            levelAutoStart: campaign.levelAutoStart,
            randomResourceCells: [],
        };
        this.chapter = context;
        this.hydrateMonsterBoxFailCounts(saveState.monsterBoxFailCounts);
        this.serverIdleTimeMs = null;
        this.loadingPushes = null;
        const wasComplete = this.chapterCompletion().complete;
        const returningFromBattle = saveState.battle !== null && saveState.battle !== undefined;
        this.refreshWalletFromServer(false);
        // 推送早于地图就绪时，先落地再发布首屏；拉取失败也不会丢失已确认状态。
        if (pushes.cellInfo) this.mergeCellInfo(context, pushes.cellInfo);
        if (pushes.passCells.size) this.mergePassCells(context, Array.from(pushes.passCells));
        this.ensureRandomResources();

        // 页面立即可用：先用本地存档渲染（地图/进度/随机点/角标都齐了）。
        // 不再等服务端格子状态 —— 服务端慢/超时不再整页锁屏（生产口径：失败不阻断、本地兜底）。
        this.noteChapterJustCleared(wasComplete);
        this.emitStateChange();
        this.refreshServerIdleTime(chapterId);

        // 🔴 回城这一趟**不是**「进页面首帧」（用户 12-14）：
        //    「所以要等到通过、回到领地界面，再播后续的地块生成和云层消散动画」。
        // 服务端在战斗结束时就全量下发 `passCells`，`mergeServerState` 会赶在
        // `applyStoredBattleResult` 之前把这一关落成 owned ⇒ 后续地块与它们的云**就在这一拍露出**。
        // 若仍按 `isInitialCellSync=true` 发布，视图会把「地块生成 / 云消散」整批当成
        // 「首帧早就露着」（`spawnBootstrapped` 重建 + `syncHexSpawn` / `dissolve` 早退）而吞掉，
        // 现场就是「打完回城，后面的地块和云凭空出现、没有动画」。
        // 上一帧（上面那一次 `emitStateChange`）已经按**战前**的本地存档铺过底，
        // 所以这一拍按普通增量处理，diff 恰好只包含「这一关通过后才该露的」那几格。
        await this.mergeServerState(chapterId, loadId, !returningFromBattle);
        if (loadId !== this.loadId) return;

        this.applyStoredBattleResult();
        const now = Date.now();
        this.settleProgress(now);
        this.persistProgress();
        this.noteChapterJustCleared(wasComplete);
        this.emitStateChange();
        void this.reportPendingPasses();
        // 战斗记录也可能来自回刷、撤退或失败。只有本次从未通关变为通关才推进。
        if (autoAdvance && !wasComplete) this.advanceCompletedChapter();
        this.finishChapterProgressSync(loadId);
    }

    private finishChapterProgressSync(loadId: number): void {
        if (loadId !== this.loadId) return;
        // 首屏可见时可能还在用本地存档。同步落定后才消费寻敌，之后的主动选格可覆盖它。
        const shouldFocus = this.chapterProgressSync?.focusInteractionId === this.interactionId;
        this.chapterProgressSync = null;
        if (!shouldFocus) return;
        const cellId = this.focusCurrentLevel();
        if (cellId !== null) this.publish({ kind: TerritoryModelOutput.FocusCell, cellId });
    }

    /**
     * 处理服务端推送的通关格子广播。
     *
     * 章节不匹配直接丢弃；落地复用 applyServerState 的单调合并与边界裁剪。
     * 只传 passCells，不传 unlockCells，也不置 serverStateKnown，
     * 否则会把未解锁格一并放行或导致所有格子不可点。
     *
     * @param levelChapter 广播里的章节号
     * @param cellIds 本次通关的格子 id
     */
    applyPassCellsBro(levelChapter: number, cellIds: readonly number[]): void {
        const chapterId = normalizeTerritoryChapter(levelChapter);
        if (this.loadingPushes) {
            if (chapterId === this.loadingPushes.chapterId) {
                for (const cellId of cellIds) this.loadingPushes.passCells.add(cellId);
            }
            return;
        }
        const context = this.chapter;
        if (!context || chapterId !== context.map.chapterId) return;
        const wasComplete = this.chapterCompletion().complete;
        if (this.mergePassCells(context, cellIds)) {
            this.noteChapterJustCleared(wasComplete);
            this.emitStateChange();
        }
        if (!wasComplete) this.advanceCompletedChapter();
    }

    private mergePassCells(context: ITerritoryChapterContext, cellIds: readonly number[]): boolean {
        const unconfirmed: number[] = [];
        for (let i = 0; i < cellIds.length; i += 1) {
            const cellId = cellIds[i];
            if (!context.progress.isServerOwned(cellId)) unconfirmed.push(cellId);
        }
        const pending = context.progress.pendingPassCells.length;
        const added = context.progress.applyServerState({ unlockCells: [], passCells: cellIds });
        let newlyConfirmed = false;
        for (let i = 0; i < unconfirmed.length; i += 1) {
            if (context.progress.isServerOwned(unconfirmed[i])) {
                newlyConfirmed = true;
                break;
            }
        }
        if (!added.length && pending === context.progress.pendingPassCells.length && !newlyConfirmed) return false;
        this.persistChapter(context);
        return true;
    }

    /**
     * 落地服务端**主动下发**的章节格子状态（`CmdCityChapterCellInfoRspMsg`）。
     *
     * 与 {@link mergeServerState} 拉到的快照同性质（含 unlockCells/passCells 的完整权威状态），
     * 区别只在"是后端主动推的、不是我们请求的"：
     * - 章节不匹配直接丢（切章节时服务端可能还在推旧章）；
     * - 这是完整快照 ⇒ 可以 `markServerStateKnown(true)`（不像只讲通关的 Bro 不敢 mark）；
     * - 落地复用 `applyServerState`（单调增加、按上界裁剪、清掉待确认的 pendingPasses）；
     * - 占领、解锁、待确认或权威状态变化才刷新 + 落盘，重复推送幂等。
     */
    applyCellInfoState(state: ITerritoryCellState): void {
        const chapterId = normalizeTerritoryChapter(state.levelChapter);
        if (this.loadingPushes) {
            if (chapterId === this.loadingPushes.chapterId) {
                const previous = this.loadingPushes.cellInfo;
                const prevUnlock = previous ? previous.unlockCells : [];
                const prevPass = previous ? previous.passCells : [];
                this.loadingPushes.cellInfo = {
                    ...state,
                    unlockCells: Array.from(new Set([...prevUnlock, ...state.unlockCells])),
                    passCells: Array.from(new Set([...prevPass, ...state.passCells])),
                };
            }
            return;
        }
        const context = this.chapter;
        if (!context || chapterId !== context.map.chapterId) return;
        const wasComplete = this.chapterCompletion().complete;
        if (this.mergeCellInfo(context, state)) {
            this.noteChapterJustCleared(wasComplete);
            this.emitStateChange();
        }
        if (!wasComplete) this.advanceCompletedChapter();
    }

    private mergeCellInfo(
        context: ITerritoryChapterContext, state: ITerritoryCellState, preserveUnlocks?: readonly number[],
    ): boolean {
        const progress = context.progress;
        const previousBoxes = context.serverCellStateCache?.monsterBoxes ?? [];
        const known = progress.serverStateKnown;
        const unlocked = progress.unlockedCells.length;
        const confirmedOpenedCount = progress.confirmedOpenedCellCount;
        const pending = progress.pendingPassCells.length;
        const unconfirmed: number[] = [];
        for (let i = 0; i < state.passCells.length; i += 1) {
            const cellId = state.passCells[i];
            if (!progress.isServerOwned(cellId)) unconfirmed.push(cellId);
        }
        progress.markServerStateKnown(true);
        // `CmdCityChapterCellInfoRspMsg` 是**完整快照**（`unlockCells` / `passCells` 都是全量 bitSet）
        // ⇒ 解锁集按它重建。只并集的话，本地存档里多出来的解锁格会永久顶着「前置已满足」，
        // 点击就会发 `CmdCityChapterUnlockCellReqMsg` 被服务端打回「前置地块未解锁」。
        const added = progress.applyServerState(state, { replaceUnlocks: true, preserveUnlocks });
        context.serverCellStateCache = state;
        let newlyConfirmed = false;
        for (let i = 0; i < unconfirmed.length; i += 1) {
            if (progress.isServerOwned(unconfirmed[i])) {
                newlyConfirmed = true;
                break;
            }
        }
        const changed = added.length > 0 || !known || unlocked !== progress.unlockedCells.length
            || confirmedOpenedCount !== progress.confirmedOpenedCellCount
            || pending !== progress.pendingPassCells.length
            || newlyConfirmed;
        if (changed) this.persistChapter(context);
        const boxes = state.monsterBoxes ?? [];
        for (let i = 0; i < boxes.length; i += 1) {
            const box = boxes[i];
            const prev = previousBoxes.find(b => b.cellId === box.cellId);
            if (!prev || prev.lv !== box.lv) {
                this.resetMonsterBoxFail(box.cellId);
            }
        }
        return changed || previousBoxes.length !== boxes.length || previousBoxes.some((box, index) =>
            box.cellId !== boxes[index].cellId || box.lv !== boxes[index].lv);
    }

    /** 随机资源位置只在章节装载时掷点，随后由章节存档固定。 */
    private ensureRandomResources(): boolean {
        const chapter = this.chapter;
        if (!chapter) return false;
        const map = chapter.map;
        const config = map.randomSites;
        if (!config) return false;
        const progress = chapter.progress;
        const save = chapter.saveState;
        const ownedCells = progress.ownedCells;
        const occupiedCells: number[] = [map.startCellId];
        for (let i = 0; i < ownedCells.length; i += 1) occupiedCells.push(ownedCells[i]);
        for (let i = 0; i < map.sites.length; i += 1) {
            const fp = map.sites[i].footprint;
            for (let j = 0; j < fp.length; j += 1) occupiedCells.push(fp[j]);
        }
        const occupied = new Set(occupiedCells);
        const candidates = new Set(config.candidateCells);
        const adjacentCandidates = new Set<number>();
        const owned = new Set(ownedCells);
        const singleActive = new Set<number>();
        for (let i = 0; i < config.candidateCells.length; i += 1) {
            const cell = config.candidateCells[i];
            if (occupied.has(cell)) continue;
            singleActive.clear();
            singleActive.add(cell);
            if (canClaimTerritoryRandomResource(cell, singleActive, owned, map)) {
                adjacentCandidates.add(cell);
            }
        }
        const rawActive = save.randomResourceCells ?? [];
        const seenActive = new Set<number>();
        const active: number[] = [];
        for (let i = 0; i < rawActive.length; i += 1) {
            const cell = rawActive[i];
            if (seenActive.has(cell)) continue;
            seenActive.add(cell);
            if (candidates.has(cell) && !occupied.has(cell)
                && (!adjacentCandidates.size || adjacentCandidates.has(cell))) {
                active.push(cell);
                if (active.length >= config.maxActive) break;
            }
        }
        // 首个随机点随章节默认展示；triggerSilver 留给服务端后续补点规则。
        while (active.length < config.maxActive) {
            const cell = selectTerritoryRandomResourceCell({
                rows: map.rows,
                columns: map.columns,
                candidateCells: config.candidateCells,
                occupiedCells,
                blockedCells: [],
                activeCells: active,
                claimedCells: [],
                ownedCells,
                maxActive: config.maxActive,
            }, Math.floor(Math.random() * 0x100000000));
            if (cell === null) break;
            active.push(cell);
        }
        let changed = active.length !== this.randomResourceCells.length;
        if (!changed) {
            for (let i = 0; i < active.length; i += 1) {
                if (active[i] !== this.randomResourceCells[i]) {
                    changed = true;
                    break;
                }
            }
        }
        this.requireChapter().randomResourceCells = active;
        this.requireChapter().saveState = { ...save, randomResourceCells: Array.from(active) };
        return changed;
    }

    /**
     * 拉服务端章节格子状态并合并进本地进度。
     *
     * **失败不阻断页面**：离线 / 超时 / 回包解析失败时沿用本地存档，且不调
     * `markServerStateKnown()` —— `TerritoryProgress.isUnlockable` 在未知状态下一律放行，
     * 网络抖动不会让玩家点不动格子。静默失败只 console.warn，不弹 tip。
     */
    private async mergeServerState(
        chapterId: number,
        loadId: number,
        isInitialCellSync = false,
    ): Promise<void> {
        const context = this.chapter;
        if (!context) return;
        const total = context.map.rows * context.map.columns;
        const initialUnlocks = isInitialCellSync ? new Set(context.progress.unlockedCells) : null;
        const result = await this.ports.gateway.fetchChapterCells(chapterId, total);
        if (loadId !== this.loadId || context !== this.chapter) return;
        if ('reason' in result) {
            console.warn(`[TerritoryModel] 第 ${chapterId} 章服务端格子状态不可用（${result.reason}），沿用本地存档`);
            return;
        }
        // 首屏已经可点，读取在途期间新增的解锁可能比这份快照更新。
        const preserveUnlocks = initialUnlocks
            ? context.progress.unlockedCells.filter(cellId => !initialUnlocks.has(cellId))
            : undefined;
        if (this.mergeCellInfo(context, result.state, preserveUnlocks)) {
            this.emitInitialCellSyncStateChange(isInitialCellSync);
        }
    }

    // ============================================================
    // 进度 / 存档
    // ============================================================

    private applyStoredBattleResult(): void {
        const chapter = this.chapter;
        if (!chapter || !chapter.saveState.battle) return;
        const battle = chapter.saveState.battle;
        // 战斗已有结果 ⇒ 清掉 `bossBattleStart`，否则这一格会被「已开过战」的防重**永久拒绝**。
        // 该字段只在 `loadChapter` 末尾被消费一次（战斗页读它拿 battleId/seed）。
        this.bossBattleStart = null;
        if (battle.status === TERRITORY_BATTLE_STATUS.Pending) {
            // 未收到结算确认时保留记录；下一次进入领地仍可用服务端格子快照核对。
            if (chapter.progress.isOwned(battle.cellId)) {
                chapter.saveState = this.ports.store.clearBattle(chapter.map.chapterId, chapter.saveState);
            } else {
                this.resultNotice = TERRITORY_TEXTS.battleIncomplete;
            }
            return;
        }
        if (battle.status === TERRITORY_BATTLE_STATUS.Victory) {
            // 新手引导 `6-1 前往救援`（2026-12-14 第 223 批）：判据是**巡逻宝箱那一场胜利**
            // （`guideStep.completeCond = patrolChestWon`），不是 `battleStarted` —— 后者在
            // `TerritoryIntent.Battle` 里对所有开战都上报，玩家回头去打 1-1 的那一拍就会把
            // `6-1` 判过、提前播 `8-2 / D20「解救完成」`，而巡逻宝箱根本没打。
            // 只在「这一格确实是 `patrolChest`」的胜利结算上报一次（`clearBattle` 清掉存档后不会再进）。
            const wonSite = chapter.map.sites.find((item) => item.cellId === battle.cellId);
            if (wonSite?.type === TERRITORY_SITE_TYPE.PatrolChest) reportGuideComplete('patrolChestWon');
            // 打赢这一拍就把「这一关」记进账号级已通关：巡逻宝箱格子只进 `unlockCells`、不进
            // `passCells`，收地靠本地 `startExplore`，一旦被前置 / 服务端快照挡掉就不会变 owned，
            // `isAreaPassed` 恒 false ⇒ 绑在这一格的关卡（60001 这类巡逻关）永远算不上通关
            // （表现：打赢 1-1 宝箱，角色页签还锁着）。所以落账不能等收地结果。
            this.ports.store.markLevelsPassed?.([battle.levelId]);
            // 🔴 §3.54（11-23 修）：「这局打赢了」的一次性边沿只认**战斗结算存档**。
            // 服务端在战斗结束时直接下发 `passCells`，`loadChapter` 的 `mergeServerState`
            // 早于本方法把格子落成 owned ⇒ 下面 `startExplore` 在异步 PVP / 重复挑战里
            // 必被 `checkUnlock` 挡掉，`victoryPending` 与 `victoryClaimCells` 恒为空。
            // 先在这里落边沿，回城的掉落宝箱飞行才不会静默消失。
            this.victoryBattleCells = [battle.cellId];
            const result = this.progress.startExplore(
                battle.cellId,
                Number.MAX_SAFE_INTEGER,
                battle.resolvedAt ?? Date.now(),
            );
            this.resultNotice = result.ok ? TERRITORY_TEXTS.victory : TERRITORY_TEXTS.victoryNoExplore;
            // 这一批格子是"打赢了才归我的"⇒ 记下来，下一次 `settle` 收到它们时走更重的进场节奏。
            if (result.ok) this.victoryPending = true;
            // 巡逻宝箱：回主页补演「开箱 + 结算读条」。必须在 `clearBattle` **之前**调 ——
            // 这一局的物品只活在这条存档里，清掉就再也拿不到了。
            this.presentPatrolBoxSettle(battle);
        } else if (battle.status === TERRITORY_BATTLE_STATUS.Defeat) {
            this.resultNotice = TERRITORY_TEXTS.defeat;
        }
        this.requireChapter().saveState = this.ports.store.clearBattle(this.map.chapterId, this.saveState);
    }

    /**
     * 巡逻宝箱打赢之后「回主页那一次」的开箱 + 结算读条（用户 2026-11-30 要的那套）。
     *
     * 三条口径：
     * · **动画与固定格宝箱完全同一条链路** —— 这里只发一条 `rewards` 输出，档位由页面按
     *   这一局的实际奖励算（`territoryChestTierOfRewards`），不另开一套表演；
     * · **读条用这一局的实际物品当分子** —— 战斗回包 `CmdBattleResultBroMsg.goods` 是唯一
     *   看得到「这局掉了多少」的时刻，所以它必须先落盘（见 `TerritoryBattleRecord.goods`）；
     * · 分母算不出来（`monsterBox` 池子缺失 / 这一关找不到等级行）⇒ `readout = null`，
     *   页面**只播开箱、不建条**。绝不能让缺失变成 0%，那会演成一条红色「超级大奖」。
     *
     * 只在「这一格确实是 `patrolChest`」时触发：普通关卡打赢没有宝箱可开。
     * 天然只播一次 —— 调用点在 `clearBattle` 之前，存档清掉后不会再进来。
     */
    private presentPatrolBoxSettle(battle: TerritoryBattleRecord): void {
        const chapter = this.chapter;
        if (!chapter) return;
        if (!battle.goods || battle.goods.length === 0) return;
        const site = chapter.map.sites.find((item) => item.cellId === battle.cellId);
        if (!site || site.type !== TERRITORY_SITE_TYPE.PatrolChest) return;
        const rewards = readTerritoryGrantedRewards(battle.goods);
        if (rewards.length === 0) return;
        const group = site.battleId === undefined ? undefined : chapter.monsterBoxGroups.get(site.battleId);
        // 一个组里不同等级可能指向不同关卡 ⇒ 先按「打的是哪一关」反查奖励池，
        // 查不到（表里没这一关 / 老配置）退回最低级，而不是当作没有池子。
        const grade = gradeByLevelIdOf(group, battle.levelId) ?? lowestGradeOf(group);
        const readout = grade
            ? territoryMonsterBoxSettleReadoutOf(
                rewards,
                grade.rewards,
                territoryMonsterBoxItemCountsMapper(chapter.itemBoxItemCounts),
            )
            : null;
        this.showRewards(rewards, site.cellId, { monsterBoxSettle: readout });
    }

    private settleProgress(now: number): number[] {
        if (!this.progress) return [];
        const claimed = this.progress.settle(now);
        // 每次结算都重定这批"胜利格"：它只服务于**紧接着的那一次渲染**，
        // 留着不放会让后面无关的生成批次也走重档。
        this.victoryClaimCells = [];
        if (claimed.length) {
            if (this.victoryPending) {
                this.victoryClaimCells = claimed.slice();
                this.victoryPending = false;
            }
            this.resultNotice = TERRITORY_TEXTS.newlyOwned(claimed.length);
            if (this.chapterCompletion().complete) {
                this.resultNotice += TERRITORY_TEXTS.chapterComplete;
            }
            // 占领与待补报队列一起落盘，防止发包前关页丢失待确认记录。
            this.persistProgress();
            void this.reportPendingPasses();
        }
        return claimed;
    }

    /**
     * 战斗胜利格子的服务端确认（定时拍 / 重进重试）。
     *
     * **只补解锁，绝不发 `CmdCityChapterPassCellReqMsg`**：
     * `pendingPasses` 里的格子全部来自战斗胜利后的**关卡格**（stage/boss/asyncPvp，见
     * `settle` → `startExplore`），而关卡通关由服务端在战斗结束后**主动下发**
     * `CmdCityChapterCellInfoRspMsg`（或通关广播）；对关卡格发通关请求只会被回
     * 「章节格子非资源类型」（实测）。
     * 所以这里只做离线兜底的**补解锁**（离线开战可能连解锁都没送达，让服务端先
     * 知道这格），之后格子留在 `pendingPasses` 等推送 —— `applyServerState`
     * 收到服务端 `passCells` 时会自动 `delete` 清账（见 `TerritoryProgress`）。
     */
    private reportPendingPasses(): void {
        if (!this.map || !this.progress || this.reportingLoadId === this.loadId) return;
        const loadId = this.loadId;
        if (this.reportedPassLoadId !== loadId) {
            this.reportedPassLoadId = loadId;
            this.reportedPassUnlocks.clear();
        }
        const chapterId = this.map.chapterId;
        const progress = this.progress;
        this.reportingLoadId = loadId;
        try {
            for (const cellId of progress.pendingPassCells) {
                // 离线开战可能连解锁都没送达 ⇒ 补解锁（这是唯一需要发的请求）。
                if (!progress.serverStateKnown || !progress.isUnlockable(cellId)) {
                    // 只发不等：解锁结果由服务端快照（CellInfo 推送 / 下一次拉取）核对。
                    // 同一章节里每格只补一次 —— 没有 Promise 可等，重复拍会变成刷请求。
                    if (this.reportedPassUnlocks.has(cellId)) continue;
                    if (this.ports.gateway.sendUnlockCell(chapterId, cellId) !== TerritoryRequestStatus.Ok) break;
                    this.reportedPassUnlocks.add(cellId);
                }
                // 不发 passCell：关卡通关等服务端主动下发，applyServerState 清 pendingPasses。
            }
        } finally {
            if (this.reportingLoadId === loadId) this.reportingLoadId = null;
        }
    }

    /**
     * 章节通关判定 + HUD 用的占领进度。
     *
     * 通关判据
     * **通过本章最后一个首领（boss）关卡**即算通关，**异步据点不参与判定**：
     *
     * > 「章节通关条件：通过该章节的最后 1 个 boss 关卡，但是不用通过所有的异步据点」
     *
     * `occupied / total` 仍然按「已占领的关卡站点数 / 关卡站点总数」算 —— 它们是 HUD 上
     * 「已占领 x/y」的展示口径，与"通没通关"是两件事，别合成一个数。
     *
     * 本章未配置首领时，兜底回落至「全部站点占领」口径。
     */
    private chapterCompletion(): TerritoryChapterCompletion & { readonly bossCellId: number | null } {
        // 去重绑定只保留区域代表格；完成度与地图同用区域查询，不扩写实际占领存档。
        const progress = this.progress;
        const completedStageCells: number[] = [];
        if (progress) {
            for (let i = 0; i < this.stages.length; i++) {
                const siteCellId = this.stages[i].site.cellId;
                if (progress.isAreaPassed(siteCellId)) {
                    completedStageCells.push(siteCellId);
                }
            }
        }
        const completion = territoryChapterCompletion(this.stages, completedStageCells);
        const bossCellId = chapterFinalBossCell(this.stages);
        const complete = bossCellId === null
            ? completion.complete
            : progress != null && progress.isAreaPassed(bossCellId);
        return { ...completion, complete, bossCellId };
    }

    private persistProgress(): void {
        if (this.chapter) this.persistChapter(this.chapter);
    }

    private persistChapter(context: ITerritoryChapterContext): void {
        context.saveState = {
            ...context.saveState,
            idleRewardAtByLevel: initializeTerritoryIdleRewards(
                context.saveState.idleRewardAtByLevel, this.buildIdleRewardSources(context), Date.now()),
        };
        context.saveState = this.ports.store.saveProgress(
            context.map.chapterId, context.progress.toJSON(), context.saveState,
        );
    }

    /** 收集已占领站点的挂机产出配置；禁用站点不在 ownedCells 里，无需额外过滤。 */
    private buildIdleRewardSources(context = this.chapter): TerritoryIdleRewardSource[] {
        if (!context) return [];
        const sources: TerritoryIdleRewardSource[] = [];
        for (const item of context.stages) {
            if (!context.progress.isOwned(item.site.cellId) || !item.stage.idleRewards.length) continue;
            sources.push({ levelId: item.stage.levelId, rewards: item.stage.idleRewards });
        }
        return sources;
    }

    /**
     * 领取挂机奖励。
     *
     * 在线走 CmdCityChapterIdleRewardReqMsg，回包带 idleTime 与 tlCmdGoods。
     * 奖励强制弹窗，idleTime 写入 serverIdleTimeMs 并记账。
     * 仅在离线时回落本地结算，避免在线双算或借网络失败刷奖励。
     */
    async claimIdleRewards(now: number): Promise<void> {
        if (this.loadingPushes || !this.chapter) return;
        // 同一种写请求只允许一条在途：回包按种类落地，双发会让先发的那条等到超时才收尾。
        if (this.hasWriteTicketOf(TERRITORY_WRITE_KIND.IdleReward)) return;
        this.beginWrite(TERRITORY_WRITE_KIND.IdleReward, 0, null, TERRITORY_TEXTS.busyIdleReward,
            () => this.ports.gateway.sendIdleReward(),
            result => {
                const failure = readWriteFailure(result);
                if (failure) {
                    if (failure !== TERRITORY_REQUEST_STATUS.offline) {
                        this.showTip(TERRITORY_TEXTS.idleRewardFailed);
                        return false;
                    }
                    // 离线回落本地结算：在线时不本地结算，避免双算 / 借网络失败刷奖励。
                    const idle = this.settleIdleRewards(now);
                    this.emitStateChange();
                    if (idle && idle.rewards.length) this.showRewards(idle.rewards);
                    else this.showTip(TERRITORY_TEXTS.noIdleRewards);
                    return false;
                }
                const write = result as { readonly idleTimeSeconds: number;
                    readonly rewards: readonly ITerritoryGrantedReward[] };
                if (write.idleTimeSeconds > 0) this.applyServerIdleTime(write.idleTimeSeconds);
                if (write.rewards.length) this.showRewards(write.rewards, null, { popup: true });
                else this.showTip(TERRITORY_TEXTS.noIdleRewards);
                return false;
            },
        );
    }

    /**
     * 扫荡（征收弹窗的「快速征收」按钮）。
     *
     * 目标格 = **已通关的最高关卡格**（口径，`findHighestPassedTerritoryLevel`）：
     * 扫荡是「把已经推进到的进度再收一次」，不是去开新关 —— 所以不取「下一关」。
     * 一个都没通关 ⇒ 提示，不发请求（`cellId` 是协议必填，瞎填必被服务端拒）。
     *
     * `times` = 扫荡倍率（协议新增 `optional uint32 times = 3`）。
     * 由视图（征收弹窗的 `GearSwitch`）决定，这里**只透传不校验档位** ——
     * 合法档位表在 `HJ_SWEEP_GEARS`，业务侧的扣费口径在服务端。
     */
    async sweepIdleRewards(times: number = 1): Promise<void> {
        const chapter = this.chapter;
        if (this.loadingPushes || !chapter) return;
        const target = findHighestPassedTerritoryLevel(chapter.map.sites, this.stageByCell, chapter.progress);
        if (!target) {
            this.showTip(TERRITORY_TEXTS.noSweepTarget);
            return;
        }
        if (this.hasWriteTicketOf(TERRITORY_WRITE_KIND.Sweep)) return;
        const chapterId = chapter.map.chapterId;
        const cellId = target.site.cellId;
        this.beginWrite(TERRITORY_WRITE_KIND.Sweep, cellId, null, TERRITORY_TEXTS.busySweep,
            () => this.ports.gateway.sendSweep(chapterId, cellId, times),
            result => {
                const failure = readWriteFailure(result);
                if (failure) {
                    this.showTip(failure === TERRITORY_REQUEST_STATUS.offline
                        ? TERRITORY_TEXTS.idleRewardOffline : TERRITORY_TEXTS.sweepFailed);
                    return false;
                }
                const write = result as { readonly rewards?: readonly ITerritoryGrantedReward[] };
                if (write.rewards?.length) this.showRewards(write.rewards, cellId, { popup: true });
                else this.showTip(TERRITORY_TEXTS.noIdleRewards);
                return false;
            },
        );
    }

    /**
     * 把服务端的章节级 `idleTime`（秒）落成起点：内存 + 本地账本各写一份。
     *
     * 账本（`idleRewardAtByLevel`）是 per-level 的，服务端只给一个数 ⇒ 所有据点写成同一个值。
     * 这样切章重进、离线兜底、老的 `idleRewardStartedAt` 取最早值那套都不会读到过期起点。
     */
    private applyServerIdleTime(seconds: number): void {
        const ms = Math.floor(seconds) * 1000;
        if (!(ms > 0)) return;
        this.serverIdleTimeMs = ms;
        // 回包里的新起点同步写回账号级快照 —— 服务端不保证再推 Bro。
        this.ports.writeServerIdleTimeSeconds?.(Math.floor(seconds));
        const context = this.chapter;
        if (!context) return;
        const ledger = { ...context.saveState.idleRewardAtByLevel };
        for (const key of Object.keys(ledger)) ledger[key] = ms;
        context.saveState = { ...context.saveState, idleRewardAtByLevel: ledger };
        context.saveState = this.ports.store.saveProgress(
            context.map.chapterId, context.progress.toJSON(), context.saveState,
        );
    }

    /**
     * 进章后取一次服务端挂机起点（**读单例端口，不发请求**）。
     *
     * 端口没注入 / 还没拉到 ⇒ 静默跳过：本地账本已经有一份起点，界面不会因此停摆。
     */
    private refreshServerIdleTime(chapterId: number): void {
        const read = this.ports.readServerIdleTimeSeconds;
        if (!read) return;
        const seconds = read();
        if (!seconds || seconds <= 0) return;
        if (!this.chapter || this.chapter.map.chapterId !== chapterId) return;
        this.applyServerIdleTime(seconds);
        this.emitStateChange();
    }

    /** 领取后推进每个据点的账本，重复点击不会再次领取同一小时。 */
    private settleIdleRewards(now: number): TerritoryIdleRewardSaveResult | null {
        if (!this.map || !this.saveState) return null;
        const result = this.ports.store.settleIdleRewards(
            this.map.chapterId,
            this.buildIdleRewardSources(),
            this.idleRewardMaxHours,
            now,
            this.saveState,
        );
        this.requireChapter().saveState = result.save;
        return result;
    }

    // ============================================================
    // 视图状态组装
    // ============================================================

    /**
     * 视图状态；**同一轮渲染内多次读返回同一对象**（见 `buildState` 的缓存说明）。
     *
     * 缓存身份对页面侧两处「异步补图标后按 `!== content` 判断选中项是否还在」的引用比较
     * 至关重要（`MainTerritoryMap.prefillLevelIcons` / `prefillPlayerStageIcons`）：缓存后
     * 同一轮内 `state.detail.levelInfo` 恒等，异步回来 `=== content` 成立才重开弹窗，符合
     * 「还是同一条内容就重开」的本意。缓存由 `emitStateChange` 作废 —— 而所有改动
     * `detailSite / progress / saveState / pending*` 的路径最终都经 `emitStateChange`
     * 广播（类头注释：页内刷新只有这一个通知通道），失效时机齐全。
     */
    get state(): ITerritoryViewState {
        return this.stateCache ??= this.buildState();
    }

    /**
     * 当前该**提前披露**的格（口径全在 `model/TerritoryPreview`）。
     *
     * 真源是 `territoryPreview`（地块预告表）：表里有这一章的行 ⇒ **完全按表**露出；
     * 表缺失 / 为空 ⇒ 回退上一版「第 1 关 + 全部首领」的推导，老章节行为不变。
     *
     * 与 `territoryRevealedCells` 同一个起点：没有地图 / 进度时一律空数组
     * （章节还没加载完的那几帧，别让虚影先冒出来再消失）。
     *
     * 每次现算：`O(站点数 + 规则数)`，百来级；调用方是 `buildState`（每秒一次，已有缓存）
     * 与四条点击拦截（手势），都不在逐帧热路径上。
     */
    private previewCellsNow(): number[] {
        const map = this.map;
        const progress = this.progress;
        if (!map || !progress) return [];
        return territoryPreviewCells({
            sites: map.sites,
            stageByCell: this.stageByCell,
            // 区域口径（同 `configId` 任一格 owned 即算通过），与显示侧 / 点击侧同源。
            isAreaPassed: (cellId) => progress.isAreaPassed(cellId),
            rules: this.chapter ? this.chapter.previewRules : EMPTY_PREVIEW_RULES,
            // 「前置地块已解锁」= 解锁或区域已通关（与 `selectSite` 的锁态判据同源）。
            isCellActivated: (cellId) => progress.isCellUnlocked(cellId) || progress.isAreaPassed(cellId),
        });
    }

    private buildState(): ITerritoryViewState {
        const map = this.map;
        const progress = this.progress;
        const ready = this.chapter !== null && this.loadingPushes === null;
        // 顺序不能反：先算「提前披露」的格，再并进揭示集合（`previewCells` 是它的可选入参）。
        // 不传就是上一版行为，见 `territoryRevealedCells` 文件头第三条通道。
        const previewCells = this.previewCellsNow();
        const revealedCells = map && progress ? territoryRevealedCells(map, progress, previewCells) : [];
        // `revealedCells` 下面 `siteOpenableCells` 要逐 site 查一次 ⇒ 先做成 Set，
        // 把原来的 `Array.includes`（O(n) 线性查）降为 O(1)。
        const revealedSet = new Set(revealedCells);
        const wallet = this.saveState?.wallet;
        const siteOpenableCells: number[] = [];
        const siteLockCells: number[] = [];
        if (map && progress) {
            for (let i = 0; i < map.sites.length; i++) {
                const site = map.sites[i];
                const cellId = site.cellId;
                if (!revealedSet.has(cellId) || progress.isCellUnlocked(cellId) || progress.isOwned(cellId)) {
                    continue;
                }
                if (progress.isPrerequisitePending(cellId)) {
                    siteLockCells.push(cellId);
                } else if (wallet && this.canAffordUnlock(site, true)) {
                    siteOpenableCells.push(cellId);
                }
            }
        }
        let openedCells: readonly number[] | ReadonlySet<number> = EMPTY_CELL_ARRAY;
        if (progress) {
            // 「已推进到位」而不是 owned ∪ unlocked：只花银币、还没打过的关卡格不算
            // （见 `collectSettledCells`；与揭示前沿同源，别换回 `collectOpenedCells`）。
            this.cachedOpenedSet.clear();
            progress.collectSettledCells(this.cachedOpenedSet);
            openedCells = this.cachedOpenedSet;
        }
        // 锁标只认「结构性阻塞」：站点格看前置、随机格看「四周有没有已开格」。
        // 不含银币/体力 —— 见 `ITerritoryViewState.lockBlockedCells` 的口径说明。
        const randomResourceOpenableCells: number[] = [];
        const randomLockCells: number[] = [];
        const candidateCells = map && map.randomSites ? map.randomSites.candidateCells : undefined;
        if (candidateCells) {
            for (let i = 0; i < candidateCells.length; i++) {
                const cellId = candidateCells[i];
                const check = this.randomResourceOpenCheck(cellId, openedCells);
                if (check.ok) {
                    randomResourceOpenableCells.push(cellId);
                } else if (
                    revealedSet.has(cellId) &&
                    progress && !(progress.isCellUnlocked(cellId) || progress.isOwned(cellId)) &&
                    'reason' in check &&
                    check.reason === 'needsNeighbor'
                ) {
                    randomLockCells.push(cellId);
                }
            }
        }
        // 服务端 `ChapterInfo.idleTime` 优先（章节级权威起点）；没拿到才回落本地 per-level 账本
        // 的最早值 —— 后者是接入协议前自造的计时，只能当离线预览用。
        let idleRewardStartedAt = this.serverIdleTimeMs;
        if (idleRewardStartedAt === null) {
            const sources = this.buildIdleRewardSources();
            for (let i = 0; i < sources.length; i++) {
                const start = this.saveState.idleRewardAtByLevel[String(sources[i].levelId)];
                if (start !== undefined) {
                    idleRewardStartedAt = idleRewardStartedAt === null ? start : Math.min(idleRewardStartedAt, start);
                }
            }
        }
        return {
            ready,
            idleRewardStartedAt,
            idleRewardMaxHours: this.idleRewardMaxHours,
            chapterId: this.currentChapterId,
            map,
            layout: this.layout,
            art: this.art,
            progress,
            // 服务端下发的怪物宝箱；没拉过快照时就是空数组（视图按"没有箱子"渲染）。
            monsterBoxes: this.chapter?.serverCellStateCache?.monsterBoxes ?? [],
            revealedCells,
            previewCells,
            siteOpenableCells,
            // 锁标：前置没满足的站点格 + 四周没有已开格的随机候选格（见字段注释）。
            lockBlockedCells: randomLockCells.length === 0
                ? (siteLockCells.length === 0 ? EMPTY_CELL_ARRAY : siteLockCells)
                : (siteLockCells.length === 0 ? randomLockCells : siteLockCells.concat(randomLockCells)),
            stageByCell: this.stageByCell,
            chestRescueRules: this.chapter?.chestRescueRules ?? EMPTY_CHEST_RESCUE_RULES,
            previewRules: this.chapter?.previewRules ?? EMPTY_PREVIEW_RULES,
            randomResourceCells: this.randomResourceCells,
            randomResourceOpenableCells,
            pendingRandomResourceCells: this.pendingRandomResourceCells.size === 0 ? EMPTY_CELL_ARRAY : Array.from(this.pendingRandomResourceCells),
            pendingFixedResourceCells: this.pendingFixedResourceCells.size === 0 ? EMPTY_CELL_ARRAY : Array.from(this.pendingFixedResourceCells),
            pendingMonsterBoxCells: this.pendingMonsterBoxCells.size === 0 ? EMPTY_CELL_ARRAY : Array.from(this.pendingMonsterBoxCells),
            victoryClaimCells: this.victoryClaimCells,
            // 「这局战斗打赢了」的一次性边沿（与收地无关，见字段注释）。
            victoryBattleCells: this.victoryBattleCells,
            // 地图拿它判「银币 / 体力数字要不要染红」。与 `buildHud` 同一个兜底：
            // 存档还没读到时就当 0（此时 `ready` 为 false，站点根本不会渲染）。
            wallet: { silver: wallet?.silver ?? 0, stamina: wallet?.stamina ?? 0 },
            // 通关 ≈ 可以让地图演「整章云散」。未就绪（存档没读到）时一律 false：
            // 拿半截进度判通关会在地图还没画出来的时候先把雾散了。
            chapterCleared: ready ? this.chapterCompletion().complete : false,
            // 只有"这一拍刚打通"才为真（见 `noteChapterJustCleared`），未就绪一律 false。
            chapterClearPending: ready ? this.chapterClearPending : false,
            hud: ready ? this.buildHud() : null,
            detail: {
                // 站点详情面板已移除（不需要了）⇒ `open` 只表示「有站点被选中」，
                // 显示哪个弹窗看下面三个内容字段（玩家关卡 / 关卡界面 / 关卡提示）。
                open: this.detailSite !== null,
                playerStage: this.playerStageContent(),
                levelInfo: this.levelInfoContent(),
                levelTip: this.levelTipOpen ? this.levelTipContent() : null,
                monsterBox: this.monsterBoxDetail(),
            },
        };
    }

    /**
     * HUD 组装：委托 TerritoryProjection.buildTerritoryHud 处理。
     * 保持契约（tests/territory-page-current-json.test.ts）：
     * random?.candidateCells.length ? TERRITORY_TEXTS.randomCostHint(...)
     */
    private buildHud(): ITerritoryHudRender {
        const map = this.map;
        if (!map) throw new Error('TerritoryModel 未注入地图配置');
        return buildTerritoryHud({
            map,
            availableChapters: this.ports.availableChapters,
            currentChapterId: this.currentChapterId,
            completion: this.chapterCompletion(),
            playerCardCount: this.playerCardCount,
            wallet: this.saveState?.wallet ?? { silver: 0, stamina: 0 },
            resultNotice: this.resultNotice,
            inventorySummary: this.inventorySummary(),
        });
    }

    private levelInfoContent(): ITerritoryLevelInfoContent | null {
        return buildTerritoryLevelInfo({
            site: this.detailSite,
            stage: this.detailStage,
            progress: this.progress,
            pendingFixedResourceCells: this.pendingFixedResourceCells,
            startingBattle: this.startingBattle,
        });
    }

    /** 「关卡提示」内容：敌军前 3 张卡 + 敌方说明拼接。 */
    private levelTipContent(): ITerritoryLevelTipContent | null {
        return buildTerritoryLevelTip(this.levelInfoContent(), this.detailStage);
    }

    /**
     * 「巡逻宝箱」详情（选中非宝箱格时返回 null）。
     *
     * 等级取**服务端快照**（`monsterBoxInfos`），升级回包会把新等级并进来；
     * 客户端不本地 +1。数值口径全在 `TERRITORY_MONSTER_BOX_SPEC`。
     */
    private monsterBoxDetail(): ITerritoryMonsterBoxDetail | null {
        const detailSite = this.detailSite;
        if (!detailSite || detailSite.type !== TERRITORY_SITE_TYPE.PatrolChest) return null;
        const chapter = this.chapter;
        const box = this.monsterBoxForSite(detailSite);
        // 数值全部来自 monsterBox 表：battleId 是宝箱组 id，按它取整组的等级行。
        const battleId = detailSite.battleId;
        const groups = chapter?.monsterBoxGroups;
        const group = battleId === undefined ? null : groups?.get(battleId) ?? null;
        const targetCellId = box?.cellId ?? detailSite.cellId;
        return buildTerritoryMonsterBoxDetail({
            site: detailSite,
            boxCellId: box?.cellId,
            stage: this.detailStage,
            lv: box ? box.lv : 0,
            group,
            monsterGroupByLevelId: chapter?.monsterGroupByLevelId ?? null,
            attempt: this.monsterBoxAttempt,
            failCount: this.getMonsterBoxFailCount(targetCellId),
            upgrading: this.pendingMonsterBoxCells.has(targetCellId),
            // 救援格（`monsterBoxRescue`）多给的奖励并进奖励排；普通格子为 null，行为不变。
            rescue: rescueRuleOfCell(chapter?.chestRescueRules, detailSite.cellId),
        });
    }

    /**
     * 异步据点的玩家关卡弹窗内容，选中其他站点时返回 null。
     *
     * 占领奖励首条固定为一张卡牌宝箱，其后取 PVP-关卡.idleReward，
     * 并过滤概率为 0 的空配置行。侦查消耗暂用常量，开战消耗取 stage.staminaCost。
     */
    private playerStageContent(): ITerritoryPlayerStageContent | null {
        return buildTerritoryPlayerStage({
            site: this.detailSite,
            stage: this.detailStage,
            pendingFixedResourceCells: this.pendingFixedResourceCells,
            startingBattle: this.startingBattle,
            treasureChests: this.chapter?.treasureChests ?? EMPTY_TREASURE_CHESTS,
        });
    }

    private inventorySummary(): string {
        return buildTerritoryInventorySummary(this.saveState, this.idleRewardNames());
    }

    private idleRewardNames(): Map<number, string> {
        return buildTerritoryIdleRewardNames(this.stages);
    }

    // ============================================================
    // 回调派发
    // ============================================================

    private emitStateChange(): void {
        this.stateCache = null;
        this.publish({ kind: TerritoryModelOutput.Changed, isInitialCellSync: false });
        // 「首次通关 ⇒ 整章云散」是**一次性**演出：这一拍已经随状态交给页面了
        //（`publish` 是同步的，页面在返回前就渲染完了）⇒ 立刻消费掉，后面每一拍都不再带。
        // 不消费的话，任何一次重绘都会把同一章的散雾重演一遍。
        if (this.chapterClearPending && this.state.chapterCleared) {
            this.chapterClearPending = false;
            this.stateCache = null;
        }
    }

    private emitInitialCellSyncStateChange(isInitialCellSync: boolean): void {
        this.stateCache = null;
        this.publish({ kind: TerritoryModelOutput.Changed, isInitialCellSync });
        if (this.chapterClearPending && this.state.chapterCleared) {
            this.chapterClearPending = false;
            this.stateCache = null;
        }
    }

    private navigateToBattle(
        pve: ITerritoryBattleNavParams,
        battle?: ZCBattleStart,
        approach = false,
        battleParams?: readonly string[],
    ): void {
        // 请求已经落定、去向也已经发布 ⇒ 过场接管窗口到此为止（此后关详情按玩家放弃处理）。
        this.battleHandoff = false;
        // 两个可选项**按需**才带：老断言是"载荷就是 `{ pve, battle }`"，
        // 无条件塞 `approach: false` / `battleParams: undefined` 会把它们判成不相等。
        const payload: ITerritoryNavigateBattlePayload = approach || battleParams
            ? { pve, battle, approach, battleParams }
            : { pve, battle };
        // 交出去之后这一格的详情就作废了：普通关（`match`）是**同步**落定的，
        // 没有任何在途请求能挡住"同一帧连点两次"（不关详情 ⇒ 两次过场、两次跳匹配页）。
        // 与 `closeDetail` 的区别：这里不换交互号（不撤销任何东西，只是"这一格已经打过了"），
        // 页面那边本来也会在 `navigate` 的同一帧把弹窗关掉。
        this.detailSite = null;
        this.detailStage = null;
        this.levelTipOpen = false;
        this.publish({ kind: TerritoryModelOutput.Navigate, payload });
    }

    private showTip(text: string): void {
        // 服务端 `CmdTips` 已经说过原因（`applyWriteError` 那条路径）⇒ 本次失败不再补一条。
        if (this.silentWriteTip) return;
        this.publish({ kind: TerritoryModelOutput.Tip, payload: { text } });
    }

    private showRewards(
        rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[],
        originCellId?: number | null,
        options?: ITerritoryRewardPresentation,
    ): void {
        this.publish({ kind: TerritoryModelOutput.Rewards, payload: { rewards, originCellId, options } });
    }

    private setBusy(busy: boolean, text?: string, approach?: boolean): void {
        // `approach` 只在"置忙"那一侧有意义；解除时不必重复带（页面只读 busy=true 那一次）。
        this.publish({ kind: TerritoryModelOutput.Busy, payload: approach ? { busy, text, approach } : { busy, text } });
    }
}
