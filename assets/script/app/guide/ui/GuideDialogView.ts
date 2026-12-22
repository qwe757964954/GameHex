import {
    _decorator,
    Button,
    Color,
    Component,
    Event,
    EventTouch,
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
import { getSharedCircleFrame, getSharedRingFrame, getSharedWhiteFrame } from '../../common/CommonPrimitiveFrames';
import { GUIDE_PINCH_COLORS } from './GuideTheme';
import { GuideDebugEvent, GuideEvent, type IGuideDialogProgressPayload } from '../application/GuideEvents';
import type { IGuideViewState } from '../application/GuideController';
import { EventMgr } from '../../../framework/event/EventMgr';
import { devLog } from '../../../framework/log/DevLog';
import {
    buildGuideDialogScript,
    getGuidePortraitAsset,
    getGuidePortraitSide,
    type GuideDialogBeat,
    type GuideDialogChoice,
    type GuideDialogLine,
} from '../model/GuideDialogConfig';
import { GuideMaskType, GuideRequireAction } from '../model/GuideStepConfig';
import {
    fitGuidePortrait,
    GUIDE_OPTION_BUTTON_HEIGHT,
    guideDialogBottom,
    guideFocusHintText,
    guideHintMotion,
    guideOptionButtonWidth,
    guideOptionButtonX,
    guideOptionButtonY,
    maskRectsAroundHoles,
    pinchHintMotion,
    PORTRAIT_BOX_WIDTH_RATIO,
    unionGuideFocusRects,
    type IGuideFocusRect,
} from '../model/GuidePresentation';
import { formatGuideContent } from './GuideDialogText';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_WIDTH, HEX_GRID_FACE_HEIGHT } from '../../../core/hex/HexGridLayout';

const { ccclass, property } = _decorator;

const GUIDE_PORTRAIT_SPINE_NODE_NAME = 'spine';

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

const PORTRAIT_SINK_RATIO = 0.25;

const PORTRAIT_SIDE_INSET = 0;

const PORTRAIT_DEFAULT_SIDE: 1 | -1 = -1;

const PORTRAIT_FOCUS_GAP = 8;

const HINT_ABOVE_FOCUS = 60;

const RING_ALPHA_MAX = 255;

const NO_FOCUS_EXTRA: readonly Node[] = [];

const NO_FOCUS_HOLES: readonly Node[] = [];

const NO_FOCUS_RECTS: IGuideFocusRect[] = [];

const EXTRA_HOLE_RADIUS = 8;

interface IExtraFocusRing {
    readonly node: Node;
    readonly graphics: Graphics;
    readonly opacity: UIOpacity;
    width: number;
    height: number;
}

const HINT_HIDDEN_PREFIXES = ['BattleResult/'];

const PINCH_HINT_RADIUS = 46;
const PINCH_HINT_FINGER_RADIUS = 8;
const PINCH_HINT_TEXT_OFFSET_Y = 84;
const PINCH_HINT_CENTER_Y = 130;
const PINCH_HINT_BOX_WIDTH = 360;
const PINCH_HINT_BOX_HEIGHT = 260;
const PINCH_HINT_BACKDROP_HEIGHT = 300;
const PINCH_HINT_ZOOM_IN_TEXT = '放大地图';
const PINCH_HINT_ZOOM_OUT_TEXT = '缩小地图';

@ccclass('GuideDialogView')
export class GuideDialogView extends Component {
    @property({ type: Node, group: '立绘', tooltip: 'Portrait：角色立绘节点（锚点 0.5/0，居中站在对话框上方）' })
    portraitNode: Node = null!;

    @property({ group: '立绘', tooltip: '立绘盒高度（绿框口径 233）；宽度 = 宿主宽 × 149/720，图按比例 contain 进盒子' })
    portraitHeight = 233;

    @property({ type: Node, group: '对话条', tooltip: 'DialogBox：底部对话条容器' })
    dialogBox: Node = null!;

    @property({ type: Node, group: '对话条', tooltip: 'DialogBox/NameLab：说话人名字' })
    nameLabelNode: Node = null!;

    @property({ type: Node, group: '对话条', tooltip: 'DialogBox/ContentLab：台词正文' })
    contentLabelNode: Node = null!;

    @property({ type: Node, group: '交互', tooltip: 'Blocker：全屏点击区（Button transition=NONE）' })
    blockerNode: Node = null!;

    private frames: ReadonlyMap<string, SpriteFrame | Prefab> = new Map();
    private npcNode: Node | null = null;
    private groups: ReadonlyMap<string, readonly GuideDialogLine[]> = new Map();
    private beats: readonly GuideDialogBeat[] = [];
    private index = 0;
    private optionLayer: Node | null = null;
    private optionButtons: { node: Node; label: Label; choice: GuideDialogChoice }[] = [];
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

