import { _decorator, Button, Color, Component, Label, Node, Sprite, sys, UITransform, view, Widget, type SpriteFrame } from 'cc';
import { type IBigMapViewState, BigMapMode } from '../application/BigMapViewState';
import type { IBigMapArt } from '../application/BigMapArtLoader';
import { EventMgr } from '../../../framework/event/EventMgr';
import { BigMapUiEvent, type BigMapIntentEvent, BigMapIntent } from '../application/BigMapEvents';
import { BIGMAP_DOCK_COLORS, BIGMAP_SKIN_COLORS, fitBigMapSprite } from './BigMapSkin';
import { BIGMAP_PRESENTATION_TEXT, formatBigMapDuration } from './BigMapPresentationText';
import { BigMapBaseView } from './BigMapBaseView';
import { type IBigMapPlotCardContent, BigMapPlotCard } from './BigMapPlotCard';
import { BigMapTopHud } from './BigMapTopHud';
import { buildBigMapQueueText } from './BigMapTopHudTypes';
import { Toast } from '../../common/Toast';
import { MAIN_HUD_TOP_LAYOUT, resolveMainHudTop } from '../../common/HudTopLayout';

const { ccclass, property } = _decorator;


const BASE_MAP_OFFSET_Y = 68;
/** 确认按钮相对落点跟随时再下移 15px，避免压住目标格建筑。 */
const PLACE_CONFIRM_DROP_Y = -15;
const RALLY_DRAWER_COLLAPSED_WIDTH = 146;
const RALLY_DRAWER_EXPANDED_WIDTH = 328;
const RALLY_DRAWER_HEIGHT = 124;
const RALLY_DRAWER_PANEL_LEFT = 42;
const RALLY_DRAWER_HANDLE_CENTER_X = 21;
const RALLY_DRAWER_CLIP_INSET = 144;
const RALLY_DRAWER_DOCK_GAP = 76;
const RALLY_DRAWER_DURATION = 0.2;
const RALLY_TOGGLE_OFF_X = -13;
const RALLY_TOGGLE_ON_X = 13;

interface IBigMapDockCard {
    readonly name: string;
    readonly buildingId: number;
    readonly level: number;
    readonly seconds: number;
    readonly intent: BigMapIntentEvent;
    readonly enabled: boolean;
    readonly lockedReason?: string;
}

@ccclass('BigMapPageLayout')
export class BigMapPageLayout extends Component {
    @property(BigMapBaseView) private baseView: BigMapBaseView = null!;
    @property(Button) private harvestButton: Button = null!;
    @property(Button) private buildMenuButton: Button = null!;
    @property(Node) private modeNode: Node = null!;
    @property(Label) private modeLabel: Label = null!;
    @property(Sprite) private modeIcon: Sprite = null!;
    @property(Sprite) private modeFrame: Sprite = null!;
    @property(Sprite) private modeFallback: Sprite = null!;

    @property({ group: '模式按钮', tooltip: '底框目标宽度' }) private modeFrameWidth = 111;
    @property({ group: '模式按钮', tooltip: '底框目标 y' }) private modeFrameY = -7.5;
    @property({ group: '模式按钮', tooltip: '图标目标尺寸' }) private modeIconSize = 79;
    @property({ group: '模式按钮', tooltip: '图标目标 y' }) private modeIconY = 11.5;
    @property(Button) private exploreButton: Button = null!;
    @property({ type: Button, tooltip: 'BuildEntryButton：基地左侧「建造」入口；点击呼出/收起底部建造队列' })
    private buildEntryButton: Button = null!;

    @property(BigMapPlotCard) private plotCard: BigMapPlotCard = null!;

    @property(Button) private placeConfirmButton: Button = null!;

    @property(Sprite) private placeConfirmSprite: Sprite = null!;

    @property(BigMapTopHud) private topHud: BigMapTopHud = null!;

    @property(Node) private designDock: Node = null!;

    @property(Button) private dockBlankCatcher: Button = null!;

