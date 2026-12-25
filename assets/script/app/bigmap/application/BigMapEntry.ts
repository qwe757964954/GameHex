import { createZCBattleSession } from '../../zcds/application/ZCBattlePreparation';
import { director, instantiate, Node, Prefab, SpriteFrame, UIOpacity, UITransform, view } from 'cc';
import { ResourceScope } from '../../../core/asset/ResourceScope';
import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import type { GameContext } from '../../../core/runtime/GameContext';
import type { ConfigService } from '../../../core/config/ConfigService';
import { GameRoute } from '../../../core/runtime/GameRoute';
import { EventMgr } from '../../../framework/event/EventMgr';
import { ProcedureManager } from '../../../framework/procedure/ProcedureManager';

import { POPUP_ROOT_NAME, PopupCloseReason } from '../../../framework/ui/PopupDef';
import { PopupManager } from '../../../framework/ui/PopupManager';
import { LineupBoardPage } from '../../card/LineupBoardPage';
import { cardRepository } from '../../card/CardRepository';
import { readRoleRow } from '../../main/MainRoleRow';
import { HeadArt } from '../../HeadArt';
import { spriteFramePath } from '../../ArtPaths';
import { toIdString } from '../../net/RequestGuard';
import { TerritoryChapterInfoRepository } from '../../territory/application/TerritoryChapterInfoRepository';
import { loadBigMapConfig } from './BigMapConfigLoader';
import { loadBigMapLayout } from './BigMapLayoutLoader';
import { NpcBigMapRankProvider } from './NpcBigMapRankProvider';
import { RemoteBigMapRankProvider } from './RemoteBigMapRankProvider';
import { BigMapModel } from './BigMapModel';
import { BigMapController } from './BigMapController';
import { BIGMAP_BATTLE_READY, BIGMAP_EDIT_LINEUP, BIGMAP_OPEN_RALLY, BIGMAP_OPEN_RALLY_AUTO_JOIN, BIGMAP_OPEN_RALLY_LIST, BigMapIntent, BigMapUiEvent, type IBigMapBattleReady, type IBigMapOpenRally, type IBigMapOpenRallyPanel } from './BigMapEvents';
import { loadRallyConfig } from '../../rally/model/RallyConfig';
import { RallyEntry } from '../../rally/application/RallyEntry';
import { resolveRallyLineupAttr } from '../../rally/application/RallyLineup';
import { BIGMAP_STATE_SLOT, createMemoryBigMapStorage, type IBigMapSaveOwner } from './BigMapSaveKeys';
import { BIGMAP_BUNDLE } from '../../../core/asset/BundleCatalog';

import { BigMapCampRepository } from './BigMapCampRepository';
import { GameNetBigMapCampGateway } from './GameNetBigMapCampGateway';
import { BigMapSlgInvalidateKind, BigMapSlgRepository } from './BigMapSlgRepository';
import { GameNetBigMapSlgGateway } from './GameNetBigMapSlgGateway';
import { BigMapPage } from '../view/BigMapPage';
import type { MainTabHost } from '../../main/MainTabHost';
import { withBigMapLayoutWorldSize, type IBigMapLayout } from '../model/BigMapLayout';
import type { IBigMapConfig } from '../model/BigMapTypes';

import { readItemCounts } from '../../card/ItemBag';

const BIGMAP_PAGE_HOST_PREFAB = 'ui/BigMapPageHost';

export class BigMapEntry {
    private static instance: BigMapEntry | null = null;

    private root: Node | null = null;
    private controller: BigMapController | null = null;
    private rallyEntry: RallyEntry | null = null;
    private createRallyEntry: (() => RallyEntry | null) | null = null;
    private battleSuspended = false;
    private rallyMonsterInstanceId = 0;
    private lineupEditing = false;
    private lineupPopup: LineupBoardPage | null = null;
    private saveOwner: IBigMapSaveOwner | null = null;
    private configCache: IBigMapConfig | null = null;