    private portraitSprite: Sprite = null!;
    private nameText: Label = null!;
    private contentText: RichText = null!;
    private dimSprite: Sprite = null!;
    @property(Node) dimNode: Node = null!;
    @property(Node) tapHint: Node = null!;
    @property(Node) mapHint: Node = null!;
    @property(Node) focusRing: Node = null!;
    @property(Node) focusHand: Node = null!;
    @property(Node) debugSkipNode: Node = null!;
    private pinchHint: Node | null = null;
    private pinchLeft: Node | null = null;
    private pinchRight: Node | null = null;
    private pinchLabel: Label | null = null;
    private pinchBackdrop: Node | null = null;
    private pinchBackdropWidth = 0;
    private pinchOpacity: UIOpacity | null = null;
    private hostTransform: UITransform = null!;
    private hintTransform: UITransform = null!;
    private blockerTransform: UITransform = null!;
    private dialogTransform: UITransform = null!;
    private dialogWidget: Widget = null!;
    private defaultDialogBottom = 0;
    private maskTransforms: UITransform[] = [];
    @property(Label) focusHintText: Label = null!;
    private focusGraphics: Graphics = null!;
    private ringOpacity: UIOpacity = null!;
    private animationStartedAt = 0;
    @property([Node]) focusMasks: Node[] = [];
    private focusMaskSprites: Sprite[] = [];
    private maskButtons: (Button | null)[] = [];
    private holeCatchers: { node: Node; transform: UITransform }[] = [];
    private maskUsed = 0;
    private focusHoleNodes: readonly Node[] = NO_FOCUS_HOLES;
    private focusHandNode: Node | null = null;
    private focusHandHidden = false;
    private focusRingHidden = false;
    private hintDismissed = false;
    private hintDismissedStepId = '';
    private extraRings: IExtraFocusRing[] = [];
    private focusKey = '';
    private focusRequireAction: GuideRequireAction = GuideRequireAction.Click;
    private focusTarget: IGuideFocusTarget | null = null;
    private focusTransform: UITransform | null = null;
    private focusWidth = 0;
    private focusHeight = 0;
    private focusBaseWidth = 0;
    private focusBaseHeight = 0;
    private focusShapeHex = false;
    private focusShapeWidth = 0;
    private focusShapeHeight = 0;
    private focusShapeDrawn = false;
    private focusShapeDrawnHex = false;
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
    private readonly extraLocal = new Vec3();
    private readonly extraCornerWorld = new Vec3();
    private readonly extraCornerLocal = new Vec3();
    private focusClips: UITransform[] = [];
    private focusScaleX = 1;
    private focusScaleY = 1;
    private focusProvider: ((key: string) => IGuideFocusTarget | null) | null = null;
    private focusRetryAt = 0;
    private portraitDisplayWidth = 0;
    private portraitDisplayHeight = 0;
    private portraitShown = false;
    private portraitSuppressed = false;
    private portraitSide: 1 | -1 = PORTRAIT_DEFAULT_SIDE;
    /** 当前说话人固有侧别（冒险家右 / 其它左），焦点避让以它为默认侧。 */
    private portraitHomeSide: 1 | -1 = PORTRAIT_DEFAULT_SIDE;
    private namePlateTransform: UITransform | null = null;
    private namePlateHomeX = 220;
    private namePlateHomeY = 75;
    private nameLabelHomeX = 220;
    private nameLabelHomeY = 75;
    private currentMaskType: GuideMaskType = GuideMaskType.Full;
    private forcedGuide = false;
    private clickProbeOn = true;
    private clickProbeUI = '';

    private clickProbeFields(): string {
        return ` · step=${this.stepId || '-'} · mask=${this.currentMaskType} · focus=${this.focusKey || '-'}`
            + ` · beat=${this.index + 1}/${this.beats.length} · canAdvance=${this.canAdvance}`
            + ` · closed=${this.dialogClosed}`
            + ` · blocker=${this.blockerNode ? this.blockerNode.active : '-'}`;
    }

    private clickProbeHoles(): string {
        const parts: string[] = [];
        for (let i = 0; i < this.holeCatchers.length; i++) {
            const catcher = this.holeCatchers[i];
            if (!catcher.node.active) continue;
            const box = catcher.transform.getBoundingBoxToWorld();
            parts.push(`${i}@${Math.round(box.x)},${Math.round(box.y)}`
                + ` ${Math.round(box.width)}x${Math.round(box.height)}`);
        }
        return parts.length > 0 ? parts.join(' | ') : '-';
    }

    protected onLoad(): void {
        this.portraitSprite = this.portraitNode.getComponent(Sprite);
        this.nameText = this.nameLabelNode.getComponent(Label);
        this.contentText = this.contentLabelNode.getComponent(RichText);
        this.dimSprite = this.dimNode.getComponent(Sprite);
        this.hostTransform = this.node.getComponent(UITransform);
        this.hintTransform = this.mapHint.getComponent(UITransform);
        this.blockerTransform = this.blockerNode.getComponent(UITransform);
        this.dialogTransform = this.dialogBox.getComponent(UITransform);
        this.dialogWidget = this.dialogBox.getComponent(Widget);
        this.defaultDialogBottom = this.dialogWidget.bottom;
        const namePlate = this.dialogBox.getChildByName('NamePlate');
        this.namePlateTransform = namePlate ? namePlate.getComponent(UITransform) : null;
        if (namePlate) {
            this.namePlateHomeX = Math.abs(namePlate.position.x);
            this.namePlateHomeY = namePlate.position.y;
        }
        this.nameLabelHomeX = Math.abs(this.nameLabelNode.position.x);
        this.nameLabelHomeY = this.nameLabelNode.position.y;
        this.node.on(Node.EventType.SIZE_CHANGED, this.onLayoutChanged, this);
        this.focusGraphics = this.focusRing.getComponent(Graphics);
        this.ringOpacity = this.focusRing.getComponent(UIOpacity) ?? this.focusRing.addComponent(UIOpacity);
        this.focusMaskSprites = this.focusMasks.map(node => node.getComponent(Sprite));
        this.maskButtons = this.focusMasks.map(node => node.getComponent(Button));
        this.maskTransforms = this.focusMasks.map(node => node.getComponent(UITransform));
        this.schedule(this.resolveFocus, 0.25);
        this.blockerNode.on(Button.EventType.CLICK, this.onTap, this);
        for (const mask of this.focusMasks) mask.on(Button.EventType.CLICK, this.swallowTap, this);
        this.debugSkipNode.active = DEBUG;
        if (DEBUG) this.debugSkipNode.on(Button.EventType.CLICK, this.onDebugSkipTap, this);
        this.createPinchHint();
        input.on(Input.EventType.TOUCH_END, this.onAnywhereTap, this);
        this.warnIfNotUiLayer();
    }

