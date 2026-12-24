import { Button, Graphics, instantiate, Node, Sprite, UIOpacity, UITransform, Widget } from 'cc';
import { maskRectsAroundHoles, type IGuideFocusRect } from '../model/GuidePresentation';
import { GuideMaskType } from '../model/GuideStepConfig';

const INDICATOR_LAYER_NAME = 'GuideIndicatorLayer';
const POPUP_ROOT_NAME = 'Popup';
const EXTRA_HOLE_RADIUS = 8;

interface IExtraFocusRing {
    readonly node: Node;
    readonly graphics: Graphics;
    readonly opacity: UIOpacity;
    width: number;
    height: number;
}

export interface IGuideFocusOverlayHost {
    readonly owner: object;
    readonly rootNode: Node;
    readonly hostTransform: UITransform;
    readonly portraitNode: Node;
    readonly focusRing: Node;
    readonly focusHand: Node;
    readonly mapHint: Node;
    readonly focusGraphics: Graphics;
    readonly focusMasks: Node[];
    readonly focusMaskSprites: Sprite[];
    readonly maskButtons: (Button | null)[];
    readonly maskTransforms: UITransform[];
    readonly onHoleTap: () => void;
    readonly onMaskSwallow: () => void;
}

/**
 * 引导焦点指示层与遮罩/孔位节点池管理器。
 * 复用单孔 scratch 避免热路径分配，并隔离 `GuideIndicatorLayer` 层级与多孔对象池。
 */
export class GuideFocusOverlay {
    private indicatorLayer: Node | null = null;
    private indicatorAbovePopup = false;
    private readonly holeCatchers: { node: Node; transform: UITransform }[] = [];
    private readonly extraRings: IExtraFocusRing[] = [];
    private readonly singleHoleScratch: [{ x: number; y: number; halfWidth: number; halfHeight: number }] = [
        { x: 0, y: 0, halfWidth: 0, halfHeight: 0 },
    ];
    private maskUsed = 0;
    private shapeDrawn = false;
    private shapeDrawnHex = false;
    private shapeWidth = 0;
    private shapeHeight = 0;

    constructor(private readonly host: IGuideFocusOverlayHost) {
    }

    get usedMaskCount(): number {
        return this.maskUsed;
    }

    /** 指示动画独立成 Canvas 子层，默认插在 `Popup` 之前以保证弹窗盖住指示动画。 */
    mountIndicatorLayer(): void {
        const parent = this.host.rootNode.parent;
        if (!parent) return;
        const popup = parent.getChildByName(POPUP_ROOT_NAME);
        if (!popup || !popup.isValid) return;
        const layer = new Node(INDICATOR_LAYER_NAME);
        layer.layer = this.host.rootNode.layer;
        const transform = layer.addComponent(UITransform);
        transform.setContentSize(this.host.hostTransform.width, this.host.hostTransform.height);
        transform.setAnchorPoint(this.host.hostTransform.anchorX, this.host.hostTransform.anchorY);
        parent.insertChild(layer, popup.getSiblingIndex());
        const widget = layer.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAlignBottom = true;
        widget.isAlignLeft = true;
        widget.isAlignRight = true;
        widget.top = 0;
        widget.bottom = 0;
        widget.left = 0;
        widget.right = 0;
        widget.updateAlignment();
        this.indicatorLayer = layer;
        this.adoptIndicatorNode(this.host.focusRing);
        this.adoptIndicatorNode(this.host.focusHand);
        this.adoptIndicatorNode(this.host.mapHint);
    }

    syncIndicatorLayerActive(active: boolean): void {
        if (this.indicatorLayer && this.indicatorLayer.isValid) this.indicatorLayer.active = active;
    }

    isPopupFocusNode(node: Node | null): boolean {
        if (!node || !node.isValid) return false;
        const parent = this.host.rootNode.parent;
        const popup = parent && parent.isValid ? parent.getChildByName(POPUP_ROOT_NAME) : null;
        if (!popup) return false;
        for (let current: Node | null = node; current && current !== parent; current = current.parent) {
            if (current === popup) return true;
        }
        return false;
    }

    /** 焦点位于弹窗内时抬升指示层至 GuideDialog 之上，普通焦点回到 Popup 之前。 */
    syncIndicatorLayerOrder(abovePopup: boolean): void {
        const layer = this.indicatorLayer;
        const parent = this.host.rootNode.parent;
        if (!layer || !layer.isValid || !parent || this.indicatorAbovePopup === abovePopup) return;
        this.indicatorAbovePopup = abovePopup;
        if (abovePopup) {
            layer.setSiblingIndex(this.host.rootNode.getSiblingIndex() + 1);
            return;
        }
        const popup = parent.getChildByName(POPUP_ROOT_NAME);
        if (popup && popup.isValid) layer.setSiblingIndex(popup.getSiblingIndex());
    }