    private layoutCache: IBigMapLayout | null | undefined = undefined;
    private get context(): GameContext {
        const manager = ProcedureManager.instance;
        if (!manager) throw new Error('BigMapEntry requires the configured application context');
        return manager.context;
    }
    private opening = false;
    private sessionScope: ResourceScope | null = null;
    private stopBattleSwitch: (() => void) | null = null;

    private navigationHost: MainTabHost | null = null;
    private navHiddenByPage = false;
    private navVisibleBeforeHide = true;

    private onCloseCallback: (() => void) | null = null;

    private hudRestore: { node: Node; index: number } | null = null;

    static shared(): BigMapEntry {
        if (!BigMapEntry.instance) BigMapEntry.instance = new BigMapEntry();
        return BigMapEntry.instance;
    }

    get isOpen(): boolean {
        return !!this.root && this.root.isValid;
    }

    async open(configs: ConfigService, options?: {
        parent?: Node | null;
        returnHexId?: number;
        topInset?: number;
        bottomInset?: number;
        navigation?: MainTabHost | null;
        onClose?: (() => void) | null;
        lineupAttr?: () => CmdBattleRoleAttr | null;
    }): Promise<void> {
        const owner = this.readSaveOwner();
        if ((this.isOpen || this.opening) && !this.isSaveOwnerCurrent(this.saveOwner)) this.close();
        if (this.isOpen || this.opening) return;
        this.opening = true;
        this.saveOwner = owner;
        const scope = new ResourceScope('bigmap-session');
        this.sessionScope = scope;
        const alive = (): boolean => {

            return !scope.disposed && this.isSaveOwnerCurrent(owner);
        };
        try {
            const sourceConfig = await this.ensureConfig(configs);
            if (!alive()) {
                if (this.sessionScope === scope) this.close();
                else scope.dispose();
                return;
            }
            const layout = await this.ensureLayout(sourceConfig, scope);
            if (!alive()) {
                if (this.sessionScope === scope) this.close();
                else scope.dispose();
                return;
            }
            const config = layout
                ? withBigMapLayoutWorldSize(sourceConfig, layout)
                : sourceConfig;
            const rallyConfig = await loadRallyConfig(configs);
            if (!alive()) {
                if (this.sessionScope === scope) this.close();
                else scope.dispose();
                return;
            }
            const host = options?.parent && options.parent.isValid ? options.parent : null;
            const canvas = host ? null : this.findCanvas();
            if (!host && !canvas) {
                console.warn('[BigMapEntry] 找不到 Canvas，无法打开大世界');
                if (this.sessionScope === scope) this.close();
                else scope.dispose();
                return;
            }
            const size = view.getVisibleSize();
            const root = await this.instantiatePageHost(scope);

            if (!alive()) {
                root.destroy();
                if (this.sessionScope === scope) this.close();
                else scope.dispose();
                return;
            }
            const transform = root.getComponent(UITransform);
            const navigation = options?.navigation;
            const onMainRoot = !!host && !!navigation?.isValid && host === navigation.node;
            if (host) {

                const hostSize = host.getComponent(UITransform)?.contentSize;
                const hostHeight = hostSize?.height || size.height;
                const hudNode = host.getChildByName('TopHud');
                const hudHeight = hudNode?.getComponent(UITransform)?.height ?? 0;

                const hudBottom = hudNode ? hudNode.position.y - hudHeight / 2 : hostHeight / 2;
                const top = Math.max(Math.max(0, options?.topInset ?? 0), Math.max(0, hostHeight / 2 - hudBottom));
                const bottom = Math.max(0, options?.bottomInset ?? 0);
                const width = hostSize?.width || size.width;
                const height = Math.max(1, hostHeight - top - bottom);
                transform.setContentSize(width, height);
                root.setPosition(0, (bottom - top) / 2, 0);
                if (onMainRoot) {

                    navigation.mountOverlay(root);
                } else {
                    root.setParent(host);

                    if (hudNode) {
                        this.hudRestore = { node: hudNode, index: hudNode.getSiblingIndex() };
                        hudNode.setSiblingIndex(host.children.length - 1);
                    }
                }
            } else {
                transform.setContentSize(size.width, size.height);

                root.setParent(canvas);

                const popupRoot = canvas.getChildByName(POPUP_ROOT_NAME);
                if (popupRoot) root.setSiblingIndex(popupRoot.getSiblingIndex());
            }

            const online = owner !== null;
            const campRepository = online ? new BigMapCampRepository(new GameNetBigMapCampGateway(alive, scope), Date.now, scope) : undefined;
            const slgRepository = online ? new BigMapSlgRepository(
                new GameNetBigMapSlgGateway(alive, scope),
                config, () => Math.floor(Date.now() / 1000), undefined, scope,
            ) : undefined;
            const model = new BigMapModel({
                config,
                layout,

                storage: createMemoryBigMapStorage(),
                saveKey: BIGMAP_STATE_SLOT,

                adventureChapter: () => this.readAdventureChapter(),

                itemCounts: () => readItemCounts(),
                now: () => Math.floor(Date.now() / 1000),
                rankProvider: owner ? new RemoteBigMapRankProvider(owner.roleId,
                    alive, undefined, scope) : new NpcBigMapRankProvider(config),
                campRepository,
                canRequestBattle: owner !== null,
                slgRepository,
                selfRoleId: owner?.roleId ?? '',
                rallyConfig,
                scope,
            });

            const controller = new BigMapController(model, {
                context: this.context, campRepository, slgRepository, scope, returnHexId: options?.returnHexId,
                strictEvents: true,
            });
            const page = root.getComponent(BigMapPage);
            const createRallyEntry = () => owner ? new RallyEntry({
                context: this.context,
                config: rallyConfig,
                selfRoleId: owner.roleId,
                isAlive: alive,
                stamina: () => model.staminaAmount(),
                monsterCost: (targetId) => config.monsters.get(targetId)?.staminaCost ?? 0,
                targetName: (targetId) => config.monsters.get(targetId)?.name ?? '',
                targetTiers: (targetId) => config.monsters.get(targetId)?.battle?.rallyDamageBonusTiers ?? [],
                targetModelPath: (targetId) => config.monsters.get(targetId)?.battle?.modelPath ?? '',
                targetCoord: (targetId) => {
                    const world = model.world;
                    const sites = world.monsters.filter(site => site.monsterId === targetId);
                    const site = sites.find(site => site.instanceId === this.rallyMonsterInstanceId)
                        ?? (sites.length === 1 ? sites[0] : undefined);
                    const tile = site ? world.tileById.get(site.anchorHexId) : undefined;
                    return tile ? `X:${tile.column} Y:${tile.row}` : '';
                },
                lineupAttr: options?.lineupAttr ?? resolveRallyLineupAttr,
                invalidateAction: () => slgRepository?.invalidate(BigMapSlgInvalidateKind.Game),
                onAutoJoinChange: (open) => page?.setRallyAutoJoinOpen(open),
                onTeamChange: (hasTeam) => {
                    if (!hasTeam) this.rallyMonsterInstanceId = 0;
                    else EventMgr.instance.emit(BigMapUiEvent.Intent, { scope: controller.eventScope, intent: { kind: BigMapIntent.Clear } });
                },
            }) : null;

            this.createRallyEntry = createRallyEntry;
            const rallyEntry = createRallyEntry();
            const opacity = root.getComponent(UIOpacity);
            opacity.opacity = 0;
            const navigationHeight = navigation?.isValid ? navigation.navBarHeight : 0;
            this.root = root;
            this.controller = controller;
            this.rallyEntry = rallyEntry;
            EventMgr.instance.on(BIGMAP_BATTLE_READY, this.onBattleReady, this);
            EventMgr.instance.on(BIGMAP_OPEN_RALLY, this.onOpenRally, this);
            EventMgr.instance.on(BIGMAP_OPEN_RALLY_LIST, this.onOpenRallyList, this);
            EventMgr.instance.on(BIGMAP_OPEN_RALLY_AUTO_JOIN, this.onOpenRallyAutoJoin, this);
            EventMgr.instance.on(BIGMAP_EDIT_LINEUP, this.onEditLineup, this);
            EventMgr.instance.on(BigMapUiEvent.Disposed, this.onPageDisposed, this);
            rallyEntry?.start();
            controller.start();
            this.onCloseCallback = options?.onClose ?? null;

            void controller.initialize().then((ok) => {
                if (ok || !alive() || !root.isValid) return;
                console.warn('[BigMapEntry] 基地信息同步失败：build / game / action 至少一项没回来，'
                    + '建造与升级会一直提示「正在同步基地信息」（先看上面有没有「SLG 请求被拦下」的告警）');
            }).catch((error: unknown) => {
                if (alive() && root.isValid) {
                    console.warn('[BigMapEntry] 基地信息同步失败', error);
                }
            });

            if (!TerritoryChapterInfoRepository.instance.current) {
                void TerritoryChapterInfoRepository.instance.refresh().then(() => {
                    if (!alive() || !root.isValid) return;
                    this.controller?.refreshUnlockContext();
                });
            }
            await page.initialize(controller.snapshot, controller.resources, layout?.background ?? '', navigationHeight, async (pageScope) => {
                const role = readRoleRow();
                if (!role || pageScope.disposed) return null;
                const resolver = await HeadArt.loadHeadArtResolver(configs);
                if (pageScope.disposed) return null;
                return HeadArt.loadHeadFrame(toIdString(role.img), (name, root) => (
                    controller.resources.assets.load(spriteFramePath(root, name), SpriteFrame, { scope: pageScope })
                ), resolver);
            }, controller.eventScope, options?.returnHexId, () => cardRepository.getCachedLineupPower());
            if (scope.disposed || !root.isValid) {
                if (this.sessionScope === scope) this.close();
                else scope.dispose();
                return;
            }
            if (!this.isSaveOwnerCurrent(owner)) {
                this.close();
                return;
            }
            if (onMainRoot && navigation?.isValid) {

                this.navigationHost = navigation;
                page.setDockVisibilityListener(this.onDockVisibility);
            }
            opacity.opacity = 255;
        } catch (error) {
            if (this.sessionScope === scope) this.close();
            else scope.dispose();
            if (isResourceLoadCancelled(error)) return;
            throw error;
        } finally {
            if (this.sessionScope === scope) this.opening = false;
        }
    }

