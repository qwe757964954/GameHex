import {
    _decorator,
    Button,
    Component,
    Event,
    EventTouch,
    game,
    Graphics,
    input,
    Input,
    instantiate,
    Label,
    Layers,
    Mask,
    Node,
    Prefab,
    RichText,
    Sprite,
    SpriteFrame,
    UIOpacity,
    UITransform,
    Vec3,
    Widget,
} from 'cc';
import { DEBUG } from 'cc/env';
import { getSharedCircleFrame } from '../../common/CommonPrimitiveFrames';
import { isGuideClickProbeEnabled } from '../application/GuideClickProbe';
import { GuideDebugEvent, GuideEvent, type IGuideDialogProgressPayload } from '../application/GuideEvents';
import type { IGuideViewState } from '../application/GuideController';
import { EventMgr } from '../../../framework/event/EventMgr';
import { devLog } from '../../../framework/log/DevLog';
import {
    buildGuideDialogScript,
    type GuideDialogBeat,
    type GuideDialogChoice,
    type GuideDialogLine,
} from '../model/GuideDialogConfig';
import { DIALOG_PROGRESS_LIMIT } from '../model/GuideProgress';
import { GuideMaskType, GuideRequireAction } from '../model/GuideStepConfig';
import {
    GUIDE_OPTION_BUTTON_HEIGHT,
    guideDialogBottom,
    guideFocusHintText,
    guideOptionButtonWidth,
    guideOptionButtonX,
    guideOptionButtonY,
    sampleGuideHintMotion,
    samplePinchHintMotion,
    unionGuideFocusRects,
    type IGuideFocusRect,
    type IGuideHintMotion,
    type IGuidePinchMotion,
} from '../model/GuidePresentation';
import { formatGuideContent } from './GuideDialogText';
import { GuideFocusOverlay } from './GuideFocusOverlay';
import { GuidePortraitPresenter } from './GuidePortraitPresenter';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_WIDTH, HEX_GRID_FACE_HEIGHT } from '../../../core/hex/HexGridLayout';

const { ccclass, property } = _decorator;

export interface IGuideFocusTarget {
    readonly node: Node;
    readonly shape: 'hex' | 'rect';
    readonly extra?: readonly Node[];
    readonly holes?: readonly Node[];
    readonly hand?: Node;
    readonly hideHand?: boolean;
    /** 只留手指、不画橙色描边（巡逻宝箱 `Map/Chest_Rescue` 停在宝箱格时用；回退关卡仍画圈）。 */
    readonly hideRing?: boolean;
    /** 手指落点的额外纵向偏移（宿主坐标，+y 向上）：救援宝箱要让出头顶的讲话气泡。 */
    readonly handOffsetY?: number;
    readonly levelFallback?: boolean;
}

const IDLE_ADVANCE_SECONDS = 8;

const PINCH_SKIP_ARM_SECONDS = 2.5;

const FULL_MASK_ALPHA = 150;
const HOLE_MASK_ALPHA = 100;

const FOCUS_RETRY_INTERVAL_MS = 150;

const HINT_ABOVE_FOCUS = 60;

const RING_ALPHA_MAX = 255;

const NO_FOCUS_EXTRA: readonly Node[] = [];

const NO_FOCUS_HOLES: readonly Node[] = [];

const NO_FOCUS_RECTS: IGuideFocusRect[] = [];

const HINT_HIDDEN_PREFIXES = ['BattleResult/'];

const PINCH_HINT_BOX_WIDTH = 360;
const PINCH_HINT_BACKDROP_HEIGHT = 300;
const PINCH_HINT_ZOOM_IN_TEXT = '放大地图';
const PINCH_HINT_ZOOM_OUT_TEXT = '缩小地图';

@ccclass('GuideDialogView')
export class GuideDialogView extends Component {
    @property({ type: Node, group: '立绘', tooltip: 'Portrait：角色立绘节点（锚点 0.5/0，居中站在对话框上方）' })
    portraitNode: Node = null!;

    @property({ type: Sprite, group: '立绘', tooltip: 'Portrait 上的 Sprite' })
    portraitSprite: Sprite = null!;

    @property({ type: UITransform, group: '立绘', tooltip: 'Portrait 上的 UITransform' })
    portraitTransform: UITransform = null!;

    @property({ group: '立绘', tooltip: '立绘盒高度（绿框口径 233）；宽度 = 宿主宽 × 149/720，图按比例 contain 进盒子' })
    portraitHeight = 233;

    @property({ type: Node, group: '对话条', tooltip: 'DialogBox：底部对话条容器' })
    dialogBox: Node = null!;

    @property({ type: UITransform, group: '对话条', tooltip: 'DialogBox 上的 UITransform' })
    dialogTransform: UITransform = null!;

    @property({ type: Widget, group: '对话条', tooltip: 'DialogBox 上的 Widget' })
    dialogWidget: Widget = null!;

    @property({ type: Node, group: '对话条', tooltip: 'DialogBox/NameLab：说话人名字' })
    nameLabelNode: Node = null!;

    @property({ type: Label, group: '对话条', tooltip: 'DialogBox/NameLab 上的 Label' })
    nameText: Label = null!;

    @property({ type: Node, group: '对话条', tooltip: 'DialogBox/ContentLab：台词正文' })
    contentLabelNode: Node = null!;

    @property({ type: RichText, group: '对话条', tooltip: 'DialogBox/ContentLab 上的 RichText' })
    contentText: RichText = null!;

    @property({ type: UITransform, group: '对话条', tooltip: 'DialogBox/NamePlate 上的 UITransform（没有名字底板时留空）' })
    namePlateTransform: UITransform | null = null;

    @property({ type: Node, group: '交互', tooltip: 'Blocker：全屏点击区（Button transition=NONE）' })
    blockerNode: Node = null!;

    @property({ type: Node, group: '双指提示', tooltip: 'PinchBackdrop：双指提示底衬条（默认隐藏）' })
    pinchBackdrop: Node = null!;

    @property({ type: UITransform, group: '双指提示', tooltip: 'PinchBackdrop 上的 UITransform' })
    pinchBackdropTransform: UITransform = null!;

    @property({ type: Node, group: '双指提示', tooltip: 'PinchHint：双指缩放提示容器（默认隐藏）' })
    pinchHint: Node = null!;

    @property({ type: UIOpacity, group: '双指提示', tooltip: 'PinchHint 上的 UIOpacity' })
    pinchOpacity: UIOpacity = null!;

    @property({ type: Node, group: '双指提示', tooltip: 'PinchHint/PinchLeft：左手指圈' })
    pinchLeft: Node = null!;

    @property({ type: Sprite, group: '双指提示', tooltip: 'PinchHint/PinchLeft/Finger 上的 Sprite' })
    pinchLeftFinger: Sprite = null!;

    @property({ type: Node, group: '双指提示', tooltip: 'PinchHint/PinchRight：右手指圈' })
    pinchRight: Node = null!;

