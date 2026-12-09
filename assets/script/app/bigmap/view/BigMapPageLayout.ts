import { _decorator, Button, Color, Component, Graphics, Label, Node, Sprite, UITransform, Widget, type SpriteFrame } from 'cc';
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
/** 放置确认按钮：圆底半径、白色勾线宽、离底栏上沿的距离。 */
const PLACE_CONFIRM_RADIUS = 42;
const PLACE_CONFIRM_LINE = 9;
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

/** 持有页面预制体内部控件，负责渲染和输入；外部仅交付展示快照与资源。 */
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
    /**
     *基地建筑卡（非模态贴底卡）。
     *
     *取代原先「点建筑就弹居中 `BigMapInfoPopup`」：那张弹窗有暗底和空白接收层，
     *会把地图整块挡住，想连着升两座建筑必须先关再找。这里只是页面内的普通节点。
     */
    @property(BigMapPlotCard) private plotCard: BigMapPlotCard = null!;
    /**
     *放置确认（唯一一颗 ✓）：摆放 / 移建态才出现，点它才真正落位。
     *
     *2026-12-08 用户口径（自选基地 UE）：拖动 / 点格只负责选位置，落位不给"松手即建"，
     *避免手上还在挪位置的时候建筑已经飞出去了。
     */
    @property(Button) private placeConfirmButton: Button = null!;
    /** 同一节点的 Graphics：圆底 + 白色勾，绿 = 放得下，红 = 放不下。 */
    @property(Graphics) private placeConfirmGraphics: Graphics = null!;

    /**
     * 顶部 HUD（玩家卡 / 5 格资源 / 基地队列卡）。
     *
     * 世界与基地共用同一棵节点树、同一份渲染；模式差异只在
     * `BigMapTopHud.render` 内切「队列卡是否显示」，不再维护两套 Label。
     */
    @property(BigMapTopHud) private topHud: BigMapTopHud = null!;
    /** 设计稿底部 720×559 建造面板，只在基地模式显示。 */
    @property(Node) private designDock: Node = null!;
    /** 建造面板展开时的空白区域点击接收层：点击面板外空白处隐藏建造面板。 */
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
    @property(Label) private designCardLockReason: Label = null!;

    private dockCards: readonly IBigMapDockCard[] = [];
    private isUpgradeTab = false;
    private isDockOpen = false;
    /** 上一帧的 `ui.buildMenuVisible`：空地入口把菜单从关到开时，面板必须回到「建造」页。 */
    private lastBuildMenuVisible = false;
    private latestState: IBigMapViewState | null = null;
    private dockButtonFrames: readonly SpriteFrame[] = [];
    /** 建造面板是否盖住底栏；变化时通知入口收起 / 恢复主界面导航。 */
    private dockVisible = false;
    private dockVisibilityListener: ((visible: boolean) => void) | null = null;

    /** 入口只关心「面板有没有盖住底栏」，不接触页面内部节点。 */
    setDockVisibilityListener(listener: ((visible: boolean) => void) | null): void {
        this.dockVisibilityListener = listener;
        listener?.(this.dockVisible);
    }

    //仅保留输入所需的表现状态；初始化前不接收操作。
    private inputEnabled = false;
    private mode: BigMapMode = BigMapMode.Base;
    private art: IBigMapArt | null = null;
    protected onLoad(): void {
        this.harvestButton.node.on(Button.EventType.CLICK, this.onHarvestClick, this);
        this.buildMenuButton.node.on(Button.EventType.CLICK, this.onBuildMenuClick, this);
        this.exploreButton.node.on(Button.EventType.CLICK, this.onExploreClick, this);
        // 左侧建造入口与顶部队列卡共用同一套展开/收起逻辑，入口是两条、状态只有一份。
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
        //确认按钮贴在底栏上沿：页面是居中的节点树，位置按「页高 / 底栏高」算，不吃 Widget。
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
        // 空地入口（`buildMenuVisible` 关→开）是「要建东西」，不能沿用上次看过的升级页。
        if (data.ui.buildMenuVisible && !this.lastBuildMenuVisible) this.isUpgradeTab = false;
        this.lastBuildMenuVisible = data.ui.buildMenuVisible;
        if (data.ui.pendingBuildingId !== 0) {
            this.isDockOpen = false;
        }
        this.mode = data.ui.mode;
        this.applyMode(this.mode, data);
        this.topHud.render(data);
        this.harvestButton.interactable = this.inputEnabled && !data.ui.baseActionPending && data.canHarvest;
        const dockActive = (this.mode === BigMapMode.Base) && (this.isDockOpen || data.ui.buildMenuVisible);
        if (dockActive) {
            this.refreshQueue(data);
            this.refreshDock(data);
        }
        this.refreshPlaceConfirm(data);
        this.baseView.render(data);
    }

    /**
     * 放置确认按钮：只在「摆放 / 移建」时出现，落点非法就压暗并禁点。
     *
     * 是否放得下直接用 controller 下发的预判集合（`placeableHexIds` / `moveableHexIds`），
     * 这里不重跑规则 —— 绿了却点不动、或者点了才报错，都是玩家最讨厌的手感。
     */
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

    /** 圆底 + 白勾：零美术资产，纯 Graphics（项目内按钮都这么画）。 */
    private drawPlaceConfirm(enabled: boolean): void {
        const graphics = this.placeConfirmGraphics;
        graphics.clear();
        graphics.fillColor = enabled ? BIGMAP_SKIN_COLORS.placeOk : BIGMAP_SKIN_COLORS.placeBad;
        graphics.circle(0, 0, PLACE_CONFIRM_RADIUS);
        graphics.fill();
        graphics.strokeColor = BIGMAP_SKIN_COLORS.text;
        graphics.lineWidth = PLACE_CONFIRM_LINE;
        graphics.lineCap = 1;
        graphics.lineJoin = 1;
        graphics.moveTo(-PLACE_CONFIRM_RADIUS * 0.38, 0);
        graphics.lineTo(-PLACE_CONFIRM_RADIUS * 0.08, -PLACE_CONFIRM_RADIUS * 0.32);
        graphics.lineTo(PLACE_CONFIRM_RADIUS * 0.42, PLACE_CONFIRM_RADIUS * 0.34);
        graphics.stroke();
    }

    private sendIntent(intent: BigMapIntentEvent): void {
        if (this.inputEnabled) EventMgr.instance.emit(BigMapUiEvent.Intent, { intent });
    }
    private onHarvestClick(): void { this.sendIntent({ kind: BigMapIntent.HarvestAll }); }
    private onPlaceConfirmClick(): void { this.sendIntent({ kind: BigMapIntent.PlaceConfirm }); }
    private onBuildMenuClick(): void {
        // 页签只负责切页签：面板开合归锤子 / 队列卡 / 空白接收层。
        // 这里再发 `ToggleBuildMenu`，「空地打开面板」那条路径（isDockOpen=false）会被整块收掉。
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

    /**
     * 模式按钮的图标 / 底框 / 文案（`applyMode` 与 `applyDockVisibility` 共用一套口径）。
     *
     * 🔴 2026-11-25 事故：prefab 里 `ModeIcon` / `ModeLabel` 两个子节点是**关**的。
     * 图标靠 `fitBigMapSprite` 里的 `node.active = !!frame` 顺带打开了，文案没有人开 ——
     * 结果就是「基地 / 大地图」四个字整条消失（用户截图：图标在、文字没了）。
     * ⇒ 文案的显隐必须由这里显式写，别再指望 prefab 的 `_active`（深覆盖同理）。
     *
     * 文案先于美术写：`modeLabel.string` 是纯文本，不依赖任何贴图，
     * 否则美术没加载完的那几帧，基地模式会停在 prefab 默认的「基地」两个字上。
     */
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
    private onModeClick(): void {
        this.sendIntent({ kind: BigMapIntent.Mode, mode: this.mode === BigMapMode.World ? BigMapMode.Base : BigMapMode.World });
    }

    /** 固定尺寸、边距与资源均分由 prefab 的 Widget 管理。 */
    private applyNavigationHeight(navigationHeight: number): void {
        this.node.getComponent(Widget).updateAlignment();
        const modeWidget = this.modeNode.getComponent(Widget);
        modeWidget.bottom = navigationHeight + 20;
        modeWidget.updateAlignment();
        const exploreWidget = this.exploreButton.node.getComponent(Widget);
        exploreWidget.bottom = navigationHeight + 128;
        exploreWidget.updateAlignment();
        // 锤子入口与探索按钮共用同一槽位（基地/世界互斥显示），
        // 底边必须跟着 navigationHeight 一起抬高；写死 216 会在刘海屏
        // （navigationHeight=150）压到下方「基地/大地图」切换按钮。
        const buildWidget = this.buildEntryButton.node.getComponent(Widget);
        buildWidget.bottom = navigationHeight + 128;
        buildWidget.updateAlignment();
    }

    renderPlotCard(content: IBigMapPlotCardContent | null): void {
        this.plotCard.node.active = content !== null;
        if (content) this.plotCard.render(content);
    }

    /** 页面加载好的玩家头像转交给顶部玩家卡（`MainResBar`），不二次请求。 */
    setPlayerPortrait(frame: SpriteFrame | null): void {
        this.topHud.setPlayerPortrait(frame);
    }

    private applyMode(mode: BigMapMode, data?: IBigMapViewState): void {
        const base = mode === BigMapMode.Base;
        this.baseView.node.active = base;
        // 顶栏两模式都显示；队列卡由 TopHud 按模式自行切换。
        this.topHud.node.active = true;
        const currentData = data ?? this.latestState;
        this.syncDock(base && (this.isDockOpen || (currentData?.ui.buildMenuVisible ?? false)), mode);
        this.exploreButton.node.active = !base;
        //「建造」是基地专属入口：世界模式没有建造队列，锤子跟着收起。
        this.buildEntryButton.node.active = base;
        //「一键收获」是世界玩法入口：基地模式收起，世界模式恢复。
        // prefab 中该按钮 right=70：给 Canvas/GMButton（52 宽 + 右 10）再留 8px 间隙，避免压住 GM 入口。
        this.harvestButton.node.active = !base;
        this.refreshModeButton(mode);
    }

    /**
     * 建造面板显隐的唯一写入口：面板、空白接收层、模式按钮三者同口径，
     * 并在「是否盖住底栏」变化时通知入口，让主界面导航收起 / 恢复。
     */
    private syncDock(active: boolean, mode: BigMapMode): void {
        this.designDock.active = active;
        if (this.dockBlankCatcher) this.dockBlankCatcher.node.active = active;
        this.modeNode.active = mode !== BigMapMode.Base || !active;
        if (this.dockVisible === active) return;
        this.dockVisible = active;
        this.dockVisibilityListener?.(active);
    }

    /**
     * 统一心跳：推进顶部 5 个资源格的反馈。
     *
     * 不用 tween：反馈驱动只记 elapsed，每帧向 MainResBarFeedback 纯函数要当帧值；
     * TopHud 内部逐格 `step`，没有反馈时返回 false，不做额外节点操作。
     */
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
        const locked = this.isUpgradeTab ? undefined
            : data.buildMenu.find((entry) => !entry.unlocked && entry.count < entry.maxOwnNum);
        this.dockCards = this.isUpgradeTab
            ? Array.from(data.plotDetails.entries()).sort(([a], [b]) => (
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
