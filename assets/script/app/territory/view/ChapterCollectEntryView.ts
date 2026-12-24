import {
    _decorator,
    Button,
    Color,
    Component,
    game,
    Graphics,
    instantiate,
    Label,
    Node,
    Sprite,
    SpriteFrame,
    UIOpacity,
    UITransform,
    Vec3,
} from 'cc';
import type { IControllerResources } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import { spriteFramePathOf } from '../../ArtPaths';
import { loadRewardGoodsTables, rewardEntryOf } from '../../common/RewardEntries';
import { COMMON_THEME_COLORS } from '../../common/CommonTheme';
import { TerritoryUiEvent } from '../application/TerritoryEvents';
import {
    CHAPTER_COLLECT_ANIM,
    ChapterCollectAnimPhase,
    ChapterCollectTierState,
    buildChapterCollectFlightPath,
    resolveChapterCollectFlightSpacing,
    resolveNewlyReachedCollectTier,
    sampleChapterCollectAnim,
    sampleChapterCollectArrivalBounce,
    sampleChapterCollectFlight,
    sampleChapterCollectIconShake,
    sampleChapterCollectPlateFlash,
    writeChapterCollectTrailQuads,
    type IChapterCollectTrailQuad,
    type IChapterCollectFlightPath,
    type IChapterCollectProgressState,
    type IChapterCollectTierView,
} from '../model/TerritoryChapterCollectProgress';

const { ccclass, property } = _decorator;

const FLIGHT_ICON_SIZE = 44;
const MAX_FLIGHT_POOL = 16;

export interface IChapterCollectFlightItem {
    readonly cellId: number;
    readonly worldPos: Vec3;
    readonly iconFrame: SpriteFrame | null;
}

interface IQueuedFlight {
    readonly startX: number;
    readonly startY: number;
    readonly iconFrame: SpriteFrame | null;
}

interface IFlightNode {
    readonly node: Node;
    readonly sprite: Sprite;
    readonly trail: Graphics;
}

interface IActiveFlight {
    readonly flight: IFlightNode;
    readonly path: IChapterCollectFlightPath;
    readonly startedAtMs: number;
}

@ccclass('ChapterCollectEntryView')
export class ChapterCollectEntryView extends Component {
    @property({ type: Button, group: '节点引用', tooltip: '入口根点击按钮（NONE，target=null）' })
    entryButton: Button = null!;

    @property({ type: Node, group: '节点引用', tooltip: '收起态暗色圆角底板' })
    collapsedBg: Node = null!;

    @property({ type: UIOpacity, group: '节点引用', tooltip: '收起态底板透明度' })
    collapsedBgOpacity: UIOpacity = null!;

