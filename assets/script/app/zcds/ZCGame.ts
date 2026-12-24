import { ZCDC_LOG_DIAGNOSTICS, ZCDC_LOG_WARNINGS } from './ZCDCLogSwitch';
import {
    _decorator,
    Component,
    Director,
    director,
    instantiate,
    Node,
    Prefab,
    SpriteFrame,
    Vec3,
    Widget,
} from 'cc';
import type { IZCGamePreparedResources } from './application/ZCGamePreparedResources';
import type { IZCGameEntry } from './application/ZCGameEntry';
import { getEnemyDeck, getPlayerDeck, type ZCDeckCard, type ZCUnitId } from './model/ZCCombatCatalog';
import { setZCIceSlamFrames } from './view/ZCIceSlamFrames';
import { setZCWarriorQiFrames } from './view/ZCWarriorQiFrames';
import { ZCGameHUDView } from './view/ZCGameHUDView';
import { EventMgr } from '../../framework/event/EventMgr';
import type { IZCBattleRenderModel, IZCBattlePresentationArt, IZCBattleView } from './application/ZCBattleRuntimeContract';
import { ZCGameRenderWorld } from './view/ZCGameRenderWorld';
import type { ZCGameRenderFrame, ZCBattlePresentationEvents } from './model/ZCGameRenderFrame';
import { buildDecorPlacements, buildPlayerHomeFocus } from './view/ZCGameViewUtil';
import { type IRankSeatProfile } from './model/ZCRankBoard';

import { ZC_OWNER_ORDER, resolveZCMapZoom, ZCOwner, ZCCityMode } from './model/ZCMapConfig';
import type { ZCMatchConfig, ZCMatchMap } from './model/ZCMatchConfig';
import type { ZCSpawnSelection } from './model/ZCSpawnSelection';
import { ZCSpawnSelectionView } from './view/ZCSpawnSelectionView';
import { ZCHudBossPanel } from './view/ZCHudBossPanel';
import { HeadArt } from '../HeadArt';
import { SKILL_ICON_ART_ROOT, artKey, spriteFramePathOf } from '../ArtPaths';
import type { IControllerResources } from '../../framework/controller/ControllerBase';
import { bundleForPath } from '../../core/asset/BundleCatalog';
import { ZC_BATTLE_FX_PATHS, ZC_BATTLE_SHELL_PATHS } from './model/ZCGameResourcePlan';
import { ZCBarracksInfoView } from './view/ZCBarracksInfoView';
import type { IZCBarracksInfoPresentation } from './model/ZCBarracksInfo';
import {
    createZCUISpineBannerNode,
    destroyZCUISpineBanner,
    isZCUISpineBannerAlive,
    type IZCUISpineBannerNode,
} from './view/ZCUISpineBannerFx';
import { zcOutcomeAnimationOf, zcOutcomeEffectSeconds, ZC_OUTCOME_EFFECT_CENTER_OFFSET_Y } from './view/ZCSettlementOutcomeStyle';
import { ZC_BATTLE_EVENTS } from './application/ZCBattleEvents';
import { createIconLoader, type IIconLoader } from '../common/SpriteFrameCache';
import { ZCGameStatus } from './model/ZCGameTypes';

const { ccclass } = _decorator;

export const MAP_DIRECTORY = 'config/maps';

export type { IZCGamePreparedResources } from './application/ZCGamePreparedResources';

export type { IZCGameEntry } from './application/ZCGameEntry';

function resolveOwnerDeck(config: ZCMatchConfig, owner: ZCOwner): readonly ZCDeckCard[] {
    const custom = config.ownerDecks ? config.ownerDecks[owner] : undefined;
    return custom ?? (owner === ZCOwner.Player ? config.playerDeck : config.enemyDeck);
}

@ccclass('ZCGame')
export class ZCGame extends Component implements IZCBattleView {
    get dragMoved(): boolean {
        return this.hudView.dragMoved;
    }

    resetCamera(): void {
        this.hudView.resetCamera();
    }

    setTutorialCamera(mode: 'overview' | 'release'): void {
        this.hudView.setTutorialCamera(mode);
    }

    setClaimableTileHighlight(on: boolean): void {
        this.renderWorld.setClaimableTileHighlight(on);
    }