    @property({ type: Sprite, group: '双指提示', tooltip: 'PinchHint/PinchRight/Finger 上的 Sprite' })
    pinchRightFinger: Sprite = null!;

    @property({ type: Label, group: '双指提示', tooltip: 'PinchHint/Text：放大 / 缩小地图文字' })
    pinchText: Label = null!;

    @property({ type: Node, group: '选项', tooltip: 'OptionLayer：选项按钮层（排在根节点最上层）' })
    optionLayer: Node = null!;

    @property({ type: Node, group: '选项', tooltip: 'OptionLayer/OptionTemplate：选项按钮模板（默认隐藏，实例化复用）' })
    optionTemplate: Node = null!;

    @property({ type: Sprite, group: '选项', tooltip: 'OptionLayer/OptionTemplate 上的 Sprite' })
    optionTemplateSprite: Sprite = null!;

    private frames: ReadonlyMap<string, SpriteFrame | Prefab> = new Map();
    private groups: ReadonlyMap<string, readonly GuideDialogLine[]> = new Map();
    private portraitPresenter: GuidePortraitPresenter | null = null;
    private focusOverlay: GuideFocusOverlay | null = null;
    private beats: readonly GuideDialogBeat[] = [];
    private index = 0;
    private optionButtons: {
        node: Node;
        label: Label;
        transform: UITransform;
        labelTransform: UITransform;
        sprite: Sprite | null;
        choice: GuideDialogChoice;
    }[] = [];
    private optionFrame: SpriteFrame | null = null;
    private tapHintWanted = false;
    private canAdvance = false;
    private pinchSkipStep = '';
    private pinchSkipReady = false;
    /** 玩家点了选项后，先播所选选项那一句；此处暂存它的应答，再点继续时播。 */
    private chosenReply: GuideDialogLine | null = null;
    private dialogClosed = false;
    private stepId = '';
    private readonly playedProgress = new Map<string, { index: number; dialogClosed: boolean }>();
    private pendingState: IGuideViewState | null = null;
    private narrationPending = false;
    private idleArmed = false;
    private debugSkipTaps = 0;
    private debugSkipAt = 0;

    @property({ type: Sprite, group: '遮罩', tooltip: 'Dim 上的 Sprite' })
    dimSprite: Sprite = null!;

    @property({ type: UITransform, group: '布局', tooltip: '根节点 GuideDialog 上的 UITransform' })
    hostTransform: UITransform = null!;

    @property({ type: UITransform, group: '提示', tooltip: 'MapHint 上的 UITransform' })
    hintTransform: UITransform = null!;

    @property({ type: UITransform, group: '交互', tooltip: 'Blocker 上的 UITransform' })
    blockerTransform: UITransform = null!;

    @property(Node) dimNode: Node = null!;
    @property(Node) tapHint: Node = null!;
    @property(Node) mapHint: Node = null!;
    @property(Node) focusRing: Node = null!;
    @property(Node) focusHand: Node = null!;
    @property(Node) debugSkipNode: Node = null!;
    private pinchBackdropWidth = 0;
    private defaultDialogBottom = 0;
    @property(Label) focusHintText: Label = null!;

    @property({ type: Graphics, group: '光圈', tooltip: 'FocusRing 上的 Graphics' })
    focusGraphics: Graphics = null!;

    @property({ type: UIOpacity, group: '光圈', tooltip: 'FocusRing 上的 UIOpacity' })
    ringOpacity: UIOpacity = null!;

    private animationStartedAt = 0;
    private readonly hintMotionScratch: IGuideHintMotion = { hintScale: 1, handLift: 0, ringAlpha: 0.55 };
    private readonly pinchMotionScratch: IGuidePinchMotion = { gap: 34, zoomIn: true, alpha: 0.35 };
    @property([Node]) focusMasks: Node[] = [];
    @property([Sprite]) focusMaskSprites: Sprite[] = [];
    @property([Button]) maskButtons: (Button | null)[] = [];
    @property([UITransform]) maskTransforms: UITransform[] = [];
    private focusHoleNodes: readonly Node[] = NO_FOCUS_HOLES;
    private focusHandNode: Node | null = null;
    private focusHandHidden = false;
    private focusRingHidden = false;
    private hintDismissed = false;
    private hintDismissedStepId = '';
    private focusKey = '';
    private focusRequireAction: GuideRequireAction = GuideRequireAction.Click;
    private focusTarget: IGuideFocusTarget | null = null;
    private focusTransform: UITransform | null = null;
    private focusWidth = 0;
    private focusHeight = 0;
    private focusBaseWidth = 0;
    private focusBaseHeight = 0;
    private focusShapeHex = false;
    private focusExtra: readonly Node[] = NO_FOCUS_EXTRA;
    private hintTextVisible = true;
    private readonly focusLocal = new Vec3();
    private readonly focusHandLocal = new Vec3();
    private readonly focusWorld = new Vec3();
    private readonly focusEdgeWorld = new Vec3();
    private readonly focusCorner = new Vec3();
    private readonly clipCenter = new Vec3();
    private readonly clipCorner = new Vec3();
    private readonly extraWorld = new Vec3();
    private readonly extraCornerWorld = new Vec3();
    private readonly extraCornerLocal = new Vec3();
    private focusClips: UITransform[] = [];
    private focusScaleX = 1;
    private focusScaleY = 1;
    private focusProvider: ((key: string) => IGuideFocusTarget | null) | null = null;
    private focusRetryAt = 0;
    private currentMaskType: GuideMaskType = GuideMaskType.Full;
    private forcedGuide = false;
    private clickProbeUI = '';
    private lastFocusDirty = true;
    private lastFocusVisible = false;
    private lastFocusX = Number.NaN;
    private lastFocusY = Number.NaN;
    private lastFocusHalfW = -1;
    private lastFocusHalfH = -1;
    private lastHostW = -1;
    private lastHostH = -1;
    private lastDialogClosed = false;
    private lastHintDismissed = false;

    private nowMs(): number {
        return typeof game?.totalTime === 'number' && Number.isFinite(game.totalTime)
            ? game.totalTime
            : Date.now();
    }

    private isClickProbeActive(): boolean {
        return DEBUG && isGuideClickProbeEnabled();
    }

    private clickProbeFields(): string {
        return ` · step=${this.stepId || '-'} · mask=${this.currentMaskType} · focus=${this.focusKey || '-'}`
            + ` · beat=${this.index + 1}/${this.beats.length} · canAdvance=${this.canAdvance}`
            + ` · closed=${this.dialogClosed}`
            + ` · blocker=${this.blockerNode ? this.blockerNode.active : '-'}`;
    }

    private clickProbeHoles(): string {
        return this.focusOverlay ? this.focusOverlay.formatHoleCatchersBrief() : '-';
    }