    @property({ type: Node, group: '节点引用', tooltip: '章节入口图标宿主（放大/弹跳目标）' })
    iconNode: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: '收起态小进度条根' })
    smallProgressRoot: Node = null!;

    @property({ type: UIOpacity, group: '节点引用', tooltip: '收起态小进度条透明度' })
    smallProgressOpacity: UIOpacity = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: '收起态宝箱分格模板（宽度为整条可用宽度）' })
    smallProgressFill: Sprite = null!;

    @property({ type: Node, group: '节点引用', tooltip: '右上角可领奖红点' })
    redDot: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: '展开底板（anchorX=0，仅改 scaleX 伸长）' })
    expandPlateNode: Node = null!;

    @property({ type: UIOpacity, group: '节点引用', tooltip: '展开底板内容层透明度' })
    expandContentOpacity: UIOpacity = null!;

    @property({ type: Label, group: '节点引用', tooltip: '展开底板：章节名称' })
    chapterTitleLabel: Label = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: '展开底板：地块小图标' })
    expandTileIcon: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: '展开底板：进度条填充（FILLED 横向）' })
    expandProgressFill: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: '展开底板：进度数字（passed/target）' })
    expandProgressLabel: Label = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: '展开底板：档位奖励图标' })
    expandRewardIcon: Sprite = null!;

    private resources: IControllerResources | null = null;
    private fxHost: Node | null = null;
    private gateVisible = false;
    private state: IChapterCollectProgressState | null = null;
    private renderedChapterId = 0;
    private displayPassed = 0;
    private defaultTileFrame: SpriteFrame | null = null;

    private animPhase: ChapterCollectAnimPhase = ChapterCollectAnimPhase.Collapsed;
    private animStartedAtMs = 0;
    private expandedTier: IChapterCollectTierView | null = null;
    private readonly expandedTierIndexes = new Set<number>();

    private bounceStartedAtMs = -1;
    private shakeStartedAtMs = -1;
    private flashStartedAtMs = -1;
    private collapsedBgSprite: Sprite | null = null;
    private readonly collapsedBgBaseColor = new Color();
    private readonly flashColor = new Color();
    private readonly iconBasePos = new Vec3();
    private readonly chestSegments: Sprite[] = [];
    private lastExpandFill = -1;

    private readonly queuedFlights: IQueuedFlight[] = [];
    private readonly activeFlights: IActiveFlight[] = [];
    private readonly flightPool: IFlightNode[] = [];
    private readonly trailQuads: IChapterCollectTrailQuad[] = [];
    private readonly trailColor = new Color(255, 255, 255, 255);
    private nextFlightLaunchAtMs = 0;
    private flightSpacingMs = CHAPTER_COLLECT_ANIM.flightIntervalSeconds * 1000;

    private readonly rewardIconCache = new Map<number, SpriteFrame>();
    private wantedRewardId = 0;

    private readonly worldScratch = new Vec3();
    private readonly localScratch = new Vec3();
    private readonly endLocalScratch = new Vec3();

    initialize(resources: IControllerResources, fxHost: Node | null): void {
        this.resources = resources;
        this.fxHost = fxHost;
    }

    setFxHost(fxHost: Node | null): void {
        this.fxHost = fxHost;
    }

    protected onLoad(): void {
        this.entryButton.node.on(Button.EventType.CLICK, this.onEntryClick, this);
        this.iconNode.getPosition(this.iconBasePos);
        const bgSprite = this.collapsedBg.getComponent(Sprite);
        if (bgSprite) {
            this.collapsedBgSprite = bgSprite;
            const base = bgSprite.color;
            this.collapsedBgBaseColor.r = base.r;
            this.collapsedBgBaseColor.g = base.g;
            this.collapsedBgBaseColor.b = base.b;
            this.collapsedBgBaseColor.a = base.a;
        }
        this.applyCollapsedVisuals();
        this.node.active = this.gateVisible;
    }

    protected onDisable(): void {
        this.interruptAnimations();
    }

    protected onDestroy(): void {
        this.interruptAnimations();
        this.disposeFlightPool();
        this.rewardIconCache.clear();
        this.resources = null;
        this.fxHost = null;
    }

    setGateVisible(visible: boolean): void {
        if (this.gateVisible === visible) return;
        this.gateVisible = visible;
        if (!visible) this.interruptAnimations();
        this.node.active = visible;
        if (visible && this.state) this.renderVisualState();
    }

    applyState(state: IChapterCollectProgressState, defaultTileFrame?: SpriteFrame | null): void {
        if (defaultTileFrame) {
            this.defaultTileFrame = defaultTileFrame;
            this.expandTileIcon.spriteFrame = defaultTileFrame;
        }
        if (state.valid) this.renderChestSegments(state.tiers);
        const chapterChanged = state.chapterId !== this.renderedChapterId;
        this.state = state;
        if (chapterChanged) {
            this.interruptAnimations();
            this.renderedChapterId = state.chapterId;
            this.displayPassed = state.passedCells;
            this.seedExpandedTiersFromSnapshot(state);
        } else if (this.queuedFlights.length === 0 && this.activeFlights.length === 0) {
            this.displayPassed = state.passedCells;
        } else if (state.passedCells < this.displayPassed) {
            this.displayPassed = state.passedCells;
        }
        this.renderVisualState();
    }

    enqueueCellFlights(
        chapterId: number,
        items: readonly IChapterCollectFlightItem[],
        fxHostOverride?: Node | null,
    ): void {
        const state = this.state;
        if (!items.length || !this.gateVisible || !this.node.activeInHierarchy) return;
        if (!state || !state.valid || state.chapterId !== chapterId) return;
        const host = this.resolveFxHost(fxHostOverride ?? null);
        if (!host) return;
        const hostTransform = host.getComponent(UITransform);
        if (!hostTransform) return;

        const wasIdle = this.queuedFlights.length === 0 && this.activeFlights.length === 0;
        const incomingCount = items.length;
        if (wasIdle) {
            const baseline = Math.max(0, state.passedCells - incomingCount);
            if (baseline < this.displayPassed) this.displayPassed = baseline;
        }

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            hostTransform.convertToNodeSpaceAR(item.worldPos, this.localScratch);
            this.queuedFlights.push({
                startX: this.localScratch.x,
                startY: this.localScratch.y,
                iconFrame: item.iconFrame ?? this.defaultTileFrame,
            });
        }
        this.flightSpacingMs = resolveChapterCollectFlightSpacing(this.queuedFlights.length) * 1000;
        if (wasIdle) {
            this.nextFlightLaunchAtMs = game.totalTime;
            this.renderVisualState();
        }
    }

    interruptAnimations(): void {
        this.clearFlights();
        this.resetArrivalFeedback();
        this.expandedTier = null;
        this.animPhase = ChapterCollectAnimPhase.Collapsed;
        this.animStartedAtMs = 0;
        if (this.state) this.displayPassed = this.state.passedCells;
        // 引擎销毁序先子节点再父组件：子节点已销毁时（销毁期 onDisable / onDestroy）只清内部动画状态，不再回写视觉。
        if (!this.expandPlateNode.isValid) return;
        this.applyCollapsedVisuals();
        if (this.state) this.renderVisualState();
    }

    private resetArrivalFeedback(): void {
        this.bounceStartedAtMs = -1;
        this.shakeStartedAtMs = -1;
        this.flashStartedAtMs = -1;
        if (this.iconNode?.isValid) {
            this.iconNode.setPosition(this.iconBasePos.x, this.iconBasePos.y, this.iconBasePos.z);
            this.iconNode.setRotationFromEuler(0, 0, 0);
        }
        if (this.collapsedBgSprite?.isValid) {
            this.collapsedBgSprite.color = this.collapsedBgBaseColor;
        }
    }

    protected update(_dt: number): void {
        if (!this.gateVisible) return;
        const now = game.totalTime;
        this.stepExpandAnimation(now);
        this.stepFlightQueue(now);
        this.stepActiveFlights(now);
        this.stepArrivalFeedback(now);
    }

    private readonly onEntryClick = (): void => {
        if (!this.gateVisible) return;
        if (this.animPhase !== ChapterCollectAnimPhase.Collapsed) {
            this.interruptAnimations();
        }
        EventMgr.instance.emit(TerritoryUiEvent.ChapterSelect);
    };

    private seedExpandedTiersFromSnapshot(state: IChapterCollectProgressState): void {
        this.expandedTierIndexes.clear();
        for (let i = 0; i < state.tiers.length; i++) {
            const tier = state.tiers[i];
            if (state.passedCells >= tier.target) this.expandedTierIndexes.add(tier.index);
        }
    }

    private applyCollapsedVisuals(): void {
        this.expandPlateNode.setScale(0, 1, 1);
        this.expandPlateNode.active = false;
        this.expandContentOpacity.opacity = 0;
        this.iconNode.setScale(1, 1, 1);
        this.collapsedBgOpacity.opacity = 255;
        this.smallProgressOpacity.opacity = 255;
    }

    private renderVisualState(): void {
        const state = this.state;
        const isCollapsed = this.animPhase === ChapterCollectAnimPhase.Collapsed;
        if (!state || !state.valid) {
            this.smallProgressRoot.active = false;
            this.redDot.active = false;
            this.collapsedBg.active = true;
            return;
        }

        this.smallProgressRoot.active = true;
        this.collapsedBg.active = true;
        this.redDot.active = isCollapsed && state.hasClaimable;

        const targetTier = this.expandedTier ?? state.expandedTier;
        this.chapterTitleLabel.string = state.displayTitle;
        if (targetTier) {
            const denom = targetTier.target;
            const num = this.displayPassed;
            const ratio = denom > 0 ? Math.min(1, Math.max(0, num / denom)) : 0;
            if (ratio !== this.lastExpandFill) {
                this.lastExpandFill = ratio;
                this.expandProgressFill.fillRange = ratio;
            }
            this.expandProgressLabel.string = `${num}/${denom}`;
            this.applyRewardIcon(targetTier.rewardId);
        }
    }

    private renderChestSegments(tiers: readonly IChapterCollectTierView[]): void {
        const template = this.smallProgressFill;
        const area = template.node.getComponent(UITransform);
        const gap = area.height / 4;
        const stride = (area.width + gap) / tiers.length;
        template.node.active = false;
        for (let i = 0; i < tiers.length; i++) {
            let segment = this.chestSegments[i];
            if (!segment) {
                const node = instantiate(template.node);
                node.name = `ChestSegment${i + 1}`;
                this.smallProgressRoot.addChild(node);
                segment = node.getComponent(Sprite);
                segment.fillRange = 1;
                this.chestSegments.push(segment);
            }
            segment.node.getComponent(UITransform).setContentSize(stride - gap, area.height);
            segment.node.setPosition((i - (tiers.length - 1) / 2) * stride, 0, 0);
            const status = tiers[i].state;
            segment.color = status === ChapterCollectTierState.Claimed ? template.color
                : status === ChapterCollectTierState.Claimable ? COMMON_THEME_COLORS.chapterHighlight
                    : COMMON_THEME_COLORS.darkLockedTint;
            segment.node.active = true;
        }
        for (let i = tiers.length; i < this.chestSegments.length; i++) {
            this.chestSegments[i].node.active = false;
        }
    }

    private startExpandAnimation(tier: IChapterCollectTierView): void {
        this.expandedTier = tier;
        this.animPhase = ChapterCollectAnimPhase.Expanding;
        this.animStartedAtMs = game.totalTime;
        this.bounceStartedAtMs = -1;
        this.expandPlateNode.active = true;
        this.expandPlateNode.setScale(0, 1, 1);
        this.expandContentOpacity.opacity = 0;
        this.redDot.active = false;
        this.renderVisualState();
    }

    private stepExpandAnimation(nowMs: number): void {
        if (this.animPhase === ChapterCollectAnimPhase.Collapsed) return;
        const elapsedSeconds = (nowMs - this.animStartedAtMs) / 1000;
        const sample = sampleChapterCollectAnim(elapsedSeconds);
        this.animPhase = sample.phase;
        this.expandPlateNode.setScale(sample.plateScaleX, 1, 1);
        this.iconNode.setScale(sample.iconScale, sample.iconScale, 1);
        this.smallProgressOpacity.opacity = sample.smallBarOpacity;
        this.collapsedBgOpacity.opacity = sample.smallBarOpacity;
        this.expandContentOpacity.opacity = sample.contentOpacity;
        if (!sample.done) return;

        this.expandedTier = null;
        this.applyCollapsedVisuals();
        this.renderVisualState();
        if (this.queuedFlights.length > 0) {
            this.nextFlightLaunchAtMs = nowMs;
        }
    }

    private stepFlightQueue(nowMs: number): void {
        if (this.queuedFlights.length === 0) return;
        if (this.animPhase !== ChapterCollectAnimPhase.Collapsed) return;
        if (nowMs < this.nextFlightLaunchAtMs) return;
        const host = this.resolveFxHost(null);
        if (!host) {
            this.queuedFlights.length = 0;
            return;
        }
        const hostTransform = host.getComponent(UITransform);
        if (!hostTransform) {
            this.queuedFlights.length = 0;
            return;
        }
        const next = this.queuedFlights.shift();
        if (!next) return;
        this.nextFlightLaunchAtMs = nowMs + this.flightSpacingMs;

        this.iconNode.getWorldPosition(this.worldScratch);
        hostTransform.convertToNodeSpaceAR(this.worldScratch, this.endLocalScratch);
        const node = this.acquireFlightNode(host, next.iconFrame);
        const path = buildChapterCollectFlightPath({
            startX: next.startX,
            startY: next.startY,
            endX: this.endLocalScratch.x,
            endY: this.endLocalScratch.y,
        });
        node.node.setPosition(path.startX, path.startY, 0);
        node.node.setScale(1, 1, 1);
        node.trail.clear();
        this.activeFlights.push({ flight: node, path, startedAtMs: nowMs });
    }

    private stepActiveFlights(nowMs: number): void {
        if (this.activeFlights.length === 0) return;
        for (let i = this.activeFlights.length - 1; i >= 0; i--) {
            const flight = this.activeFlights[i];
            const elapsedSeconds = (nowMs - flight.startedAtMs) / 1000;
            const sample = sampleChapterCollectFlight(flight.path, elapsedSeconds);
            if (sample.done) {
                this.activeFlights.splice(i, 1);
                this.releaseFlightNode(flight.flight);
                this.onFlightArrived(nowMs);
                continue;
            }
            flight.flight.node.setPosition(sample.x, sample.y, 0);
            flight.flight.node.setScale(sample.scale, sample.scale, 1);
            this.drawFlightTrail(flight.flight.trail, flight.path, elapsedSeconds, sample.x, sample.y);
        }
    }

    /** 白色三角拖尾（旧条件气泡飞行同款）：Graphics 画在飞行节点自身、icon 子节点盖在上层。 */
    private drawFlightTrail(
        trail: Graphics,
        path: IChapterCollectFlightPath,
        elapsedSeconds: number,
        pointX: number,
        pointY: number,
    ): void {
        if (!trail.isValid) return;
        trail.clear();
        const count = writeChapterCollectTrailQuads(path, elapsedSeconds, this.trailQuads);
        if (count <= 0) return;
        for (let i = 0; i < count; i++) {
            const quad = this.trailQuads[i];
            if (quad.alpha <= 0.004) continue;
            this.trailColor.set(255, 255, 255, Math.round(255 * quad.alpha));
            trail.fillColor = this.trailColor;
            trail.moveTo(quad.ax - pointX, quad.ay - pointY);
            trail.lineTo(quad.bx - pointX, quad.by - pointY);
            trail.lineTo(quad.cx - pointX, quad.cy - pointY);
            trail.lineTo(quad.dx - pointX, quad.dy - pointY);
            trail.close();
            trail.fill();
        }
    }

    private onFlightArrived(nowMs: number): void {
        const state = this.state;
        if (!state || !state.valid) return;
        const prevPassed = this.displayPassed;
        const nextPassed = Math.min(state.passedCells, prevPassed + 1);
        this.displayPassed = nextPassed;

        // 到达反馈：底框亮起闪烁 1 次 + icon 收集抖动（展开中只更新进度）。
        this.flashStartedAtMs = nowMs;
        this.shakeStartedAtMs = nowMs;
        if (this.animPhase === ChapterCollectAnimPhase.Collapsed) {
            this.bounceStartedAtMs = nowMs;
        }
        const newlyReached = resolveNewlyReachedCollectTier(
            prevPassed,
            nextPassed,
            state.tiers,
            state.claimedIndexes,
        );
        if (newlyReached && !this.expandedTierIndexes.has(newlyReached.index)) {
            this.expandedTierIndexes.add(newlyReached.index);
            if (this.animPhase === ChapterCollectAnimPhase.Collapsed) {
                this.startExpandAnimation(newlyReached);
                return;
            }
        }
        this.renderVisualState();
    }

    private stepArrivalFeedback(nowMs: number): void {
        this.stepArrivalBounce(nowMs);
        this.stepIconShake(nowMs);
        this.stepPlateFlash(nowMs);
    }

    private stepArrivalBounce(nowMs: number): void {
        if (this.bounceStartedAtMs < 0) return;
        if (this.animPhase !== ChapterCollectAnimPhase.Collapsed) {
            this.bounceStartedAtMs = -1;
            return;
        }
        const sample = sampleChapterCollectArrivalBounce((nowMs - this.bounceStartedAtMs) / 1000);
        this.iconNode.setScale(sample.scale, sample.scale, 1);
        if (sample.done) this.bounceStartedAtMs = -1;
    }

    private stepIconShake(nowMs: number): void {
        if (this.shakeStartedAtMs < 0) return;
        if (!this.iconNode?.isValid) {
            this.shakeStartedAtMs = -1;
            return;
        }
        const sample = sampleChapterCollectIconShake((nowMs - this.shakeStartedAtMs) / 1000);
        if (sample.done) {
            this.iconNode.setPosition(this.iconBasePos.x, this.iconBasePos.y, this.iconBasePos.z);
            this.iconNode.setRotationFromEuler(0, 0, 0);
            this.shakeStartedAtMs = -1;
            return;
        }
        this.iconNode.setPosition(this.iconBasePos.x + sample.offsetX, this.iconBasePos.y, this.iconBasePos.z);
        this.iconNode.setRotationFromEuler(0, 0, sample.angleDeg);
    }

    private stepPlateFlash(nowMs: number): void {
        if (this.flashStartedAtMs < 0) return;
        const sprite = this.collapsedBgSprite;
        if (!sprite?.isValid) {
            this.flashStartedAtMs = -1;
            return;
        }
        const sample = sampleChapterCollectPlateFlash((nowMs - this.flashStartedAtMs) / 1000);
        if (sample.done) {
            sprite.color = this.collapsedBgBaseColor;
            this.flashStartedAtMs = -1;
            return;
        }
        const base = this.collapsedBgBaseColor;
        const k = sample.intensity;
        this.flashColor.set(
            Math.round(base.r + (255 - base.r) * k),
            Math.round(base.g + (255 - base.g) * k),
            Math.round(base.b + (255 - base.b) * k),
            base.a,
        );
        sprite.color = this.flashColor;
    }

    private resolveFxHost(override: Node | null): Node | null {
        if (override?.isValid) return override;
        if (this.fxHost?.isValid) return this.fxHost;
        return this.node.parent?.isValid ? this.node.parent : null;
    }

    private acquireFlightNode(host: Node, frame: SpriteFrame | null): IFlightNode {
        let flight: IFlightNode | null = null;
        while (this.flightPool.length > 0 && !flight) {
            const candidate = this.flightPool.pop()!;
            if (candidate.node.isValid && candidate.sprite.isValid && candidate.trail.isValid) flight = candidate;
        }
        if (!flight) {
            const node = new Node('ChapterCollectFlight');
            node.layer = host.layer;
            node.addComponent(UITransform).setContentSize(FLIGHT_ICON_SIZE, FLIGHT_ICON_SIZE);
            const trail = node.addComponent(Graphics);
            const icon = new Node('Icon');
            icon.layer = host.layer;
            icon.setParent(node);
            icon.addComponent(UITransform).setContentSize(FLIGHT_ICON_SIZE, FLIGHT_ICON_SIZE);
            const sprite = icon.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.trim = false;
            flight = { node, sprite, trail };
        }
        if (flight.node.parent !== host) flight.node.setParent(host);
        flight.node.active = true;
        flight.sprite.spriteFrame = frame;
        return flight;
    }

    private releaseFlightNode(flight: IFlightNode): void {
        if (flight.trail.isValid) flight.trail.clear();
        if (!flight.node.isValid) return;
        flight.node.active = false;
        if (this.flightPool.length < MAX_FLIGHT_POOL) {
            this.flightPool.push(flight);
        } else {
            flight.node.destroy();
        }
    }

    private clearFlights(): void {
        this.queuedFlights.length = 0;
        for (let i = 0; i < this.activeFlights.length; i++) {
            this.releaseFlightNode(this.activeFlights[i].flight);
        }
        this.activeFlights.length = 0;
    }

    private disposeFlightPool(): void {
        for (let i = 0; i < this.flightPool.length; i++) {
            const flight = this.flightPool[i];
            if (flight.node.isValid) flight.node.destroy();
        }
        this.flightPool.length = 0;
    }

    private applyRewardIcon(rewardId: number): void {
        if (rewardId <= 0) {
            this.wantedRewardId = 0;
            this.expandRewardIcon.spriteFrame = null;
            return;
        }
        if (rewardId === this.wantedRewardId && this.expandRewardIcon.spriteFrame?.isValid) return;
        this.wantedRewardId = rewardId;
        const cached = this.rewardIconCache.get(rewardId);
        if (cached?.isValid) {
            this.expandRewardIcon.spriteFrame = cached;
            return;
        }
        this.rewardIconCache.delete(rewardId);
        void this.loadRewardIcon(rewardId);
    }

    private async loadRewardIcon(rewardId: number): Promise<void> {
        const resources = this.resources;
        if (!resources || resources.scope.disposed) return;
        try {
            const tables = await loadRewardGoodsTables(resources.configs);
            if (!this.isValid || resources.scope.disposed || this.wantedRewardId !== rewardId) return;
            const entry = rewardEntryOf({ resId: rewardId, number: 1 }, tables.items, tables.resources, tables.gems, tables.equips);
            if (!entry.iconPath) return;
            const frame = await resources.assets.load(spriteFramePathOf(entry.iconPath), SpriteFrame, {
                scope: resources.scope,
            });
            if (!this.isValid || resources.scope.disposed || !frame.isValid) return;
            this.rewardIconCache.set(rewardId, frame);
            if (this.wantedRewardId === rewardId) {
                this.expandRewardIcon.spriteFrame = frame;
            }
        } catch (error) {
            if (!resources.scope.disposed && !isResourceLoadCancelled(error)) {
                console.warn(`[ChapterCollectEntryView] 奖励图标加载失败: rewardId=${rewardId}`, error);
            }
        }
    }
}