    drawFocusShape(hex: boolean, width: number, height: number): void {
        if (this.shapeDrawn && hex === this.shapeDrawnHex
            && this.shapeWidth === width && this.shapeHeight === height) return;
        this.shapeDrawn = true;
        this.shapeDrawnHex = hex;
        this.shapeWidth = width;
        this.shapeHeight = height;
        const graphics = this.host.focusGraphics;
        const halfW = width / 2;
        const halfH = height / 2;
        graphics.clear();
        if (hex) {
            graphics.moveTo(-halfW, 0);
            graphics.lineTo(-halfW / 2, halfH);
            graphics.lineTo(halfW / 2, halfH);
            graphics.lineTo(halfW, 0);
            graphics.lineTo(halfW / 2, -halfH);
            graphics.lineTo(-halfW / 2, -halfH);
            graphics.close();
        } else {
            graphics.roundRect(-halfW, -halfH, width, height, 8);
        }
        graphics.stroke();
    }

    layoutSingleHoleMasks(
        x: number,
        y: number,
        halfWidth: number,
        halfHeight: number,
        maskType: GuideMaskType,
        canAdvance: boolean,
    ): void {
        const width = this.host.hostTransform.width;
        const height = this.host.hostTransform.height;
        const left = x - halfWidth;
        const right = x + halfWidth;
        const bottom = y - halfHeight;
        const top = y + halfHeight;
        this.placeMask(0, 0, (height / 2 + top) / 2, width, height / 2 - top);
        this.placeMask(1, 0, (-height / 2 + bottom) / 2, width, bottom + height / 2);
        this.placeMask(2, (-width / 2 + left) / 2, y, left + width / 2, halfHeight * 2);
        this.placeMask(3, (width / 2 + right) / 2, y, width / 2 - right, halfHeight * 2);
        for (let i = 4; i < this.host.focusMasks.length; i++) this.placeMask(i, 0, 0, 0, 0);
        this.maskUsed = 4;
        const hole = this.singleHoleScratch[0];
        hole.x = x;
        hole.y = y;
        hole.halfWidth = halfWidth;
        hole.halfHeight = halfHeight;
        this.syncHoleCatchers(this.singleHoleScratch, maskType, canAdvance);
    }

    layoutMultiHoleMasks(
        holes: readonly IGuideFocusRect[],
        maskType: GuideMaskType,
        canAdvance: boolean,
    ): void {
        const rects = maskRectsAroundHoles(this.host.hostTransform.width, this.host.hostTransform.height, holes);
        this.ensureMaskPool(rects.length);
        for (let i = 0; i < rects.length; i++) {
            this.placeMask(i, rects[i].x, rects[i].y, rects[i].width, rects[i].height);
        }
        for (let i = rects.length; i < this.host.focusMasks.length; i++) this.placeMask(i, 0, 0, 0, 0);
        this.maskUsed = rects.length;
        this.syncHoleCatchers(holes, maskType, canAdvance);
    }

    syncHoleCatchers(
        holes: readonly IGuideFocusRect[],
        maskType: GuideMaskType,
        canAdvance: boolean,
    ): void {
        const count = maskType === GuideMaskType.Hole && canAdvance ? holes.length : 0;
        if (count === 0 && this.holeCatchers.length === 0) return;
        for (let i = 0; i < count; i++) {
            const catcher = this.ensureHoleCatcher(i);
            const hole = holes[i];
            catcher.node.active = true;
            catcher.transform.setContentSize(Math.max(0, hole.halfWidth * 2), Math.max(0, hole.halfHeight * 2));
            const pos = catcher.node.position;
            if (pos.x !== hole.x || pos.y !== hole.y) catcher.node.setPosition(hole.x, hole.y, 0);
        }
        for (let i = count; i < this.holeCatchers.length; i++) {
            this.holeCatchers[i].node.active = false;
        }
    }

