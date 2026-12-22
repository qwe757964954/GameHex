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
import { ZCGameUiEvent, type IZCDebugDrawCardIntent } from './ZCGameHudEvents';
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

const RETREAT_CONFIRM = {
    content: '你确定放弃当前对局，提前退出嘛？', sureText: COMMON_TEXTS.sure, cancelText: COMMON_TEXTS.cancel,
} as const;

const MONSTER_FOCUS_TOAST_REPEAT_SECONDS = 1;

export const GUIDE_TUTORIAL_LEVEL_ID = 10001;

const GUIDE_TUTORIAL_WAIT_SECONDS = 6;

export function battleDrawSoundOf(rarity: ZCCardRarity | undefined): string {
    if (!rarity) return GAME_AUDIO.drawEmpty;
    if (rarity === ZCCardRarity.Gold) return GAME_AUDIO.drawGold;
    if (rarity === ZCCardRarity.Purple) return GAME_AUDIO.drawPurple;

    return GAME_AUDIO.drawGreenBlue;
}

export class ZCBattleRuntimeController extends ControllerBase {
    private model: ZCGameModel | null = null;
    private selection: ZCSpawnSelection | null = null;
    private entry: IZCGameEntry | null = null;
    private random: () => number = Math.random;
    private renderClock = 0;
    private readonly battleAudio = new ZCBattleAudio();
    private readonly audioSourceOf = (id: number) => this.model?.attackInfoForUnit(id);
    private stopShowcase: (() => void) | null = null;

    private retreating = false;
    private damageActive = false;
    private damageOpening = false;
    private guideOpening = false;

    private guideClockHold = false;

    private tutorialCameraState: 'idle' | 'overview' | 'released' = 'idle';

    private tutorialWaitCancel: (() => void) | null = null;

    private claimableHighlightOn = false;
    private readonly pendingUnitArt = new Set<string>();
    private readonly loadedUnitArt = new Set<string>();

    private readonly pendingEffectArt = new Map<string, Promise<void>>();
    private readonly loadedEffectArt = new Set<string>();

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