    showBarracksInfo(info: IZCBarracksInfoPresentation): void {
        this.barracksInfoPending = info;
        this.barracksInfoCurrent = info;
        const view = this.barracksInfoView;
        if (!view) return;
        view.show(info, this.legendCardArtFrames.get(info.cardId) ?? null, this.barracksSkillIcons(info));

        void this.loadBarracksSkillIcons(info).then((icons) => {
            if (this.leaving || this.barracksInfoCurrent !== info) return;
            this.barracksInfoView?.show(info, this.legendCardArtFrames.get(info.cardId) ?? null, icons);
        });
    }

    hideBarracksInfo(): void {
        this.barracksInfoPending = null;
        this.barracksInfoCurrent = null;
        this.barracksInfoView?.hide();
    }

    private barracksSkillIcons(info: IZCBarracksInfoPresentation): (SpriteFrame | null)[] {
        return info.skills.map(skill => (skill.empty ? null : this.skillIconFrames.get(skill.name) ?? null));
    }

    private async loadBarracksSkillIcons(info: IZCBarracksInfoPresentation): Promise<(SpriteFrame | null)[]> {
        const names = new Set<string>();
        for (const skill of info.skills) {
            if (!skill.empty && skill.name && !this.skillIconFrames.has(skill.name)) names.add(skill.name);
        }
        await Promise.all(Array.from(names).map(async (name) => {
            const path = spriteFramePathOf(artKey(SKILL_ICON_ART_ROOT, name));
            const frame = await this.artResources.assets.load(path, SpriteFrame, {
                scope: this.artResources.scope, bundle: bundleForPath(path),
            }).catch(() => null);
            if (frame) this.skillIconFrames.set(name, frame);
        }));
        return this.barracksSkillIcons(info);
    }

    flashSpawn(message: string): void {
        if (this.spawnSelectionView) {
            this.spawnSelectionView.flash(message);
        }
    }

    flashInsufficientGold(): void {
        this.hudView.flashInsufficientGold();
    }

    playArtifactWater(): void {
        this.hudView.playArtifactWater();
    }

    renderBattle(model: IZCBattleRenderModel, frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents, mode: 'all' | 'dynamic' | 'static'): void {
        if (mode !== 'dynamic') {
            this.hudView.render(model);
            this.renderBossPanel(model);
        }
        if (mode === 'all') {
            this.renderWorld.render(frame, events);
        } else if (mode === 'dynamic') {
            this.renderWorld.renderDynamic(frame, events);
        } else {
            this.renderWorld.renderStatic(frame);
        }
    }

    advanceSettlementPresentation(model: IZCBattleRenderModel, frame: ZCGameRenderFrame, dt: number): boolean {
        if (!this.settlementHpSettled) {
            this.settlementHpSettled = true;
            this.bossPanel?.beginHpDrain();
            this.renderBossPanel(model);
        }
        if (this.bossPanel?.advanceHpDrain(dt)) return true;
        if (!this.beginVictorySweep(frame)) {
            return false;
        }

        this.playOutcomeEffect(frame);
        if (!this.hudView.settlementOverviewSettled) {
            this.hudView.startSettlementOverview();
            return true;
        }

        this.advanceOutcomeEffect(dt);
        return this.renderWorld.advanceVictorySweep(frame, dt);
    }

    private playOutcomeEffect(frame: ZCGameRenderFrame): void {
        if (this.outcomeEffect) return;
        const animation = zcOutcomeAnimationOf(frame.snapshot.status);
        if (!animation) return;
        const prefab = this.settlementOutcomePrefab;
        if (!prefab) return;
        const seconds = zcOutcomeEffectSeconds(this.renderWorld.victorySweepSeconds);
        if (!seconds) return;
        this.outcomeEffect = createZCUISpineBannerNode(prefab, animation, this.hudView.node, {
            name: 'SettlementOutcomeFx',
            durationSeconds: seconds,
            centerY: ZC_OUTCOME_EFFECT_CENTER_OFFSET_Y,
        });
        this.outcomeEffectSeconds = seconds;
        this.outcomeEffectElapsed = 0;
    }

    private advanceOutcomeEffect(dt: number): void {
        const effect = this.outcomeEffect;
        if (!effect) return;
        this.outcomeEffectElapsed += Math.max(0, dt);
        if (this.outcomeEffectElapsed < this.outcomeEffectSeconds && isZCUISpineBannerAlive(effect)) return;
        destroyZCUISpineBanner(effect);
        this.outcomeEffect = null;
    }

