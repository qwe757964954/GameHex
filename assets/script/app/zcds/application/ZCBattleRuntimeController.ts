import { ZCModifierDomain, ZCStatOperation } from '../../generated/refGen/ZCConfigEnums';
import { ControllerBase, type IControllerContext, type IControllerResources } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import { ZC_BATTLE_TYPE_CHAPTER } from '../../battle/BattleStartModel';
import { buildDamageStatistics } from '../../battle/BattleStatisticsModel';
import { COMMON_TEXTS } from '../../common/CommonTexts';
import { GAME_AUDIO } from '../../ResConst';
import { buildZCBarracksInfo } from '../model/ZCBarracksInfo';
import { findCatalogCard, ZCCardRarity, type ZCDeckCard, type ZCUnitDefinition } from '../model/ZCCombatCatalog';
import { ZCActionFailureReason, ZCBuildingType, ZCGameStatus } from '../model/ZCGameTypes';
import { buildEnemySeatOrder } from '../model/ZCDamageStats';
import { ZCGameModel } from '../model/ZCGameModel';
import { ZCOwner, ZCCityMode } from '../model/ZCMapConfig';
import { captureZCMatchConfig, type ZCMatchConfig } from '../model/ZCMatchConfig';
import { ZC_MONSTER_FOCUS_TOAST } from '../model/ZCMonsterPresentation';
import { buildRankSeats, type IRankSeat } from '../model/ZCRankBoard';
import { createSeededRandom } from '../model/ZCSeededRandom';
import { buildSettlementMvp, type IZCSettlementMvp, type IZCSettlementMvpCard } from '../model/ZCSettlementMvp';
import { resolveZCMapResources, resolveZCSpawnMatchConfig, ZCSpawnSelection } from '../model/ZCSpawnSelection';
import { ZCGameUiEvent, type IZCDebugDrawCardIntent } from '../view/ZCGameHudEvents';
import { ZCDC_LOG_DAMAGE_FLOAT, ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { ZCBattleAudio } from './ZCBattleAudio';
import type { IZCBattlePhase } from './ZCBattleController';
import { ZC_BATTLE_EVENTS, type IZCBattleDamagePopupState, type IZCBattleFrame, ZCBattlePopupPhase, ZCBattlePopupCommand } from './ZCBattleEvents';
import type { IZCBattleRuntimeServices, IZCBattleView, IZCDamageStatsSeats, IZCDamageStatsUnit } from './ZCBattleRuntimeContract';
import { ZCBattleSettlementController } from './ZCBattleSettlementController';
import type { IZCGameEntry } from './ZCGameEntry';
import { ZCModifierSourceKind } from '../model/ZCStatSchema';
import { GuideEvent, GuideOutput, type GuideOutputEvent } from '../../guide/application/GuideEvents';
import { isGuideBattleCameraHoldStep, isGuideBattleTutorialStep, isGuideClaimableHighlightStep } from '../../guide/model/GuideStepConfig';

/**
 * 投降（提前退出）的确认文案。
 *
 * 只留一次确认：点「确定」直接结算，不传 `confirmAgainText`。
 * 二次确认能力在 `CommonTips` 里保留，加回来会让按钮变成「再次确认」、看起来像第二层弹窗。
*/
const RETREAT_CONFIRM = {
    content: '你确定放弃当前对局，提前退出嘛？', sureText: COMMON_TEXTS.sure, cancelText: COMMON_TEXTS.cancel,
} as const;

/** 同一条集火提示的最短重复间隔（对局逻辑秒）。吐司排队播放，连点会让同一句排好几秒，只压同一句。*/
const MONSTER_FOCUS_TOAST_REPEAT_SECONDS = 1;

/**
 * 新手引导 1-1 战场教学（`4-3` 双指缩放 / `4-4` 抽卡规则）的步骤 id 见
 * `GUIDE_BATTLE_TUTORIAL_STEPS`：这两步没走完，对局时钟**不起步**、入场镜头**停在全景**。
 *
 * 口径（用户 2026-12-04）：首次进 1-1 先教双指缩放、再讲「点地块抽卡 / 占满地块获胜」，
 * 玩家点掉对话框才正式开局。判据只认步骤 id（表在 `X-新手引导.xlsx` 的新手引导步骤页），
 * 与 `GuideComposition.HUD_UNLOCK_AFTER_STEP` 同一套路子。
 */
/** 战场教学发生的关卡 id（1-1）：只有它会在对局内建 `GuideComposition`。*/
export const GUIDE_TUTORIAL_LEVEL_ID = 10001;

/**
 * 等引导「开口」的最长时间（秒）。
 *
 * 正常情况下 `GuideComposition.whenStarted()` 一秒内就有结果；真卡在资源加载上时，
 * 宁可让镜头照常入场，也不能把整局按在全景等一个不会来的教学。
 */
const GUIDE_TUTORIAL_WAIT_SECONDS = 6;

/**
 * 战斗内翻地块的抽卡音按品阶四选一：抽空 / 蓝绿 / 紫 / 金。
 *
 * 与领地那三颗按奖励数量分档的音效不是一套刻度，别混用；判据直接用品阶枚举，不用 `rarityRank()`。
 */
export function battleDrawSoundOf(rarity: ZCCardRarity | undefined): string {
    if (!rarity) return GAME_AUDIO.drawEmpty;
    if (rarity === ZCCardRarity.Gold) return GAME_AUDIO.drawGold;
    if (rarity === ZCCardRarity.Purple) return GAME_AUDIO.drawPurple;
    // 'blue' / 'green' 共用一颗音效。
    return GAME_AUDIO.drawGreenBlue;
}

/** 每局唯一的规则编排入口；组件只提供帧脉冲及展示端口。*/
export class ZCBattleRuntimeController extends ControllerBase {
    private model: ZCGameModel | null = null;
    private selection: ZCSpawnSelection | null = null;
    private entry: IZCGameEntry | null = null;
    private random: () => number = Math.random;
    private renderClock = 0;
    private readonly battleAudio = new ZCBattleAudio();
    private readonly audioSourceOf = (id: number) => this.model?.attackInfoForUnit(id);
    private hints = true;
    private stopShowcase: (() => void) | null = null;
    /** 投降确认进行中（await 期间连点不能叠出第二个确认框）。*/
    private retreating = false;
    private damageActive = false;
    private damageOpening = false;
    private guideOpening = false;
    /** 战场教学（4-3 / 4-4）未走完 ⇒ 冻结对局时钟：`tick` 不推进，波次 / 经济 / 胜负全不动。*/
    private guideClockHold = false;
    /**
     * 入场镜头当前落在哪一档：`idle` 普通对局（照常推镜）、`overview` 按在全景等战场教学、
     * `released` 已放行（`releaseTutorialCamera` 幂等用）。
     */
    private tutorialCameraState: 'idle' | 'overview' | 'released' = 'idle';
    /** 「等引导开口」的兜底计时取消句柄，见 {@link expectBattleTutorial}。*/
    private tutorialWaitCancel: (() => void) | null = null;
    /** 上一次下发给视图的白边开关。只在下发值真的变了时调用，别每步都打一次空调用。*/
    private claimableHighlightOn = false;
    private readonly pendingUnitArt = new Set<string>();
    private readonly loadedUnitArt = new Set<string>();
    /** 特效美术按需补载：在飞的（path → Promise）与已到货的（路径集合）。*/
    private readonly pendingEffectArt = new Map<string, Promise<void>>();
    private readonly loadedEffectArt = new Set<string>();
    /** 上一条集火提示，同一条文案在节流窗口内不重复弹。*/
    private lastMonsterFocusToast: { key: keyof typeof ZC_MONSTER_FOCUS_TOAST; at: number } | null = null;
    get currentModel(): ZCGameModel | null { return this.model; }
    constructor(context: IControllerContext, private readonly view: IZCBattleView,
        private readonly settlement: ZCBattleSettlementController, private readonly services: IZCBattleRuntimeServices,
        private readonly phase: IZCBattlePhase) {
        super(context, 'battle-runtime');
    }
    start(entry: IZCGameEntry, resources: IControllerResources): void {
        if (this.entry || this.isDisposed) throw new Error('对局运行期不可重复启动');
        this.entry = entry;
        this.random = createSeededRandom(entry.battleSeed);
        const config = entry.matchConfig;
        if ((config.map.cityMode ?? ZCCityMode.Fixed) === 'select') {
            this.selection = new ZCSpawnSelection(config.map, this.random, config.ownerDefenceTowers);
            this.phase.startSpawnSelection();
        } else {
            const resolved = config.map.resolvedResources && !config.map.clientTowerPointsPending
                ? config : { ...config, map: {
                    ...config.map, clientTowerPointsPending: undefined,
                    resolvedResources: resolveZCMapResources(config.map, this.random, config.ownerDefenceTowers),
                } };
            this.model = new ZCGameModel(null, this.random, resolved);
            this.logOpeningConfig(entry, this.model, resolved);
            this.phase.startPlaying();
        }
        this.bindUiEvents();
        this.view.initialize(entry, resources, this.model, this.selection);
        // 1-1：入场推镜先按在全景（`initialize` 刚把镜头摆成全景那帧），等战场教学放行再推。
        // 判据来自 `expectBattleTutorial`（`BattleComposition` 建好对局内引导后调进来的）。
        if (this.tutorialCameraState === 'overview' && !this.selection) this.view.setTutorialCamera?.('overview');
        if (this.selection) this.renderSpawn(); else this.render();
    }

    /**
     * 本次对局会不会跑战场教学（`BattleComposition` 建好对局内 `GuideComposition` 后调进来，
     * 必须早于 {@link start}）。
     *
     * 为什么要在入场前定：引导层要加载步骤表 / prefab / 立绘才开口，等它说话时入场推镜早播完了，
     * 再拉回全景就是「刚进来又退出去」。所以先在开局那一帧按停，`ready` 落定 `false`
     * （老账号重打 1-1，没有可走的引导）就照常入场。
     */
    expectBattleTutorial(ready: Promise<boolean>): void {
        this.tutorialCameraState = 'overview';
        this.tutorialWaitCancel = this.services.clock.schedule(
            () => this.releaseTutorialCamera(), GUIDE_TUTORIAL_WAIT_SECONDS);
        void ready.then(active => {
            if (this.isDisposed) return;
            this.cancelTutorialWait();
            if (!active) this.releaseTutorialCamera();
        }).catch(() => {
            if (this.isDisposed) return;
            this.cancelTutorialWait();
            this.releaseTutorialCamera();
        });
    }

    /** 放行入场镜头（幂等）：推回对局机位，补播被按住的「对局开始」。*/
    private releaseTutorialCamera(): void {
        if (this.tutorialCameraState === 'released') return;
        this.tutorialCameraState = 'released';
        this.cancelTutorialWait();
        this.view.setTutorialCamera?.('release');
    }

    private cancelTutorialWait(): void {
        const cancel = this.tutorialWaitCancel;
        this.tutorialWaitCancel = null;
        cancel?.();
    }
    private bindUiEvents(): void {
        this.listen(ZC_BATTLE_EVENTS.FRAME, this.onFrame);
        this.listen(ZCGameUiEvent.RequestUnitArt, this.onRequestUnitArt);
        this.listen(ZCGameUiEvent.RequestEffectArt, this.onRequestEffectArt);
        this.listen(ZCGameUiEvent.HexClick, this.onHexClick);
        this.listen(ZCGameUiEvent.MonsterFocus, this.onMonsterFocus);
        this.listen(ZCGameUiEvent.DebugDrawCard, this.onDebugDrawCard);
        this.listen(ZCGameUiEvent.DebugAddGold, this.onDebugAddGold);
        this.listen(ZCGameUiEvent.UseArtifact, this.onUseArtifact);
        this.listen(ZCGameUiEvent.OpenGuide, this.onOpenGuide);
        this.listen(ZCGameUiEvent.OpenDamageStats, this.onOpenDamage);
        this.listen(ZCGameUiEvent.OpenRank, this.onOpenRank);
        this.listen(ZCGameUiEvent.Retreat, this.onRetreat);
        this.listen(ZCGameUiEvent.ResetCamera, this.onResetCamera);
        this.listen(ZCGameUiEvent.SettlementConfirm, this.onSettlementConfirm);
        this.listen(ZCGameUiEvent.ReturnToMain, this.onReturnToMain);
        this.listen(ZCGameUiEvent.SpawnConfirm, this.onSpawnConfirm);
        this.listen(ZCGameUiEvent.SpawnToggleHints, this.onSpawnToggleHints);
        this.listen(ZC_BATTLE_EVENTS.DAMAGE_POPUP_STATE, this.onDamagePopupState);
        // 战场教学期间冻结时钟（见 `GUIDE_CLOCK_HOLD_STEPS`）：引导状态由对局内的
        // `GuideComposition` 渲染出来，这里只读它「当前停在哪一步」。
        this.listen(GuideEvent.Output, this.onGuideOutput);
    }
    /**
     * 只认渲染态：当前步落在战场教学里就冻结时钟、把镜头按在全景；离开那几步立刻放行。
     *
     * 镜头比时钟多看一步（`4-2`，见 `GUIDE_BATTLE_CAMERA_HOLD_STEPS`）：进战斗那一帧
     * 引导先推的是「进列表」那一步，只认 4-3 就会先放行推镜、下一帧又拉回来。
     * `4-3` → `4-4` 之间会再按一次 —— 4-4 的「镜头自动拉到最大」就是靠它把玩家
     * 在缩放假教学里捏进去的镜头重新对准全景。
     */
    private onGuideOutput(output: GuideOutputEvent): void {
        if (output.kind !== GuideOutput.Render) return;
        const state = output.state;
        this.guideClockHold = !state.finished && isGuideBattleTutorialStep(state.stepId);
        // 4-4「点击地块抽卡」：全盘空地一起亮白边。台词只有一句 ⇒ 点掉它就转 4-5，
        // 也就是「对话关闭」那一拍同步收（`state.finished` 也收）。
        const claimable = !state.finished && isGuideClaimableHighlightStep(state.stepId);
        if (claimable !== this.claimableHighlightOn) {
            this.claimableHighlightOn = claimable;
            this.view.setClaimableTileHighlight?.(claimable);
        }
        if (!state.finished && isGuideBattleCameraHoldStep(state.stepId)) {
            this.tutorialCameraState = 'overview';
            this.view.setTutorialCamera?.('overview');
            return;
        }
        this.releaseTutorialCamera();
    }
    private onFrame({ dt }: IZCBattleFrame): void {
        if (this.selection) {
            this.selection.tick(dt);
            this.renderSpawn();
            if (this.selection.snapshot.finished && !this.stopShowcase) {
                let active = true;
                const stop = this.services.clock.schedule(() => this.finishSpawnSelection(), 1);
                const unown = this.own(() => {
                    if (!active) return;
                    active = false;
                    stop();
                });
                this.stopShowcase = () => {
                    unown();
                    if (!active) return;
                    active = false;
                    stop();
                };
            }
            return;
        }
        const model = this.model;
        if (!model || this.phase.isSettled) return;
        // 战场教学没走完 ⇒ 只冻结模拟，渲染照旧（镜头缩放 / 引导层都要能动）。
        if (!this.guideClockHold) model.tick(dt);
        const frame = model.createRenderFrame(), events = model.drainPresentationEvents();
        // 神器全屏水浪只有本地玩家播：敌方释放时不放动画（否则四个人的转场互相盖住，
        // 也分不清是谁放的），改走 `frame.artifactCasts` 的神器横栏，伤害飘字照旧。
        if (model.snapshot.status === ZCGameStatus.Playing && this.services.audio?.playSound) {
            const { combatEvents, projectiles, elapsedSeconds } = frame.snapshot;
            this.battleAudio.present(
                combatEvents,
                elapsedSeconds,
                this.audioSourceOf,
                this.services.audio.playSound,
                projectiles,
                events.audioCues,
            );
        }
        this.view.renderBattle(model, frame, events, 'dynamic');
        if (model.snapshot.status === ZCGameStatus.Playing) {
            this.renderClock += dt;
            if (this.renderClock >= 0.15) {
                this.renderClock = 0;
                this.view.renderBattle(model, frame, events, 'static');
                this.refreshDamageStats();
            }
            return;
        }
        if (this.phase.beginSettlementPresentation()) {
            this.services.dialogs.cancel();
            this.view.hideBarracksInfo();
            this.refreshDamageStats();
        }
        if (this.view.advanceSettlementPresentation(model, frame, dt)) return;
        this.render();
        this.openSettlement(false);
    }
    private render(): void {
        const model = this.model;
        if (model) this.view.renderBattle(model, model.createRenderFrame(), model.drainPresentationEvents(), 'all');
    }
    private renderSpawn(): void { if (this.selection) this.view.renderSpawnSelection(this.selection, this.hints); }
    private finishSpawnSelection(): void {
        this.stopShowcase?.();
        this.stopShowcase = null;
        const selection = this.selection;
        const result = selection ? selection.result : null;
        const entry = this.entry;
        if (this.isDisposed || !selection || !result || !entry) return;
        const config = captureZCMatchConfig(resolveZCSpawnMatchConfig(entry.matchConfig, result));
        this.selection = null;
        const model = new ZCGameModel(null, this.random, config);
        this.logOpeningConfig(entry, model, config);
        model.recordSpawnSelection();
        this.model = model;
        this.phase.startPlaying();
        this.view.startPlaying(model, config, selection, model.createRenderFrame(), model.drainPresentationEvents());
    }
    private logOpeningConfig(entry: IZCGameEntry, model: ZCGameModel, config: ZCMatchConfig): void {
        const seats = model.owners.map(owner => {
            const deck = config.ownerDecks?.[owner] ?? (owner === ZCOwner.Player ? config.playerDeck : config.enemyDeck);
            if (ZCDC_LOG_DAMAGE_FLOAT) {
                const loadouts = config.modifiers?.[owner] ?? [];
                console.info('[伤害飘字][开局攻击]', owner, deck.flatMap(card => {
                    if (!card.unitId) return [];
                    const unitId = card.unitId;
                    const attackModifiers = loadouts
                        .filter(loadout => loadout.targetUnitId === unitId)
                        .flatMap(loadout => loadout.typedModifiers.filter(modifier =>
                            modifier.domain === ZCModifierDomain.Unit && modifier.statId === 'attack'));
                    const unitRate = config.unitRates?.[owner]?.[unitId]?.attackRate;
                    const hasServerOverride = attackModifiers.some(modifier =>
                        modifier.sourceKind === ZCModifierSourceKind.Server && modifier.operation === ZCStatOperation.Override);
                    return [{
                        cardId: card.id, unitId, name: card.name, baseAttack: model.definitionForUnit(unitId).attack,
                        attackModifiers, appliedRate: unitRate ?? (hasServerOverride ? 1 : config.ownerRates?.[owner]?.attackRate ?? 1),
                        attack: model.effectiveDefinitionForUnit(owner, unitId).attack,
                    }];
                }));
            }
            const home = model.snapshot.hexes.find(hex => hex.owner === owner && hex.building === ZCBuildingType.Hq);
            const heroLevels = entry.heroLevels?.find(([seat]) => seat === owner)?.[1];
            return {
                owner,
                unitId: entry.seatUnitIds?.find(([seat]) => seat === owner)?.[1] ?? null,
                gold: model.snapshot.goldByOwner?.[owner] ?? config.rules.initialGold,
                buildingLevels: config.ownerBuildingLevels?.[owner] ?? {},
                captain: config.ownerCaptains?.[owner] ?? null,
                wallIds: config.ownerWallIds?.[owner] ?? null,
                wallSkills: config.ownerWallSkills?.[owner] ?? null,
                home: home ? {
                    hexId: home.id, maxHp: home.maxHp, wallMaxHp: home.wallMaxHp, wallLevel: home.wallLevel ?? null,
                } : null,
                rates: config.ownerRates?.[owner] ?? {},
                unitRates: config.unitRates?.[owner] ?? {},
                cards: deck.map(card => {
                    const definition = card.unitId ? model.effectiveDefinitionForUnit(owner, card.unitId) : null;
                    return {
                        cardId: card.id, name: card.name, heroId: card.unitId ?? null, level: heroLevels?.[card.id] ?? null,
                        buildingHp: card.baseHp ?? null,
                        maxHp: definition?.maxHp ?? null,
                        attack: definition?.attack ?? null,
                        cycleSeconds: card.cycleSeconds,
                        buildDigGoldNum: card.buildDigGoldNum,
                    };
                }),
            };
        });
        if (ZCDC_LOG_WARNINGS) {
            const { id, name, version, rows, columns, resolvedResources } = config.map;
            console.info('[对局开局配置]', JSON.stringify({
                seed: entry.battleSeed,
                battleType: entry.battleType ?? entry.slgBattleType ?? null,
                pveContext: entry.pveContext,
                configHash: config.configHash,
                map: { id, name, version, rows, columns, spawnMode: entry.matchConfig.map.cityMode ?? ZCCityMode.Fixed,
                    resources: resolvedResources ?? [] },
                rules: config.rules,
                seats,
            }));
        }
    }
    private async onRequestUnitArt(unitId: string): Promise<void> {
        if (this.pendingUnitArt.has(unitId) || this.loadedUnitArt.has(unitId)) return;
        if (!this.entry) return;
        const definition = this.entry.matchConfig.units.find(unit => unit.unitId === unitId);
        if (!definition || !definition.prefabPath) return;
        this.pendingUnitArt.add(unitId);
        try {
            const prefab = await this.services.art.loadUnitPrefab(definition.prefabPath);
            if (this.isDisposed || !prefab) return;
            this.loadedUnitArt.add(unitId);
            this.view.applyUnitPrefab(unitId, prefab);
        } catch (error) { if (!this.isDisposed) this.services.failed(error); }
        finally { this.pendingUnitArt.delete(unitId); }
    }
    /**
     * 特效美术按需补载，与 {@link onRequestUnitArt} 同型。
     *
     * 本局特效清单按后端英雄名单过滤，兵营产兵 / 波次兵 / GM 临时加的兵不在名单里，
     * 其普攻与技能特效不会被加载。派发方 `ZCGameRenderWorld` 首次取不到时发一次，
     * 到货后下一帧补挂（{@link IZCBattleView.applyEffectPrefab}）。
    */
    private onRequestEffectArt(path: string): void {
        if (!path) return;
        if (this.loadedEffectArt.has(path) || this.pendingEffectArt.has(path)) return;
        //  同一路径可能同时有好几发子弹在飞（弹幕），共享一个 Promise，不重复打加载。
        const task = (async () => {
            try {
                const prefab = await this.services.art.loadEffectPrefab(path);
                if (this.isDisposed || !prefab) return;
                this.loadedEffectArt.add(path);
                this.view.applyEffectPrefab(path, prefab);
            } catch (error) { if (!this.isDisposed) this.services.failed(error); }
            finally { this.pendingEffectArt.delete(path); }
        })();
        this.pendingEffectArt.set(path, task);
    }
    /**
     * 集火按钮（或整只野怪）点击 → 切集火 + 弹提示。
     *
     * 三种结局由模型回（`toggleMonsterFocusResult`），这里只翻译成一句话：
     * 被拦 → 原因；开 → 「开始激活野怪」；关 → 「集火取消」。
     * 同一句话一秒内不重复弹：按钮恒可点，不相邻地块连点会刷满吐司队列。
     */
    private onMonsterFocus(hexId: number): void {
        if (!this.phase.isPlaying || this.view.dragMoved) return;
        if (!this.model) return;
        // HUD 按钮不经过 `HexClick` 路由，兵营面板在这里收。
        this.view.hideBarracksInfo();
        const result = this.model.toggleMonsterFocusResult(hexId);
        const key = result.reason ?? result.kind;
        if (!key) return;
        this.showMonsterFocusToast(key);
        if (result.kind) this.render();
    }

    private showMonsterFocusToast(key: keyof typeof ZC_MONSTER_FOCUS_TOAST): void {
        const now = this.model?.snapshot.elapsedSeconds ?? 0;
        const last = this.lastMonsterFocusToast;
        if (last && last.key === key && now - last.at < MONSTER_FOCUS_TOAST_REPEAT_SECONDS) return;
        this.lastMonsterFocusToast = { key, at: now };
        // 走注入而不是直接 import `common/Toast`：`Toast` 顶层 `import 'cc'`，
        // application 的运行期依赖图必须保持 cc-free。装配在 `BattleComposition.createRuntimeServices`。
        this.services.toast?.(ZC_MONSTER_FOCUS_TOAST[key]);
    }
    /** 点击兵营装配并展示兵营信息；返回 `true` 表示这一下被面板消费（中立营没有归属卡组，不弹）。*/
    private openBarracksInfoFor(hexId: number): boolean {
        const model = this.model;
        const entry = this.entry;
        if (!model || !entry || !this.phase.isPlaying) return false;
        const hex = model.snapshot.hexes[hexId];
        if (!hex || hex.building !== ZCBuildingType.Barracks || !hex.cardId || hex.owner === 'neutral') return false;
        const owner = hex.owner as ZCOwner;
        const config = entry.matchConfig;
        const deck = config.ownerDecks?.[owner] ?? (owner === ZCOwner.Player ? config.playerDeck : config.enemyDeck);
        const card = deck.find(item => item.id === hex.cardId) ?? findCatalogCard(hex.cardId);
        if (!card) return false;
        //  兵营卡必须指向兵种；纯建筑卡或配置缺失时不开面板，也不让异常打断点击链路。
        if (card.unitId == null) return false;
        const heroLevel = entry.heroLevels?.find(([seat]) => seat === owner)?.[1][card.id] ?? 1;
        let definition: ZCUnitDefinition;
        try {
            definition = model.definitionForUnit(String(card.unitId));
        } catch {
            return false;
        }
        this.view.showBarracksInfo(buildZCBarracksInfo(card, definition, heroLevel, entry.resources.cardLevels));
        return true;
    }
    private onHexClick(hexId: number): void {
        if (this.phase.isSettled || this.view.dragMoved) return;
        if (this.selection) {
            const result = this.selection.select(ZCOwner.Player, hexId);
            if (!result.ok) this.view.flashSpawn(result.message);
            this.renderSpawn(); return;
        }
        const model = this.model;
        // 兵营点击只弹信息面板，不参与开发 / 集火判定。
        if (model && this.openBarracksInfoFor(hexId)) return;
        if (model) this.view.hideBarracksInfo();
        // 点整只野怪等同点集火按钮；走 `onMonsterFocus`，冷却 / 拖拽 / 结算态守卫都在那里。
        if (model && model.isMonsterFocusHex(hexId)) { this.onMonsterFocus(hexId); return; }
        if (model && model.isTowerBuildHex(hexId)) {
            const result = model.buildTowerHex(hexId);
            if (result.reason === ZCActionFailureReason.InsufficientGold) {
                this.view.flashInsufficientGold();
            } else if (!result.ok) {
                if (result.message) EventMgr.instance.emit(ZC_BATTLE_EVENTS.SHOW_TIP, { message: result.message });
            } else if (this.services.audio?.playSound) {
                this.services.audio.playSound(battleDrawSoundOf(undefined));
            }
            this.render();
            return;
        }
        if (model && model.canPlayerDevelop(hexId)) {
            const result = model.developHex(hexId);
            if (result.reason === ZCActionFailureReason.InsufficientGold) {
                this.view.flashInsufficientGold();
            } else if (result.ok && this.services.audio?.playSound) {
                // 只在开发真的落地那一拍响：不可开发的格、金币不足都静默（后者已有金栏闪红）。
                // 品阶取 `result.cardRarity`：抽空时为 `undefined`，抽到卡但建不上时仍有值，
                // 音效按「抽到什么」走，不按「建没建成」走。
                this.services.audio.playSound(battleDrawSoundOf(result.cardRarity));
            }
            this.render();
        }
    }
    private onSpawnConfirm(): void {
        if (!this.selection) return;
        const result = this.selection.confirm(ZCOwner.Player);
        if (!result.ok) this.view.flashSpawn(result.message);
        this.renderSpawn();
        if (this.selection.snapshot.finished) this.finishSpawnSelection();
    }
    private onSpawnToggleHints(): void { this.hints = !this.hints; this.renderSpawn(); }
    private onUseArtifact(): void {
        if (!this.model || !this.phase.isPlaying) return;
        const result = this.model.useArtifact();
        // 只有真正放出去才播全屏水浪；冷却中 / 没充满时吐司已说明原因，再播会读成技能生效。
        if (result.ok) this.view.playArtifactWater?.();
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.SHOW_TIP, { message: result.message });
        this.render();
    }
    private onDebugDrawCard(intent: IZCDebugDrawCardIntent): void {
        const result = this.model ? this.model.setDebugDrawCard(intent.cardId, intent.count) : { message: '请先完成出生点选择' };
        EventMgr.instance.emit(ZCGameUiEvent.DebugDrawCardResult, { message: result.message });
    }
    private onDebugAddGold(amount: number): void {
        const result = this.model ? this.model.addDebugGold(amount) : { ok: false, message: '请先完成出生点选择' };
        if (result.ok) this.render();
        EventMgr.instance.emit(ZCGameUiEvent.DebugAddGoldResult, { message: result.message });
    }
    /** 投降：一次确认后结算；取消 / 点空白直接返回，`retreating` 挡住连点。*/
    private async onRetreat(): Promise<void> {
        if (!this.phase.isPlaying || this.retreating) return;
        this.retreating = true;
        try {
            if (!await this.services.dialogs.confirm(RETREAT_CONFIRM)) return;
            if (this.isDisposed || !this.phase.isPlaying) return;
            this.openSettlement(true);
        } catch (error) {
            if (!this.isDisposed) this.services.failed(error);
        } finally {
            this.retreating = false;
        }
    }
    private onResetCamera(): void { this.view.resetCamera(); }
    private onSettlementConfirm(): void { this.settlement.confirm(); }
    private onReturnToMain(): void { EventMgr.instance.emit(ZC_BATTLE_EVENTS.RETURN_TO_MAIN); }
    private openSettlement(retreated: boolean): void {
        const model = this.model, entry = this.entry;
        if (!model || !entry || this.phase.isSettled) return;
        if (!retreated && model.snapshot.status === ZCGameStatus.Playing) return;
        if (!this.phase.openSettlement()) return;
        this.damageOpening = false;
        this.damageActive = false;
        this.services.dialogs.cancel();
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.POPUP_COMMAND, { kind: ZCBattlePopupCommand.CloseRuntimePopups });
        const stats = model.damageStats, unitIds = new Map(entry.seatUnitIds ?? []);
        // ≥3 人局结算先过排行榜。席位与档案和 HUD 的「排行榜」按钮同源，
        // `finished=true` 时不再出现「比赛中…」态。
        const profiles = new Map(entry.seatProfiles);
        const rankSeats = model.owners.length >= 3
            ? buildRankSeats(model.owners, owner => model.territoryCountOf(owner), profiles, true)
            : [];
        this.settlement.start({
            localVictory: !retreated && model.snapshot.status === ZCGameStatus.Victory, elapsedSeconds: model.snapshot.elapsedSeconds,
            commands: model.frameEvents.map(event => ({ frameId: event.frameId, unitId: unitIds.get(event.owner) ?? 0, op: event.op, params: event.params })),
            statistics: buildDamageStatistics(model.owners.map(owner => ({ unitId: unitIds.get(owner) ?? 0, harm: stats[owner].dealt }))),
            // 入口声明的 battleType 优先（宝箱栏 1002 / PVP 1001）；只给 slgBattleType 的老入口与领地 PVE 各留退路。
            battleType: entry.battleType ?? entry.slgBattleType ?? (entry.pveContext ? ZC_BATTLE_TYPE_CHAPTER : null),
            rank: rankSeats.length >= 3 ? { seats: rankSeats, profiles } : null,
            // MVP：本机玩家自己阵容里输出最高的卡（骨骼模型 + 卡名 + 输出/承伤占比）。
            mvp: this.settlementMvp(),
            units: this.damageUnits(),
            // 「查看完整队伍」的敌方玩家顺序：名次高的在前，名次并列时先被拆光的在前。
            seats: { ...this.damageSeats(), enemyOrder: this.settlementEnemyOrder(rankSeats) },
        });
    }
    private async onOpenGuide(): Promise<void> {
        const entry = this.entry;
        if (!entry || !this.model || this.phase.isSettled || this.guideOpening) return;
        this.guideOpening = true;
        try {
            const content = await entry.resources.loadGuide();
            if (this.isDisposed || this.phase.isSettled) return;
            EventMgr.instance.emit(ZC_BATTLE_EVENTS.POPUP_COMMAND, {
                kind: ZCBattlePopupCommand.OpenGuide,
                content,
            });
        } catch (error) {
            if (!this.isDisposed) this.services.failed(error);
        } finally {
            this.guideOpening = false;
        }
    }
    /** 打开实时伤害统计面板；未就绪 / 已结算 / 在途或已展开时忽略，打开后由 onFrame 按 0.15s 推流。*/
    private onOpenDamage(): void {
        if (!this.model || !this.entry || this.phase.isSettled || this.damageOpening || this.damageActive) {
            return;
        }
        const units = this.damageUnits();
        const seats = this.damageSeats();
        this.damageOpening = true;
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.POPUP_COMMAND, {
            kind: ZCBattlePopupCommand.OpenDamage,
            phase: 'runtime',
            units,
            seats,
        });
    }
    private onDamagePopupState({ phase, open }: IZCBattleDamagePopupState): void {
        if (phase !== ZCBattlePopupPhase.Runtime) return;
        this.damageOpening = false;
        this.damageActive = open && !this.phase.isSettled;
        if (this.damageActive) {
            this.refreshDamageStats();
        }
    }
    /**
     * 本局结算 MVP：**本机玩家自己阵容里**输出最高的那张卡（输了也评自己的输出王，与胜方无关）。
     *
     * 名称 / 骨骼模型 / 原始尺寸取本局生效的 `ZCUnitDefinition`；等级来自 `entry.heroLevels`
     * （本地局没有时不显示等级行）。玩家翻出了牌但一张都没造成伤害时，用**翻出的牌**站台
     * （多张按品阶 → 等级 → 兵种 id 降序挑）；连牌都没翻才用阵容第一张卡兜底。
     * 选人规则在 `buildSettlementMvp`，这里只做卡片行翻译。
    */
    private settlementMvp(): IZCSettlementMvp | null {
        const model = this.model, entry = this.entry;
        if (!model || !entry) return null;
        const levels = new Map(entry.heroLevels ?? []);
        const config = entry.matchConfig;
        const deckOf = (owner: ZCOwner): readonly ZCDeckCard[] => config.ownerDecks?.[owner]
            ?? (owner === ZCOwner.Player ? config.playerDeck : config.enemyDeck);
        const translate = (
            owner: ZCOwner, unitId: string, cardId: string, damage: number, damageTaken: number,
        ): IZCSettlementMvpCard => {
            const definition = model.effectiveDefinitionForUnit(owner, unitId);
            const deckCard = deckOf(owner).find(item => item.id === cardId) ?? findCatalogCard(cardId);
            return {
                owner, unitId, cardId,
                name: definition.name,
                prefabPath: definition.prefabPath,
                // 立绘位用收敛过的 `gameEndPrefabSize`：`prefabSize` 含补画布的虚大部分，
                // 直接搬会成倍放大，把立绘框撑爆。
                prefabSize: definition.gameEndPrefabSize,
                // 品阶只服务「无战绩并列筛选」：席位卡池优先，其次卡目录，查不到按最低。
                rarity: deckCard?.rarity ?? definition.rarity ?? ZCCardRarity.Green,
                damage, damageTaken,
                level: levels.get(owner)?.[unitId] ?? 0,
            };
        };
        const cards: IZCSettlementMvpCard[] = model.damageCards.map(card => (
            translate(card.owner, card.unitId, card.cardId, card.damage, card.damageTaken)
        ));
        // 翻出来但全场 0 伤害的牌不进账本（桶只在出伤/承伤时建）⇒ 补一行 0 数据，
        // 让它能候选；补的伤害/承伤都是 0，不动百分比分母。
        const counted = new Set(model.damageCards.map(card => `${card.owner}:${card.cardId}`));
        for (const card of model.playedCards) {
            if (card.owner !== ZCOwner.Player || !card.unitId) continue;
            if (counted.has(`${card.owner}:${card.cardId}`)) continue;
            cards.push(translate(card.owner, card.unitId, card.cardId, 0, 0));
        }
        return buildSettlementMvp(cards, this.settlementMvpFallbackCard());
    }

    /**
     * MVP 兜底卡：玩家一张卡都没翻（逐卡统计里没有自己这一席）时站台用的**阵容第一张卡**。
     *
     * 取第一张有 `unitId` 的卡 —— 纯建筑卡没有骨骼模型，站上去只会是个空框；
     * 实在一张兵卡都没配才退回 `deck[0]`（只出名字，`prefabPath` 留空由页面收起立绘位）。
     */
    private settlementMvpFallbackCard(): IZCSettlementMvpCard | null {
        const model = this.model, entry = this.entry;
        if (!model || !entry) return null;
        const config = entry.matchConfig;
        const deck = config.ownerDecks?.[ZCOwner.Player] ?? config.playerDeck;
        const deckCard = deck.find(card => !!card.unitId) ?? deck[0];
        if (!deckCard) return null;
        const unitId = deckCard.unitId ? String(deckCard.unitId) : '';
        const definition = unitId ? model.effectiveDefinitionForUnit(ZCOwner.Player, unitId) : null;
        return {
            owner: ZCOwner.Player,
            unitId,
            cardId: deckCard.id,
            name: definition?.name || deckCard.name || deckCard.id,
            prefabPath: definition?.prefabPath ?? '',
            // 与逐卡统计同口径：立绘位按收敛过的 `gameEndPrefabSize` 摆。
            prefabSize: definition?.gameEndPrefabSize ?? deckCard.prefabSize,
            rarity: deckCard.rarity ?? definition?.rarity ?? ZCCardRarity.Green,
            damage: 0, damageTaken: 0,
            level: new Map(entry.heroLevels ?? []).get(ZCOwner.Player)?.[deckCard.id] ?? 0,
        };
    }
    /**
     * 本局逐单位（卡）战斗数据：`damageCards` + 阵容里还没出伤害的卡 → 可展示行。
     *
     * `damageCards` 只合并同一张卡的多只兵，不同席位各占一行；头像取席位卡池的 `headIcon`，
     * 查不到再回本地目录。阵容里还没出现的卡按 0 补进来并带 `deckOrder`，让面板先按阵容序排
     * （排序规则在 `compareDamageStatsRows`）；补进来的行 `unitId` 留空，它还没上场。
     */
    private damageUnits(): readonly IZCDamageStatsUnit[] {
        const model = this.model, entry = this.entry;
        if (!model || !entry) return [];
        const config = entry.matchConfig;
        const decks = new Map<ZCOwner, readonly ZCDeckCard[]>();
        const deckOf = (owner: ZCOwner): readonly ZCDeckCard[] => {
            let deck = decks.get(owner);
            if (!deck) {
                deck = config.ownerDecks?.[owner]
                    ?? (owner === ZCOwner.Player ? config.playerDeck : config.enemyDeck);
                decks.set(owner, deck);
            }
            return deck;
        };
        const rows: IZCDamageStatsUnit[] = [];
        // 同一张卡在 `damageCards` 里已经占了一行，补阵容时按 `owner:cardId` 去重。
        const counted = new Set<string>();
        for (const card of model.damageCards) {
            const deck = deckOf(card.owner);
            const deckCard = deck.find(entryCard => entryCard.id === card.cardId) ?? findCatalogCard(card.cardId);
            const definition = model.effectiveDefinitionForUnit(card.owner, card.unitId);
            counted.add(`${card.owner}:${card.cardId}`);
            rows.push({
                owner: card.owner, unitId: card.unitId, cardId: card.cardId,
                name: definition.name || deckCard?.name || card.cardId,
                // 头像 / 品级优先取席位卡池或卡目录；只有单位没有卡的行回落到单位定义，否则会留空头像。
                iconKey: deckCard?.headIcon ?? definition.headIcon ?? '',
                rarity: deckCard?.rarity ?? definition.rarity ?? ZCCardRarity.Green,
                damage: card.damage, damageTaken: card.damageTaken,
                deckOrder: deck.findIndex(entryCard => entryCard.id === card.cardId),
            });
        }
        for (const owner of model.owners) {
            deckOf(owner).forEach((deckCard, index) => {
                if (!deckCard.unitId) return;
                if (counted.has(`${owner}:${deckCard.id}`)) return;
                rows.push({
                    owner, unitId: '', cardId: deckCard.id,
                    name: deckCard.name || deckCard.id,
                    iconKey: deckCard.headIcon ?? '',
                    rarity: deckCard.rarity,
                    damage: 0, damageTaken: 0, deckOrder: index,
                });
            });
        }
        return rows;
    }
    /** 统计弹窗的席位上下文；与排行榜 / HUD 共用 `entry.seatProfiles`，席位序以 `model.owners` 为准。*/
    private damageSeats(): IZCDamageStatsSeats {
        const model = this.model, entry = this.entry;
        if (!model || !entry) return { owners: [], profiles: new Map() };
        return { owners: model.owners, profiles: new Map(entry.seatProfiles) };
    }
    /**
     * 结算期「查看完整队伍」的敌方玩家展示顺序。
     *
     * 名次取结算前那份排行榜（≥3 人局才有，2 人局只有 1 个敌方、排不排都一样）；
     * 名次并列时按 `defeatedOrder`（先被拆光的在前）。没有名次表就返回 `undefined`，
     * 面板退回席位序 —— 运行期实时统计也走这条，比赛中还没有「最终名次」。
     */
    private settlementEnemyOrder(rankSeats: readonly IRankSeat[]): readonly ZCOwner[] | undefined {
        const model = this.model;
        if (!model || !rankSeats.length) return undefined;
        const ranks = new Map(rankSeats.map(seat => [seat.owner, seat.rank] as const));
        return buildEnemySeatOrder(
            model.owners.filter(owner => owner !== ZCOwner.Player), ranks, model.defeatedOrder);
    }
    private refreshDamageStats(): void {
        if (!this.damageActive) return;
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.POPUP_COMMAND, {
            kind: ZCBattlePopupCommand.RefreshDamage,
            units: this.damageUnits(),
        });
    }
    private onOpenRank(): void {
        const model = this.model, entry = this.entry;
        if (!model || !entry || this.phase.isSettled) return;
        const profiles = new Map(entry.seatProfiles);
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.POPUP_COMMAND, {
            kind: ZCBattlePopupCommand.OpenRank,
            seats: buildRankSeats(model.owners, owner => model.territoryCountOf(owner), profiles, model.snapshot.status !== ZCGameStatus.Playing),
            profiles,
        });
    }
    dispose(): void {
        this.phase.leave();
        this.releaseInputs();
        this.cancelTutorialWait();
        this.stopShowcase = null;
        this.damageOpening = false;
        this.damageActive = false;
        this.guideClockHold = false;
        this.pendingUnitArt.clear();
        this.loadedUnitArt.clear();
        this.pendingEffectArt.clear();
        this.loadedEffectArt.clear();
        this.battleAudio.reset();
        this.model = null;
        this.selection = null;
        this.entry = null;
        try {
            this.services.dialogs.cancel();
        } finally {
            try {
                this.settlement.dispose();
            } finally {
                try {
                    EventMgr.instance.emit(ZC_BATTLE_EVENTS.POPUP_COMMAND, { kind: ZCBattlePopupCommand.CloseRuntimePopups });
                } finally {
                    super.dispose();
                }
            }
        }
    }
}