    private onPageDisposed(event?: { readonly scope?: string }): void {
        const controller = this.controller;
        if (!controller || !this.root) return;
        if (event?.scope !== controller.eventScope) return;
        this.close();
    }

    private onOpenRally(event?: IBigMapOpenRally): void {
        const controller = this.controller;
        if (!controller || !this.root?.isValid || !event) return;
        if (event.scope !== controller.eventScope) return;
        if (!this.rallyEntry?.teamModel.team) this.rallyMonsterInstanceId = event.instanceId;
        this.rallyEntry?.create(event.monsterId);
    }

    private onOpenRallyList(event?: IBigMapOpenRallyPanel): void {
        const controller = this.controller;
        if (!controller || !this.root?.isValid || !event) return;
        if (event.scope !== controller.eventScope) return;
        this.rallyEntry?.openList();
    }

    private onOpenRallyAutoJoin(event?: IBigMapOpenRallyPanel): void {
        const controller = this.controller;
        if (!controller || !this.root?.isValid || !event) return;
        if (event.scope !== controller.eventScope) return;
        this.rallyEntry?.openAutoJoin();
    }

    private onEditLineup(event?: IBigMapOpenRallyPanel): void {
        const controller = this.controller;
        if (!controller || !this.root?.isValid || !event) return;
        if (event.scope !== controller.eventScope) return;
        void this.openLineupEditor();
    }