    startPlaying(model: IZCBattleRenderModel, config: ZCMatchConfig, selection: ZCSpawnSelection, frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {
        this.restoreSpawnConfirmButton();
        this.spawnSelectionView?.node.destroy();
        this.spawnSelectionView = null;
        this.hudView.setMapFocus(buildPlayerHomeFocus(config.map));
        const zoom = resolveZCMapZoom(config.map);
        this.hudView.setMapZoomRange(zoom.min, zoom.max);
        this.hudView.setSpawnSelectionMode(false);
        this.renderWorld.syncResolvedResources(config.map.resolvedResources ?? []);
        this.renderWorld.setWallSkins(config.ownerWallIds);
        this.renderWorld.setCaptainSkins(config.ownerCaptains);

        this.renderWorld.render(frame, events);
        this.renderWorld.startTerritoryClaimWave(frame, selection);
    }
    private presentationResources: IControllerResources | null = null;
    private get artResources(): IControllerResources {
        if (!this.presentationResources) {
            throw new Error('对局显示资源尚未注入');
        }
        return this.presentationResources;
    }
    private iconLoader: IIconLoader | null = null;

    private get loadIcon(): IIconLoader {
        return this.iconLoader ??= createIconLoader(this.artResources.assets, this.artResources.scope);
    }

    private async loadHeadFrame(avatarId: string): Promise<SpriteFrame | null> {
        const resolver = await HeadArt.loadHeadArtResolver(this.artResources.configs);
        if (this.leaving) return null;
        return HeadArt.loadHeadFrame(avatarId, this.loadIcon, resolver);
    }

    private async loadHeadIconFrame(icon: string): Promise<SpriteFrame | null> {
        const resolver = await HeadArt.loadIconArtResolver(this.artResources.configs);
        if (this.leaving) return null;
        return HeadArt.loadHeadIconFrame(icon, this.loadIcon, resolver);
    }

    private loadBattlePrefab(path: string, label: string, assign: (prefab: Prefab) => void): void {
        if (!path) return;
        void this.artResources.assets.load(path, Prefab, {
            scope: this.artResources.scope, bundle: bundleForPath(path),
        }).then((prefab) => {
            if (this.leaving) return;
            assign(prefab);
        }).catch((error) => {
            if (ZCDC_LOG_WARNINGS) console.warn(`[ZCGame] ${label}加载失败`, path, error);
        });
    }

    private loadSkillAnnouncePrefab(): void {
        this.loadBattlePrefab(ZC_BATTLE_FX_PATHS.skillAnnounce, '大招通报', (prefab) => {
            this.skillAnnouncePrefab = prefab;
        });
    }

    private loadBarracksInfo(): void {
        if (this.barracksInfoLoading || this.barracksInfoView) return;
        this.barracksInfoLoading = true;
        const path = ZC_BATTLE_SHELL_PATHS.barracksInfo;
        void this.artResources.assets.load(path, Prefab, {
            scope: this.artResources.scope, bundle: bundleForPath(path),
        }).then((prefab) => {
            this.barracksInfoLoading = false;
            if (this.leaving || !this.hudView) return;
            const node = instantiate(prefab);
            node.setParent(this.hudView.node);
            node.layer = this.hudView.node.layer;
            node.setPosition(0, 444, 0);
            const view = node.getComponent(ZCBarracksInfoView);
            if (!view) {
                node.destroy();
                if (ZCDC_LOG_WARNINGS) console.warn('[ZCGame] 兵营信息面板缺少 ZCBarracksInfoView', path);
                return;
            }
            this.barracksInfoView = view;
            view.hide();
            const pending = this.barracksInfoPending;
            if (pending) {
                this.barracksInfoPending = null;

                this.showBarracksInfo(pending);
            }
        }).catch((error) => {
            this.barracksInfoLoading = false;
            if (ZCDC_LOG_WARNINGS) console.warn('[ZCGame] 兵营信息面板加载失败', path, error);
        });
    }

    private loadSettlementOutcomePrefab(): void {
        this.loadBattlePrefab(ZC_BATTLE_FX_PATHS.settlementOutcome, '结算胜负特效', (prefab) => {
            this.settlementOutcomePrefab = prefab;
        });
    }

    private loadBattleStartBanner(): void {
        this.loadBattlePrefab(ZC_BATTLE_FX_PATHS.battleStartBanner, '开局对战特效', (prefab) => {
            if (!this.hudView) return;
            this.hudView.setBattleStartEffect(prefab);
        });
    }

    private loadBossWarningBanner(): void {
        if (!this.matchConfig?.pveDefence) return;
        this.loadBattlePrefab(ZC_BATTLE_FX_PATHS.bossWarningBanner, 'BOSS来袭预警特效', (prefab) => {
            if (!this.hudView) return;
            this.hudView.setBossWarningEffect(prefab);
        });
    }

    private isPlayerArtifactUsable(): boolean {
        const id = this.matchConfig?.playerArtifactId;
        if (id === undefined) return true;
        return id > 0;
    }

    private loadArtifactWaterFx(): void {
        this.loadBattlePrefab(ZC_BATTLE_FX_PATHS.artifactWaterFx, '神器水浪全屏特效', (prefab) => {
            if (!this.hudView) return;
            this.hudView.setArtifactWaterEffect(prefab);
        });
    }
    private matchConfig: ZCMatchConfig | null = null;
    private hudView!: ZCGameHUDView;
    private playerAvatars: Readonly<{ player: string; enemy: string }> | null = null;
    private seatProfiles: Map<ZCOwner, IRankSeatProfile> = new Map();
    private initialized = false;
    private stopped = false;
    private renderWorld!: ZCGameRenderWorld;
    private spawnSelectionView: ZCSpawnSelectionView | null = null;

    private spawnConfirmBorrow: {
        node: Node;
        parent: Node;
        index: number;
        position: Vec3;
        widget: Widget | null;
    } | null = null;
    private deferredAfterDraw: (() => void) | null = null;
    private preparedResources: IZCGamePreparedResources | null = null;

    private readonly legendCardArtFrames: Map<string, SpriteFrame> = new Map();

    private readonly legendRoleArtFrames = new Map<string, SpriteFrame>();

    private readonly legendPortraitFrames: Map<string, SpriteFrame> = new Map();

    private skillAnnouncePrefab: Prefab | null = null;

    private settlementOutcomePrefab: Prefab | null = null;

    private outcomeEffect: IZCUISpineBannerNode | null = null;

    private outcomeEffectSeconds = 0;
    private outcomeEffectElapsed = 0;

    private bossPanel: ZCHudBossPanel | null = null;

    private barracksInfoView: ZCBarracksInfoView | null = null;
    private barracksInfoPending: IZCBarracksInfoPresentation | null = null;
    private barracksInfoCurrent: IZCBarracksInfoPresentation | null = null;
    private barracksInfoLoading = false;

    private readonly skillIconFrames = new Map<string, SpriteFrame>();

    private settlementHpSettled = false;

    private readonly bossPortraits: Map<string, SpriteFrame> = new Map();
    private readonly bossNames: Map<string, string> = new Map();
    private get leaving(): boolean {
        return this.stopped || !this.isValid;
    }

    onLoad(): void {

    }
    initialize(entry: IZCGameEntry, resources: IControllerResources, model: IZCBattleRenderModel | null, selection: ZCSpawnSelection | null): void {
        if (this.initialized) throw new Error('ZCGame 已初始化');
        this.initialized = true;
        this.presentationResources = resources;
        this.matchConfig = entry.matchConfig;
        this.seatProfiles = new Map(entry.seatProfiles);
        this.playerAvatars = entry.playerAvatars;
        this.preparedResources = entry.resources;

        this.loadBattleStartBanner();
        try { this.createGame(entry.resources, model, selection); }
        catch (error) { this.shutdown(); throw error; }
    }

    private readonly framePayload: { dt: number } = { dt: 0 };

    update(dt: number): void {
        this.framePayload.dt = dt;

        this.bossPanel?.advance(dt);
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, this.framePayload);
    }