    protected onDestroy(): void {
        input.off(Input.EventType.TOUCH_END, this.onAnywhereTap, this);
    }

    private onAnywhereTap(event: EventTouch): void {
        if (this.clickProbeOn) {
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
            this.focusRing.active = false;
            this.focusHand.active = false;
            for (const ring of this.extraRings) ring.node.active = false;
            this.mapHint.active = false;
            this.syncHoleCatchers(NO_FOCUS_RECTS);
        }
        this.hintDismissedStepId = this.stepId;
    }

    dismissStepHint(stepId: string): void {
        if (!stepId) return;
        this.hintDismissedStepId = stepId;
        if (this.stepId === stepId) this.dismissFocusHint();
    }

    private setNodeSize(node: Node, width: number, height: number): void {
        node.getComponent(UITransform).setContentSize(width, height);
    }

    private createPinchHint(): void {
        if (this.pinchHint) return;
        const host = new Node('PinchHint');
        host.layer = Layers.Enum.UI_2D as unknown as number;
        host.addComponent(UITransform).setContentSize(PINCH_HINT_BOX_WIDTH, PINCH_HINT_BOX_HEIGHT);
        host.setPosition(0, PINCH_HINT_CENTER_Y, 0);
        this.pinchOpacity = host.addComponent(UIOpacity);
        this.pinchLeft = this.createPinchCircle(host, 'PinchLeft');
        this.pinchRight = this.createPinchCircle(host, 'PinchRight');

        const labelNode = new Node('Text');
        labelNode.layer = host.layer;
        host.addChild(labelNode);
        labelNode.addComponent(UITransform).setContentSize(PINCH_HINT_BOX_WIDTH, 40);
        labelNode.setPosition(0, PINCH_HINT_TEXT_OFFSET_Y, 0);
        const label = labelNode.addComponent(Label);
        label.fontSize = 30;
        label.lineHeight = 36;
        label.string = PINCH_HINT_ZOOM_IN_TEXT;
        label.color = new Color(255, 255, 255, 255);
        label.enableOutline = true;
        label.outlineColor = new Color(24, 18, 10, 230);
        label.outlineWidth = 3;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        this.pinchLabel = label;

        host.active = false;
        const backdrop = this.buildPinchBackdrop();
        const debugIndex = this.node.children.indexOf(this.debugSkipNode);
        const at = debugIndex >= 0 ? debugIndex : this.node.children.length;
        this.node.insertChild(backdrop, at);
        this.node.insertChild(host, at + 1);
        this.pinchHint = host;
    }

    private buildPinchBackdrop(): Node {
        const node = new Node('PinchBackdrop');
        node.layer = Layers.Enum.UI_2D as unknown as number;
        const transform = node.addComponent(UITransform);
        const width = this.hostTransform.width || PINCH_HINT_BOX_WIDTH;
        transform.setContentSize(width, PINCH_HINT_BACKDROP_HEIGHT);
        node.setPosition(0, PINCH_HINT_CENTER_Y, 0);
        const sprite = node.addComponent(Sprite);
        sprite.type = Sprite.Type.SIMPLE;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        sprite.spriteFrame = getSharedWhiteFrame();
        sprite.color = GUIDE_PINCH_COLORS.backdrop;
        this.pinchBackdropWidth = width;
        node.active = false;
        this.pinchBackdrop = node;
        return node;
    }

    private fitPinchBackdrop(): void {
        if (!this.pinchBackdrop) return;
        const width = this.hostTransform.width || PINCH_HINT_BOX_WIDTH;
        if (Math.abs(width - this.pinchBackdropWidth) < 0.5) return;
        const transform = this.pinchBackdrop.getComponent(UITransform);
        if (transform) transform.setContentSize(width, PINCH_HINT_BACKDROP_HEIGHT);
        this.pinchBackdropWidth = width;
    }

    private createPinchCircle(parent: Node, name: string): Node {
        const node = new Node(name);
        node.layer = parent.layer;
        parent.addChild(node);
        node.addComponent(UITransform).setContentSize(PINCH_HINT_RADIUS * 2, PINCH_HINT_RADIUS * 2);
        const ring = node.addComponent(Sprite);
        ring.type = Sprite.Type.SIMPLE;
        ring.sizeMode = Sprite.SizeMode.CUSTOM;
        ring.trim = false;
        ring.spriteFrame = getSharedRingFrame();
        ring.color = GUIDE_PINCH_COLORS.ring;

        const dot = new Node('Finger');
        dot.layer = node.layer;
        node.addChild(dot);
        dot.addComponent(UITransform).setContentSize(PINCH_HINT_FINGER_RADIUS * 2, PINCH_HINT_FINGER_RADIUS * 2);
        const finger = dot.addComponent(Sprite);
        finger.type = Sprite.Type.SIMPLE;
        finger.sizeMode = Sprite.SizeMode.CUSTOM;
        finger.trim = false;
        finger.spriteFrame = getSharedCircleFrame();
        finger.color = GUIDE_PINCH_COLORS.finger;
        return node;
    }