    @property([Label]) private designCardNames: Label[] = [];
    @property([Label]) private designCardLevels: Label[] = [];
    @property([Label]) private designCardTimers: Label[] = [];
    @property([Node]) private designCardTimerIcons: Node[] = [];
    @property([Sprite]) private designCardIcons: Sprite[] = [];
    @property([Button]) private designCardButtons: Button[] = [];
    @property(Node) private designCardLock: Node = null!;
    @property([Label]) private designCardActions: Label[] = [];
    @property(Button) private upgradeTab: Button = null!;
    @property(Button) private baseBackButton: Button = null!;
    @property(Button) private seasonButton: Button = null!;
    @property(Button) private warButton: Button = null!;
    @property(Node) private rallyEntryBar: Node = null!;
    @property(Button) private rallyListButton: Button = null!;
    @property(Button) private rallyAutoJoinButton: Button = null!;
    @property(Node) private rallyHandleBg: Node = null!;
    @property(Node) private rallyPanelBg: Node = null!;
    @property(Button) private rallyHandleButton: Button = null!;
    @property(Button) private rallyAnchorButton: Button = null!;
    @property(Node) private rallyExpandedContent: Node = null!;
    @property(Node) private rallyArrowLeft: Node = null!;
    @property(Node) private rallyArrowRight: Node = null!;
    @property(Node) private rallyToggleOn: Node = null!;
    @property(Node) private rallyToggleOff: Node = null!;
    @property(Node) private rallyToggleThumb: Node = null!;
    @property(Node) private rallyStatusDot: Node = null!;
    @property(Label) private designCardLockReason: Label = null!;

    private dockCards: readonly IBigMapDockCard[] = [];
    private isUpgradeTab = false;
    private isDockOpen = false;
    private rallyExpanded = false;
    private rallyAutoJoinOpen = false;
    private rallyDrawerWidth = RALLY_DRAWER_COLLAPSED_WIDTH;
    private rallyDrawerFrom = RALLY_DRAWER_COLLAPSED_WIDTH;
    private rallyDrawerTo = RALLY_DRAWER_COLLAPSED_WIDTH;
    private rallyDrawerStartedAt = -1;
    private clock = 0;

    private lastBuildMenuVisible = false;
    private latestState: IBigMapViewState | null = null;
    private dockButtonFrames: readonly SpriteFrame[] = [];

    private dockVisible = false;
    private dockVisibilityListener: ((visible: boolean) => void) | null = null;

    /**
     * 主界面底栏在城池（大地图）模式或基地建造面板展开时收起；
     * 大地图顶栏（玩家卡 + 资源栏）保持展示，仅基地建造面板展开时收起，切回基地即恢复。
     */
    private syncChrome(mode: BigMapMode, dockActive: boolean): void {
        const dockHidden = mode === BigMapMode.World || dockActive;
        this.topHud.node.active = !dockActive;
        if (this.dockVisible === dockHidden) return;
        this.dockVisible = dockHidden;
        this.dockVisibilityListener?.(dockHidden);
    }

    setDockVisibilityListener(listener: ((visible: boolean) => void) | null): void {
        this.dockVisibilityListener = listener;
        listener?.(this.dockVisible);
    }

    setEventScope(scope: string): void {
        this.eventScope = scope;
        this.baseView?.setEventScope?.(scope);
        this.plotCard?.setEventScope?.(scope);
    }

