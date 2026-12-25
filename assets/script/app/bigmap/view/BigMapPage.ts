import { _decorator, Component, instantiate, Prefab, SpriteFrame, UITransform, view } from 'cc';
import { ResourceScope } from '../../../core/asset/ResourceScope';
import type { IControllerResources } from '../../../framework/controller/ControllerBase';
import { loadBigMapArt, type IBigMapArt } from '../application/BigMapArtLoader';
import { type IBigMapCityView, type IBigMapViewState, BigMapMode } from '../application/BigMapViewState';
import { BigMapWorldView } from './BigMapWorldView';
import { HeadArt } from '../../HeadArt';
import { spriteFramePath } from '../../ArtPaths';
import { BIGMAP_CAMP_ROLE_TEXT, formatBigMapCampRoleDetail, BigMapCampRoleStatus } from '../model/BigMapCampRoleInfo';
import { BIGMAP_CAMP_MOVE_TEXT } from '../model/BigMapCampMove';

import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { PopupManager } from '../../../framework/ui/PopupManager';
import { showRewardQueued } from '../../showReward/ShowRewardLauncher';
import { Toast } from '../../common/Toast';
import { CommonTips } from '../../common/CommonTips';
import { BigMapCityPopup, type IBigMapCityPopupContent } from './BigMapCityPopup';
import { BigMapInfoPopup, type IBigMapInfoPopupContent } from './BigMapInfoPopup';
import { BigMapMonsterPopup, type IBigMapMonsterPopupContent } from './BigMapMonsterPopup';
import type { IBigMapPlotCardContent } from './BigMapPlotCard';
import { BigMapPageLayout } from './BigMapPageLayout';
import {
    buildBigMapCityPopupContent,
    buildBigMapInfoPopupContent,
    buildBigMapMonsterPopupContent,
    buildBigMapOtherBaseDefenseContent,
    buildBigMapPlotCardContent,
} from './BigMapPageContent';
import { BIGMAP_TOP_HUD_HEIGHT } from './BigMapTopHudTypes';

import { EventMgr } from '../../../framework/event/EventMgr';
import { BigMapUiEvent, BigMapViewEvent, type IBigMapIntentEvent, type IBigMapRenderEvent, type IBigMapViewCommandEvent, BigMapIntent, BigMapViewCommand } from '../application/BigMapEvents';

const { ccclass } = _decorator;

const FOOTER_HEIGHT = 88;

const BIGMAP_PAGE_PREFAB_PATH = 'ui/BigMapPage';
const BIGMAP_WORLD_PREFAB_PATH = 'ui/BigMapWorldView';

@ccclass('BigMapPage')
export class BigMapPage extends Component {
    private data: IBigMapViewState | null = null;
    private ready = false;
    private baseBuilt = false;
    private initialWorldFocus: number | undefined;

    private eventScope = '';

    private mode: BigMapMode = BigMapMode.Base;
    private navigationHeight = FOOTER_HEIGHT;
    private controllerResources: IControllerResources = null;

    private get artScope(): ResourceScope { return this.controllerResources.scope; }

    private layout: BigMapPageLayout = null;
    private worldView: BigMapWorldView = null;

    private cityPopupOpened = false;
    private infoPopupOpening = false;
    private infoPopupRevision = 0;
    private infoPopupContent: IBigMapInfoPopupContent | null = null;
    private monsterPopupOpening = false;
    private monsterPopupRevision = 0;
    private monsterPopupContent: IBigMapMonsterPopupContent | null = null;

    private focusedCityId = 0;

    private art: IBigMapArt | null = null;
    private enteringBattle = false;

    private selectedCityId = 0;
    private selectedMonsterId = 0;
    private selectedPlotHexId = -1;

    private pendingMoveInstanceId = 0;
    private baseActionPending = false;
    private rallyAutoJoinOpen = false;
    private playerPortraitLoader: ((scope: ResourceScope) => Promise<SpriteFrame | null>) | null = null;
    private lineupPower: (() => number | null) | null = null;
    private playerPortrait: SpriteFrame | null = null;
    private readonly rolePortraits = new Map<string, SpriteFrame | null>();