    private stepPinchHint(): void {
        this.fitPinchBackdrop();
        const motion = pinchHintMotion(this.animationStartedAt, Date.now());
        if (this.pinchLeft) this.pinchLeft.setPosition(-motion.gap, 0, 0);
        if (this.pinchRight) this.pinchRight.setPosition(motion.gap, 0, 0);
        if (this.pinchOpacity) {
            this.pinchOpacity.opacity = Math.round(255 * motion.alpha);
        }
        if (this.pinchLabel) {
            this.pinchLabel.string = motion.zoomIn ? PINCH_HINT_ZOOM_IN_TEXT : PINCH_HINT_ZOOM_OUT_TEXT;
        }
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
        this.tapHintWanted = state.completeCond === 'click' && !state.focusNode;
        this.tapHint.active = this.tapHintWanted;
        this.mapHint.active = false;
        this.focusRing.active = false;
        this.focusHand.active = false;
        this.focusHoleNodes = NO_FOCUS_HOLES;
        this.focusHandNode = null;
        this.focusRingHidden = false;
        for (const ring of this.extraRings) ring.node.active = false;
        const pinchStep = state.requireAction === 'pinch';
        if (this.pinchHint) this.pinchHint.active = pinchStep;
        if (this.pinchBackdrop) this.pinchBackdrop.active = pinchStep;
        this.animationStartedAt = Date.now();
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
        const now = Date.now();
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
                if (parent.getComponent(Mask)) this.focusClips.push(parent.getComponent(UITransform));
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
        this.placeFocusRing();
    };

    private placeFocusRing(): void {
        const target = this.focusTarget;
        const transform = this.focusTransform;
        let visible = false;
        let dialogBottom = this.defaultDialogBottom;
        let focusHalfWidth = 0;
        let focusHalfHeight = 0;
        let extraHoles: IGuideFocusRect[] = NO_FOCUS_RECTS;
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
            const limitX = this.hostTransform.width / 2 - halfWidth * contentRatioX;
            const limitY = this.hostTransform.height / 2 - halfHeight * contentRatioY;
            visible = halfWidth > 0 && halfHeight > 0 && Number.isFinite(this.focusLocal.x) && Number.isFinite(this.focusLocal.y)
                && Math.abs(this.focusLocal.x) <= limitX && Math.abs(this.focusLocal.y) <= limitY;
            for (const clip of this.focusClips) {
                clip.convertToNodeSpaceAR(this.focusWorld, this.clipCenter);
                clip.convertToNodeSpaceAR(this.focusEdgeWorld, this.clipCorner);
                const x = this.clipCenter.x, y = this.clipCenter.y;
                const dx = Math.abs(this.clipCorner.x - x) * contentRatioX;
                const dy = Math.abs(this.clipCorner.y - y) * contentRatioY;
                if (x - dx < -clip.anchorX * clip.width || x + dx > (1 - clip.anchorX) * clip.width
                    || y - dy < -clip.anchorY * clip.height || y + dy > (1 - clip.anchorY) * clip.height) visible = false;
            }
            if (visible) {
                const merged = this.unionWithExtras(halfWidth, halfHeight);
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
                this.drawFocusShape();
                this.focusScaleX = halfWidth * 2 / this.focusWidth;
                this.focusScaleY = halfHeight * 2 / this.focusHeight;
                if (!this.focusRing.position.equals(this.focusLocal)) this.focusRing.setPosition(this.focusLocal);
                this.placeFocusHand();
                const hintWidth = this.hintTransform.width;
                const hintLimitX = (this.hostTransform.width - hintWidth) / 2 - 12;
                const hintX = Math.max(-hintLimitX, Math.min(hintLimitX, this.focusLocal.x));
                const hintY = Math.min(this.focusLocal.y + halfHeight + HINT_ABOVE_FOCUS, this.hostTransform.height / 2 - 100);
                const hint = this.mapHint.position;
                if (hint.x !== hintX || hint.y !== hintY) this.mapHint.setPosition(hintX, hintY, 0);
                const holeNodes = this.focusHoleNodes as readonly Node[] | undefined;
                extraHoles = holeNodes && holeNodes.length > 0 ? this.measureExtraHoles(holeNodes) : NO_FOCUS_RECTS;
                if (extraHoles.length > 0) {
                    this.layoutFocusHoles([{ x: this.focusLocal.x, y: this.focusLocal.y, halfWidth, halfHeight },
                        ...extraHoles]);
                } else {
                    this.layoutFocusMasks(this.focusLocal.x, this.focusLocal.y, halfWidth, halfHeight);
                }
                let dialogFocusY = this.focusLocal.y;
                let dialogFocusHalf = halfHeight;
                for (const hole of extraHoles) {
                    if (hole.y - hole.halfHeight < dialogFocusY - dialogFocusHalf) {
                        dialogFocusY = hole.y;
                        dialogFocusHalf = hole.halfHeight;
                    }
                }
                dialogBottom = guideDialogBottom(this.hostTransform.height, this.dialogTransform.height,
                    this.defaultDialogBottom, dialogFocusY, dialogFocusHalf);
                focusHalfWidth = halfWidth;
                focusHalfHeight = halfHeight;
            }
        }
        const noMask = this.currentMaskType === GuideMaskType.None;
        const noHint = HINT_HIDDEN_PREFIXES.some((prefix) => this.focusKey.startsWith(prefix));
        const hintVisible = visible && !this.hintDismissed;
        const changed = this.focusRing.active !== hintVisible;
        this.focusRing.active = hintVisible;
        if (this.focusRingHidden) this.ringOpacity.opacity = 0;
        this.focusHand.active = hintVisible && !this.focusHandHidden;
        if (!hintVisible) this.syncHoleCatchers(NO_FOCUS_RECTS);
        if (extraHoles.length > 0 || (this.extraRings as IExtraFocusRing[] | undefined)?.length) {
            this.syncExtraHoleRings(hintVisible ? extraHoles : NO_FOCUS_RECTS);
        }
        this.mapHint.active = hintVisible && !noMask && !noHint && this.hintTextVisible;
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
        if (!this.dialogBox.active && (this.portraitShown || this.npcNode?.active)) this.hidePortrait();
        this.blockerNode.active = fullBlock || this.dialogBox.active;
        const maskCount = this.maskUsed > 0 ? Math.min(this.maskUsed, this.focusMasks.length) : this.focusMasks.length;
        for (let i = 0; i < this.focusMasks.length; i++) this.focusMasks[i].active = i < maskCount && !noMask && visible;
        const dialogMoved = this.dialogWidget.bottom !== dialogBottom;
        if (dialogMoved) this.dialogWidget.bottom = dialogBottom;
        if (changed || dialogMoved || boxWasActive !== this.dialogBox.active) this.layoutBlocker();
        this.placePortrait();
        this.syncPortraitSuppression(visible, focusHalfWidth, focusHalfHeight);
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