    protected onLoad(): void {
        this.defaultDialogBottom = this.dialogWidget.bottom;
        this.portraitPresenter = new GuidePortraitPresenter({
            portraitNode: this.portraitNode,
            portraitSprite: this.portraitSprite,
            portraitTransform: this.portraitTransform,
            hostTransform: this.hostTransform,
            dialogTransform: this.dialogTransform,
            dialogWidget: this.dialogWidget,
            namePlateTransform: this.namePlateTransform,
            nameLabelNode: this.nameLabelNode,
            portraitHeight: this.portraitHeight,
        });
        this.portraitPresenter.captureNameHomePositions();
        this.focusOverlay = new GuideFocusOverlay({
            owner: this,
            rootNode: this.node,
            hostTransform: this.hostTransform,
            portraitNode: this.portraitNode,
            focusRing: this.focusRing,
            focusHand: this.focusHand,
            mapHint: this.mapHint,
            focusGraphics: this.focusGraphics,
            focusMasks: this.focusMasks,
            focusMaskSprites: this.focusMaskSprites,
            maskButtons: this.maskButtons,
            maskTransforms: this.maskTransforms,
            onHoleTap: this.onTap,
            onMaskSwallow: this.swallowTap,
        });
        this.node.on(Node.EventType.SIZE_CHANGED, this.onLayoutChanged, this);
        this.schedule(this.resolveFocus, 0.25);
        this.blockerNode.on(Button.EventType.CLICK, this.onTap, this);
        for (const mask of this.focusMasks) mask.on(Button.EventType.CLICK, this.swallowTap, this);
        this.debugSkipNode.active = DEBUG;
        if (DEBUG) this.debugSkipNode.on(Button.EventType.CLICK, this.onDebugSkipTap, this);
        const fingerFrame = getSharedCircleFrame();
        this.pinchLeftFinger.spriteFrame = fingerFrame;
        this.pinchRightFinger.spriteFrame = fingerFrame;
        input.on(Input.EventType.TOUCH_END, this.onAnywhereTap, this);
        this.warnIfNotUiLayer();
        this.focusOverlay.mountIndicatorLayer();
    }

    protected onEnable(): void {
        this.focusOverlay?.syncIndicatorLayerActive(true);
    }

    protected onDisable(): void {
        this.focusOverlay?.syncIndicatorLayerActive(false);
    }

    protected onDestroy(): void {
        input.off(Input.EventType.TOUCH_END, this.onAnywhereTap, this);
        this.focusOverlay?.destroy();
        this.focusOverlay = null;
        this.portraitPresenter = null;
    }

    private onAnywhereTap(event: EventTouch): void {
        if (this.isClickProbeActive()) {
            const ui = event.getUILocation();
            this.clickProbeUI = `${Math.round(ui.x)},${Math.round(ui.y)}`;
            devLog(`[guide-click] touch · ui=${this.clickProbeUI}${this.clickProbeFields()}`
                + ` · layer=${this.node.activeInHierarchy} · holes=${this.clickProbeHoles()}`);
        }
        if (this.currentMaskType !== GuideMaskType.None || !this.node.activeInHierarchy) return;
        if (this.choicesVisible) return;
        const box = this.dialogTransform.getBoundingBoxToWorld();
        const onDialog = this.dialogBox.active && !this.dialogClosed && box.contains(event.getUILocation());
        if (onDialog) return;
        this.dismissFocusHint();
        if (!this.canAdvance && (this.dialogClosed || !this.dialogBox.active)) return;
        this.idleArmed = false;
        this.unschedule(this.onIdleTimeout);
        if (this.canAdvance) {
            this.onTap();
            return;
        }
        this.dismissDialog();
    }

    private dismissFocusHint(): void {
        if (!this.hintDismissed) {
            this.hintDismissed = true;
            this.lastFocusDirty = true;
            this.focusRing.active = false;
            this.focusHand.active = false;
            this.focusOverlay?.hideExtraRings();
            this.mapHint.active = false;
            this.focusOverlay?.syncHoleCatchers(NO_FOCUS_RECTS, this.currentMaskType, this.canAdvance);
        }
        this.hintDismissedStepId = this.stepId;
    }

    dismissStepHint(stepId: string): void {
        if (!stepId) return;
        this.hintDismissedStepId = stepId;
        if (this.stepId === stepId) this.dismissFocusHint();
    }

    private fitPinchBackdrop(): void {
        if (!this.pinchBackdrop) return;
        const width = this.hostTransform.width || PINCH_HINT_BOX_WIDTH;
        if (Math.abs(width - this.pinchBackdropWidth) < 0.5) return;
        this.pinchBackdropTransform.setContentSize(width, PINCH_HINT_BACKDROP_HEIGHT);
        this.pinchBackdropWidth = width;
    }

    private stepPinchHint(): void {
        this.fitPinchBackdrop();
        const motion = samplePinchHintMotion(this.animationStartedAt, this.nowMs(), this.pinchMotionScratch);
        this.pinchLeft.setPosition(-motion.gap, 0, 0);
        this.pinchRight.setPosition(motion.gap, 0, 0);
        this.pinchOpacity.opacity = Math.round(255 * motion.alpha);
        this.pinchText.string = motion.zoomIn ? PINCH_HINT_ZOOM_IN_TEXT : PINCH_HINT_ZOOM_OUT_TEXT;
    }

    private warnIfNotUiLayer(): void {
        const want = Layers.Enum.UI_2D as unknown as number;
        if (this.node.layer === want) return;
        console.warn(`[GuideDialog] 节点 layer=${this.node.layer} 不是 UI_2D(${want})，UI 相机不会渲染它`);
        this.node.layer = want;
        for (const child of this.node.children) child.layer = want;
    }

    private applyMaskStyle(maskType: GuideMaskType): void {
        const dim = this.dimSprite;
        const color = dim.color.clone();
        color.a = maskType === GuideMaskType.None ? 0
            : maskType === GuideMaskType.Hole || maskType === GuideMaskType.HoleThrough
                || maskType === GuideMaskType.HoleLock ? HOLE_MASK_ALPHA : FULL_MASK_ALPHA;
        dim.color = color;
        for (const sprite of this.focusMaskSprites) sprite.color = color;
        const blocksOutside = maskType !== GuideMaskType.HoleThrough;
        for (const button of this.maskButtons) {
            if (button) button.enabled = blocksOutside;
        }
        this.layoutBlocker();
    }

    private usesFocusHole(): boolean {
        return this.currentMaskType === GuideMaskType.Hole
            || this.currentMaskType === GuideMaskType.HoleThrough
            || this.currentMaskType === GuideMaskType.HoleLock;
    }