    async initialize(data: IBigMapViewState, resources: IControllerResources, background = '', navigationHeight = FOOTER_HEIGHT,
        playerPortraitLoader: ((scope: ResourceScope) => Promise<SpriteFrame | null>) | null = null,
        eventScope = '', returnHexId?: number, lineupPower: (() => number | null) | null = null): Promise<void> {
        this.controllerResources = resources;
        this.data = data;
        this.eventScope = eventScope;
        this.initialWorldFocus = returnHexId;
        this.lineupPower = lineupPower;
        EventMgr.instance.on(BigMapViewEvent.Render, this.onRender, this);
        EventMgr.instance.on(BigMapViewEvent.Command, this.onCommand, this);
        EventMgr.instance.on(BigMapUiEvent.Intent, this.onIntent, this);
        this.navigationHeight = navigationHeight;
        this.playerPortraitLoader = playerPortraitLoader;
        await Promise.all([
            this.loadPageLayout(),
            this.loadWorldView(),
            this.loadArt(background, data),
        ]);
        if (!this.isValid || this.artScope.disposed) return;
        this.layout?.setEventScope?.(this.eventScope);
        this.worldView?.setEventScope?.(this.eventScope);
        this.buildUi(this.data);
        this.ready = true;
        this.render(this.data);
        if (this.eventScope) EventMgr.instance.emit(BigMapUiEvent.Ready, { scope: this.eventScope });
        else EventMgr.instance.emit(BigMapUiEvent.Ready);
        this.initialWorldFocus = undefined;
    }

    setDockVisibilityListener(listener: ((visible: boolean) => void) | null): void {
        this.layout?.setDockVisibilityListener(listener);
    }

    setRallyAutoJoinOpen(open: boolean): void {
        this.rallyAutoJoinOpen = open;
        this.layout?.setRallyAutoJoinOpen(open);
    }

    private async loadPageLayout(): Promise<void> {
        let prefab: Prefab;
        try {
            prefab = await this.controllerResources.assets.load(BIGMAP_PAGE_PREFAB_PATH, Prefab, { scope: this.artScope });
        } catch (error) {
            if (!this.isValid || this.artScope.disposed) return;
            throw error;
        }
        if (!this.isValid || this.artScope.disposed) return;
        const node = instantiate(prefab);
        const layout = node.getComponent(BigMapPageLayout);
        if (!layout) {
            node.destroy();
            throw new Error('[BigMapPage] 页面预制体缺少 BigMapPageLayout');
        }
        node.setParent(this.node);
        this.layout = layout;
    }

    private async loadWorldView(): Promise<void> {
        let prefab: Prefab;
        try {
            prefab = await this.controllerResources.assets.load(BIGMAP_WORLD_PREFAB_PATH, Prefab, { scope: this.artScope });
        } catch (error) {
            if (!this.isValid || this.artScope.disposed) return;
            throw error;
        }
        if (!this.isValid || this.artScope.disposed) return;
        const node = instantiate(prefab);
        node.setParent(this.node);
        const worldView = node.getComponent(BigMapWorldView);
        if (!worldView) {
            node.destroy();
            throw new Error('[BigMapPage] 地图预制体缺少 BigMapWorldView');
        }
        this.worldView = worldView;
    }

    private async loadArt(background: string, data: IBigMapViewState): Promise<void> {
        const [art, portrait] = await Promise.all([
            loadBigMapArt(this.controllerResources.assets, this.artScope, background, data.resourceIcons,
                data.buildingConfigs, data.campConfigs),
            this.playerPortraitLoader ? this.playerPortraitLoader(this.artScope).catch((error: unknown) => {
                console.warn('[BigMapPage] 玩家头像加载失败', error);
                return null;
            }) : Promise.resolve(null),
        ]);
        if (!this.isValid || this.artScope.disposed) return;
        this.art = art;
        this.playerPortrait = portrait;
    }

    private applyArt(): void {
        const art = this.art;
        if (!art) return;
        this.worldView.setArt(art);
        this.worldView.setPlayerPortrait(this.playerPortrait);

        this.layout.setArt(art);
        this.layout.setPlayerPortrait(this.playerPortrait);
    }