    /** 「出战阵容」条：拉起公共布阵面板，关闭后刷新阵容战力并重绘详情弹窗。 */
    private async openLineupEditor(): Promise<void> {
        const scope = this.sessionScope;
        if (this.lineupEditing || !scope || scope.disposed || PopupManager.inst.get(LineupBoardPage)) return;
        this.lineupEditing = true;
        try {
            const popup = await LineupBoardPage.open({
                scope,
                closeOnBlank: false,
                onClose: () => {
                    this.lineupEditing = false;
                    this.lineupPopup = null;
                    if (this.sessionScope === scope && !scope.disposed) void this.refreshLineupAfterEdit(scope);
                },
            });
            if (!popup) this.lineupEditing = false;
            else if (this.sessionScope !== scope || scope.disposed) popup.close(PopupCloseReason.Force);
            else this.lineupPopup = popup;
        } catch (error) {
            this.lineupEditing = false;
            console.warn('[BigMapEntry] 出战阵容打开失败', error);
        }
    }

    private async refreshLineupAfterEdit(scope: ResourceScope): Promise<void> {
        try {
            await cardRepository.refreshLineupPower();
        } catch (error) {
            console.warn('[BigMapEntry] 出战阵容战力刷新失败', error);
        }
        if (this.sessionScope !== scope || scope.disposed || !this.root?.isValid) return;
        this.root.getComponent(BigMapPage)?.refreshLineupPower();
    }