    private applyHints(state: IGuideViewState): void {
        this.focusKey = state.focusNode;
        this.focusRequireAction = state.requireAction;
        this.focusTarget = null;
        this.focusTransform = null;
        this.focusRetryAt = 0;
        this.lastFocusDirty = true;
        this.tapHintWanted = state.completeCond === 'click' && !state.focusNode;
        this.tapHint.active = this.tapHintWanted;
        this.mapHint.active = false;
        this.focusRing.active = false;
        this.focusHand.active = false;
        this.focusHoleNodes = NO_FOCUS_HOLES;
        this.focusHandNode = null;
        this.focusRingHidden = false;
        this.focusOverlay?.hideExtraRings();
        const pinchStep = state.requireAction === 'pinch';
        this.pinchHint.active = pinchStep;
        this.pinchBackdrop.active = pinchStep;
        this.animationStartedAt = this.nowMs();
        this.tapHint.setScale(1, 1, 1);
        this.mapHint.setScale(1, 1, 1);
        this.resolveFocus();
        this.layoutBlocker();
    }

    private hasLiveFocus(): boolean {
        const target = this.focusTarget;
        return !!target && target.node.isValid && target.node.activeInHierarchy;
    }

    private reacquireFocus(): boolean {
        if (!this.focusProvider) return false;
        const now = this.nowMs();
        if (now < this.focusRetryAt) return false;
        this.focusRetryAt = now + FOCUS_RETRY_INTERVAL_MS;
        this.resolveFocus();
        return this.hasLiveFocus();
    }

    private readonly resolveFocus = (): void => {
        const target = this.focusKey && this.focusProvider ? this.focusProvider(this.focusKey) : null;
        this.focusTarget = target;
        this.focusHintText.string = guideFocusHintText(this.focusKey, this.focusRequireAction,
            target?.levelFallback === true);
        this.hintTextVisible = this.focusHintText.string.length > 0;
        this.focusTransform = target ? target.node.getComponent(UITransform) : null;
        this.focusExtra = target?.extra ?? NO_FOCUS_EXTRA;
        this.focusHoleNodes = target?.holes ?? NO_FOCUS_HOLES;
        this.focusHandNode = target?.hand ?? null;
        this.focusHandHidden = target?.hideHand === true;
        this.focusRingHidden = target?.hideRing === true;
        this.focusClips.length = 0;
        if (target) {
            for (let parent = target.node.parent; parent; parent = parent.parent) {
                if (!parent.getComponent(Mask)) continue;
                const clipTransform = parent.getComponent(UITransform);
                if (clipTransform) this.focusClips.push(clipTransform);
            }
        }
        if (target && this.focusTransform) {
            const hex = target.shape === 'hex';
            this.focusWidth = hex ? HEX_GRID_FACE_WIDTH : this.focusTransform.width + 8;
            this.focusHeight = hex ? HEX_GRID_FACE_HEIGHT : this.focusTransform.height + 8;
            this.focusBaseWidth = this.focusWidth;
            this.focusBaseHeight = this.focusHeight;
            this.focusShapeHex = hex;
        }
        this.lastFocusDirty = true;
        this.placeFocusRing(true);
    };