    private get size(): { width: number; height: number } {
        const size = view.getVisibleSize();
        const transform = this.node.getComponent(UITransform);
        return {
            width: (transform && transform.width) || size.width,
            height: (transform && transform.height) || size.height,
        };
    }

    private buildUi(data: IBigMapViewState): void {
        const { width, height } = this.size;
        this.baseBuilt = false;
        const ui = this.layout;
        ui.initialize(data, this.navigationHeight);
        ui.setRallyAutoJoinOpen(this.rallyAutoJoinOpen);
        ui.mountWorld(this.worldView.node);
        this.worldView.node.setPosition(0, 0, 0);

        this.applyArt();
        const insets = { top: BIGMAP_TOP_HUD_HEIGHT, bottom: this.navigationHeight };
        this.worldView.build(data, width, height, insets, this.initialWorldFocus);
        this.mode = data.ui.mode;
        this.ensureBase(data);
        this.applyMode();
    }

    private applyMode(): void {
        this.worldView.node.active = this.mode === BigMapMode.World;
    }

    private sendIntent(intent: IBigMapIntentEvent['intent']): void {
        if (!this.ready || this.enteringBattle) return;
        EventMgr.instance.emit(BigMapUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent });
    }

    private acceptsScope(scope?: string): boolean {
        return !this.eventScope || scope === this.eventScope;
    }
    private onIntent(event: IBigMapIntentEvent): void {
        if (!this.acceptsScope(event.scope)) return;
        const data = this.data;
        if (event.intent.kind !== BigMapIntent.ConfirmCampMove || !data || !data.ui.campMoveTargetValid) return;
        const name = this.campMoveTargetName(data, data.ui.selectedBaseHexId);
        void CommonTips.open({
            userData: {
                content: `是否把基地搬到这个【${name}】所在的范围`,
                sureText: '确定',
                cancelText: '取消',
                onSure: () => this.sendIntent({ kind: BigMapIntent.Primary }),
                onCancel: () => this.sendIntent({ kind: BigMapIntent.Clear }),
            },
        });
    }
    private campMoveTargetName(data: IBigMapViewState, hexId: number): string {
        for (const city of data.cities.values()) {
            if (city.hexId === hexId) return city.name;
        }
        const base = data.world.bases.find((entry) => entry.hexId === hexId);
        if (base) return base.name;
        return data.cities.get(data.ui.pendingCampMoveId)?.name ?? '据点名';
    }
    private onRender(event: IBigMapRenderEvent): void {
        if (!this.acceptsScope(event.scope)) return;
        this.data = event.state;
        if (this.ready) this.render(event.state);
    }
    private onCommand(event: IBigMapViewCommandEvent): void {
        if (!this.acceptsScope(event.scope)) return;
        if (!this.ready) return;
        const command = event.command;
        if (command.kind === BigMapViewCommand.Rewards) {
            showRewardQueued(command.rewards.map(reward => ({ resId: reward.resId, number: reward.amount })));
        }         else if (command.kind === BigMapViewCommand.Feedback) this.feedback(command);
        else if (command.kind === BigMapViewCommand.FocusWorld) {
            if (command.hexId !== this.initialWorldFocus) this.worldView.focusOn(command.hexId);
        }
        else if (command.kind === BigMapViewCommand.CampMoveBuilt) this.worldView.playCampMoveBuildFx(command.hexId);
        else this.layout.focusBase(command.hexId);
    }
    private render(data: IBigMapViewState): void {
        this.data = data;
        const ui = data.ui;
        this.mode = ui.mode;
        this.selectedCityId = ui.selectedCityId;
        this.selectedMonsterId = ui.selectedMonsterId;
        this.selectedPlotHexId = ui.selectedPlotHexId;
        this.pendingMoveInstanceId = ui.pendingMoveInstanceId;
        this.baseActionPending = ui.baseActionPending;
        this.enteringBattle = ui.enteringBattle;
        this.applyMode();
        this.refreshAll(data);
    }

    private ensureBase(data: IBigMapViewState): void {
        if (this.mode !== BigMapMode.Base || this.baseBuilt) return;
        const { width, height } = this.size;
        this.layout.buildBase(data, width, height, (this.navigationHeight - BIGMAP_TOP_HUD_HEIGHT) / 2);
        this.baseBuilt = true;
    }

    private refreshAll(data: IBigMapViewState): void {
        this.ensureBase(data);
        this.loadRolePortraits(data);
        this.layout.render(data);
        this.refreshInfo(data);

        if (this.mode === BigMapMode.World) this.worldView.render(data);
    }

    private refreshInfo(data: IBigMapViewState): void {
        if (this.enteringBattle) {
            this.closeInfoPopup();
            this.closeMonsterPopup();
            this.closeCityPopup();

            this.layout.renderPlotCard(null);
            return;
        }
        this.refreshInfoContent(data);
    }

    private showCityPopup(city: IBigMapCityView): void {
        const content = this.buildCityPopupContent(city);
        const opened = PopupManager.inst.get(BigMapCityPopup);
        if (opened) {
            opened.setEventScope?.(this.eventScope);
            opened.render(content);
            this.cityPopupOpened = true;
            return;
        }

        if (this.cityPopupOpened) return;
        this.cityPopupOpened = true;
        void BigMapCityPopup.open({
            userData: { ...content, eventScope: this.eventScope },
            onClose: () => {
                this.cityPopupOpened = false;
            },
        }).then((popup) => {
            if (!popup) {
                this.cityPopupOpened = false;
                return;
            }
            const data = this.data;
            popup?.setEventScope?.(this.eventScope);
            if (!this.isValid || !data || data.ui.campRolesVisible || data.ui.selectedCityId === 0 || data.ui.mode !== BigMapMode.World) {
                this.forceClosePopup(popup);
                return;
            }
            const current = data.cities.get(data.ui.selectedCityId);
            if (current) popup.render(this.buildCityPopupContent(current));
        }).catch((error: unknown) => {
            this.cityPopupOpened = false;
            console.warn('[BigMapPage] 城池弹窗打开失败', error);
        });
    }

    private closeCityPopup(): void {
        if (!this.cityPopupOpened) return;
        this.cityPopupOpened = false;
        PopupManager.inst.closeByClass(BigMapCityPopup, PopupCloseReason.Force);
    }

    private buildCityPopupContent(city: IBigMapCityView): IBigMapCityPopupContent {
        return buildBigMapCityPopupContent(city);
    }
    private refreshInfoContent(data: IBigMapViewState): void {
        if (data.ui.pendingCampMoveId > 0 && data.ui.selectedBaseHexId >= 0) {
            this.closeCityPopup();
            this.closeMonsterPopup();
            this.closeInfoPopup();
            return;
        }
        if (data.ui.otherBaseDefenseVisible && data.ui.selectedOtherBaseHexId >= 0) {
            this.closeCityPopup();
            this.closeMonsterPopup();
            const defense = buildBigMapOtherBaseDefenseContent(data);
            if (defense) {
                this.showInfoPopup(defense);
                return;
            }
        }
        this.layout.renderPlotCard(this.buildPlotCardContent(data));
        const city = this.mode === BigMapMode.World && this.selectedCityId !== 0 ? data.cities.get(this.selectedCityId) : null;
        if (city && data.ui.campRolesVisible) {
            this.closeCityPopup();
            this.closeMonsterPopup();
            const roles = city.campRoles;
            const index = roles.length > 0 && data.ui.campRoleIndex >= 0 ? data.ui.campRoleIndex % roles.length : -1;
            const role = roles[index];
            const empty = city.campRolesStatus === BigMapCampRoleStatus.Failed ? BIGMAP_CAMP_ROLE_TEXT.failed
                : city.campRolesStatus === BigMapCampRoleStatus.Ready ? BIGMAP_CAMP_ROLE_TEXT.empty : BIGMAP_CAMP_ROLE_TEXT.pending;
            const confirming = data.ui.confirmingPlayerAttack;
            const missing = !!data.ui.campRoleId && !role;
            const canAttack = !!role && !data.playerAttackReason && !this.baseActionPending;
            const attackText = this.baseActionPending ? BIGMAP_CAMP_ROLE_TEXT.attacking
                : data.playerAttackReason || (confirming ? BIGMAP_CAMP_ROLE_TEXT.confirm : BIGMAP_CAMP_ROLE_TEXT.attack);
            this.showInfoPopup({
                title: confirming ? BIGMAP_CAMP_ROLE_TEXT.confirmTitle
                    : `${city.name} · 驻守玩家${role ? `（${index + 1}/${roles.length}）` : ''}`,
                body: role ? formatBigMapCampRoleDetail(role) : missing ? BIGMAP_CAMP_ROLE_TEXT.missing : empty,
                icon: role ? this.rolePortraits.get(role.avatarId) ?? null : null,
                primary: confirming ? { text: missing ? BIGMAP_CAMP_ROLE_TEXT.unavailable : attackText, enabled: canAttack }
                    : { text: BIGMAP_CAMP_MOVE_TEXT.moveHere, enabled: !this.baseActionPending },
                secondary: confirming ? { text: BIGMAP_CAMP_ROLE_TEXT.back, enabled: !this.baseActionPending }
                    : { text: BIGMAP_CAMP_ROLE_TEXT.next, enabled: roles.length > (missing ? 0 : 1) && !this.baseActionPending },
                attack: !confirming && role ? { roleId: role.roleId, text: attackText, enabled: canAttack } : null,
            });
            return;
        }
        if (city) {
            this.closeInfoPopup();
            this.closeMonsterPopup();
            this.showCityPopup(city);
            if (this.focusedCityId !== city.cityId) {
                this.focusedCityId = city.cityId;
                this.sendIntent({ kind: BigMapIntent.Secondary });
            }
            return;
        }
        this.focusedCityId = 0;
        this.closeCityPopup();
        const monsterContent = this.buildMonsterPopupContent(data);
        if (monsterContent) {
            this.closeInfoPopup();
            this.showMonsterPopup(monsterContent);
            return;
        }
        this.closeMonsterPopup();
        const content = this.buildInfoPopupContent(data);
        if (content) this.showInfoPopup(content);
        else this.closeInfoPopup();
    }

    private buildMonsterPopupContent(data: IBigMapViewState): IBigMapMonsterPopupContent | null {
        return buildBigMapMonsterPopupContent(data, this.mode, this.selectedMonsterId, this.baseActionPending, this.art);
    }

    private async showMonsterPopup(content: IBigMapMonsterPopupContent): Promise<void> {
        this.monsterPopupContent = content;
        const opened = PopupManager.inst.get(BigMapMonsterPopup);
        if (opened) { opened.setEventScope?.(this.eventScope); opened.render(content); return; }
        if (this.monsterPopupOpening) return;
        const revision = ++this.monsterPopupRevision;
        this.monsterPopupOpening = true;
        try {
            const popup = await BigMapMonsterPopup.open({ userData: { ...content, eventScope: this.eventScope } });
            if (!this.isValid || revision !== this.monsterPopupRevision || !this.monsterPopupContent) {
                this.forceClosePopup(popup);
                return;
            }
            if (popup) {
                popup.setEventScope?.(this.eventScope);
                popup.render(this.monsterPopupContent);
            }
        } catch (error) {
            console.warn('[BigMapPage] 精英野怪弹窗打开失败', error);
        } finally {
            if (revision === this.monsterPopupRevision) this.monsterPopupOpening = false;
        }
    }

    private closeMonsterPopup(): void {
        if (!this.monsterPopupContent && !this.monsterPopupOpening) return;
        this.monsterPopupContent = null;
        this.monsterPopupOpening = false;
        this.monsterPopupRevision += 1;
        PopupManager.inst.closeByClass(BigMapMonsterPopup, PopupCloseReason.Force);
    }

    private buildPlotCardContent(data: IBigMapViewState): IBigMapPlotCardContent | null {
        return buildBigMapPlotCardContent(data, this.mode, this.selectedPlotHexId, this.pendingMoveInstanceId, this.art);
    }

    private buildInfoPopupContent(data: IBigMapViewState): IBigMapInfoPopupContent | null {
        return buildBigMapInfoPopupContent(data, this.mode, this.selectedMonsterId, this.baseActionPending, this.art,
            this.lineupPower ? this.lineupPower() : null);
    }

    /** 布阵面板关闭后刷新详情弹窗里的出战阵容战力与战力评估。 */
    refreshLineupPower(): void {
        if (this.data) this.refreshInfoContent(this.data);
    }
    private async showInfoPopup(content: IBigMapInfoPopupContent): Promise<void> {
        this.infoPopupContent = content;
        const opened = PopupManager.inst.get(BigMapInfoPopup);
        if (opened) { opened.setEventScope?.(this.eventScope); opened.render(content); return; }
        if (this.infoPopupOpening) return;
        const revision = ++this.infoPopupRevision;
        this.infoPopupOpening = true;
        try {
            const popup = await BigMapInfoPopup.open({ userData: { ...content, eventScope: this.eventScope } });
            if (!this.isValid || revision !== this.infoPopupRevision || !this.infoPopupContent) {
                this.forceClosePopup(popup);
                return;
            }
            if (popup) {
                popup.setEventScope?.(this.eventScope);
                popup.render(this.infoPopupContent);
            }
        } catch (error) {
            console.warn('[BigMapPage] 详情弹窗打开失败', error);
        } finally {
            if (revision === this.infoPopupRevision) this.infoPopupOpening = false;
        }
    }
    private forceClosePopup(popup: { close(reason: PopupCloseReason): void; readonly isPopupOpen?: boolean } | null): void {
        if (!popup || typeof popup.close !== 'function' || popup.isPopupOpen === false) return;
        popup.close(PopupCloseReason.Force);
    }

    private closeInfoPopup(): void {
        this.infoPopupContent = null;
        this.infoPopupOpening = false;
        this.infoPopupRevision += 1;
        PopupManager.inst.closeByClass(BigMapInfoPopup, PopupCloseReason.Force);
    }

    private feedback(feedback: { ok: boolean; message: string }): void {
        if (feedback.message) Toast.show(feedback.message);
    }

    private loadRolePortraits(data: IBigMapViewState): void {
        for (const city of data.cities.values()) {
            const champion = city.rankEntries.find((row) => row.rank === 1);
            this.ensureRolePortrait(champion?.avatarId);

            for (const role of city.campRoles) this.ensureRolePortrait(role.avatarId);
        }
    }
    private ensureRolePortrait(avatarId: string | undefined): void {
        if (!avatarId || this.rolePortraits.has(avatarId)) return;
        this.rolePortraits.set(avatarId, null);
        void this.loadRolePortrait(avatarId);
    }
    private async loadRolePortrait(avatarId: string): Promise<void> {
        const resources = this.controllerResources;
        let frame: SpriteFrame | null = null;
        try {
            frame = await HeadArt.loadHeadFrame(avatarId, (name, root) =>
                resources.assets.load(spriteFramePath(root, name), SpriteFrame, { scope: resources.scope }));
        } catch (error) {
            console.warn('[BigMapPage] 驻守玩家头像加载失败', error);
        }
        if (!this.isValid || resources.scope.disposed) return;
        this.rolePortraits.set(avatarId, frame);
        this.worldView.setRolePortrait(avatarId, frame);
        if (this.data) this.refreshInfo(this.data);
    }

    suspendForBattle(): void {
        this.enteringBattle = true;
        this.closeInfoPopup();
        this.closeMonsterPopup();
        this.closeCityPopup();
        this.setRallyAutoJoinOpen(false);
    }

    onDestroy(): void {
        this.ready = false;
        this.closeInfoPopup();
        this.closeMonsterPopup();
        this.closeCityPopup();
        if (this.data) {
            if (this.eventScope) EventMgr.instance.emit(BigMapUiEvent.Disposed, { scope: this.eventScope });
            else EventMgr.instance.emit(BigMapUiEvent.Disposed);
        }
        EventMgr.instance.offTarget(this);
        this.data = null;
        this.rolePortraits.clear();
    }
}
