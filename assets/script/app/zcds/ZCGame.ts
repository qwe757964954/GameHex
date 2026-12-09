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
// `ZC_OWNER_ORDER` 是值（遍历本局全部 owner 的卡池），不是纯类型。
import { ZC_OWNER_ORDER, resolveZCMapZoom, ZCOwner, ZCCityMode } from './model/ZCMapConfig';
import type { ZCMatchConfig, ZCMatchMap } from './model/ZCMatchConfig';
import type { ZCSpawnSelection } from './model/ZCSpawnSelection';
import { ZCSpawnSelectionView } from './view/ZCSpawnSelectionView';
import { ZCHudBossPanel } from './view/ZCHudBossPanel';
import { HeadArt } from '../HeadArt';
import { SKILL_ICON_ART_ROOT, artKey, spriteFramePathOf } from '../ArtPaths';
import { isArtifactFeatureUnlocked } from '../main/MainFeatureAccess';
import { ZCArtifactEffectType } from './model/systems/ZCArtifactSystem';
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

/**
 * 对局地图资源目录（相对 `resources/`）。
 *
 * 全工程唯一的路径来源：`tests/**` 与 `tools/map-editor/copy_maps.py` 都从本文件
 * 解析这一行。挪动地图目录时只改这里，不要在别处再硬编码一份 —— 之前地图从
 * `config/zcds/maps` 挪到 `config/maps` 时，正是靠各处硬编码的副本把这个常量漏掉了。
*/
export const MAP_DIRECTORY = 'config/maps';

export type { IZCGamePreparedResources } from './application/ZCGamePreparedResources';

export type { IZCGameEntry } from './application/ZCGameEntry';

function resolveOwnerDeck(config: ZCMatchConfig, owner: ZCOwner): readonly ZCDeckCard[] {
    const custom = config.ownerDecks ? config.ownerDecks[owner] : undefined;
    return custom ?? (owner === ZCOwner.Player ? config.playerDeck : config.enemyDeck);
}

/**
 * Battle presentation adapter, mounted by BattleComposition with externally owned resources.
 * Runtime controllers advance the model; presentation entities live in ZCGameRenderWorld.
*/
@ccclass('ZCGame')
export class ZCGame extends Component implements IZCBattleView {
    get dragMoved(): boolean {
        return this.hudView.dragMoved;
    }

    resetCamera(): void {
        this.hudView.resetCamera();
    }

    /** 1-1 战场教学期间按住 / 放行入场镜头（见 `ZCGameHUDView.setTutorialCamera`）。*/
    setTutorialCamera(mode: 'overview' | 'release'): void {
        this.hudView.setTutorialCamera(mode);
    }

    /** 1-1 战场教学 `4-4`：全盘可占领地块的白色呼吸边（见 `ZCGameRenderWorld.setClaimableTileHighlight`）。*/
    setClaimableTileHighlight(on: boolean): void {
        this.renderWorld.setClaimableTileHighlight(on);
    }

    showBarracksInfo(info: IZCBarracksInfoPresentation): void {
        this.barracksInfoPending = info;
        this.barracksInfoCurrent = info;
        const view = this.barracksInfoView;
        if (!view) return;
        view.show(info, this.legendCardArtFrames.get(info.cardId) ?? null, this.barracksSkillIcons(info));
        // 图上的是首包小图，通常第一次点击就全到货；晚到就补一次同参数的 `show`（渲染幂等）。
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

    /** 已到货的技能图标（按面板技能格顺序；空占位格恒 `null`）。 */
    private barracksSkillIcons(info: IZCBarracksInfoPresentation): (SpriteFrame | null)[] {
        return info.skills.map(skill => (skill.empty ? null : this.skillIconFrames.get(skill.name) ?? null));
    }

    /**
     * 补载这批技能图标（首包 `icons/skillArt`，文件名 = 技能名）。
     *
     * 与卡牌详情技能格同一套图：一张 ~6KB，四个技能一次取完；失败只是这一格没图标
     * （面板照常显示名称与说明），不阻断对局。取到就进本局表，下次点开同一张卡不再重取。
     */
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

    /** 本地玩家神器点击成功 → 播一次全屏水浪（见 `ZCGameHUDView.playArtifactWater`）。*/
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

    /**
     * 推进结算演出，返回是否还要继续等（`true` = 先别弹结算）。
     *
     * 塔防局多一段前置：**先把首领条这次扣血演完，再拉远镜头 + 扫场**。
     * 起因（2026-11-20 用户）：BOSS 被打死那一帧模型血量已经归零，而 HUD（含首领条）只在
     * `static` 节奏（0.15s）刷新、结算分支又完全不刷 HUD ⇒ 玩家看到的是「怪已经死了、血条还是
     * 死前那条满血」的同时结算演出已经开播。所以起手这一下要做两件事，顺序不能换：
     * ① `beginHpDrain()` 先把条钉在死前那一刻的比例；② 再把最终血量 `render` 进面板
     * （动画期间只记目标、不直接落地）。条降完才轮到 `beginVictorySweep`。
     *
     * 非塔防局（没有首领条）/ 血量本来就没降（延迟一帧已刷到 0）⇒ `advanceHpDrain` 第一帧就
     * 返回 `false`，这一段零成本跳过，结算演出不需要为空动画白等。
    */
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
        //  与地块翻转（扫场）同起同落：胜负 UI 特效的时长取自本段扫场，见 `playOutcomeEffect`。
        this.playOutcomeEffect(frame);
        if (!this.hudView.settlementOverviewSettled) {
            this.hudView.startSettlementOverview();
            return true;
        }
        //  推特效放在推扫场**同一处**：上面那个「结算总览还没起」的分支会早退一帧，
        //  两边都不吃这一帧的 dt，才不会被拉开一帧的先后。
        this.advanceOutcomeEffect(dt);
        return this.renderWorld.advanceVictorySweep(frame, dt);
    }