    syncExtraHoleRings(holes: readonly IGuideFocusRect[]): void {
        if (holes.length === 0 && this.extraRings.length === 0) return;
        this.ensureRingPool(holes.length);
        for (let i = 0; i < this.extraRings.length; i++) {
            const ring = this.extraRings[i];
            const hole = holes[i];
            if (!hole) {
                ring.node.active = false;
                continue;
            }
            ring.node.active = true;
            const pos = ring.node.position;
            if (pos.x !== hole.x || pos.y !== hole.y) ring.node.setPosition(hole.x, hole.y, 0);
            const width = hole.halfWidth * 2;
            const height = hole.halfHeight * 2;
            if (ring.width === width && ring.height === height) continue;
            ring.width = width;
            ring.height = height;
            ring.graphics.clear();
            ring.graphics.roundRect(-hole.halfWidth, -hole.halfHeight, width, height, EXTRA_HOLE_RADIUS);
            ring.graphics.stroke();
        }
    }

    hideExtraRings(): void {
        for (const ring of this.extraRings) ring.node.active = false;
    }

    stepExtraRingMotion(scale: number, alpha: number): void {
        for (const ring of this.extraRings) {
            if (!ring.node.active) continue;
            ring.node.setScale(scale, scale, 1);
            ring.opacity.opacity = alpha;
        }
    }

    formatHoleCatchersBrief(): string {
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

    destroy(): void {
        if (this.indicatorLayer && this.indicatorLayer.isValid) this.indicatorLayer.destroy();
        this.indicatorLayer = null;
        this.indicatorAbovePopup = false;
    }

    private adoptIndicatorNode(node: Node): void {
        if (!this.indicatorLayer || !node || !node.isValid) return;
        if (node.parent === this.indicatorLayer) return;
        node.setParent(this.indicatorLayer);
    }

    private indicatorParent(): Node {
        const ring = this.host.focusRing;
        return ring && ring.isValid && ring.parent ? ring.parent : this.host.rootNode;
    }

    private ensureHoleCatcher(index: number): { node: Node; transform: UITransform } {
        const existing = this.holeCatchers[index];
        if (existing) return existing;
        const node = new Node(`FocusHoleCatcher_${index}`);
        node.layer = this.host.rootNode.layer;
        const parent = this.indicatorParent();
        parent.addChild(node);
        const ring = this.host.focusRing;
        node.setSiblingIndex(Math.max(0, ring && ring.parent === parent ? ring.getSiblingIndex() : 0));
        const transform = node.addComponent(UITransform);
        const button = node.addComponent(Button);
        button.transition = Button.Transition.NONE;
        node.on(Button.EventType.CLICK, this.host.onHoleTap, this.host.owner);
        const catcher = { node, transform };
        this.holeCatchers[index] = catcher;
        return catcher;
    }

    private ensureMaskPool(count: number): void {
        const seed = this.host.focusMasks[0];
        while (this.host.focusMasks.length < count && seed) {
            const node = instantiate(seed) as Node;
            node.name = `FocusMaskExtra_${this.host.focusMasks.length - 3}`;
            node.parent = seed.parent;
            if (node.parent) {
                if (this.host.portraitNode && this.host.portraitNode.parent === node.parent) {
                    node.setSiblingIndex(this.host.portraitNode.getSiblingIndex());
                } else {
                    node.setSiblingIndex(seed.getSiblingIndex() + 1);
                }
            }
            node.on(Button.EventType.CLICK, this.host.onMaskSwallow, this.host.owner);
            this.host.focusMasks.push(node);
            const sprite = node.getComponent(Sprite);
            if (sprite) this.host.focusMaskSprites.push(sprite);
            this.host.maskButtons.push(node.getComponent(Button));
            this.host.maskTransforms.push(node.getComponent(UITransform) ?? node.addComponent(UITransform));
        }
    }

    private ensureRingPool(count: number): void {
        while (this.extraRings.length < count) {
            const index = this.extraRings.length;
            const node = new Node(`FocusRingExtra_${index}`);
            node.layer = this.host.focusRing.layer;
            node.parent = this.host.focusRing.parent;
            if (node.parent) node.setSiblingIndex(this.host.focusRing.getSiblingIndex() + 1 + index);
            node.addComponent(UITransform);
            const graphics = node.addComponent(Graphics);
            graphics.lineWidth = this.host.focusGraphics.lineWidth;
            graphics.strokeColor = this.host.focusGraphics.strokeColor;
            node.active = false;
            this.extraRings.push({ node, graphics, opacity: node.addComponent(UIOpacity), width: 0, height: 0 });
        }
    }

    private placeMask(index: number, x: number, y: number, width: number, height: number): void {
        const node = this.host.focusMasks[index];
        const size = this.host.maskTransforms[index];
        if (!node || !size) return;
        const pos = node.position;
        if (pos.x !== x || pos.y !== y) node.setPosition(x, y, 0);
        size.setContentSize(Math.max(0, width), Math.max(0, height));
    }
}