    private beginVictorySweep(frame: ZCGameRenderFrame): boolean {
        const status = frame.snapshot.status;
        if (status !== ZCGameStatus.Victory && status !== ZCGameStatus.Defeat) return false;

        const winner = frame.winner ?? (status === ZCGameStatus.Victory ? ZCOwner.Player : ZCOwner.Enemy);
        return this.renderWorld.startVictorySweep(frame, winner);
    }

    onDestroy(): void {
        this.shutdown();
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.RUNTIME_DESTROYED);
    }

    shutdown(): void {
        if (this.stopped) return;
        this.stopped = true;
        if (this.deferredAfterDraw) director.off(Director.EVENT_AFTER_DRAW, this.deferredAfterDraw);
        this.deferredAfterDraw = null;
        this.restoreSpawnConfirmButton();

        if (this.outcomeEffect) {
            destroyZCUISpineBanner(this.outcomeEffect);
            this.outcomeEffect = null;
        }
        this.outcomeEffectSeconds = 0;
        this.outcomeEffectElapsed = 0;
        if (this.spawnSelectionView) {
            this.spawnSelectionView.node.destroy();
            this.spawnSelectionView = null;
        }
        if (this.renderWorld) {
            this.renderWorld.clearVictorySweep();
            this.renderWorld.clearTerritoryClaimWave();
            this.renderWorld.destroy();
            this.renderWorld = null!;
        }
        if (this.hudView) {
            this.hudView.node.destroy();
            this.hudView = null!;
        }
        this.bossPanel = null;
        this.barracksInfoView = null;
        this.barracksInfoPending = null;
        this.barracksInfoCurrent = null;
        this.barracksInfoLoading = false;
        this.skillAnnouncePrefab = null;
        this.settlementOutcomePrefab = null;
        this.preparedResources = null;
        this.unitVisualPrefabs.clear();
        this.buildingFramesByCardId.clear();
        this.matchConfig = null;
        this.playerAvatars = null;
        this.seatProfiles.clear();
        this.legendCardArtFrames.clear();
        this.legendRoleArtFrames.clear();
        this.legendPortraitFrames.clear();
        this.bossPortraits.clear();
        this.presentationResources = null;
        this.iconLoader = null;
    }

    dispose(): void {
        try {
            this.shutdown();
        } finally {
            this.destroy();
        }
    }

    private loadLegendPortraits(): void {
        const sources: Array<readonly [ZCOwner, string]> = [];
        for (const owner of ZC_OWNER_ORDER) {
            const profile = this.seatProfiles.get(owner);
            if (profile && profile.headKey) {
                sources.push([owner, profile.headKey]);
            }
        }
        const avatars = this.playerAvatars;
        if (avatars) {
            if (!sources.some(([owner]) => owner === ZCOwner.Player)) sources.push([ZCOwner.Player, avatars.player]);
            if (!sources.some(([owner]) => owner === ZCOwner.Enemy)) sources.push([ZCOwner.Enemy, avatars.enemy]);
        }
        if (!sources.length) return;
        void Promise.all(sources.map(([, key]) => this.loadHeadFrame(key).catch(() => null)))
            .then((frames) => {
            if (this.leaving) return;
            let any = false;
            frames.forEach((frame, index) => {
                const source = sources[index];
                if (!frame || !source) return;
                this.legendPortraitFrames.set(source[0], frame);
                any = true;
            });
            if (!any) return;
            this.renderWorld.refreshLegendCardArt();
        });
    }

    private collectDecks(
        config: ZCMatchConfig | null,
        includePlayerCatalog: boolean,
    ): ReadonlyArray<readonly ZCDeckCard[]> {
        const decks: Array<readonly ZCDeckCard[]> = includePlayerCatalog
            ? [getPlayerDeck(), getEnemyDeck()]
            : [getEnemyDeck()];
        if (config) {
            for (const owner of ZC_OWNER_ORDER) decks.push(resolveOwnerDeck(config, owner));
        }
        return decks;
    }

    private loadLegendCardArt(): void {
        const cards = new Map<string, ZCDeckCard>();
        for (const deck of this.collectDecks(this.matchConfig, true)) {
            for (const card of deck) {
                cards.set(card.id, card);
            }
        }
        void Promise.all(Array.from(cards.values()).map(async (card) => {

            const frame = card.headIcon
                ? await this.loadHeadIconFrame(card.headIcon).catch(() => null)
                : null;
            return { cardId: card.id, frame };
        })).then((entries) => {

            if (this.leaving) return;

            for (const { cardId, frame } of entries) {
                if (frame) {
                    this.legendCardArtFrames.set(cardId, frame);
                    this.legendRoleArtFrames.set(cardId, frame);
                }
            }
            this.renderWorld.refreshLegendCardArt();

            const current = this.barracksInfoCurrent;
            if (current && this.barracksInfoView) {
                this.barracksInfoView.show(
                    current,
                    this.legendCardArtFrames.get(current.cardId) ?? null,
                    this.barracksSkillIcons(current),
                );
            }
        }).catch(error => { if (ZCDC_LOG_WARNINGS) console.warn('[ZCGame] 卡牌展示图预加载失败', error); });
    }

    private readonly unitVisualPrefabs = new Map<ZCUnitId, Prefab>();
    private readonly buildingFramesByCardId = new Map<string, SpriteFrame>();

    applyUnitPrefab(unitId: string, prefab: Prefab): void {
        this.unitVisualPrefabs.set(unitId, prefab);
    }

    applyEffectPrefab(path: string, prefab: Prefab): void {
        if (this.renderWorld) {
            this.renderWorld.applyEffectPrefab(path, prefab);
        }
    }

    private createGame(prepared: IZCGamePreparedResources, model: IZCBattleRenderModel | null, selection: ZCSpawnSelection | null): void {
        const entryMatchConfig = this.matchConfig;
        if (!entryMatchConfig) throw new Error('ZCGame.initialize 缺少本局配置快照');
        const setupConfig = entryMatchConfig;

        this.node.removeAllChildren();

        const hud = instantiate(prepared.hudPrefab);
        hud.setParent(this.node);
        hud.setPosition(Vec3.ZERO);

        this.hudView = hud.getComponent(ZCGameHUDView);
        this.hudView.setDefenceMode(!!setupConfig.pveDefence);
        this.hudView.setMap(setupConfig.map.hexes);

        this.hudView.setArtifactFrame(prepared.artifactIconFrame);

        this.hudView.setArtifactVisible(this.isPlayerArtifactUsable());

        this.hudView.setArtifactWaterFrames(prepared.artifactWaterFrames);

        this.hudView.setMapFocus(buildPlayerHomeFocus(setupConfig.map));

        const zoom = resolveZCMapZoom(setupConfig.map);
        this.hudView.setMapZoomRange(zoom.min, zoom.max);

        const selectingSpawn = (setupConfig.map.cityMode ?? ZCCityMode.Fixed) === 'select';
        this.hudView.initialize({ deferMapIntro: selectingSpawn });
        this.loadBarracksInfo();
        if (this.seatProfiles.size > 0) {

            this.hudView.setSeatProfiles(this.seatProfiles, (headKey) => this.loadHeadFrame(headKey));
        }

        const board = instantiate(prepared.boardPrefab);
        board.setParent(this.hudView.mapLayer);
        board.setPosition(Vec3.ZERO);

        const wallLayer = instantiate(prepared.wallLayerPrefab);
        wallLayer.name = 'PermanentWallLayer';
        wallLayer.layer = this.hudView.mapLayer.layer;
        wallLayer.setParent(this.hudView.mapLayer);
        wallLayer.setPosition(Vec3.ZERO);

        for (const [id, prefab] of prepared.unitVisualPrefabs) this.unitVisualPrefabs.set(id, prefab);
        for (const deck of this.collectDecks(setupConfig, true)) {
            for (const card of deck) {
                const frame = card.buildIcon ? prepared.buildingFrames.get(card.buildIcon) : null;
                if (frame) this.buildingFramesByCardId.set(card.id, frame);
            }
        }
        const presentationArt: IZCBattlePresentationArt = {
            unitVisualPrefabs: this.unitVisualPrefabs,
            factionSkeletons: prepared.factionSkeletons,
            captainSkinSkeletons: prepared.captainSkinSkeletons,
            cardArtFrames: this.legendCardArtFrames,
            legendRoleArtFrames: this.legendRoleArtFrames,
            buildingFramesByCardId: this.buildingFramesByCardId,
            buildingFrames: prepared.buildingFrames,

            hqFrame: prepared.hqFrame,
            legendPortraitFrames: this.legendPortraitFrames,
            skillAnnouncePrefab: () => this.skillAnnouncePrefab,
        };
        this.renderWorld = new ZCGameRenderWorld({
            presentationArt,
            mapLayer: this.hudView.mapLayer,
            board,
            wallLayer,
            hexPrefab: prepared.hexPrefab,
            unitPrefab: prepared.unitPrefab,
            unitVisualPrefabs: this.unitVisualPrefabs,
            captainRespawnHeadFrames: prepared.captainRespawnHeadFrames,
            buildingFrames: prepared.buildingFrames,
            unitOutlineCopyEffect: prepared.unitOutlineCopyEffect,
            hexGroundGlowFrames: prepared.hexGroundGlowFrames,
            hexPulseFrames: prepared.hexPulseFrames,

            mowerSmokeFrames: prepared.mowerSmokeFrames,

            artifactClaimBurstFrames: prepared.artifactClaimBurstFrames,
            effectPrefab: prepared.effectPrefab,
            effectVisualPrefabs: prepared.effectVisualPrefabs,
            projectileTrailFrames: prepared.projectileTrailFrames,
            allowGenericEffects: !!prepared.loadDeferredArt,
            floatTextPrefab: prepared.floatTextPrefab,
            cardRevealPrefab: prepared.cardRevealPrefab,
            legendBannerPrefab: prepared.legendBannerPrefab,

            killBannerPrefab: prepared.killBannerPrefab,

            artifactBannerPrefab: prepared.artifactBannerPrefab,

            overlayLayer: this.hudView.node,

            skillAnnounceAnchor: this.hudView.playerList ? this.hudView.playerList.node : null,

            artifactIconFrame: prepared.artifactIconFrame,

            unknownResourceFrame: prepared.unknownResourceFrame,
            neutralResourceFrames: prepared.neutralResourceFrames,
            ownerNames: this.seatProfiles,

            goldCoinFrame: prepared.goldCoinFrame,
            artifactFlyGlowFrame: prepared.artifactFlyGlowFrame ?? null,
            artifactFlyRingFrame: prepared.artifactFlyRingFrame ?? null,

            coinPanelNode: this.hudView.coinPanel,
            artifactButtonNode: this.hudView.artifactButton.node,
            decorPrefab: prepared.decorPrefab,
            spawnFxPrefab: prepared.spawnFxPrefab,
            deathFxPrefab: prepared.deathFxPrefab,
            buildingDestroyFxPrefab: prepared.buildingDestroyFxPrefab,
            hitFxPrefabs: prepared.hitFxPrefabs,
        });
        this.loadLegendPortraits();
        this.loadLegendCardArt();
        this.loadSkillAnnouncePrefab();
        this.loadSettlementOutcomePrefab();
        this.loadBossWarningBanner();
        this.loadArtifactWaterFx();
        this.loadDefenceBossArt();
        this.renderWorld.setWallSkins(setupConfig.ownerWallIds);
        this.renderWorld.setCaptainSkins(setupConfig.ownerCaptains);
        if (selection) {
            this.renderWorld.initialize(setupConfig.map);
            this.startSpawnSelection(prepared);
        } else {
            if (!model) throw new Error('固定主城缺少战斗展示数据');
            this.renderWorld.initialize(model.mapConfig);
        }

        this.installMapDecor(setupConfig.map, prepared.decorFrames);
        this.scheduleDeferredArt(prepared, setupConfig.map);
    }

    private scheduleDeferredArt(prepared: IZCGamePreparedResources, map: ZCMatchMap): void {
        const load = prepared.loadDeferredArt;
        if (!load) return;
        const isCurrent = (): boolean => !this.leaving && this.isValid && this.preparedResources === prepared;
        const afterDraw = (): void => {
            this.deferredAfterDraw = null;
            if (!isCurrent()) return;
            if (ZCDC_LOG_DIAGNOSTICS) console.info('[BattleLoading] 首帧已绘制，开始后补特效');
            let decorFrames = prepared.decorFrames;
            void load(art => {
                if (!isCurrent()) return;
                this.renderWorld.applyDeferredArt(art);
                if (art.artifactWaterFrames && this.hudView) {
                    this.hudView.setArtifactWaterFrames(art.artifactWaterFrames);
                }

                if (art.iceSlamFrames) setZCIceSlamFrames(art.iceSlamFrames);

                if (art.warriorQiFrames) setZCWarriorQiFrames(art.warriorQiFrames);
                if (art.decorFrames !== decorFrames) {
                    decorFrames = art.decorFrames;
                    this.installMapDecor(map, decorFrames);
                }
            }).catch(error => {
                if (isCurrent()) if (ZCDC_LOG_WARNINGS) console.warn('[BattleLoading] 后补特效中断', error);
            });
        };
        this.deferredAfterDraw = afterDraw;
        director.once(Director.EVENT_AFTER_DRAW, afterDraw);
    }

    private installMapDecor(map: ZCMatchMap, decorFrames: ReadonlyMap<string, SpriteFrame>): void {
        const freeDecor = map.art ? map.art.freeDecor : undefined;
        this.renderWorld.installDecor(
            buildDecorPlacements(freeDecor, (art) => {
                const frame = decorFrames.get(art);
                return frame ? frame.originalSize : null;
            }),
            decorFrames,
        );
    }
    private startSpawnSelection(prepared: IZCGamePreparedResources): void {
        this.hudView.setSpawnSelectionMode(true);
        if (!prepared.spawnSelectionPrefab) throw new Error('自选主城缺少选点界面资源');
        const node = instantiate(prepared.spawnSelectionPrefab);
        node.layer = this.hudView.node.layer;
        node.setParent(this.hudView.node);
        this.spawnSelectionView = node.getComponent(ZCSpawnSelectionView);
        this.spawnSelectionView.initialize();
        this.borrowSpawnConfirmButton();
    }

    renderSpawnSelection(selection: ZCSpawnSelection): void {
        if (this.spawnSelectionView) {
            this.spawnSelectionView.render(selection.snapshot);
        }
        this.renderWorld.renderSpawnSelection(selection);
    }

    private borrowSpawnConfirmButton(): void {

        const button = this.spawnSelectionView.confirmButton;
        const layer = this.hudView.mapLayer;
        const parent = button.parent;
        const widget = button.getComponent(Widget);
        this.spawnConfirmBorrow = {
            node: button,
            parent,
            index: button.getSiblingIndex(),
            position: button.position.clone(),
            widget,
        };
        if (widget) widget.enabled = false;
        button.setParent(layer);
        this.renderWorld.setSpawnConfirmButton(button);
    }

    private restoreSpawnConfirmButton(): void {
        const borrow = this.spawnConfirmBorrow;
        this.spawnConfirmBorrow = null;
        this.renderWorld?.setSpawnConfirmButton(null);
        if (!borrow) return;
        const node = borrow.node;
        if (!node.isValid) return;
        if (borrow.parent.isValid) {
            node.setParent(borrow.parent);
            node.setSiblingIndex(borrow.index);
            node.setPosition(borrow.position);
            if (borrow.widget) borrow.widget.enabled = true;
            return;
        }

        node.destroy();
    }

    private renderBossPanel(model: IZCBattleRenderModel): void {
        const progress = model.defenceWaveProgress;
        if (!progress) {
            this.bossPanel?.node.destroy();
            this.bossPanel = null;
            return;
        }
        if (!this.bossPanel) {
            const prepared = this.preparedResources;

            if (this.leaving) return;
            const hud = this.hudView.node;
            if (!prepared.bossPanelPrefab) throw new Error('守城战斗缺少首领面板资源');
            const node = instantiate(prepared.bossPanelPrefab);
            node.layer = hud.layer;
            node.setParent(hud);

            this.bossPanel = node.getComponent(ZCHudBossPanel);
        }

        this.bossPanel.setBossBarVisible(progress.currentWaveIsBoss);
        const cardId = progress.currentWaveCardId;
        this.bossPanel.render(
            progress,
            cardId ? this.bossNames.get(cardId) ?? '' : '',
            cardId ? this.bossPortraits.get(cardId) ?? null : null,
        );
    }

    private loadDefenceBossArt(): void {
        const icons = new Map<string, string>();
        for (const deck of this.collectDecks(this.matchConfig, false)) {
            for (const card of deck) {
                if (card.name) this.bossNames.set(card.id, card.name);
                if (card.headIcon) icons.set(card.id, card.headIcon);
            }
        }
        for (const [cardId, icon] of Array.from(icons)) {
            void this.loadHeadIconFrame(icon).then((frame) => {
                if (!this.leaving && frame && frame.isValid) this.bossPortraits.set(cardId, frame);
            }).catch((error) => { if (ZCDC_LOG_WARNINGS) console.warn(`[ZCGame] 波次怪头像加载失败：${icon}`, error); });
        }
    }

}
