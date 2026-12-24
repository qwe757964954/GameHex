import { instantiate, type Node, type Prefab, Sprite, type SpriteFrame, UITransform, type Widget } from 'cc';
import { getGuidePortraitAsset, getGuidePortraitSide, type GuidePortraitAlign } from '../model/GuideDialogConfig';
import { fitGuidePortrait, PORTRAIT_BOX_WIDTH_RATIO } from '../model/GuidePresentation';

const GUIDE_PORTRAIT_SPINE_NODE_NAME = 'spine';
const PORTRAIT_SINK_RATIO = 0.25;
const PORTRAIT_SIDE_INSET = 0;
const PORTRAIT_DEFAULT_SIDE: 1 | -1 = -1;
const PORTRAIT_FOCUS_GAP = 8;

export interface IGuidePortraitNodes {
    readonly portraitNode: Node;
    readonly portraitSprite: Sprite;
    readonly portraitTransform: UITransform;
    readonly hostTransform: UITransform;
    readonly dialogTransform: UITransform;
    readonly dialogWidget: Widget;
    readonly namePlateTransform: UITransform | null;
    readonly nameLabelNode: Node;
    readonly portraitHeight: number;
}

/**
 * 引导立绘与说话人姓名牌呈现器。
 * 统一处理静图/骨骼立绘缩放对齐、左右镜像及孔位几何避让（固有侧 → 换边 → 隐藏）。
 */
export class GuidePortraitPresenter {
    private npcNode: Node | null = null;
    private displayWidth = 0;
    private displayHeight = 0;
    private shown = false;
    private suppressed = false;
    private align: GuidePortraitAlign = 'foot';
    private side: 1 | -1 = PORTRAIT_DEFAULT_SIDE;
    private homeSide: 1 | -1 = PORTRAIT_DEFAULT_SIDE;
    private namePlateHomeX = 220;
    private namePlateHomeY = 75;
    private nameLabelHomeX = 220;
    private nameLabelHomeY = 75;

    constructor(private readonly nodes: IGuidePortraitNodes) {
    }

    get isShown(): boolean {
        return this.shown;
    }

    get isNpcActive(): boolean {
        return this.npcNode?.active === true;
    }

    get portraitDisplayWidth(): number {
        return this.displayWidth;
    }

    get portraitDisplayHeight(): number {
        return this.displayHeight;
    }

    get portraitSide(): 1 | -1 {
        return this.side;
    }

    get portraitHomeSide(): 1 | -1 {
        return this.homeSide;
    }

    get portraitSuppressed(): boolean {
        return this.suppressed;
    }

    get spineNode(): Node | null {
        return this.npcNode;
    }

    captureNameHomePositions(): void {
        const namePlate = this.nodes.namePlateTransform?.node;
        if (namePlate) {
            this.namePlateHomeX = Math.abs(namePlate.position.x);
            this.namePlateHomeY = namePlate.position.y;
        }
        this.nameLabelHomeX = Math.abs(this.nodes.nameLabelNode.position.x);
        this.nameLabelHomeY = this.nodes.nameLabelNode.position.y;
    }

    applyPortrait(speaker: string, frames: ReadonlyMap<string, SpriteFrame | Prefab>): void {
        const portrait = getGuidePortraitAsset(speaker);
        const sprite = this.nodes.portraitSprite;
        const side = getGuidePortraitSide(speaker);
        this.homeSide = side;
        this.placeSpeakerName(side);

        const loaded = portrait ? frames.get(portrait.asset) ?? null : null;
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
            const size = fitGuidePortrait(raw.width, raw.height, this.portraitBoxWidth(), this.nodes.portraitHeight);
            const zoom = portrait.scale ?? 1;
            const width = Math.round(size.width * zoom);
            const height = Math.round(size.height * zoom);
            this.nodes.portraitTransform.setContentSize(width, height);
            this.displayWidth = width;
            this.displayHeight = height;
            this.align = portrait.align ?? 'foot';
            this.shown = true;
            this.suppressed = false;
            this.side = side;
            this.placePortrait();
            return;
        }