    private onBattleReady({ battle, battleType, returnHexId, rally, rallyAutoJoin }: IBigMapBattleReady): void {
        const controller = this.controller;
        const saveOwner = this.saveOwner;
        if (!controller || !saveOwner || !this.root?.isValid || !this.isSaveOwnerCurrent(saveOwner)) {
            controller?.cancelEnteringBattle();
            return;
        }
        try {
            const session = createZCBattleSession(this.context, {
                owner: controller.scope,
                params: { battle, slgBattleType: battleType, slgReturnHexId: returnHexId, selfRoleId: saveOwner.roleId, rallyBattle: rally === true, rallyAutoJoin },
            });

            this.stopBattleSwitch?.();
            this.stopBattleSwitch = ProcedureManager.onSwitchSettled(entered => {
                this.stopBattleSwitch?.();
                this.stopBattleSwitch = null;
                if (!this.isSaveOwnerCurrent(saveOwner)) return;
                if (entered) {
                    if (!this.navigationHost) this.close();
                } else controller.cancelEnteringBattle();
            });
            ProcedureManager.navigate(GameRoute.Battle, {
                battle, slgBattleType: battleType, slgReturnHexId: returnHexId, session, selfRoleId: saveOwner.roleId,
            });
        } catch (error) {
            this.stopBattleSwitch?.();
            this.stopBattleSwitch = null;
            controller.cancelEnteringBattle();
            console.error('[BigMapEntry] 战斗交接失败', error);
        }
    }

    /** 城池（大地图）模式或基地建造面板展开时统一收起主底栏，关页/切回基地时恢复。 */
    private readonly onDockVisibility = (visible: boolean): void => {
        const host = this.navigationHost;
        if (!host?.isValid || !host.navBar?.isValid) return;
        if (visible) {
            if (this.navHiddenByPage) return;
            this.navHiddenByPage = true;
            this.navVisibleBeforeHide = host.navBar.active;
            host.setNavBarVisible(false);
            return;
        }
        this.restoreNavBar();
    };

    private restoreNavBar(): void {
        if (!this.navHiddenByPage) return;
        this.navHiddenByPage = false;
        const host = this.navigationHost;
        if (host?.isValid) host.setNavBarVisible(this.navVisibleBeforeHide);
    }