    /**
     * 起播结算胜负 UI 特效（幂等，每帧都会调）。
     *
     * 用户口径（2026-11-25）：「判定出胜负时，地块翻转的结算动画同步播放，胜利播放胜利 UI，
     * 失败播放失败 UI 特效，特效需要匹配屏幕宽度 720px，填充整个宽度，持续的时间和地块翻转
     * 结算动画时间一致」。
     *
     * 三条前置都缺一不可：① 状态已经是 victory / defeat（平局不播，因为没有胜方可言）；
     * ② 扫场真的开播了（`beginVictorySweep` 返回 true —— 整盘无可染格子时它返回 false，
     * 而那正是"这段时长定义不出来"的情况）；③ 骨架已经到货（没到就不播，别等）。
     */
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

    /** 按同一个 dt 推进胜负特效，到点（= 扫场收尾）销毁；节点被外部销毁也当结束。*/
    private advanceOutcomeEffect(dt: number): void {
        const effect = this.outcomeEffect;
        if (!effect) return;
        this.outcomeEffectElapsed += Math.max(0, dt);
        if (this.outcomeEffectElapsed < this.outcomeEffectSeconds && isZCUISpineBannerAlive(effect)) return;
        destroyZCUISpineBanner(effect);
        this.outcomeEffect = null;
    }

