import { _decorator, Button, Color, Component, Label, Node, Sprite, UITransform, Widget, type SpriteFrame } from 'cc';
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

const { ccclass, property } = _decorator;

const BASE_REFERENCE_HEIGHT = 1610;

const PLACE_CONFIRM_DOCK_GAP = 108;
const BASE_MAP_OFFSET_Y = 68;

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
    @property(Label) private designCardLockReason: Label = null!;

    private dockCards: readonly IBigMapDockCard[] = [];
    private isUpgradeTab = false;
    private isDockOpen = false;

    private lastBuildMenuVisible = false;
    private latestState: IBigMapViewState | null = null;
    private dockButtonFrames: readonly SpriteFrame[] = [];

    private dockVisible = false;
    private dockVisibilityListener: ((visible: boolean) => void) | null = null;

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
        this.harvestButton.node.on(Button.EventType.CLICK, this.onHarvestClick, this);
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
    }

    initialize(data: IBigMapViewState, navigationHeight: number): void {
        this.inputEnabled = !data.ui.enteringBattle;
        this.mode = data.ui.mode;
        this.lastBuildMenuVisible = data.ui.buildMenuVisible;
        this.plotCard.node.active = false;
        this.applyNavigationHeight(navigationHeight);

        this.node.getComponent(Widget)?.updateAlignment();
        this.baseView.node.getComponent(Widget)?.updateAlignment();
        const pageHeight = this.node.getComponent(UITransform).height;
        const dockHeight = this.designDock.getComponent(UITransform).height;
        this.designDock.setPosition(0, (dockHeight - pageHeight) / 2, 0);
        this.topHud.node.setPosition(0, (pageHeight - BASE_REFERENCE_HEIGHT) / 2, 0);
        this.dockBlankCatcher?.node.getComponent(Widget)?.updateAlignment();

        const cardWidget = this.plotCard.node.getComponent(Widget);
        cardWidget.bottom = dockHeight + 12;
        cardWidget.updateAlignment();

        const dockTop = (dockHeight - pageHeight) / 2 + dockHeight / 2;
        this.placeConfirmButton.node.setPosition(0, dockTop + PLACE_CONFIRM_DOCK_GAP, 0);
        this.placeConfirmButton.node.active = false;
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
        const dockActive = (this.mode === BigMapMode.Base) && (this.isDockOpen || data.ui.buildMenuVisible);
        if (dockActive) {
            this.refreshQueue(data);
            this.refreshDock(data);
        }
        this.refreshPlaceConfirm(data);

        if (this.mode === BigMapMode.Base) this.baseView.render(data);
    }

    private refreshPlaceConfirm(data: IBigMapViewState): void {
        const placing = data.ui.pendingBuildingId !== 0;
        const moving = data.ui.pendingMoveInstanceId !== 0;
        const aim = data.ui.aimPlotHexId;
        const ok = aim >= 0 && (placing ? data.placeableHexIds.includes(aim) : data.moveableHexIds.includes(aim));
        const active = (placing || moving) && !data.ui.enteringBattle;
        this.placeConfirmButton.node.active = active;
        this.placeConfirmButton.interactable = active && this.inputEnabled && ok;
        if (active) this.drawPlaceConfirm(ok);
    }

    private drawPlaceConfirm(enabled: boolean): void {
        this.placeConfirmSprite.color = enabled ? BIGMAP_SKIN_COLORS.placeOk : BIGMAP_SKIN_COLORS.placeBad;
    }

    private sendIntent(intent: BigMapIntentEvent): void {
        if (!this.inputEnabled) return;
        EventMgr.instance.emit(BigMapUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent });
    }
    private onHarvestClick(): void { this.sendIntent({ kind: BigMapIntent.HarvestAll }); }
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
        if (card) {
            if (card.intent.kind === BigMapIntent.Build) {
                this.isDockOpen = false;
                if (this.latestState) this.applyDockVisibility(this.latestState);
            }
            this.sendIntent(card.intent);
        }
    }

    private onExploreClick(): void { this.sendIntent({ kind: BigMapIntent.SearchMonster }); }
    private onRallyListClick(): void { this.sendIntent({ kind: BigMapIntent.OpenRallyList }); }
    private onRallyAutoJoinClick(): void { this.sendIntent({ kind: BigMapIntent.OpenRallyAutoJoin }); }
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

        this.topHud.node.active = true;
        const currentData = data ?? this.latestState;
        this.syncDock(base && (this.isDockOpen || (currentData?.ui.buildMenuVisible ?? false)), mode);
        this.exploreButton.node.active = !base;

        this.buildEntryButton.node.active = base;

        this.harvestButton.node.active = !base;
        this.rallyEntryBar.active = !base;
        this.refreshModeButton(mode);
    }

    private syncDock(active: boolean, mode: BigMapMode): void {
        this.designDock.active = active;
        if (this.dockBlankCatcher) this.dockBlankCatcher.node.active = active;
        this.modeNode.active = mode !== BigMapMode.Base || !active;
        if (this.dockVisible === active) return;
        this.dockVisible = active;
        this.dockVisibilityListener?.(active);
    }

    update(dt: number): void {
        this.topHud.step(dt);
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
            button.node.active = !card.lockedReason;
            button.interactable = this.inputEnabled && card.enabled;
            const buttonSprite = button.node.getComponent(Sprite);
            buttonSprite.spriteFrame = this.dockButtonFrames[Number(this.isUpgradeTab)];
            buttonSprite.color = button.interactable ? Color.WHITE : BIGMAP_DOCK_COLORS.lockedArt;
            this.designCardActions[index].string = card.lockedReason ?? (this.isUpgradeTab
                ? BIGMAP_PRESENTATION_TEXT.upgrade : BIGMAP_PRESENTATION_TEXT.build);
            this.setDockCardArt(index + 1, card.buildingId, !!card.lockedReason);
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