    private inputEnabled = false;
    private eventScope = '';
    private mode: BigMapMode = BigMapMode.Base;
    private art: IBigMapArt | null = null;
    protected onLoad(): void {
        this.buildMenuButton.node.on(Button.EventType.CLICK, this.onBuildMenuClick, this);
        this.exploreButton.node.on(Button.EventType.CLICK, this.onExploreClick, this);

        this.buildEntryButton.node.on(Button.EventType.CLICK, this.onQueueClick, this);
        this.modeNode.on(Button.EventType.CLICK, this.onModeClick, this);
        this.baseBackButton.node.on(Button.EventType.CLICK, this.onModeClick, this);
        this.upgradeTab.node.on(Button.EventType.CLICK, this.onUpgradeTabClick, this);
        this.dockButtonFrames = this.designCardButtons.map((button) => button.node.getComponent(Sprite).spriteFrame);
        for (const button of this.designCardButtons) {
            button.node.on(Button.EventType.CLICK, this.onDesignCardClick, this);
        }
        const queueBtn = this.topHud?.queueCardButton;
        if (queueBtn) queueBtn.node.on(Button.EventType.CLICK, this.onQueueClick, this);
        if (this.dockBlankCatcher) this.dockBlankCatcher.node.on(Button.EventType.CLICK, this.onBlankClick, this);
        this.placeConfirmButton.node.on(Button.EventType.CLICK, this.onPlaceConfirmClick, this);
        this.seasonButton.node.on(Button.EventType.CLICK, this.onLockedNavClick, this);
        this.warButton.node.on(Button.EventType.CLICK, this.onLockedNavClick, this);
        this.rallyListButton.node.on(Button.EventType.CLICK, this.onRallyListClick, this);
        this.rallyAutoJoinButton.node.on(Button.EventType.CLICK, this.onRallyAutoJoinClick, this);
        this.rallyHandleButton.node.on(Button.EventType.CLICK, this.onRallyToggleClick, this);
        this.rallyAnchorButton.node.on(Button.EventType.CLICK, this.onRallyToggleClick, this);
    }

    initialize(data: IBigMapViewState, navigationHeight: number): void {
        this.inputEnabled = !data.ui.enteringBattle;
        this.mode = data.ui.mode;
        this.lastBuildMenuVisible = data.ui.buildMenuVisible;
        this.plotCard.node.active = false;
        this.applyNavigationHeight(navigationHeight);
        this.resetRallyDrawer();

        this.node.getComponent(Widget)?.updateAlignment();
        this.baseView.node.getComponent(Widget)?.updateAlignment();
        const page = this.node.getComponent(UITransform);
        const pageHeight = page?.height ?? 0;
        const pageWidth = page?.width ?? 0;
        const dockHeight = this.designDock.getComponent(UITransform).height;
        this.designDock.setPosition(0, (dockHeight - pageHeight) / 2, 0);
        this.alignTopHud(pageWidth, pageHeight);
        this.dockBlankCatcher?.node.getComponent(Widget)?.updateAlignment();

        const cardWidget = this.plotCard.node.getComponent(Widget);
        cardWidget.bottom = dockHeight + 12;
        cardWidget.updateAlignment();

        this.placeConfirmButton.node.active = false;
    }

    /**
     * 基地 / 大地图的玩家卡与资源栏要和冒险页 TopHud 同一纵向位置：
     * 用与 `MainHudLayout` 相同的安全区 / 长屏顶边距算出顶栏上沿，再反推 TopHud 容器位置。
     * HudTopBar 是 TopHud 的嵌套实例，玩家卡与 ResBar 同在根下，跟随整体同步上移。
     */
    private alignTopHud(pageWidth: number, pageHeight: number): void {
        if (pageWidth <= 0 || pageHeight <= 0) return;
        const visible = view.getVisibleSize();
        const safeArea = sys.getSafeAreaRect(false);
        const safeTop = visible.height > 0
            ? Math.max(0, visible.height - safeArea.y - safeArea.height) * pageHeight / visible.height
            : 0;
        const topInset = resolveMainHudTop(pageWidth, pageHeight, safeTop, MAIN_HUD_TOP_LAYOUT);
        const hudNode = this.topHud.node.getChildByName('HudTopBar');
        const hudHeight = hudNode?.getComponent(UITransform)?.height ?? 0;
        const hudLocalY = hudNode?.position.y ?? 0;
        this.topHud.node.setPosition(0, pageHeight / 2 - topInset - hudLocalY - hudHeight / 2, 0);
    }