    private placeFocusRing(force = true): void {
        const target = this.focusTarget;
        const transform = this.focusTransform;
        const overlay = this.focusOverlay;
        let visible = false;
        let dialogBottom = this.defaultDialogBottom;
        let focusHalfWidth = 0;
        let focusHalfHeight = 0;
        let extraHoles: IGuideFocusRect[] = NO_FOCUS_RECTS;
        const focusNode = target && target.node.isValid && target.node.activeInHierarchy ? target.node : null;
        overlay?.syncIndicatorLayerOrder(overlay.isPopupFocusNode(focusNode));
        const hostWidth = this.hostTransform.width;
        const hostHeight = this.hostTransform.height;
        const hasExtras = this.focusExtra.length > 0;
        const hasHoles = this.focusHoleNodes.length > 0;
        if (target && transform && target.node.isValid && target.node.activeInHierarchy) {
            this.focusCorner.set((0.5 - transform.anchorX) * transform.width,
                (0.5 - transform.anchorY) * transform.height + (target.shape === 'hex' ? HEX_GRID_CONTENT_LIFT : 0), 0);
            transform.convertToWorldSpaceAR(this.focusCorner, this.focusWorld);
            this.hostTransform.convertToNodeSpaceAR(this.focusWorld, this.focusLocal);
            this.focusCorner.x += this.focusBaseWidth / 2;
            this.focusCorner.y += this.focusBaseHeight / 2;
            transform.convertToWorldSpaceAR(this.focusCorner, this.focusEdgeWorld);
            this.hostTransform.convertToNodeSpaceAR(this.focusEdgeWorld, this.focusCorner);
            let halfWidth = Math.abs(this.focusCorner.x - this.focusLocal.x);
            let halfHeight = Math.abs(this.focusCorner.y - this.focusLocal.y);
            const contentRatioX = target.shape === 'hex' ? 1 : transform.width / this.focusBaseWidth;
            const contentRatioY = target.shape === 'hex' ? 1 : transform.height / this.focusBaseHeight;
            const limitX = hostWidth / 2 - halfWidth * contentRatioX;
            const limitY = hostHeight / 2 - halfHeight * contentRatioY;
            visible = halfWidth > 0 && halfHeight > 0 && Number.isFinite(this.focusLocal.x) && Number.isFinite(this.focusLocal.y)
                && Math.abs(this.focusLocal.x) <= limitX && Math.abs(this.focusLocal.y) <= limitY;
            for (const clip of this.focusClips) {
                if (clip.isValid === false) continue;
                clip.convertToNodeSpaceAR(this.focusWorld, this.clipCenter);
                clip.convertToNodeSpaceAR(this.focusEdgeWorld, this.clipCorner);
                const x = this.clipCenter.x;
                const y = this.clipCenter.y;
                const dx = Math.abs(this.clipCorner.x - x) * contentRatioX;
                const dy = Math.abs(this.clipCorner.y - y) * contentRatioY;
                if (x - dx < -clip.anchorX * clip.width || x + dx > (1 - clip.anchorX) * clip.width
                    || y - dy < -clip.anchorY * clip.height || y + dy > (1 - clip.anchorY) * clip.height) visible = false;
            }
            if (!force && !this.lastFocusDirty && !hasExtras && !hasHoles
                && visible === this.lastFocusVisible
                && this.dialogClosed === this.lastDialogClosed
                && this.hintDismissed === this.lastHintDismissed
                && hostWidth === this.lastHostW && hostHeight === this.lastHostH
                && (!visible || (Math.abs(this.focusLocal.x - this.lastFocusX) < 0.25
                    && Math.abs(this.focusLocal.y - this.lastFocusY) < 0.25
                    && Math.abs(halfWidth - this.lastFocusHalfW) < 0.25
                    && Math.abs(halfHeight - this.lastFocusHalfH) < 0.25))) {
                return;
            }
            if (visible) {
                const merged = hasExtras ? this.unionWithExtras(halfWidth, halfHeight) : null;
                if (merged) {
                    this.focusLocal.set(merged.x, merged.y, 0);
                    halfWidth = merged.halfWidth;
                    halfHeight = merged.halfHeight;
                    this.focusWidth = merged.halfWidth * 2;
                    this.focusHeight = merged.halfHeight * 2;
                    this.focusShapeHex = false;
                } else {
                    this.focusWidth = this.focusBaseWidth;
                    this.focusHeight = this.focusBaseHeight;
                    this.focusShapeHex = target.shape === 'hex';
                }
                overlay?.drawFocusShape(this.focusShapeHex, this.focusWidth, this.focusHeight);
                this.focusScaleX = halfWidth * 2 / this.focusWidth;
                this.focusScaleY = halfHeight * 2 / this.focusHeight;
                if (!this.focusRing.position.equals(this.focusLocal)) this.focusRing.setPosition(this.focusLocal);
                this.placeFocusHand();
                const hintWidth = this.hintTransform.width;
                const hintLimitX = (hostWidth - hintWidth) / 2 - 12;
                const hintX = Math.max(-hintLimitX, Math.min(hintLimitX, this.focusLocal.x));
                const hintY = Math.min(this.focusLocal.y + halfHeight + HINT_ABOVE_FOCUS, hostHeight / 2 - 100);
                const hint = this.mapHint.position;
                if (hint.x !== hintX || hint.y !== hintY) this.mapHint.setPosition(hintX, hintY, 0);
                extraHoles = hasHoles ? this.measureExtraHoles(this.focusHoleNodes) : NO_FOCUS_RECTS;
                if (extraHoles.length > 0) {
                    overlay?.layoutMultiHoleMasks(
                        [{ x: this.focusLocal.x, y: this.focusLocal.y, halfWidth, halfHeight }, ...extraHoles],
                        this.currentMaskType,
                        this.canAdvance,
                    );
                } else {
                    overlay?.layoutSingleHoleMasks(
                        this.focusLocal.x,
                        this.focusLocal.y,
                        halfWidth,
                        halfHeight,
                        this.currentMaskType,
                        this.canAdvance,
                    );
                }
                let dialogFocusY = this.focusLocal.y;
                let dialogFocusHalf = halfHeight;
                for (const hole of extraHoles) {
                    if (hole.y - hole.halfHeight < dialogFocusY - dialogFocusHalf) {
                        dialogFocusY = hole.y;
                        dialogFocusHalf = hole.halfHeight;
                    }
                }
                dialogBottom = guideDialogBottom(hostHeight, this.dialogTransform.height,
                    this.defaultDialogBottom, dialogFocusY, dialogFocusHalf);
                focusHalfWidth = halfWidth;
                focusHalfHeight = halfHeight;
            }
        } else if (!force && !this.lastFocusDirty && !this.lastFocusVisible
            && this.dialogClosed === this.lastDialogClosed
            && this.hintDismissed === this.lastHintDismissed
            && hostWidth === this.lastHostW && hostHeight === this.lastHostH) {
            return;
        }
        this.lastFocusDirty = false;
        this.lastFocusVisible = visible;
        this.lastFocusX = this.focusLocal.x;
        this.lastFocusY = this.focusLocal.y;
        this.lastFocusHalfW = focusHalfWidth;
        this.lastFocusHalfH = focusHalfHeight;
        this.lastHostW = hostWidth;
        this.lastHostH = hostHeight;
        this.lastDialogClosed = this.dialogClosed;
        this.lastHintDismissed = this.hintDismissed;

        const noMask = this.currentMaskType === GuideMaskType.None;
        const hintVisible = visible && !this.hintDismissed;
        const changed = this.focusRing.active !== hintVisible;
        this.focusRing.active = hintVisible;
        if (this.focusRingHidden) this.ringOpacity.opacity = 0;
        this.focusHand.active = hintVisible && !this.focusHandHidden;
        if (!hintVisible) overlay?.syncHoleCatchers(NO_FOCUS_RECTS, this.currentMaskType, this.canAdvance);
        overlay?.syncExtraHoleRings(hintVisible ? extraHoles : NO_FOCUS_RECTS);
        this.mapHint.active = hintVisible && !noMask && !isFocusHintHidden(this.focusKey) && this.hintTextVisible;
        const waitingForBattleFocus = !visible && (this.focusKey.startsWith('Battle/') || this.focusKey.startsWith('BattleResult/'));
        const fullBlock = this.needsFullScreenBlock();
        this.dimNode.active = !noMask && fullBlock;
        if (visible && this.narrationPending) {
            this.narrationPending = false;
            this.playLine(0);
        }
        const awaitingNarration = this.narrationPending && !visible;
        const boxWasActive = this.dialogBox.active;
        this.dialogBox.active = !waitingForBattleFocus && !awaitingNarration
            && !this.dialogClosed && this.beats.length > 0;
        if (!this.dialogBox.active && (this.portraitPresenter?.isShown || this.portraitPresenter?.isNpcActive)) {
            this.portraitPresenter?.hidePortrait();
        }
        this.blockerNode.active = fullBlock || this.dialogBox.active;
        const usedMasks = overlay?.usedMaskCount ?? 0;
        const maskCount = usedMasks > 0 ? Math.min(usedMasks, this.focusMasks.length) : this.focusMasks.length;
        for (let i = 0; i < this.focusMasks.length; i++) this.focusMasks[i].active = i < maskCount && !noMask && visible;
        const dialogMoved = this.dialogWidget.bottom !== dialogBottom;
        if (dialogMoved) this.dialogWidget.bottom = dialogBottom;
        if (changed || dialogMoved || boxWasActive !== this.dialogBox.active) this.layoutBlocker();
        this.portraitPresenter?.placePortrait();
        this.portraitPresenter?.syncPortraitSuppression(
            visible,
            this.usesFocusHole(),
            this.focusLocal.x,
            this.focusLocal.y,
            focusHalfWidth,
            focusHalfHeight,
        );
    }

    private placeFocusHand(): void {
        const offsetY = this.focusTarget?.handOffsetY ?? 0;
        const node = this.focusHandNode;
        const transform = node && node.isValid && node.activeInHierarchy ? node.getComponent(UITransform) : null;
        if (!node || !transform) {
            this.focusHandLocal.set(this.focusLocal.x, this.focusLocal.y, 0);
            this.focusHandLocal.y += offsetY;
            return;
        }
        this.focusCorner.set((0.5 - transform.anchorX) * transform.width,
            (0.5 - transform.anchorY) * transform.height, 0);
        transform.convertToWorldSpaceAR(this.focusCorner, this.focusWorld);
        this.hostTransform.convertToNodeSpaceAR(this.focusWorld, this.focusHandLocal);
        this.focusHandLocal.y += offsetY;
    }