        if (this.tutorialCameraState === 'overview' && !this.selection) this.view.setTutorialCamera?.('overview');
        if (this.selection) this.renderSpawn(); else this.render();
    }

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
        this.listen(ZCGameUiEvent.MapBlankClick, this.onMapBlankClick);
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
        this.listen(ZC_BATTLE_EVENTS.DAMAGE_POPUP_STATE, this.onDamagePopupState);

        this.listen(GuideEvent.Output, this.onGuideOutput);
    }

    private onGuideOutput(output: GuideOutputEvent): void {
        if (output.kind !== GuideOutput.Render) return;
        const state = output.state;
        this.guideClockHold = !state.finished && isGuideBattleTutorialStep(state.stepId);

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

        if (!this.guideClockHold) model.tick(dt);
        const frame = model.createRenderFrame(), events = model.drainPresentationEvents();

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
    private renderSpawn(): void { if (this.selection) this.view.renderSpawnSelection(this.selection); }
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
            const [prefab] = await Promise.all([
                this.services.art.loadUnitPrefab(definition.prefabPath),
                this.entry.resources.loadFactionSkeletons?.(definition.prefabPath),
            ]);
            if (this.isDisposed || !prefab) return;
            this.loadedUnitArt.add(unitId);
            this.view.applyUnitPrefab(unitId, prefab);
        } catch (error) { if (!this.isDisposed) this.services.failed(error); }
        finally { this.pendingUnitArt.delete(unitId); }
    }

    private onRequestEffectArt(path: string): void {
        if (!path) return;
        if (this.loadedEffectArt.has(path) || this.pendingEffectArt.has(path)) return;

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

    private onMonsterFocus(hexId: number): void {
        if (!this.phase.isPlaying || this.view.dragMoved) return;
        if (!this.model) return;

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

        this.services.feedback?.toast(ZC_MONSTER_FOCUS_TOAST[key]);
    }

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

    private onMapBlankClick(): void {
        if (!this.phase.isPlaying || this.view.dragMoved) return;
        this.view.hideBarracksInfo();
    }
    private onHexClick(hexId: number): void {
        if (this.phase.isSettled || this.view.dragMoved) return;
        if (this.selection) {
            const result = this.selection.select(ZCOwner.Player, hexId);
            if (!result.ok) this.view.flashSpawn(result.message);
            this.renderSpawn(); return;
        }
        const model = this.model;

        if (model && this.openBarracksInfoFor(hexId)) return;
        if (model) this.view.hideBarracksInfo();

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
    private onUseArtifact(): void {
        if (!this.model || !this.phase.isPlaying) return;
        const result = this.model.useArtifact();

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

        const profiles = new Map(entry.seatProfiles);
        const rankSeats = !entry.rallyBattle && model.owners.length >= 3
            ? buildRankSeats(model.owners, owner => model.territoryCountOf(owner), profiles, true)
            : [];
        this.settlement.start({
            localVictory: !retreated && model.snapshot.status === ZCGameStatus.Victory, elapsedSeconds: model.snapshot.elapsedSeconds,
            commands: model.frameEvents.map(event => ({ frameId: event.frameId, unitId: unitIds.get(event.owner) ?? 0, op: event.op, params: event.params })),
            statistics: buildDamageStatistics(model.owners.map(owner => ({ unitId: unitIds.get(owner) ?? 0, harm: stats[owner].dealt }))),

            battleType: entry.battleType ?? entry.slgBattleType ?? (entry.pveContext ? ZC_BATTLE_TYPE_CHAPTER : null),
            rallyBattle: entry.rallyBattle === true,
            rank: rankSeats.length >= 3 ? { seats: rankSeats, profiles } : null,

            mvp: this.settlementMvp(),
            units: this.damageUnits(),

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

                prefabSize: definition.gameEndPrefabSize,

                rarity: deckCard?.rarity ?? definition.rarity ?? ZCCardRarity.Green,
                damage, damageTaken,
                level: levels.get(owner)?.[unitId] ?? 0,
            };
        };
        const cards: IZCSettlementMvpCard[] = model.damageCards.map(card => (
            translate(card.owner, card.unitId, card.cardId, card.damage, card.damageTaken)
        ));

        const counted = new Set(model.damageCards.map(card => `${card.owner}:${card.cardId}`));
        for (const card of model.playedCards) {
            if (card.owner !== ZCOwner.Player || !card.unitId) continue;
            if (counted.has(`${card.owner}:${card.cardId}`)) continue;
            cards.push(translate(card.owner, card.unitId, card.cardId, 0, 0));
        }
        return buildSettlementMvp(cards, this.settlementMvpFallbackCard());
    }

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

            prefabSize: definition?.gameEndPrefabSize ?? deckCard.prefabSize,
            rarity: deckCard.rarity ?? definition?.rarity ?? ZCCardRarity.Green,
            damage: 0, damageTaken: 0,
            level: new Map(entry.heroLevels ?? []).get(ZCOwner.Player)?.[deckCard.id] ?? 0,
        };
    }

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

        const counted = new Set<string>();
        for (const card of model.damageCards) {
            const deck = deckOf(card.owner);
            const deckCard = deck.find(entryCard => entryCard.id === card.cardId) ?? findCatalogCard(card.cardId);
            const definition = model.effectiveDefinitionForUnit(card.owner, card.unitId);
            counted.add(`${card.owner}:${card.cardId}`);
            rows.push({
                owner: card.owner, unitId: card.unitId, cardId: card.cardId,
                name: definition.name || deckCard?.name || card.cardId,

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

    private damageSeats(): IZCDamageStatsSeats {
        const model = this.model, entry = this.entry;
        if (!model || !entry) return { owners: [], profiles: new Map() };
        return { owners: model.owners, profiles: new Map(entry.seatProfiles) };
    }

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