    startPlaying(model: IZCBattleRenderModel, config: ZCMatchConfig, selection: ZCSpawnSelection, frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {
        this.renderWorld.clearSpawnRegionHints();
        this.restoreSpawnConfirmButton();
        this.spawnSelectionView?.node.destroy();
        this.spawnSelectionView = null;
        this.hudView.setMapFocus(buildPlayerHomeFocus(config.map));
        const zoom = resolveZCMapZoom(config.map);
        this.hudView.setMapZoomRange(zoom.min, zoom.max);
        this.hudView.setSpawnSelectionMode(false);
        this.renderWorld.syncResolvedResources(config.map.resolvedResources ?? []);
        this.renderWorld.setWallSkins(config.ownerWallIds);
        // 必须先写完整归属，再启动共享归属波。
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

    /**
     * 预加载战斗分包里的可选 UI 特效预制体（大招通报 / 结算胜负 / 对局开始）。
     *
     * 三条均属表现增强而非开局前置，失败只告警、不阻断对局流程。
     */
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

    /**
     * 兵营信息面板按需加载（可选项）：失败只告警，不影响开局与点击其他格子。
     *
     * 面板根节点按设计稿顶部对齐：顶距 68（720×1280 HUD 坐标系），根尺寸 664×256 ⇒
     * 中心 y = 640 - 68 - 128 = 444。每次进入对局加载一次，跟着 HUD 一起销毁。
    */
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
                // 走同一条展出路径：头像、技能图标该补的一起补（面板比预加载晚到很常见）。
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

    /**
     * 预加载「对局开始」横幅预制体并交给 HUD。
     *
     * 交给 HUD 而不是自己播：那条横幅的唯一窗口是 `playMapIntro` 的全景停留期（0.45s），
     * 只有 HUD 知道那扇窗什么时候开、什么时候关（见 `ZCGameHUDView.setBattleStartEffect`）。
     */
    private loadBattleStartBanner(): void {
        this.loadBattlePrefab(ZC_BATTLE_FX_PATHS.battleStartBanner, '开局对战特效', (prefab) => {
            if (!this.hudView) return;
            this.hudView.setBattleStartEffect(prefab);
        });
    }

    /**
     * 预加载塔防「BOSS 波来袭」预警特效并交给 HUD。
     *
     * 只在守城局加载：普通对局没有 `pveDefence`，永远不会有 BOSS 波，
     * 白拉一个几 KB 的预制体不值当（首包预热清单同样不收录它）。
     * 交给 HUD 播而不是自己播：唯一判据是每帧的 `defenceWaveProgress`
     * （见 `ZCGameHUDView.playBossWarningEffect`）。
     */
    private loadBossWarningBanner(): void {
        if (!this.matchConfig?.pveDefence) return;
        this.loadBattlePrefab(ZC_BATTLE_FX_PATHS.bossWarningBanner, 'BOSS来袭预警特效', (prefab) => {
            if (!this.hudView) return;
            this.hudView.setBossWarningEffect(prefab);
        });
    }

    /**
     * 加载全屏水浪的壳（神器 69001 点击使用）。
     *
     * 只加载**壳**：35 帧走战斗资源后补批次（`artifactWaterFrames`），两条通道都到齐才播。
     * 神器一开局就可能可用，所以这里不和 `loadBossWarningBanner` 一样按模式过滤 —— 所有对局都带。
     */
    /**
     * 神器功能开没开（`open` 表 `url=FeatureArtifact` 的解锁条件，默认「激活第 40 关」）。
     *
     * 建屏是同步的，这里只能查 ref 缓存：**表没缓存 / 取数抛错 ⇒ 按已解锁**。
     * 反过来会在地图还没热表的第一局里把玩家的神器藏掉，那是真事故；
     * 多显示一个按钮最多是点一下发现「尚未解锁」。
     */
    private isArtifactUnlocked(): boolean {
        try {
            return isArtifactFeatureUnlocked();
        } catch (error) {
            if (ZCDC_LOG_WARNINGS) console.warn('[ZCGame] 神器解锁判定失败，按已解锁处理', error);
            return true;
        }
    }

    /**
     * 本方本局到底能不能放神器 —— 服务端授权（`CmdBattleUnitInfo.artifactId`）**且**客户端实现了这件神器。
     *
     * 三态（与 `ZCMatchConfig.playerArtifactId` 一致）：
     * - `undefined`：这一局没有服务端席位数据（单机 / 自选地图）⇒ 不参与判定，保持「只看 `open` 表」的老行为；
     * - `0`：服务端明确没带 ⇒ 不出按钮；
     * - `> 0`：还要是客户端跑得动的那一类。`ZCArtifactSystem.applyEffect` 目前只有冻结伤害一条结算路径，
     *   放行 `MoveSpeed` / `Attack` 只会出现「图标是疾风之靴、点下去放的是冰冻」—— 宁可不显示。
     */
    private isPlayerArtifactUsable(): boolean {
        const id = this.matchConfig?.playerArtifactId;
        if (id === undefined) return true;
        if (!(id > 0)) return false;
        return this.matchConfig?.rules.carriedArtifacts?.[id]?.effectType === ZCArtifactEffectType.FreezeDamage;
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
    /**
     * 从选点 HUD「借出来」的绿色【确认位置】按钮及其原位信息。
     *
     * 节点就是 `ZCSpawnSelection.prefab/ConfirmSpawn`（绿勾 `btn_gou.png`），选点期间被挪到
     * `hudView.mapLayer` 下跟着基地走，选点结束/退出对局时按这里记的 parent/兄弟序/坐标
     * 原样塞回去再随 HUD 一起销毁。非 null 即代表「按钮正在外面漂着」。
    */
    private spawnConfirmBorrow: {
        node: Node;
        parent: Node;
        index: number;
        position: Vec3;
        widget: Widget | null;
    } | null = null;
    private deferredAfterDraw: (() => void) | null = null;
    private preparedResources: IZCGamePreparedResources | null = null;
    /**
     * 本局角色卡面图（卡表 `headIcon` → `icons/cardHead/**`）；异步加载，整局一份。
     * 视图通过注入的本局只读资源表按 id 取图。
    */
    private readonly legendCardArtFrames: Map<string, SpriteFrame> = new Map();
    /** 横幅使用阵容页立绘；与地块翻牌的 headIcon 分开，资源仍归本局作用域。*/
    private readonly legendRoleArtFrames = new Map<string, SpriteFrame>();
    /** 本局玩家头像帧（owner → `images/head` 那套）；异步加载，拿不到就只显示头像环。*/
    private readonly legendPortraitFrames: Map<string, SpriteFrame> = new Map();
    /** 大招通报预制体；异步加载、整局一份。 */
    private skillAnnouncePrefab: Prefab | null = null;
    /** 结算胜负 UI 特效预制体（一套两段：胜利 / 失败）；异步加载、整局一份。 */
    private settlementOutcomePrefab: Prefab | null = null;
    /** 正在播的胜负特效；`null` = 没播 / 已收。*/
    private outcomeEffect: IZCUISpineBannerNode | null = null;
    /** 胜负特效的总时长（= 地块翻转结算动画的总时长，起播那一帧取一次定死）。*/
    private outcomeEffectSeconds = 0;
    private outcomeEffectElapsed = 0;
    /** 守城局的首领条实例（只在 `model.defenceWaveProgress` 非空时存在）。*/
    private bossPanel: ZCHudBossPanel | null = null;
    /** 兵营信息面板：首次进入对局就开始加载，点击兵营时直接复用。*/
    private barracksInfoView: ZCBarracksInfoView | null = null;
    private barracksInfoPending: IZCBarracksInfoPresentation | null = null;
    private barracksInfoCurrent: IZCBarracksInfoPresentation | null = null;
    private barracksInfoLoading = false;
    /** 本局技能图标帧（键 = 技能名，首包 `icons/skillArt`）；随本局 ZCGame 实例一起回收。 */
    private readonly skillIconFrames = new Map<string, SpriteFrame>();
    /**
     * 结算起手的「首领条扣血」那一段是否已经起过（见 `advanceSettlementPresentation`）。
     * 每局一个 ZCGame 实例，所以不需要额外的复位口。
    */
    private settlementHpSettled = false;
    /** 波次怪的头像帧（键 = 卡 id）；与名字一起喂给首领条，异步填、拿不到就留空框。*/
    private readonly bossPortraits: Map<string, SpriteFrame> = new Map();
    private readonly bossNames: Map<string, string> = new Map();
    private get leaving(): boolean {
        return this.stopped || !this.isValid;
    }


    onLoad(): void {
        // Cocos 组件只建立自身生命周期；单局数据与显示资源由外部会话显式注入。
    }
    initialize(entry: IZCGameEntry, resources: IControllerResources, model: IZCBattleRenderModel | null, selection: ZCSpawnSelection | null): void {
        if (this.initialized) throw new Error('ZCGame 已初始化');
        this.initialized = true;
        this.presentationResources = resources;
        this.matchConfig = entry.matchConfig;
        this.seatProfiles = new Map(entry.seatProfiles);
        this.playerAvatars = entry.playerAvatars;
        this.preparedResources = entry.resources;
        //  开局横幅的加载要在 `createGame` **之前**发起：`hudView.initialize()` 会同帧跑
        //  `playMapIntro`，晚一步就一定错过那 0.45s 的全景停留窗（见 `loadBattleStartBanner`）。
        this.loadBattleStartBanner();
        try { this.createGame(entry.resources, model, selection); }
        catch (error) { this.shutdown(); throw error; }
    }

    /** 帧事件 payload 复用：EventMgr 同步派发，唯一监听者只解构取 owner/dt，不持有引用。*/
    private readonly framePayload: { dt: number } = { dt: 0 };

    update(dt: number): void {
        this.framePayload.dt = dt;
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, this.framePayload);
    }


    /**
     * 胜负已定：用现有地块资源播一段「胜利方扫场」再弹结算 —— 镜头先由 HUD 拉远
     * 居中看全局（镜头动画本身不变，row8 原文「镜头放大的动画保持不变」），再整行把地块
     * 铺成胜利方的深饱和色、铺过两行就从起点推回去回正成阵营当前色，
     * 回正收手后再有一道亮线沿同一方向扫过（线条脉冲）。
     * （方向：我方从下往上 / 其他玩家从上往下，见 `buildVictorySweepPlan`）。
     * 起手不染色，见 `ZCGameRenderWorld.startVictorySweep`。
     *
     * 放在结算分支的入口、每帧都调（幂等，已经在播就直接返回）：胜负不一定是
     * `tick` 判出来的，服务端下发的快照、掉线判负也会把它置成非 playing —— 绑死在
     * 「tick 刚判负那一帧」的话，这些路径就静默没有扫场了。
     *
     * 返回是否要走这段演出：平局没有胜利方、整盘没有可染的格子，都返回 false，
     * 调用方直接弹结算别等。撤退不走这里，由运行控制器直接发起结算。
    */
    private beginVictorySweep(frame: ZCGameRenderFrame): boolean {
        const status = frame.snapshot.status;
        if (status !== ZCGameStatus.Victory && status !== ZCGameStatus.Defeat) return false;
        //  用模型判定的胜方，不要拿 status 反推：status 只有 victory / defeat 两态，
        // 而 4 人局里"我方出局"可能是 2 号红方、也可能是 4 号紫方赢 —— 反推会把紫方赢的局
        // 铺成红方色（2026-10-28 用户报的就是这个）。
        // 兜底只在模型没给胜方时用（例如恢复一份已经结束的快照，`checkOutcome` 不会重判）：
        // 那时退回旧口径，至少方向和以前一致，不至于整段扫场不播。
        const winner = frame.winner ?? (status === ZCGameStatus.Victory ? ZCOwner.Player : ZCOwner.Enemy);
        return this.renderWorld.startVictorySweep(frame, winner);
    }

    onDestroy(): void {
        this.shutdown();
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.RUNTIME_DESTROYED);
    }

    /**
     * 流程退出时先销毁视图，再释放资源，避免等待组件的延迟销毁。
     *
     * 幂等靠本实例 `stopped` 标记：`ProcedureGame.onLeave` 显式调一次，紧接着的
     * `destroy()` → `onDestroy` 会再调一次，第二次直接早退。别把这个闸门删掉（会重复销毁）。
     *
     * 下面几处 `?.` 不要按「createGame 都建好了」删掉：本函数还要在半成品节点上收尾 ——
     * `initialize` 的 catch 会在 `createGame` 中途抛错时调它，而 `hudView` / `renderWorld`
     * 是 createGame 中段才 new 的，那时可能还没建。删掉的话收尾自己会抛
     * `Cannot read properties of null`，把真正的抛错原因盖掉（进不去对局时只能看到这个假错）。
    */
    shutdown(): void {
        if (this.stopped) return;
        this.stopped = true;
        if (this.deferredAfterDraw) director.off(Director.EVENT_AFTER_DRAW, this.deferredAfterDraw);
        this.deferredAfterDraw = null;
        this.restoreSpawnConfirmButton();
        //  胜负特效挂在 hudView 根节点下并置顶（见 `ZCUISpineBannerFx`）：随 HUD 一起销毁，
        //  这里仍先显式收一次 —— 组件销毁是下一帧生效，留着会在收尾那一帧继续吃 update。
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

    /** 同步清理表现子视图并卸载组件；`onDestroy` 命中 `stopped` 后不再重复执行。*/
    dispose(): void {
        try {
            this.shutdown();
        } finally {
            this.destroy();
        }
    }

    /**
     * 传说卡横幅右上角的玩家头像。
     * 头像异步加载；拿到就注入解析器，拿不到就保留头像环。
    */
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

    /**
     * 本局展示图预扫：地块翻牌保留卡表 headIcon，横幅使用阵容页专属立绘 / 职业占位。
     *
     * 口径与 `loadLegendPortraits` 完全一致：卡面图要过 icon 表 + 控制器 AssetService，是异步的，
     * 而 `createGame` 是同步路径（首帧必须画出来）⇒ 这里 fire-and-forget；拿到就注入解析器
     * （`ZCGameRenderWorld.setLegendCardArtResolver` 会连同已弹出的横幅与小卡牌一起补刷），
     * 一张都拿不到就保留回退链，不阻断对局。
     *
     * 预扫本局全部卡池而不是等翻牌那一刻再按需加载：解析必须是同步命中，
     * 否则会先闪一帧回退图（兵种 idle / 建筑图）再换成卡面图。
     *
     * 卡池口径必须与模型 `ZCGameModel.deckFor` 逐条对齐：那边是
     * `ownerDecks?.[owner] ?? (player ? playerDeck : enemyDeck)`，正式对局会经
     * `ZCClientCombatConfig` 按后端各席位阵容构筑牌组 ⇒
     * 这里若只扫全局 `getPlayerDeck()/getEnemyDeck()`，那些局会一张卡面都取不到，
     * 然后每张卡都刷「没有角色卡面图」的日志。宁可多扫，不可漏扫。
    */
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
            // 立绘真源 = pvpCard.headIcon（icon.json 解析到 icons/cardHead 资源名）；
            // 没配或缺图就不挂立绘，不再拿矩阵表的职业雕像兜底。
            const frame = card.headIcon
                ? await this.loadHeadIconFrame(card.headIcon).catch(() => null)
                : null;
            return { cardId: card.id, frame };
        })).then((entries) => {
            //  同上：`leaving` 已经盖住「renderWorld 被收走」这件事。
            if (this.leaving) return;
            // 原位合并本局展示表，再刷新已经弹出的卡牌和横幅。
            for (const { cardId, frame } of entries) {
                if (frame) {
                    this.legendCardArtFrames.set(cardId, frame);
                    this.legendRoleArtFrames.set(cardId, frame);
                }
            }
            this.renderWorld.refreshLegendCardArt();
            // 面板可能比卡面图先打开：到货后补一次头像，避免空框一直留到下次点击。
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

    /**
     * 特效美术按需补载到货 → 交给渲染世界合并进本局特效表（下一帧由它补挂到在飞的特效节点上）。
     *
     * 为什么不在这里持一份 Map：渲染世界会因为后补 job 而整体换掉 `effectVisualPrefabs`
     * 的快照（`applyDeferredArt` 里 `new Map([...])`），视图侧留一份引用必然指向旧表 ⇒ 合到幽灵里。
     * 唯一持有者就是渲染世界，入口也只有它一个。
    */
    applyEffectPrefab(path: string, prefab: Prefab): void {
        if (this.renderWorld) {
            this.renderWorld.applyEffectPrefab(path, prefab);
        }
    }

    /** 这里只做同步实例化和首帧渲染；异步工作必须在调用前全部完成。*/
    private createGame(prepared: IZCGamePreparedResources, model: IZCBattleRenderModel | null, selection: ZCSpawnSelection | null): void {
        const entryMatchConfig = this.matchConfig;
        if (!entryMatchConfig) throw new Error('ZCGame.initialize 缺少本局配置快照');
        const setupConfig = entryMatchConfig;

        this.node.removeAllChildren();

        const hud = instantiate(prepared.hudPrefab);
        hud.setParent(this.node);
        hud.setPosition(Vec3.ZERO);
        // 视图组件与它的 14 个 @property 都在 ZCGameHUD.prefab 上绑好（leftPlayer / rightPlayer /
        // gameVS 是嵌套实例引用，走根 PrefabInfo 的 targetOverrides）⇒ 不再 `|| addComponent` 兜底：
        // 那个分支永远走不到，真掉组件时反而会静默补一个空视图。
        this.hudView = hud.getComponent(ZCGameHUDView);
        this.hudView.setMap(setupConfig.map.hexes);
        // HUD 的神器按钮原先显示 prefab 硬绑的通用图（`image/gameui/zd_faqi.png`），
        // 与本局携带的神器无关 ⇒ 棋盘显示剑、HUD 显示石锤。这里喂同一份已加载的帧。
        //  自选地图局不遮蔽这个按钮：它显示的是玩家自己的神器，不是地图里的随机资源
        //   （2026-10-23 首次改错成"自选局用问号"，已回退）。
        this.hudView.setArtifactFrame(prepared.artifactIconFrame);
        // 神器功能没开放（`open` 表「解锁条件」没到，默认第 40 关）⇒ 战斗内整颗按钮不出，
        // 与「本局带没带神器」是两件事：后者看服务端 `CmdBattleUnitInfo.artifactId`（`playerArtifactId`）。
        // 两道闸取**与**：40 关前就算服务端发了 id 也不放行（运营发放不绕过功能解锁），
        // 反过来没带神器时也不该出现一颗永远灰着的按钮。
        this.hudView.setArtifactVisible(this.isArtifactUnlocked() && this.isPlayerArtifactUsable());
        //  全屏水浪的 35 帧：非后补模式下首帧前就到位；后补模式这里是空数组，
        //  等 `scheduleDeferredArt` 的 `artifactWaterFrames` 到货再补（见那里）。
        this.hudView.setArtifactWaterFrames(prepared.artifactWaterFrames);
        // 开局镜头停在我方主城那一格，而不是整盘中心（3 / 4 人图的整盘中心落在几块领地
        // 之间的中立空白处）。必须在 initialize 之前给 —— 入场镜头在 initialize 里就播完了。
        // 自选主城图此时还没有主城坐标（`playerHomeId = -1`），落点留空，
        // 由 `finishSpawnSelection` 在选点完成后补上。
        this.hudView.setMapFocus(buildPlayerHomeFocus(setupConfig.map));
        // 本局地图自己的镜头倍率区间（地图 JSON 的 zoomMin / zoomMax，缺省 0.6~1.2）。
        // 必须在 initialize 之前注入 —— 入场镜头的收尾倍率就是拿这个区间夹出来的。
        const zoom = resolveZCMapZoom(setupConfig.map);
        this.hudView.setMapZoomRange(zoom.min, zoom.max);

        const selectingSpawn = (setupConfig.map.cityMode ?? ZCCityMode.Fixed) === 'select';
        this.hudView.initialize({ deferMapIntro: selectingSpawn });
        this.loadBarracksInfo();
        if (this.seatProfiles.size > 0) {
            // 名字 + 头像一起交给 HUD（多队伍改造后按席位渲染，不再是「我方/敌方」两槽）。
            this.hudView.setSeatProfiles(this.seatProfiles, (headKey) => this.loadHeadFrame(headKey));
        }
        // 棋盘图层容器：水面 / 地块 / 装饰 / 建筑 / 状态条五层的结构与层序都在这个 prefab 里，
        // 这里只把它挂到地图层下（layer 也由 prefab 声明，不再逐个 new Node 现拼）。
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
            cardArtFrames: this.legendCardArtFrames,
            legendRoleArtFrames: this.legendRoleArtFrames,
            buildingFramesByCardId: this.buildingFramesByCardId,
            buildingFrames: prepared.buildingFrames,
            // 主城外观单独一支：主城不在卡组里（`isHqCard` 摘掉）、主城格 cardId 恒 null，
            // 上面那个 `for (deck)` 循环永远扫不到它 ⇒ 帧由加载期按主城行 `buildIcon` 取好。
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
            buildingFrames: prepared.buildingFrames,
            unitOutlineCopyEffect: prepared.unitOutlineCopyEffect,
            hexGroundGlowFrames: prepared.hexGroundGlowFrames,
            hexPulseFrames: prepared.hexPulseFrames,
            // 神器领取的格心蓝色爆炸（18 帧序列帧）。
            artifactClaimBurstFrames: prepared.artifactClaimBurstFrames,
            effectPrefab: prepared.effectPrefab,
            effectVisualPrefabs: prepared.effectVisualPrefabs,
            projectileTrailFrames: prepared.projectileTrailFrames,
            allowGenericEffects: !!prepared.loadDeferredArt,
            floatTextPrefab: prepared.floatTextPrefab,
            cardRevealPrefab: prepared.cardRevealPrefab,
            legendBannerPrefab: prepared.legendBannerPrefab,
            // 野怪击杀横栏：同一套底色 / 头像帧，专用 prefab；缺省时退回 legend 的 monsterClaim 大字。
            killBannerPrefab: prepared.killBannerPrefab,
            // 神器发动横栏：全屏序列帧只给玩家自己播，其余席位靠它通报「谁 使用了神器 【什么】」。
            artifactBannerPrefab: prepared.artifactBannerPrefab,
            // 传说卡横幅弹在屏幕正中 ⇒ 挂全屏层；mapLayer 是 ScrollView 的 content，会跟着拖动跑。
            overlayLayer: this.hudView.node,
            // 大招通报在玩家名字下方往下排队（用户口径 2026-11-25）⇒ 锚点取左侧玩家列表，
            // 视图侧按它的底边算第一条的顶边。列表还没建时视图会退回样式里的兜底坐标。
            skillAnnounceAnchor: this.hudView.playerList ? this.hudView.playerList.node : null,
            // 中立资源点「神器充能」格显示玩家携带的那件神器（整局一张，逐个地块视图注入）。
            artifactIconFrame: prepared.artifactIconFrame,
            // 自选地图局的中立资源格盖成问号（资源进游戏才随机，别剧透是箱子还是金矿）。
            unknownResourceFrame: prepared.unknownResourceFrame,
            neutralResourceFrames: prepared.neutralResourceFrames,
            ownerNames: this.seatProfiles,
            // 中立资源获取特效：飞向 HUD 金币栏的那把金币贴图。
            goldCoinFrame: prepared.goldCoinFrame,
            // 金币粒子落点 = 整个 CoinPanel 面板（不是 GoldLabel / coin 子图标）。
            spawnRegionHintPrefab: prepared.spawnRegionHintPrefab,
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
        if (selection) {
            this.renderWorld.initialize(setupConfig.map);
            this.startSpawnSelection(prepared);
        } else {
            if (!model) throw new Error('固定主城缺少战斗展示数据');
            this.renderWorld.initialize(model.mapConfig);
        }
        // 自选主城阶段还没有模型，自由装饰直接从本局地图配置读取。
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
                //  冰山陨落（急冻瓜 102403）的 25 帧：交给视图的全局持有者，
                //  `ZCCombatEffectView` 按事件上的 `iceSlamHoldSeconds` 换帧。
                if (art.iceSlamFrames) setZCIceSlamFrames(art.iceSlamFrames);
                //  战士通用剑气（冲锋三卡）的 12 帧：同一个口径交给视图的全局持有者，
                //  `ZCCombatEffectView` 按事件上的 `flightSeconds` 分三段换帧。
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

    /** 从 `art.freeDecor` 铺纯表现装饰；不依赖模型，也不参与格子规则。*/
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

    renderSpawnSelection(selection: ZCSpawnSelection, hints: boolean): void {
        if (this.spawnSelectionView) {
            this.spawnSelectionView.render(selection.snapshot, hints);
        }
        this.renderWorld.renderSpawnSelection(selection, hints);
    }


    /**
     * 把 HUD 上那颗绿色对勾【确认位置】按钮借到棋盘层，让它跟着基地走。
     *
     * 是「借用」不是新建：需求 2 要的按钮就是 `ZCSpawnSelection.prefab/ConfirmSpawn`
     * （`btn_gou.png` 绿勾）。`ZCSpawnSelectionView` 已经在按选点合法性给它染色
     * （`CONFIRM_INVALID/READY/IDLE`）、在「等待其他玩家」期间隐藏它，并把 `TOUCH_END`
     * 接到 `actions.confirm()` —— 这些语义全部沿用，本方法只做两件事：换父级 + 关 Widget。
     * 所以这里不要再实例化一个自己的按钮（2026-10-15 已删掉手画的
     * `ui/ZCSpawnBaseConfirm`）：两套按钮会各有一套染色/显隐判据，必然分叉。
     *
     * 关 Widget 这一步不能省：按钮在选点 HUD 里靠 `cc.Widget`（水平居中 + 底边 200px）
     * 钉在屏幕底部，换到棋盘层后 Widget 仍会每帧按那套对齐规则把它拽回去，跟逐帧写的
     * 基地坐标打架 —— 表现为按钮卡在屏幕底部纹丝不动。
    */
    private borrowSpawnConfirmButton(): void {
        //  这里不判「按钮 / 父级是否存在」：`confirmButton` 是 `ZCSpawnSelection.prefab` 上的必填引用
        //（`ZCSpawnSelectionView` 声明 `Node = null!`），而本方法唯一的调用点是刚 `instantiate + setParent`
        // 完的 `startSpawnSelection` ⇒ 节点必然有效、也必然有父级。真掉绑定就该在这里炸，别静默不借。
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

    /**
     * 归还【确认位置】按钮：放回 `ZCSpawnSelection` 预制里的原位，恢复 Widget。
     *
     * 选点结束与退出对局都要调，而且必须在 `spawnSelectionView.node.destroy()` 之前调 ——
     * 按钮此刻挂在棋盘层下，不送回去它就不会跟着选点 HUD 一起销毁，会永久留在地图上。
     *
     * 顺手把世界层里的引用置 `null`：`Node.destroy()` 当帧 `isValid` 仍为 true，
     * 不置空会多写一帧坐标到正在销毁的节点上。
    */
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
        // 原父级已经没了（对局被强制拆掉）：按钮失去了归宿，直接销毁，别留在棋盘上。
        node.destroy();
    }

    /**
     * 守城（塔防）局的波次面板：按需实例化，非守城局直接销毁。
     *
     * 面板上两拨东西的生命周期不同（2026-11-09 用户）：
     * · 波次徽标（`IconBoss` + `第N/M波`）常驻，从第一波起一直挂着；
     * · 头像 / 名字 / 总血条这条「大血条」**只在 BOSS 波显示**，非 BOSS 怪只有头顶血条。
     *
     * 🔴 2026-11-20 恢复：SVN 合并把判据从 `currentWaveIsBoss` 回退成 `currentWaveId !== null`，
     * 于是普通小怪波（截图「第3/6波」）也挂上了首领大血条。模型 / 配置层的口径从未变过
     * （`ZCGameModel.defenceWaveProgress.currentWaveIsBoss` ← `defenceBossWaveIndex()`），
     * 只认这一份，别再用「有当前波」当「有首领」。
     *
     * 头像与名字按 `currentWaveCardId` 查 `loadDefenceBossArt()` 预扫好的表（解析必须同步命中，
     * 否则会先闪一帧空框再换成怪图）；`render` 每帧全量赋值，面板侧不做增量。
    */
    private renderBossPanel(model: IZCBattleRenderModel): void {
        const progress = model.defenceWaveProgress;
        if (!progress) {
            this.bossPanel?.node.destroy();
            this.bossPanel = null;
            return;
        }
        if (!this.bossPanel) {
            const prepared = this.preparedResources;
            //  同族简化：`preparedResources` 只在 `shutdown()` 里清空 ⇒ 与 `leaving` 恒等。
            if (this.leaving) return;
            const hud = this.hudView.node;
            if (!prepared.bossPanelPrefab) throw new Error('守城战斗缺少首领面板资源');
            const node = instantiate(prepared.bossPanelPrefab);
            node.layer = hud.layer;
            node.setParent(hud);
            // 位置归 prefab 的 Widget（左上角按 top=76 / left=129 钉住），这里不写 setPosition。
            this.bossPanel = node.getComponent(ZCHudBossPanel);
        }
        // 非 BOSS 波只留波次徽标：大血条（头像框 / 名字 / 总血条）整组收起。
        this.bossPanel.setBossBarVisible(progress.currentWaveIsBoss);
        const cardId = progress.currentWaveCardId;
        this.bossPanel.render(
            progress,
            cardId ? this.bossNames.get(cardId) ?? '' : '',
            cardId ? this.bossPortraits.get(cardId) ?? null : null,
        );
    }

    /**
     * 波次怪可能来自任一参战席位或完整卡牌目录；按与单位模型一致的卡 id 收集头像与名字。
     *
     * 头像走卡表 `headIcon`，异步加载完再落表；
     * 一张都拿不到就留空框，不阻断对局。
    */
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