    private unionWithExtras(halfWidth: number, halfHeight: number): IGuideFocusRect | null {
        if (!this.focusExtra.length) return null;
        const rects: IGuideFocusRect[] = [
            { x: this.focusLocal.x, y: this.focusLocal.y, halfWidth, halfHeight },
        ];
        for (const node of this.focusExtra) {
            if (!node || !node.isValid || !node.activeInHierarchy) continue;
            const transform = node.getComponent(UITransform);
            if (!transform) continue;
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (const [ax, ay] of [[-transform.anchorX, -transform.anchorY],
                [1 - transform.anchorX, 1 - transform.anchorY]] as const) {
                this.extraWorld.set(ax * transform.width, ay * transform.height, 0);
                transform.convertToWorldSpaceAR(this.extraWorld, this.extraCornerWorld);
                this.hostTransform.convertToNodeSpaceAR(this.extraCornerWorld, this.extraCornerLocal);
                minX = Math.min(minX, this.extraCornerLocal.x);
                maxX = Math.max(maxX, this.extraCornerLocal.x);
                minY = Math.min(minY, this.extraCornerLocal.y);
                maxY = Math.max(maxY, this.extraCornerLocal.y);
            }
            rects.push({ x: (minX + maxX) / 2, y: (minY + maxY) / 2,
                halfWidth: (maxX - minX) / 2, halfHeight: (maxY - minY) / 2 });
        }
        return unionGuideFocusRects(rects);
    }

    private measureExtraHoles(nodes: readonly Node[]): IGuideFocusRect[] {
        const holes: IGuideFocusRect[] = [];
        for (const node of nodes) {
            if (!node || !node.isValid || !node.activeInHierarchy) continue;
            const transform = node.getComponent(UITransform);
            if (!transform) continue;
            this.extraWorld.set((0.5 - transform.anchorX) * transform.width,
                (0.5 - transform.anchorY) * transform.height, 0);
            transform.convertToWorldSpaceAR(this.extraWorld, this.extraCornerWorld);
            this.hostTransform.convertToNodeSpaceAR(this.extraCornerWorld, this.extraCornerLocal);
            const halfWidth = transform.width / 2 + 4;
            const halfHeight = transform.height / 2 + 4;
            if (!(halfWidth > 4) || !(halfHeight > 4)) continue;
            if (!Number.isFinite(this.extraCornerLocal.x) || !Number.isFinite(this.extraCornerLocal.y)) continue;
            holes.push({ x: this.extraCornerLocal.x, y: this.extraCornerLocal.y, halfWidth, halfHeight });
        }
        return holes;
    }

    protected update(): void {
        if (this.focusKey) {
            if (this.hasLiveFocus() || !this.reacquireFocus()) this.placeFocusRing(false);
        }
        const motion = sampleGuideHintMotion(this.animationStartedAt, this.nowMs(), this.hintMotionScratch);
        const hint = this.tapHint.active ? this.tapHint : this.mapHint.active ? this.mapHint : null;
        if (hint) hint.setScale(motion.hintScale, motion.hintScale, 1);
        if (this.pinchHint.active) this.stepPinchHint();
        if (this.focusHand.active) {
            this.focusHand.setPosition(this.focusHandLocal.x,
                this.focusHandLocal.y + motion.handLift, 0);
            this.focusRing.setScale(this.focusScaleX * motion.hintScale, this.focusScaleY * motion.hintScale, 1);
            const alpha = this.focusRingHidden ? 0 : Math.round(RING_ALPHA_MAX * motion.ringAlpha);
            this.ringOpacity.opacity = alpha;
            this.focusOverlay?.stepExtraRingMotion(motion.hintScale, alpha);
        }
    }

    /**
     * 引导层当前是否在屏上（对话条 / 光圈 / 手指任一可见；`hide()` 后为 false）。
     *
     * 供低优先级纯表现（关卡首通奖励飞行）查询：引导比它优先，引导占屏时让路。
     */
    isShowing(): boolean {
        const node = this.node;
        if (!node || node.isValid === false || node.active !== true) return false;
        return node.activeInHierarchy !== false;
    }

    private needsFullScreenBlock(): boolean {
        if (this.focusRing.active) return false;
        if (!this.canAdvance) return false;
        return !this.focusKey.startsWith('Battle/') && !this.focusKey.startsWith('BattleResult/');
    }

    private layoutBlocker(): void {
        const node = this.blockerNode;
        if (!this.needsFullScreenBlock() && (this.focusRing.active || this.dialogBox.active)) {
            this.dialogWidget.updateAlignment();
            const box = this.dialogTransform;
            node.setPosition(this.dialogBox.position);
            this.blockerTransform.setContentSize(box.width, box.height);
            return;
        }

        node.setPosition(0, 0, 0);
        this.blockerTransform.setContentSize(this.hostTransform.width, this.hostTransform.height);
    }

    private readonly onLayoutChanged = (): void => {
        this.lastFocusDirty = true;
        this.placeFocusRing(true);
        this.layoutBlocker();
        this.fitPinchBackdrop();
    };

    private onDebugSkipTap(): void {
        const now = this.nowMs();
        if (now - this.debugSkipAt > 1200) this.debugSkipTaps = 0;
        this.debugSkipAt = now;
        this.debugSkipTaps += 1;
        if (this.debugSkipTaps < 5) return;
        this.debugSkipTaps = 0;
        devLog('[GuideDialog] 连点 5 次 → 强制跳过整条引导');
        EventMgr.instance.emit(GuideDebugEvent.ForceSkip);
    }

    setFocusProvider(provider: (key: string) => IGuideFocusTarget | null): void {
        this.focusProvider = provider;
    }

    initialize(
        groups: ReadonlyMap<string, readonly GuideDialogLine[]>,
        frames: ReadonlyMap<string, SpriteFrame | Prefab>,
        optionFrame?: SpriteFrame | null,
    ): void {
        this.groups = groups;
        this.frames = frames;
        this.optionFrame = optionFrame ?? null;
        this.applyOptionFrame(this.optionTemplateSprite);
        for (const item of this.optionButtons) this.applyOptionFrame(item.sprite);
    }

    private applyOptionFrame(sprite: Sprite | null): void {
        if (!sprite || !this.optionFrame) return;
        sprite.spriteFrame = this.optionFrame;
        sprite.type = Sprite.Type.SLICED;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    }