        sprite.spriteFrame = null;
        sprite.enabled = false;
        sprite.node.active = true;
        const npc = this.ensureNpc(loaded as Prefab);
        npc.active = true;
        this.align = portrait.align ?? 'foot';
        this.shown = true;
        this.suppressed = false;
        this.side = side;
        this.fitNpc();
        this.placePortrait();
    }

    hidePortrait(): void {
        this.nodes.portraitSprite.spriteFrame = null;
        this.nodes.portraitSprite.node.active = false;
        if (this.npcNode) this.npcNode.active = false;
        this.displayWidth = 0;
        this.displayHeight = 0;
        this.shown = false;
        this.suppressed = false;
        this.align = 'foot';
        this.side = PORTRAIT_DEFAULT_SIDE;
    }

    placePortrait(): void {
        const x = this.side * this.portraitDropX();
        const foot = this.portraitFoot();
        const pos = this.nodes.portraitNode.position;
        if (pos.x !== x || pos.y !== foot) this.nodes.portraitNode.setPosition(x, foot, 0);
    }

    syncPortraitSuppression(
        focusVisible: boolean,
        usesFocusHole: boolean,
        focusX: number,
        focusY: number,
        halfWidth: number,
        halfHeight: number,
    ): void {
        if (!this.shown) return;
        const homeSide = this.homeSide;
        if (!focusVisible || !usesFocusHole) {
            this.applyPortraitPlacement(homeSide, false);
            return;
        }
        const otherSide: 1 | -1 = homeSide === 1 ? -1 : 1;
        if (!this.portraitHitsFocus(focusX, focusY, halfWidth, halfHeight, homeSide)) {
            this.applyPortraitPlacement(homeSide, false);
        } else if (!this.portraitHitsFocus(focusX, focusY, halfWidth, halfHeight, otherSide)) {
            this.applyPortraitPlacement(otherSide, false);
        } else {
            this.applyPortraitPlacement(this.side, true);
        }
    }

    private placeSpeakerName(side: 1 | -1): void {
        const plate = this.nodes.namePlateTransform?.node;
        if (plate) plate.setPosition(side * this.namePlateHomeX, this.namePlateHomeY, 0);
        this.nodes.nameLabelNode.setPosition(side * this.nameLabelHomeX, this.nameLabelHomeY, 0);
    }

    private applyPortraitPlacement(side: 1 | -1, suppress: boolean): void {
        if (side === this.side && suppress === this.suppressed) return;
        this.side = side;
        this.suppressed = suppress;
        this.nodes.portraitNode.active = !suppress;
        this.placePortrait();
    }

    private dialogTopY(): number {
        return -this.nodes.hostTransform.height / 2 + this.nodes.dialogWidget.bottom + this.nodes.dialogTransform.height;
    }

    private portraitFoot(): number {
        const top = this.dialogTopY();
        if (this.align === 'center') return top - this.displayHeight / 2;
        return top - this.displayHeight * PORTRAIT_SINK_RATIO;
    }

    private portraitDropX(): number {
        return this.nodes.dialogTransform.width / 2 - this.displayWidth / 2 - PORTRAIT_SIDE_INSET;
    }

    private portraitHitsFocus(
        focusX: number,
        focusY: number,
        halfWidth: number,
        halfHeight: number,
        side: 1 | -1,
    ): boolean {
        const width = this.displayWidth;
        const height = this.displayHeight;
        if (!(width > 0) || !(height > 0)) return false;
        const gap = PORTRAIT_FOCUS_GAP;
        const x = side * this.portraitDropX();
        const y = this.portraitFoot();
        const overlapX = Math.abs(x - focusX) < halfWidth + width / 2 + gap;
        const overlapY = y < focusY + halfHeight + gap
            && y + height > focusY - halfHeight - gap;
        return overlapX && overlapY;
    }

    private ensureNpc(prefab: Prefab): Node {
        if (this.npcNode) return this.npcNode;
        const host = this.nodes.portraitNode;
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
        const size = fitGuidePortrait(rawWidth, rawHeight, this.portraitBoxWidth(), this.nodes.portraitHeight);
        const scale = size.height / rawHeight;
        node.setScale(scale, scale, 1);
        node.setPosition(0, transform.anchorY * size.height, 0);
        this.displayWidth = size.width;
        this.displayHeight = size.height;
    }

    private portraitBoxWidth(): number {
        return this.nodes.hostTransform.width * PORTRAIT_BOX_WIDTH_RATIO;
    }
}