    suspendForBattle(): boolean {
        if (!this.isOpen || this.opening || !this.controller || !this.isSaveOwnerCurrent(this.saveOwner)) return false;
        this.controller.suspendForBattle();
        this.root?.getComponent(BigMapPage)?.suspendForBattle();
        this.rallyEntry?.dispose();
        this.rallyEntry = null;
        this.rallyMonsterInstanceId = 0;
        this.battleSuspended = true;
        return true;
    }

    canResumeAfterBattle(): boolean {
        return this.battleSuspended && this.isOpen && this.isSaveOwnerCurrent(this.saveOwner);
    }

    resumeAfterBattle(returnHexId?: number): void {
        if (!this.canResumeAfterBattle() || !this.controller) return;
        this.battleSuspended = false;
        this.controller.resumeAfterBattle(returnHexId);
        this.rallyEntry = this.createRallyEntry?.() ?? null;
        this.rallyEntry?.start();
    }

    close(): void {
        const scope = this.sessionScope;
        this.sessionScope = null;
        EventMgr.instance.offTarget(this);
        this.lineupPopup?.close(PopupCloseReason.Force);
        this.lineupPopup = null;
        this.lineupEditing = false;
        this.controller?.resources.sessionAssets.pauseWarmup?.();
        this.opening = false;
        this.restoreNavBar();
        this.navigationHost = null;
        this.stopBattleSwitch?.();
        this.stopBattleSwitch = null;
        this.rallyEntry?.dispose();
        this.rallyEntry = null;
        this.createRallyEntry = null;
        this.battleSuspended = false;
        this.rallyMonsterInstanceId = 0;
        this.controller?.dispose();
        scope?.dispose();
        if (this.root?.isValid) this.root.destroy();
        this.root = null;
        this.controller = null;
        this.saveOwner = null;
        const hud = this.hudRestore;
        this.hudRestore = null;
        if (hud && hud.node.isValid) hud.node.setSiblingIndex(hud.index);

        const callback = this.onCloseCallback;
        this.onCloseCallback = null;
        callback?.();
    }

    private async ensureConfig(configs: ConfigService): Promise<IBigMapConfig> {
        if (!this.configCache) this.configCache = await loadBigMapConfig(configs);
        return this.configCache;
    }

    private async ensureLayout(config: IBigMapConfig, scope: ResourceScope): Promise<IBigMapLayout | null> {
        if (this.layoutCache !== undefined) return this.layoutCache;
        const layout = await loadBigMapLayout(this.context.assets, config, { scope });
        this.layoutCache = layout;
        return layout;
    }

    private readAdventureChapter(): number {
        try {
            return (TerritoryChapterInfoRepository.instance.current?.chapters ?? [])
                .reduce((max, chapter) => Math.max(max, chapter), 1);
        } catch (error) {
            console.warn('[BigMapEntry] 读取冒险进度失败，按第 1 章处理', error);
            return 1;
        }
    }

    private readSaveOwner(): IBigMapSaveOwner | null {
        const role = readRoleRow();
        if (!role) return null;
        const roleId = toIdString(role.id).trim();
        const serverId = toIdString(role.selectServerId).trim();
        return roleId && serverId && roleId !== '0' && serverId !== '0' ? { roleId, serverId } : null;
    }

    private isSaveOwnerCurrent(owner: IBigMapSaveOwner | null): boolean {
        const current = this.readSaveOwner();
        return owner?.roleId === current?.roleId && owner?.serverId === current?.serverId;
    }

    private async instantiatePageHost(scope: ResourceScope): Promise<Node> {
        const prefab = await this.context.assets.load(BIGMAP_PAGE_HOST_PREFAB, Prefab, { bundle: BIGMAP_BUNDLE, scope });
        return instantiate(prefab);
    }

    private findCanvas(): Node | null {
        const scene = director.getScene();
        if (!scene) return null;
        return scene.getChildByName('Canvas') ?? scene.children[0] ?? null;
    }
}