    render(state: IGuideViewState): void {
        if (state.finished) {
            this.hintDismissedStepId = '';
            this.hide();
            this.playedProgress.clear();
            return;
        }
        if (this.shouldHoldForDialog(state)) {
            this.pendingState = state;
            return;
        }
        this.pendingState = null;

        this.node.active = true;
        this.currentMaskType = state.maskType;
        this.forcedGuide = state.maskType === GuideMaskType.HoleLock;
        const stepChanged = this.stepId !== state.stepId;
        if (stepChanged) {
            const keepDismissed = !!state.stepId && state.stepId === this.hintDismissedStepId;
            if (!keepDismissed) this.hintDismissedStepId = '';
            this.hintDismissed = keepDismissed;
        }
        if (stepChanged && this.stepId) {
            this.playedProgress.set(this.stepId, { index: this.index, dialogClosed: this.dialogClosed });
            if (this.playedProgress.size > DIALOG_PROGRESS_LIMIT) {
                const oldest = this.playedProgress.keys().next().value;
                if (oldest) this.playedProgress.delete(oldest);
            }
        }
        this.stepId = state.stepId;
        const resumed = stepChanged
            ? this.playedProgress.get(state.stepId) ?? state.dialogProgress
            : undefined;
        if (stepChanged) {
            this.beats = buildGuideDialogScript(this.groups.get(state.dialogId) ?? []);
            this.index = resumed ? Math.min(resumed.index, Math.max(0, this.beats.length - 1)) : 0;
            // 无焦点纯对话 click 步若未读完（如断线重登），须续播原拍避免黑屏无提示；有焦点或非 click 步恢复仅留指引不重念。
            const pureClickDialog = !state.focusNode && state.completeCond === 'click';
            this.dialogClosed = resumed
                ? (this.beats.length > 0 && (!pureClickDialog || resumed.dialogClosed))
                : false;
            this.chosenReply = null;
            if (!resumed || !this.dialogClosed) this.hideChoices();
        }

        if (this.beats.length === 0) {
            if (state.dialogId) {
                console.warn(`[GuideDialog] 步 ${state.stepId} 找不到台词组 ${state.dialogId}，对话条将不可见`);
            } else {
                devLog(`[GuideDialog] 步 ${state.stepId}(${state.flowName}) · 无台词 · 遮罩 ${state.maskType}`);
            }
        } else {
            devLog(`[GuideDialog] 步 ${state.stepId}(${state.flowName}) · 台词 ${state.dialogId} · ${this.beats.length} 拍 · 遮罩 ${state.maskType}`);
        }
        this.armPinchSkip(state.stepId, state.requireAction === 'pinch');
        this.canAdvance = state.completeCond === 'click' || this.pinchSkipReady;
        this.narrationPending = this.waitsForLevelFocus(state);
        this.applyMaskStyle(state.maskType);
        this.applyHints(state);

        if (this.beats.length === 0) {
            this.dialogBox.active = false;
            this.nameText.string = '';
            this.contentText.string = '';
            this.hidePortrait();
            if (this.canAdvance) this.armIdleTimer();
            return;
        }
        if (this.narrationPending) {
            this.dialogBox.active = false;
            this.nameText.string = '';
            this.contentText.string = '';
            this.hidePortrait();
            this.layoutBlocker();
            return;
        }
        if (!stepChanged) {
            this.dialogBox.active = !this.dialogClosed;
            this.placeFocusRing(true);
            return;
        }
        this.dialogBox.active = !this.dialogClosed;
        if (!this.dialogClosed) this.playLine(this.index);
        else if (this.canAdvance) this.armIdleTimer();
        this.placeFocusRing(true);
    }

    hide(): void {
        if (this.stepId && this.beats.length > 0) {
            this.playedProgress.set(this.stepId, { index: this.index, dialogClosed: true });
            this.emitDialogProgress(true);
        }
        this.idleArmed = false;
        this.unschedule(this.onIdleTimeout);
        this.disarmPinchSkip();
        this.node.active = false;
        this.beats = [];
        this.index = 0;
        this.canAdvance = false;
        this.dialogClosed = false;
        this.chosenReply = null;
        this.pendingState = null;
        this.narrationPending = false;
        this.forcedGuide = false;
        this.hintDismissed = false;
        this.lastFocusDirty = true;
        this.pinchHint.active = false;
        this.pinchBackdrop.active = false;
        this.optionLayer.active = false;
        if (this.portraitSprite) this.hidePortrait();
        this.stepId = '';
        this.focusKey = '';
        this.focusTarget = null;
        this.focusTransform = null;
    }

    private waitsForLevelFocus(state: IGuideViewState): boolean {
        return !this.canAdvance && state.focusNode.startsWith('Map/Level');
    }

    private shouldHoldForDialog(state: IGuideViewState): boolean {
        if (state.stepId === this.stepId) return false;
        if (state.dialogId) return false;
        if (!this.focusKey.startsWith('Battle/')) return false;
        return this.beats.length > 0 && !this.dialogClosed;
    }

    private flushPendingState(): void {
        const pending = this.pendingState;
        if (!pending) return;
        this.pendingState = null;
        this.render(pending);
    }

    private readonly swallowTap = (): void => {
        if (this.isClickProbeActive()) {
            devLog(`[guide-click] mask 吃掉（黑区）${this.clickProbeFields()}`
                + ` · ui=${this.clickProbeUI || '-'} · holes=${this.clickProbeHoles()}`);
        }
    };

    private onTap(): void {
        if (this.choicesVisible) return;
        if (this.isClickProbeActive()) {
            devLog(`[guide-click] overlay 吃掉${this.clickProbeFields()}`
                + ` · ui=${this.clickProbeUI || '-'} · holes=${this.clickProbeHoles()}`);
        }
        this.idleArmed = false;
        this.unschedule(this.onIdleTimeout);
        if (this.forcedGuide) {
            if (this.isClickProbeActive()) {
                devLog(`[guide-click] 锁屏步吞掉对话框点击${this.clickProbeFields()}`
                    + ` · ui=${this.clickProbeUI || '-'}`);
            }
            return;
        }
        if (this.chosenReply) {
            const reply = this.chosenReply;
            this.chosenReply = null;
            this.showLine(reply);
            return;
        }
        if (!this.dialogClosed && this.index + 1 < this.beats.length) {
            this.playLine(this.index + 1);
            return;
        }
        if (this.canAdvance) {
            this.canAdvance = false;
            EventMgr.instance.emit(GuideEvent.Advance, { stepId: this.stepId });
            return;
        }
        this.dismissDialog();
    }

    private dismissDialog(): void {
        if (this.dialogClosed || this.canAdvance) return;
        if (this.isClickProbeActive()) {
            devLog(`[guide-click] overlay 收层（不推进）${this.clickProbeFields()}`
                + ` · ui=${this.clickProbeUI || '-'}`);
        }
        this.chosenReply = null;
        this.dialogClosed = true;
        this.lastFocusDirty = true;
        this.dialogBox.active = false;
        if (this.stepId) {
            this.playedProgress.set(this.stepId, { index: this.index, dialogClosed: true });
            this.emitDialogProgress(true);
        }
        this.blockerNode.active = false;
        this.hidePortrait();
        this.layoutBlocker();
        this.flushPendingState();
    }

    private emitDialogProgress(dialogClosed: boolean): void {
        if (!this.stepId) return;
        EventMgr.instance.emit(GuideEvent.DialogProgress, {
            stepId: this.stepId,
            index: this.index,
            dialogClosed,
        } satisfies IGuideDialogProgressPayload);
    }

    private playLine(index: number): void {
        this.index = index;
        this.chosenReply = null;
        if (this.stepId) {
            this.playedProgress.set(this.stepId, { index, dialogClosed: this.dialogClosed });
            this.emitDialogProgress(this.dialogClosed);
        }
        const beat = this.beats[index];
        if (!beat) return;
        if (beat.kind === 'choice') {
            this.showChoices(beat.options);
            return;
        }
        this.hideChoices();
        this.showLine(beat.line);
    }