    private drawFocusShape(): void {
        if (this.focusShapeDrawn && this.focusShapeHex === this.focusShapeDrawnHex
            && this.focusShapeWidth === this.focusWidth && this.focusShapeHeight === this.focusHeight) return;
        this.focusShapeDrawn = true;
        this.focusShapeDrawnHex = this.focusShapeHex;
        this.focusShapeWidth = this.focusWidth;
        this.focusShapeHeight = this.focusHeight;
        const graphics = this.focusGraphics;
        const x = this.focusWidth / 2, y = this.focusHeight / 2;
        graphics.clear();
        if (this.focusShapeHex) {
            graphics.moveTo(-x, 0);
            graphics.lineTo(-x / 2, y);
            graphics.lineTo(x / 2, y);
            graphics.lineTo(x, 0);
            graphics.lineTo(x / 2, -y);
            graphics.lineTo(-x / 2, -y);
            graphics.close();
        } else graphics.roundRect(-x, -y, this.focusWidth, this.focusHeight, 8);
        graphics.stroke();
    }

    private layoutFocusMasks(x: number, y: number, halfWidth: number, halfHeight: number): void {
        const width = this.hostTransform.width, height = this.hostTransform.height;
        const left = x - halfWidth, right = x + halfWidth, bottom = y - halfHeight, top = y + halfHeight;
        this.placeMask(0, 0, (height / 2 + top) / 2, width, height / 2 - top);
        this.placeMask(1, 0, (-height / 2 + bottom) / 2, width, bottom + height / 2);
        this.placeMask(2, (-width / 2 + left) / 2, y, left + width / 2, halfHeight * 2);
        this.placeMask(3, (width / 2 + right) / 2, y, width / 2 - right, halfHeight * 2);
        for (let i = 4; i < this.focusMasks.length; i++) this.placeMask(i, 0, 0, 0, 0);
        this.maskUsed = 4;
        this.syncHoleCatchers([{ x, y, halfWidth, halfHeight }]);
    }

    private layoutFocusHoles(holes: readonly IGuideFocusRect[]): void {
        const rects = maskRectsAroundHoles(this.hostTransform.width, this.hostTransform.height, holes);
        this.ensureMaskPool(rects.length);
        for (let i = 0; i < rects.length; i++) {
            this.placeMask(i, rects[i].x, rects[i].y, rects[i].width, rects[i].height);
        }
        for (let i = rects.length; i < this.focusMasks.length; i++) this.placeMask(i, 0, 0, 0, 0);
        this.maskUsed = rects.length;
        this.syncHoleCatchers(holes);
    }

    private syncHoleCatchers(holes: readonly IGuideFocusRect[]): void {
        const count = this.currentMaskType === GuideMaskType.Hole && this.canAdvance ? holes.length : 0;
        if (count === 0 && this.holeCatchers.length === 0) return;
        for (let i = 0; i < count; i++) {
            const catcher = this.ensureHoleCatcher(i);
            const hole = holes[i];
            catcher.node.active = true;
            const width = Math.max(0, hole.halfWidth * 2);
            const height = Math.max(0, hole.halfHeight * 2);
            catcher.transform.setContentSize(width, height);
            const pos = catcher.node.position;
            if (pos.x !== hole.x || pos.y !== hole.y) catcher.node.setPosition(hole.x, hole.y, 0);
        }
        for (let i = count; i < this.holeCatchers.length; i++) {
            this.holeCatchers[i].node.active = false;
        }
    }