    mountWorld(node: Node): void {
        node.setParent(this.node);
        node.setSiblingIndex(0);
    }

    buildBase(data: IBigMapViewState, width: number, height: number, focusOffsetY: number): void {
        this.baseView.node.setPosition(0, 0, 0);
        this.baseView.setMapOffset(0, BASE_MAP_OFFSET_Y + focusOffsetY);
        this.baseView.build(data, width, height);
    }

    focusBase(hexId: number): void { this.baseView.focusOn(hexId); }

    setArt(art: IBigMapArt): void {
        this.art = art;
        this.baseView.setArt(art);
        this.applyMode(this.mode);
    }

    render(data: IBigMapViewState): void {
        this.latestState = data;
        this.inputEnabled = !data.ui.enteringBattle;
        if (this.mode !== data.ui.mode) {
            this.isUpgradeTab = false;
            this.isDockOpen = false;
        }

        if (data.ui.buildMenuVisible && !this.lastBuildMenuVisible) this.isUpgradeTab = false;
        this.lastBuildMenuVisible = data.ui.buildMenuVisible;
        if (data.ui.pendingBuildingId !== 0) {
            this.isDockOpen = false;
        }
        this.mode = data.ui.mode;
        this.applyMode(this.mode, data);
        this.topHud.render(data);
        this.harvestButton.interactable = this.inputEnabled && !data.ui.baseActionPending && data.canHarvest;
        this.rallyListButton.interactable = this.inputEnabled;
        this.rallyAutoJoinButton.interactable = this.inputEnabled;
        this.rallyHandleButton.interactable = this.inputEnabled;
        this.rallyAnchorButton.interactable = this.inputEnabled;
        const dockActive = (this.mode === BigMapMode.Base) && (this.isDockOpen || data.ui.buildMenuVisible);
        if (dockActive) {
            this.refreshQueue(data);
            this.refreshDock(data);
        }
        if (this.mode === BigMapMode.Base) this.baseView.render(data);
        this.refreshPlaceConfirm(data);
    }

    private refreshPlaceConfirm(data: IBigMapViewState): void {
        const placing = data.ui.pendingBuildingId !== 0;
        const moving = data.ui.pendingMoveInstanceId !== 0;
        const aim = data.ui.aimPlotHexId;
        const ok = aim >= 0 && (placing ? data.placeableHexIds.includes(aim) : data.moveableHexIds.includes(aim));
        const active = (placing || moving) && !data.ui.enteringBattle;
        this.placeConfirmButton.node.active = active;
        this.placeConfirmButton.interactable = active && this.inputEnabled && ok;
        if (!active) return;
        this.drawPlaceConfirm(ok);
        this.syncPlaceConfirmPosition();
    }

    private drawPlaceConfirm(enabled: boolean): void {
        this.placeConfirmSprite.color = enabled ? Color.WHITE : BIGMAP_SKIN_COLORS.placeConfirmDisabled;
    }

    /** 按钮跟手：镜头平移/缩放与 ghost 拖动都在 update 里逐帧刷新。 */
    private syncPlaceConfirmPosition(): void {
        const point = this.baseView.confirmPointInParent();
        if (!point) return;
        this.placeConfirmButton.node.setPosition(point.x, point.y + PLACE_CONFIRM_DROP_Y, 0);
    }