    private showLine(line: GuideDialogLine): void {
        this.nameText.string = line.speaker;
        this.contentText.string = formatGuideContent(line.content);
        this.portraitPresenter?.applyPortrait(line.speaker, this.frames);
        const portraitVisible = this.portraitNode.active
            && (!!this.portraitSprite.spriteFrame || this.portraitPresenter?.isNpcActive === true);
        devLog(`[GuideDialog] 播 ${line.id} · ${line.speaker} · 立绘=${portraitVisible ? '显示' : '隐藏'} · ${line.content.length} 字`);
        this.focusOnLine(line);
        this.armIdleTimer();
    }

    private focusOnLine(line: GuideDialogLine): void {
        const key = line.focusNode;
        if (!key || key === this.focusKey) return;
        this.focusKey = key;
        this.focusTarget = null;
        this.focusTransform = null;
        this.focusExtra = NO_FOCUS_EXTRA;
        this.focusClips.length = 0;
        this.focusRetryAt = 0;
        this.tapHintWanted = false;
        this.tapHint.active = false;
        this.focusRing.active = false;
        this.focusHand.active = false;
        this.resolveFocus();
    }

    private get choicesVisible(): boolean {
        return this.optionLayer.active;
    }

    private showChoices(options: readonly GuideDialogChoice[]): void {
        if (!options.length) return;
        const layer = this.optionLayer;
        this.syncOptionButtons(options);
        const anchor = this.choiceAnchorY();
        const dialogWidth = this.dialogTransform.width;
        let width = 0;
        for (const choice of options) width = Math.max(width, guideOptionButtonWidth(choice.line.content));
        options.forEach((choice, at) => {
            const item = this.optionButtons[at];
            item.transform.setContentSize(width, GUIDE_OPTION_BUTTON_HEIGHT);
            item.labelTransform.setContentSize(width - 72, GUIDE_OPTION_BUTTON_HEIGHT - 12);
            item.node.setPosition(
                guideOptionButtonX(width, dialogWidth),
                guideOptionButtonY(at, options.length, anchor),
                0,
            );
            item.label.string = choice.line.content;
        });
        layer.active = true;
        this.tapHint.active = false;
        this.idleArmed = false;
        this.unschedule(this.onIdleTimeout);
        devLog(`[GuideDialog] 选项 ×${options.length}（${options.map(choice => choice.key).join('/')}）`);
    }

    private hideChoices(): void {
        this.optionLayer.active = false;
        this.tapHint.active = this.tapHintWanted;
    }

    private chooseOption(choice: GuideDialogChoice): void {
        this.hideChoices();
        this.chosenReply = choice.reply;
        this.showLine(choice.line);
    }

    private onOptionTap(event: Event): void {
        const target = event.target as unknown as Node;
        const hit = this.optionButtons.find(item => item.node === target);
        if (hit) this.chooseOption(hit.choice);
    }

    private syncOptionButtons(options: readonly GuideDialogChoice[]): void {
        if (this.optionButtons.length === options.length) {
            this.optionButtons.forEach((item, at) => { item.choice = options[at]; });
            return;
        }
        for (const item of this.optionButtons) item.node.destroy();
        this.optionButtons = options.map((choice, at) => this.createOptionButton(choice, at));
    }

    private createOptionButton(
        choice: GuideDialogChoice,
        at: number,
    ): { node: Node; label: Label; transform: UITransform; labelTransform: UITransform; sprite: Sprite | null; choice: GuideDialogChoice } {
        const node = instantiate(this.optionTemplate) as Node;
        node.name = `Option_${choice.key || at}`;
        node.active = true;
        this.optionLayer.addChild(node);
        const label = node.getComponentInChildren(Label);
        if (!label) throw new Error('GuideDialogView 选项模板缺少 Label 子节点');
        const transform = node.getComponent(UITransform);
        const labelTransform = label.node.getComponent(UITransform);
        if (!transform || !labelTransform) throw new Error('GuideDialogView 选项模板缺少 UITransform');
        const sprite = node.getComponent(Sprite);
        node.on(Button.EventType.CLICK, this.onOptionTap, this);
        return { node, label, transform, labelTransform, sprite, choice };
    }

    private armPinchSkip(stepId: string, wanted: boolean): void {
        if (!wanted) {
            if (this.pinchSkipStep) this.disarmPinchSkip();
            return;
        }
        if (this.pinchSkipStep === stepId) return;
        this.pinchSkipStep = stepId;
        this.pinchSkipReady = false;
        this.unschedule(this.onPinchSkipArmed);
        this.scheduleOnce(this.onPinchSkipArmed, PINCH_SKIP_ARM_SECONDS);
        devLog(`[GuideDialog] 双指步 ${stepId} 保底武装 · ${PINCH_SKIP_ARM_SECONDS}s 后点击可继续`);
    }

    private readonly onPinchSkipArmed = (): void => {
        if (!this.pinchSkipStep) return;
        this.pinchSkipReady = true;
        this.canAdvance = true;
        this.layoutBlocker();
        this.blockerNode.active = this.needsFullScreenBlock() || this.dialogBox.active;
        devLog(`[GuideDialog] 双指步 ${this.pinchSkipStep} 保底到点 · 点击屏幕即可继续`);
    };

    private disarmPinchSkip(): void {
        this.pinchSkipStep = '';
        this.pinchSkipReady = false;
        this.unschedule(this.onPinchSkipArmed);
    }

    private armIdleTimer(): void {
        this.unschedule(this.onIdleTimeout);
        this.idleArmed = false;
        if (this.forcedGuide) return;
        this.idleArmed = true;
        this.scheduleOnce(this.onIdleTimeout, IDLE_ADVANCE_SECONDS);
    }

    private readonly onIdleTimeout = (): void => {
        if (!this.idleArmed) return;
        this.idleArmed = false;
        devLog(`[GuideDialog] ${IDLE_ADVANCE_SECONDS}s 无人操作，自动推进 · 拍 ${this.index + 1}/${this.beats.length}`);
        this.onTap();
    };

    private dialogTopY(): number {
        return -this.hostTransform.height / 2 + this.dialogWidget.bottom + this.dialogTransform.height;
    }

    private choiceAnchorY(): number {
        const dialogTop = this.dialogTopY();
        const plate = this.namePlateTransform;
        if (!plate) return dialogTop;
        const overhang = plate.node.position.y + plate.height * (1 - plate.anchorY)
            - this.dialogTransform.height / 2;
        return dialogTop + Math.max(0, overhang);
    }

    private hidePortrait(): void {
        this.portraitPresenter?.hidePortrait();
    }
}

function isFocusHintHidden(focusKey: string): boolean {
    for (let i = 0; i < HINT_HIDDEN_PREFIXES.length; i += 1) {
        if (focusKey.startsWith(HINT_HIDDEN_PREFIXES[i])) return true;
    }
    return false;
}