    private ensureHoleCatcher(index: number): { node: Node; transform: UITransform } {
        const existing = this.holeCatchers[index];
        if (existing) return existing;
        const node = new Node(`FocusHoleCatcher_${index}`);
        node.layer = this.node.layer;
        this.node.addChild(node);
        node.setSiblingIndex(Math.max(0, this.focusRing.getSiblingIndex()));
        const transform = node.addComponent(UITransform);
        const button = node.addComponent(Button);
        button.transition = Button.Transition.NONE;
        node.on(Button.EventType.CLICK, this.onTap, this);
        const catcher = { node, transform };
        this.holeCatchers[index] = catcher;
        return catcher;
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

    private ensureMaskPool(count: number): void {
        const seed = this.focusMasks[0];
        while (this.focusMasks.length < count && seed) {
            const node = instantiate(seed) as Node;
            node.name = `FocusMaskExtra_${this.focusMasks.length - 3}`;
            node.parent = seed.parent;
            if (node.parent) {
                node.setSiblingIndex(this.portraitNode?.parent === node.parent
                    ? this.portraitNode.getSiblingIndex()
                    : this.focusRing.getSiblingIndex());
            }
            node.on(Button.EventType.CLICK, this.swallowTap, this);
            this.focusMasks.push(node);
            const sprite = node.getComponent(Sprite);
            if (sprite) this.focusMaskSprites.push(sprite);
            this.maskButtons.push(node.getComponent(Button));
            this.maskTransforms.push(node.getComponent(UITransform) ?? node.addComponent(UITransform));
        }
    }

    private syncExtraHoleRings(holes: readonly IGuideFocusRect[]): void {
        if (holes.length === 0 && !this.extraRings.length) return;
        this.ensureRingPool(holes.length);
        for (let i = 0; i < this.extraRings.length; i++) {
            const ring = this.extraRings[i];
            const hole = holes[i];
            if (!hole) { ring.node.active = false; continue; }
            ring.node.active = true;
            const pos = ring.node.position;
            if (pos.x !== hole.x || pos.y !== hole.y) ring.node.setPosition(hole.x, hole.y, 0);
            const width = hole.halfWidth * 2, height = hole.halfHeight * 2;
            if (ring.width === width && ring.height === height) continue;
            ring.width = width;
            ring.height = height;
            ring.graphics.clear();
            ring.graphics.roundRect(-hole.halfWidth, -hole.halfHeight, width, height, EXTRA_HOLE_RADIUS);
            ring.graphics.stroke();
        }
    }

    private ensureRingPool(count: number): void {
        while (this.extraRings.length < count) {
            const index = this.extraRings.length;
            const node = new Node(`FocusRingExtra_${index}`);
            node.layer = this.focusRing.layer;
            node.parent = this.focusRing.parent;
            if (node.parent) node.setSiblingIndex(this.focusRing.getSiblingIndex() + 1 + index);
            node.addComponent(UITransform);
            const graphics = node.addComponent(Graphics);
            graphics.lineWidth = this.focusGraphics.lineWidth;
            graphics.strokeColor = this.focusGraphics.strokeColor;
            node.active = false;
            this.extraRings.push({ node, graphics, opacity: node.addComponent(UIOpacity), width: 0, height: 0 });
        }
    }

    private placeMask(index: number, x: number, y: number, width: number, height: number): void {
        const node = this.focusMasks[index];
        const size = this.maskTransforms[index];
        if (!node || !size) return;
        const w = Math.max(0, width), h = Math.max(0, height);
        const pos = node.position;
        if (pos.x !== x || pos.y !== y) node.setPosition(x, y, 0);
        size.setContentSize(w, h);
    }

    protected update(): void {
        if (this.focusKey) {
            if (this.hasLiveFocus() || !this.reacquireFocus()) this.placeFocusRing();
        }
        const motion = guideHintMotion(this.animationStartedAt, Date.now());
        const hint = this.tapHint.active ? this.tapHint : this.mapHint.active ? this.mapHint : null;
        if (hint) hint.setScale(motion.hintScale, motion.hintScale, 1);
        if (this.pinchHint && this.pinchHint.active) this.stepPinchHint();
        if (this.focusHand.active) {
            this.focusHand.setPosition(this.focusHandLocal.x,
                this.focusHandLocal.y + motion.handLift, 0);
            this.focusRing.setScale(this.focusScaleX * motion.hintScale, this.focusScaleY * motion.hintScale, 1);
            const alpha = this.focusRingHidden ? 0 : Math.round(RING_ALPHA_MAX * motion.ringAlpha);
            this.ringOpacity.opacity = alpha;
            for (const ring of this.extraRings) {
                if (!ring.node.active) continue;
                ring.node.setScale(motion.hintScale, motion.hintScale, 1);
                ring.opacity.opacity = alpha;
            }
        }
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
        this.placeFocusRing();
        this.layoutBlocker();
        this.fitPinchBackdrop();
    };

    private onDebugSkipTap(): void {
        const now = Date.now();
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
        for (const item of this.optionButtons) {
            const sprite = item.node.getComponent(Sprite);
            if (!sprite || !this.optionFrame) continue;
            sprite.spriteFrame = this.optionFrame;
            sprite.type = Sprite.Type.SLICED;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        }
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
            if (this.playedProgress.size > 8) {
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
            this.dialogClosed = resumed ? this.beats.length > 0 : false;
            this.chosenReply = null;
            if (!resumed) this.hideChoices();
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
            this.placeFocusRing();
            return;
        }
        this.dialogBox.active = !this.dialogClosed;
        if (!this.dialogClosed) this.playLine(this.index);
        this.placeFocusRing();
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
        if (this.pinchHint) this.pinchHint.active = false;
        if (this.pinchBackdrop) this.pinchBackdrop.active = false;
        if (this.optionLayer) this.optionLayer.active = false;
        if (this.portraitSprite) this.hidePortrait();
        this.portraitShown = false;
        this.portraitSuppressed = false;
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
        if (this.clickProbeOn) {
            devLog(`[guide-click] mask 吃掉（黑区）${this.clickProbeFields()}`
                + ` · ui=${this.clickProbeUI || '-'} · holes=${this.clickProbeHoles()}`);
        }
    };

    private onTap(): void {
        if (this.choicesVisible) return;
        if (this.clickProbeOn) {
            devLog(`[guide-click] overlay 吃掉${this.clickProbeFields()}`
                + ` · ui=${this.clickProbeUI || '-'} · holes=${this.clickProbeHoles()}`);
        }
        this.idleArmed = false;
        this.unschedule(this.onIdleTimeout);
        if (this.forcedGuide) {
            if (this.clickProbeOn) {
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
        if (this.clickProbeOn) {
            devLog(`[guide-click] overlay 收层（不推进）${this.clickProbeFields()}`
                + ` · ui=${this.clickProbeUI || '-'}`);
        }
        this.chosenReply = null;
        this.dialogClosed = true;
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
        this.applyPortrait(line.speaker);
        const portraitVisible = this.portraitNode.active
            && (!!this.portraitSprite.spriteFrame || this.npcNode?.active === true);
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
        return !!this.optionLayer && this.optionLayer.active;
    }

    private showChoices(options: readonly GuideDialogChoice[]): void {
        if (!options.length) return;
        const layer = this.ensureOptionLayer();
        this.syncOptionButtons(options);
        const anchor = this.choiceAnchorY();
        const dialogWidth = this.dialogTransform.width;
        let width = 0;
        for (const choice of options) width = Math.max(width, guideOptionButtonWidth(choice.line.content));
        options.forEach((choice, at) => {
            const item = this.optionButtons[at];
            this.setNodeSize(item.node, width, GUIDE_OPTION_BUTTON_HEIGHT);
            this.setNodeSize(item.label.node, width - 72, GUIDE_OPTION_BUTTON_HEIGHT - 12);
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
        if (this.optionLayer) this.optionLayer.active = false;
        if (this.tapHint) this.tapHint.active = this.tapHintWanted;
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

    private ensureOptionLayer(): Node {
        if (this.optionLayer) {
            if (this.node.children.indexOf(this.optionLayer) !== this.node.children.length - 1) {
                this.optionLayer.setSiblingIndex(this.node.children.length - 1);
            }
            return this.optionLayer;
        }
        const layer = new Node('OptionLayer');
        layer.layer = Layers.Enum.UI_2D as unknown as number;
        layer.addComponent(UITransform);
        layer.active = false;
        this.node.addChild(layer);
        this.optionLayer = layer;
        return layer;
    }

    private syncOptionButtons(options: readonly GuideDialogChoice[]): void {
        const layer = this.optionLayer!;
        if (this.optionButtons.length === options.length) {
            this.optionButtons.forEach((item, at) => { item.choice = options[at]; });
            return;
        }
        for (const item of this.optionButtons) item.node.destroy();
        this.optionButtons = options.map((choice, at) => this.createOptionButton(layer, choice, at));
    }

    private createOptionButton(layer: Node, choice: GuideDialogChoice, at: number): { node: Node; label: Label; choice: GuideDialogChoice } {
        const node = new Node(`Option_${choice.key || at}`);
        node.layer = layer.layer;
        layer.addChild(node);
        node.addComponent(UITransform).setContentSize(guideOptionButtonWidth(choice.line.content), GUIDE_OPTION_BUTTON_HEIGHT);
        if (this.optionFrame) {
            const sprite = node.addComponent(Sprite);
            sprite.spriteFrame = this.optionFrame;
            sprite.type = Sprite.Type.SLICED;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        }
        const labelNode = new Node('Label');
        labelNode.layer = layer.layer;
        node.addChild(labelNode);
        labelNode.addComponent(UITransform);
        const label = labelNode.addComponent(Label);
        label.string = choice.line.content;
        label.fontSize = 24;
        label.lineHeight = 30;
        label.color = new Color(56, 32, 8, 255);
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.SHRINK;
        const button = node.addComponent(Button);
        button.transition = Button.Transition.SCALE;
        button.zoomScale = 0.96;
        node.on(Button.EventType.CLICK, this.onOptionTap, this);
        return { node, label, choice };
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

    private placePortrait(): void {
        const x = this.portraitSide * this.portraitDropX();
        const foot = this.portraitFoot();
        const pos = this.portraitNode.position;
        if (pos.x !== x || pos.y !== foot) this.portraitNode.setPosition(x, foot, 0);
    }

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

    private portraitFoot(): number {
        return this.dialogTopY() - this.portraitDisplayHeight * PORTRAIT_SINK_RATIO;
    }

    private portraitDropX(): number {
        return this.dialogTransform.width / 2 - this.portraitDisplayWidth / 2 - PORTRAIT_SIDE_INSET;
    }

    private applyPortrait(speaker: string): void {
        const portrait = getGuidePortraitAsset(speaker);
        const sprite = this.portraitSprite;
        const side = getGuidePortraitSide(speaker);
        this.portraitHomeSide = side;
        this.placeSpeakerName(side);

        const loaded = portrait ? this.frames.get(portrait.asset) ?? null : null;

        if (!portrait || !loaded) {
            this.hidePortrait();
            return;
        }

        if (portrait.kind === 'sprite') {
            if (this.npcNode) this.npcNode.active = false;
            const frame = loaded as SpriteFrame;
            sprite.node.active = true;
            sprite.enabled = true;
            sprite.spriteFrame = frame;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            const raw = frame.originalSize;
            const size = fitGuidePortrait(raw.width, raw.height, this.portraitBoxWidth(), this.portraitHeight);
            const width = Math.round(size.width);
            const height = Math.round(size.height);
            this.setNodeSize(sprite.node, width, height);
            this.portraitDisplayWidth = width;
            this.portraitDisplayHeight = height;
            this.portraitShown = true;
            this.portraitSuppressed = false;
            this.portraitSide = side;
            this.placePortrait();
            return;
        }

        sprite.spriteFrame = null;
        sprite.enabled = false;
        sprite.node.active = true;
        const npc = this.ensureNpc(loaded as Prefab);
        npc.active = true;
        this.portraitShown = true;
        this.portraitSuppressed = false;
        this.portraitSide = side;
        this.fitNpc();
        this.placePortrait();
    }

    /** 名字牌 / 名字文本跟随说话人站左侧（艾莉丝 / 豌豆游侠）或右侧（冒险家）并右对齐。 */
    private placeSpeakerName(side: 1 | -1): void {
        const plate = this.namePlateTransform?.node;
        if (plate) plate.setPosition(side * this.namePlateHomeX, this.namePlateHomeY, 0);
        this.nameLabelNode.setPosition(side * this.nameLabelHomeX, this.nameLabelHomeY, 0);
    }

    private hidePortrait(): void {
        this.portraitSprite.spriteFrame = null;
        this.portraitSprite.node.active = false;
        if (this.npcNode) this.npcNode.active = false;
        this.portraitDisplayWidth = 0;
        this.portraitDisplayHeight = 0;
        this.portraitShown = false;
        this.portraitSuppressed = false;
        this.portraitSide = PORTRAIT_DEFAULT_SIDE;
    }

    private syncPortraitSuppression(focusVisible: boolean, halfWidth: number, halfHeight: number): void {
        if (!this.portraitShown) return;
        const homeSide = this.portraitHomeSide;
        if (!focusVisible || !this.usesFocusHole()) {
            this.applyPortraitPlacement(homeSide, false);
            return;
        }
        const otherSide: 1 | -1 = homeSide === 1 ? -1 : 1;
        if (!this.portraitHitsFocus(halfWidth, halfHeight, homeSide)) {
            this.applyPortraitPlacement(homeSide, false);
        } else if (!this.portraitHitsFocus(halfWidth, halfHeight, otherSide)) {
            this.applyPortraitPlacement(otherSide, false);
        } else this.applyPortraitPlacement(this.portraitSide, true);
    }

    private applyPortraitPlacement(side: 1 | -1, suppress: boolean): void {
        if (side === this.portraitSide && suppress === this.portraitSuppressed) return;
        this.portraitSide = side;
        this.portraitSuppressed = suppress;
        this.portraitNode.active = !suppress;
        this.placePortrait();
    }

    private portraitHitsFocus(halfWidth: number, halfHeight: number, side: 1 | -1): boolean {
        const width = this.portraitDisplayWidth;
        const height = this.portraitDisplayHeight;
        if (!(width > 0) || !(height > 0)) return false;
        const gap = PORTRAIT_FOCUS_GAP;
        const x = side * this.portraitDropX();
        const y = this.portraitFoot();
        const overlapX = Math.abs(x - this.focusLocal.x) < halfWidth + width / 2 + gap;
        const overlapY = y < this.focusLocal.y + halfHeight + gap
            && y + height > this.focusLocal.y - halfHeight - gap;
        return overlapX && overlapY;
    }

    private ensureNpc(prefab: Prefab): Node {
        if (this.npcNode) return this.npcNode;
        const host = this.portraitNode;

        const node = instantiate(prefab);
        node.layer = host.layer;
        host.addChild(node);
        node.setPosition(0, 0, 0);
        this.npcNode = node;
        return node;
    }

    private fitNpc(): void {
        const node = this.npcNode;
        if (!node) return;
        const spineNode = node.getChildByName(GUIDE_PORTRAIT_SPINE_NODE_NAME);
        if (!spineNode) {
            throw new Error(`GuideDialogView 骨骼立绘缺少固定子节点 ${GUIDE_PORTRAIT_SPINE_NODE_NAME}`);
        }
        const transform = spineNode.getComponent(UITransform);
        if (!transform) {
            throw new Error(`GuideDialogView 骨骼立绘的 ${GUIDE_PORTRAIT_SPINE_NODE_NAME} 节点缺少 UITransform`);
        }
        const rawWidth = transform.width;
        const rawHeight = transform.height;
        if (!(rawWidth > 0) || !(rawHeight > 0)) {
            throw new Error(`GuideDialogView 骨骼立绘尺寸无效：${rawWidth}×${rawHeight}`);
        }
        const size = fitGuidePortrait(rawWidth, rawHeight, this.portraitBoxWidth(), this.portraitHeight);
        const scale = size.height / rawHeight;
        node.setScale(scale, scale, 1);
        node.setPosition(0, transform.anchorY * size.height, 0);
        this.portraitDisplayWidth = size.width;
        this.portraitDisplayHeight = size.height;
    }

    private portraitBoxWidth(): number {
        return this.hostTransform.width * PORTRAIT_BOX_WIDTH_RATIO;
    }
}