    private sendIntent(intent: BigMapIntentEvent): void {
        if (!this.inputEnabled) return;
        EventMgr.instance.emit(BigMapUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent });
    }
    private onPlaceConfirmClick(): void { this.sendIntent({ kind: BigMapIntent.PlaceConfirm }); }
    private onBuildMenuClick(): void {

        if (!this.isUpgradeTab) return;
        this.isUpgradeTab = false;
        this.sendIntent({ kind: BigMapIntent.Clear });
        if (this.latestState) this.refreshDock(this.latestState);
    }

    private onUpgradeTabClick(): void {
        if (this.isUpgradeTab) return;
        this.isUpgradeTab = true;
        this.sendIntent({ kind: BigMapIntent.Clear });
        if (this.latestState) this.refreshDock(this.latestState);
    }

    private onQueueClick(): void {
        if (!this.inputEnabled || this.mode !== BigMapMode.Base) return;
        const dockActive = this.isDockOpen || (this.latestState?.ui.buildMenuVisible ?? false);
        if (dockActive) {
            this.isDockOpen = false;
            if (this.latestState?.ui.buildMenuVisible) {
                this.sendIntent({ kind: BigMapIntent.CloseBuildMenu });
            } else if (this.latestState) {
                this.applyDockVisibility(this.latestState);
            }
        } else {
            this.isDockOpen = true;
            if (this.latestState) {
                this.applyDockVisibility(this.latestState);
                this.refreshQueue(this.latestState);
                this.refreshDock(this.latestState);
            }
        }
    }

    private onBlankClick(): void {
        const dockActive = (this.mode === BigMapMode.Base) && (this.isDockOpen || (this.latestState?.ui.buildMenuVisible ?? false));
        if (!this.inputEnabled || !dockActive) return;
        this.isDockOpen = false;
        if (this.latestState?.ui.buildMenuVisible) {
            this.sendIntent({ kind: BigMapIntent.CloseBuildMenu });
        } else if (this.latestState) {
            this.applyDockVisibility(this.latestState);
        }
    }

    private onLockedNavClick(): void {
        if (!this.inputEnabled) return;
        Toast.show(BIGMAP_PRESENTATION_TEXT.featureNotOpen);
    }

    private applyDockVisibility(data: IBigMapViewState): void {
        this.syncDock(this.mode === BigMapMode.Base && (this.isDockOpen || data.ui.buildMenuVisible), this.mode);
        this.refreshModeButton(this.mode);
    }

    private refreshModeButton(mode: BigMapMode): void {
        this.modeLabel.node.active = true;
        this.modeLabel.string = mode === BigMapMode.World
            ? BIGMAP_PRESENTATION_TEXT.baseToggle
            : BIGMAP_PRESENTATION_TEXT.worldToggle;
        if (!this.art) return;
        const icon = this.art.hud.get(mode === BigMapMode.World ? 'mode_base' : 'mode_world') ?? null;
        fitBigMapSprite(this.modeIcon, icon, this.modeIconSize, 0, this.modeIconY);
        const frame = this.art.hud.get('mode_frame') ?? null;
        fitBigMapSprite(this.modeFrame, frame, this.modeFrameWidth, 0, this.modeFrameY);
        this.modeFallback.node.active = !frame;
    }

    private onDesignCardClick(button: Button): void {
        const card = this.dockCards[this.designCardButtons.indexOf(button)];
        // 未解锁 / 禁用卡在列表里就拦截：不关面板、不派发意图、不给任何反馈。
        if (!card || !card.enabled || card.lockedReason) return;
        if (card.intent.kind === BigMapIntent.Build) {
            this.isDockOpen = false;
            if (this.latestState) this.applyDockVisibility(this.latestState);
        }
        this.sendIntent(card.intent);
    }

    private onExploreClick(): void { this.sendIntent({ kind: BigMapIntent.SearchMonster }); }
    private onRallyListClick(): void { this.sendIntent({ kind: BigMapIntent.OpenRallyList }); }
    private onRallyAutoJoinClick(): void { this.sendIntent({ kind: BigMapIntent.OpenRallyAutoJoin }); }
    private onRallyToggleClick(): void {
        if (!this.inputEnabled) return;
        this.setRallyExpanded(!this.rallyExpanded, false);
    }

    setRallyAutoJoinOpen(open: boolean): void {
        this.rallyAutoJoinOpen = open;
        this.syncRallyAutoJoinView();
    }

    private syncRallyAutoJoinView(): void {
        const open = this.rallyAutoJoinOpen;
        this.rallyToggleOn.active = open;
        this.rallyToggleOff.active = !open;
        this.rallyToggleThumb.setPosition(open ? RALLY_TOGGLE_ON_X : RALLY_TOGGLE_OFF_X, 0, 0);
        this.rallyStatusDot.active = open;
    }

    private setRallyExpanded(expanded: boolean, instant: boolean): void {
        if (this.rallyExpanded === expanded && !instant && this.rallyDrawerStartedAt < 0) return;
        this.rallyExpanded = expanded;
        this.rallyArrowLeft.active = !expanded;
        this.rallyArrowRight.active = expanded;
        const target = expanded ? RALLY_DRAWER_EXPANDED_WIDTH : RALLY_DRAWER_COLLAPSED_WIDTH;
        if (instant) {
            this.rallyDrawerStartedAt = -1;
            this.rallyDrawerWidth = target;
            this.rallyExpandedContent.active = expanded;
            this.applyRallyDrawerFrame();
            return;
        }
        this.rallyDrawerFrom = this.rallyDrawerWidth;
        this.rallyDrawerTo = target;
        this.rallyDrawerStartedAt = this.clock;
        this.rallyExpandedContent.active = true;
        this.applyRallyDrawerFrame();
    }

    private resetRallyDrawer(): void {
        this.rallyExpanded = false;
        this.rallyArrowLeft.active = true;
        this.rallyArrowRight.active = false;
        this.rallyDrawerStartedAt = -1;
        this.rallyDrawerWidth = RALLY_DRAWER_COLLAPSED_WIDTH;
        this.rallyDrawerFrom = RALLY_DRAWER_COLLAPSED_WIDTH;
        this.rallyDrawerTo = RALLY_DRAWER_COLLAPSED_WIDTH;
        this.rallyExpandedContent.active = false;
        this.applyRallyDrawerFrame();
        this.syncRallyAutoJoinView();
    }

    private stepRallyDrawer(): void {
        if (this.rallyDrawerStartedAt < 0) return;
        const progress = Math.min(1, Math.max(0, (this.clock - this.rallyDrawerStartedAt) / RALLY_DRAWER_DURATION));
        const eased = 1 - Math.pow(1 - progress, 3);
        this.rallyDrawerWidth = this.rallyDrawerFrom + (this.rallyDrawerTo - this.rallyDrawerFrom) * eased;
        if (progress >= 1) {
            this.rallyDrawerWidth = this.rallyDrawerTo;
            this.rallyDrawerStartedAt = -1;
            this.rallyExpandedContent.active = this.rallyExpanded;
        }
        this.applyRallyDrawerFrame();
    }

    private applyRallyDrawerFrame(): void {
        const width = this.rallyDrawerWidth;
        this.rallyEntryBar.getComponent(UITransform).setContentSize(width, RALLY_DRAWER_HEIGHT);
        this.rallyHandleBg.setPosition(-width, 0, 0);
        this.rallyPanelBg.getComponent(UITransform).setContentSize(width - RALLY_DRAWER_PANEL_LEFT, RALLY_DRAWER_HEIGHT);
        this.rallyHandleButton.node.setPosition(-width + RALLY_DRAWER_HANDLE_CENTER_X, 0, 0);
        this.rallyExpandedContent.setPosition(-width + RALLY_DRAWER_PANEL_LEFT, 0, 0);
        this.rallyExpandedContent.getComponent(UITransform).setContentSize(
            Math.max(0, width - RALLY_DRAWER_CLIP_INSET), RALLY_DRAWER_HEIGHT);
    }

    private onModeClick(): void {
        this.sendIntent({ kind: BigMapIntent.Mode, mode: this.mode === BigMapMode.World ? BigMapMode.Base : BigMapMode.World });
    }

    private applyNavigationHeight(navigationHeight: number): void {
        this.node.getComponent(Widget).updateAlignment();
        const modeWidget = this.modeNode.getComponent(Widget);
        modeWidget.bottom = navigationHeight + 20;
        modeWidget.updateAlignment();
        const exploreWidget = this.exploreButton.node.getComponent(Widget);
        exploreWidget.bottom = navigationHeight + 128;
        exploreWidget.updateAlignment();

        const buildWidget = this.buildEntryButton.node.getComponent(Widget);
        buildWidget.bottom = navigationHeight + 128;
        buildWidget.updateAlignment();
        const rallyWidget = this.rallyEntryBar.getComponent(Widget);
        rallyWidget.bottom = navigationHeight + RALLY_DRAWER_DOCK_GAP;
        rallyWidget.updateAlignment();
    }

    renderPlotCard(content: IBigMapPlotCardContent | null): void {
        this.plotCard.node.active = content !== null;
        if (content) this.plotCard.render(content);
    }

    setPlayerPortrait(frame: SpriteFrame | null): void {
        this.topHud.setPlayerPortrait(frame);
    }

    private applyMode(mode: BigMapMode, data?: IBigMapViewState): void {
        const base = mode === BigMapMode.Base;
        this.baseView.node.active = base;

        const currentData = data ?? this.latestState;
        this.syncDock(base && (this.isDockOpen || (currentData?.ui.buildMenuVisible ?? false)), mode);
        this.exploreButton.node.active = !base;

        this.buildEntryButton.node.active = base;

        // 大地图/城池界面不再显示一键收取入口（用户口径：删除该按钮，不在大地图显示）。
        this.harvestButton.node.active = false;
        this.rallyEntryBar.active = !base;
        if (base && (this.rallyExpanded || this.rallyDrawerStartedAt >= 0 || this.rallyExpandedContent.active)) {
            this.resetRallyDrawer();
        }
        this.refreshModeButton(mode);
    }

    private syncDock(active: boolean, mode: BigMapMode): void {
        this.designDock.active = active;
        if (this.dockBlankCatcher) this.dockBlankCatcher.node.active = active;
        this.modeNode.active = mode !== BigMapMode.Base || !active;
        this.syncChrome(mode, active);
    }

    update(dt: number): void {
        this.clock += dt;
        this.stepRallyDrawer();
        this.topHud.step(dt);
        if (this.placeConfirmButton.node.active) this.syncPlaceConfirmPosition();
    }

    private refreshQueue(data: IBigMapViewState): void {
        this.designDock.getChildByName('TopRow').getChildByName('QueueValue').getComponent(Label).string
            = buildBigMapQueueText(data.queues);
    }

    private refreshDock(data: IBigMapViewState): void {
        this.buildMenuButton.node.getComponent(Sprite).enabled = !this.isUpgradeTab;
        this.upgradeTab.node.getComponent(Sprite).enabled = this.isUpgradeTab;
        this.buildMenuButton.interactable = this.inputEnabled;
        this.upgradeTab.interactable = this.inputEnabled && !data.ui.pendingBuildingId;

        const selectedHexId = data.ui.selectedPlotHexId;
        const canInspect = !data.ui.baseActionPending && !data.ui.pendingBuildingId && !data.ui.pendingMoveInstanceId;
        const anchorByHex = new Map<number, number>();
        for (const plot of data.plots) {
            anchorByHex.set(plot.hexId, plot.anchorHexId >= 0 ? plot.anchorHexId : plot.hexId);
        }
        const uniquePlotDetails = Array.from(data.plotDetails.entries()).filter(([hexId]) => {
            const anchor = anchorByHex.get(hexId) ?? hexId;
            return anchor === hexId || !data.plotDetails.has(anchor);
        });
        const locked = this.isUpgradeTab ? undefined
            : data.buildMenu.find((entry) => !entry.unlocked && entry.count < entry.maxOwnNum);
        this.dockCards = this.isUpgradeTab
            ? uniquePlotDetails.sort(([a], [b]) => (
                Number(b === selectedHexId) - Number(a === selectedHexId) || a - b
            )).slice(0, this.designCardButtons.length).map(([hexId, detail]) => ({
                name: detail.name, buildingId: detail.buildingId, level: detail.level || detail.targetLevel,
                seconds: detail.queueSlotIndex >= 0 ? detail.remainSeconds : detail.buildTime,
                intent: { kind: BigMapIntent.PlotTap, hexId }, enabled: canInspect,
            }))
            : [
                ...data.buildMenu.filter((entry) => entry.unlocked),
                ...data.buildMenu.filter((entry) => entry !== locked && !entry.unlocked && entry.count < entry.maxOwnNum),
            ].slice(0, this.designCardButtons.length).map((entry) => ({
                name: entry.name, buildingId: entry.buildingId || this.configuredBuildingId(data, entry.kind),
                level: 1, seconds: entry.unlocked ? entry.buildTime : 0,
                intent: { kind: BigMapIntent.Build, buildingKind: entry.kind },
                enabled: entry.unlocked && !data.ui.baseActionPending && !data.ui.pendingMoveInstanceId,
                lockedReason: entry.unlocked ? undefined : entry.reason,
            }));

        const lockName = this.designCardNames[0];
        lockName.node.parent.active = !!locked;
        this.designCardLock.active = !!locked;
        this.designCardLockReason.string = locked?.reason ?? '';
        lockName.string = locked?.name ?? '';
        this.setDockCardArt(0, locked ? this.configuredBuildingId(data, locked.kind) : 0, true);

        for (let index = 0; index < this.designCardButtons.length; index += 1) {
            const card = this.dockCards[index];
            const name = this.designCardNames[index + 1];
            name.node.parent.active = !!card;
            if (!card) continue;

            name.string = card.name;
            const level = this.designCardLevels[index];
            level.string = `${card.level}级`;
            level.node.parent.active = !card.lockedReason;
            const timer = this.designCardTimers[index];
            const duration = formatBigMapDuration(card.seconds);
            timer.string = duration.length === 5 ? `00:${duration}` : duration.padStart(8, '0');
            timer.node.active = card.seconds > 0;
            this.designCardTimerIcons[index].active = timer.node.active;
            const button = this.designCardButtons[index];
            const lockedCard = !!card.lockedReason;
            // 未解锁建筑在列表内不显示建造按钮，改为灰底解锁条件文本，点击不派发意图。
            button.node.active = !lockedCard;
            button.interactable = this.inputEnabled && card.enabled;
            const buttonSprite = button.node.getComponent(Sprite);
            buttonSprite.spriteFrame = this.dockButtonFrames[Number(this.isUpgradeTab)];
            buttonSprite.color = button.interactable ? Color.WHITE : BIGMAP_DOCK_COLORS.lockedArt;
            const parent = button.node.parent;
            const lockPlate = parent ? parent.getChildByName('LockPlate') : null;
            if (lockPlate) lockPlate.active = lockedCard;
            const action = this.designCardActions[index];
            action.string = card.lockedReason ?? (this.isUpgradeTab
                ? BIGMAP_PRESENTATION_TEXT.upgrade : BIGMAP_PRESENTATION_TEXT.build);
            action.fontSize = lockedCard ? 16 : 24;
            action.lineHeight = lockedCard ? 22 : 26;
            this.setDockCardArt(index + 1, card.buildingId, lockedCard);
        }
    }

    private configuredBuildingId(data: IBigMapViewState, kind: number): number {
        for (const config of data.buildingConfigs.values()) {
            if (config.kind === kind) return config.id;
        }
        return 0;
    }

    private setDockCardArt(index: number, buildingId: number, locked: boolean): void {
        const icon = this.designCardIcons[index];
        const card = this.designCardNames[index].node.parent.getComponent(Sprite);
        card.color = locked ? BIGMAP_DOCK_COLORS.lockedCard : Color.WHITE;
        icon.color = locked ? BIGMAP_DOCK_COLORS.lockedArt : Color.WHITE;
        icon.spriteFrame = this.art?.buildings.get(buildingId) ?? null;
        icon.node.active = !!icon.spriteFrame;
    }
}
