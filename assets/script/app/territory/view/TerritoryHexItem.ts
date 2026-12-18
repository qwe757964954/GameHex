import { _decorator, Color, Component, Material, Node, Sprite, UIOpacity, UITransform, type SpriteFrame } from 'cc';
import {
    HEX_GRID_FACE_CENTER_LIFT,
    HEX_GRID_FACE_HEIGHT,
    HEX_GRID_FACE_WIDTH,
    HEX_GRID_IMAGE_HEIGHT,
    HEX_GRID_IMAGE_WIDTH,
} from '../../../core/hex/HexGridLayout';

const { ccclass, property } = _decorator;

const HEX_FRAME_NODE_NAME = 'Frame';
const HEX_REVEAL_NODE_NAME = 'Reveal';
const HEX_RECOLOR_NEW_NODE_NAME = 'RecolorNew';
const HEX_RECOLOR_OLD_NODE_NAME = 'RecolorOld';

@ccclass('TerritoryHexItem')
export class TerritoryHexItem extends Component {
    @property({ type: UITransform, tooltip: '地皮根节点 UITransform' })
    groundTransform: UITransform = null!;

    @property({ type: Sprite, tooltip: '地皮 Sprite' })
    groundSprite: Sprite = null!;

    @property({ type: UIOpacity, tooltip: '地皮整格透明度 UIOpacity' })
    groundOpacity: UIOpacity = null!;

    @property({ type: Node, tooltip: '格面框子节点 Frame' })
    frameNode: Node = null!;

    @property({ type: UITransform, tooltip: 'Frame 的 UITransform' })
    frameTransform: UITransform = null!;

    @property({ type: Sprite, tooltip: 'Frame 的 Sprite' })
    frameSprite: Sprite = null!;

    @property({ type: UIOpacity, tooltip: 'Frame 的 UIOpacity' })
    frameOpacity: UIOpacity = null!;

    private revealSprite: Sprite | null = null;
    private recolorOldSprite: Sprite | null = null;
    private recolorOldOpacity: UIOpacity | null = null;
    private recolorNewSprite: Sprite | null = null;
    private recolorNewOpacity: UIOpacity | null = null;

    static createFallback(layer: number): TerritoryHexItem {
        const node = new Node('Hex');
        node.layer = layer;
        const groundTransform = node.addComponent(UITransform);
        groundTransform.setContentSize(HEX_GRID_IMAGE_WIDTH, HEX_GRID_IMAGE_HEIGHT);
        const groundSprite = node.addComponent(Sprite);
        groundSprite.trim = false;
        groundSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        const groundOpacity = node.addComponent(UIOpacity);

        const frameNode = new Node(HEX_FRAME_NODE_NAME);
        frameNode.layer = layer;
        frameNode.active = false;
        frameNode.setParent(node);
        frameNode.setPosition(0, HEX_GRID_FACE_CENTER_LIFT, 0);
        const frameTransform = frameNode.addComponent(UITransform);
        frameTransform.setContentSize(HEX_GRID_FACE_WIDTH, HEX_GRID_FACE_HEIGHT);
        const frameSprite = frameNode.addComponent(Sprite);
        frameSprite.trim = false;
        frameSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        frameSprite.enabled = false;
        const frameOpacity = frameNode.addComponent(UIOpacity);

        const item = node.addComponent(TerritoryHexItem);
        item.groundTransform = groundTransform;
        item.groundSprite = groundSprite;
        item.groundOpacity = groundOpacity;
        item.frameNode = frameNode;
        item.frameTransform = frameTransform;
        item.frameSprite = frameSprite;
        item.frameOpacity = frameOpacity;
        return item;
    }

    get groundFrame(): SpriteFrame | null {
        return this.groundSprite?.spriteFrame ?? null;
    }

    applyLayer(layer: number): void {
        if (this.node.layer !== layer) this.node.layer = layer;
        for (const child of this.node.children) {
            if (child.layer !== layer) child.layer = layer;
        }
    }

    prepareForCell(cellId: number, gridLayer: Node): void {
        this.resetForPool();
        this.node.name = `Hex_${cellId}`;
        this.node.active = true;
        this.node.setParent(gridLayer);
    }

    recycleToPool(poolRoot: Node): void {
        this.node.active = false;
        this.node.setParent(poolRoot);
    }

    resetForPool(): void {
        this.node.setScale(1, 1, 1);
        if (this.groundSprite) {
            this.groundSprite.spriteFrame = null;
            this.groundSprite.customMaterial = null;
            this.groundSprite.color = Color.WHITE;
            this.groundSprite.enabled = true;
        }
        if (this.groundOpacity) this.groundOpacity.opacity = 255;
        if (this.frameNode) {
            this.frameNode.active = false;
            this.frameNode.setScale(1, 1, 1);
            if (this.frameNode.position && this.frameNode.position.y !== HEX_GRID_FACE_CENTER_LIFT) {
                this.frameNode.setPosition(0, HEX_GRID_FACE_CENTER_LIFT, 0);
            }
        }
        if (this.frameSprite) {
            this.frameSprite.spriteFrame = null;
            this.frameSprite.enabled = false;
        }
        if (this.frameOpacity) this.frameOpacity.opacity = 255;
        for (let index = this.node.children.length - 1; index >= 0; index -= 1) {
            const child = this.node.children[index];
            if (child !== this.frameNode && child.name !== HEX_FRAME_NODE_NAME) child.destroy();
        }
        this.revealSprite = null;
        this.recolorOldSprite = null;
        this.recolorOldOpacity = null;
        this.recolorNewSprite = null;
        this.recolorNewOpacity = null;
    }

    applyGroundFrame(frame: SpriteFrame | null): void {
        const sprite = this.groundSprite;
        if (!sprite) return;
        sprite.spriteFrame = frame;
        sprite.enabled = frame !== null;
        sprite.color = Color.WHITE;
        const size = frame?.originalSize;
        const width = size && size.width > 0 ? size.width : HEX_GRID_IMAGE_WIDTH;
        const height = size && size.height > 0 ? size.height : HEX_GRID_IMAGE_HEIGHT;
        this.groundTransform.setContentSize(width, height);
    }

    applyBorderFrame(frame: SpriteFrame | null): void {
        const sprite = this.frameSprite;
        if (!sprite) return;
        const visible = frame !== null;
        sprite.spriteFrame = frame;
        sprite.enabled = visible;
        this.frameNode.active = visible;
        if (!frame) return;
        const size = frame.originalSize;
        const width = size && size.width > 0 ? size.width : HEX_GRID_FACE_WIDTH;
        const height = size && size.height > 0 ? size.height : HEX_GRID_FACE_HEIGHT;
        this.frameTransform.setContentSize(width, height);
    }

    setGroundVisible(visible: boolean): void {
        const sprite = this.groundSprite;
        if (sprite && sprite.isValid !== false) sprite.enabled = visible;
    }

    setGroundSpriteFrame(frame: SpriteFrame | null): void {
        const sprite = this.groundSprite;
        if (sprite && sprite.isValid !== false) sprite.spriteFrame = frame;
    }

    setGroundMaterial(material: Material | null): void {
        const sprite = this.groundSprite;
        if (sprite && sprite.isValid !== false) sprite.customMaterial = material;
    }

    clearGroundMaterial(expected: Material): void {
        const sprite = this.groundSprite;
        if (sprite && sprite.isValid !== false && sprite.customMaterial === expected) {
            sprite.customMaterial = null;
        }
    }

    readWorldHalfSize(): { x: number; y: number } {
        const transform = this.groundTransform?.isValid !== false
            ? this.groundTransform
            : this.node.getComponent(UITransform);
        const size = transform?.contentSize;
        const scale = this.node.worldScale;
        return {
            x: ((size && size.width > 0 ? size.width : HEX_GRID_IMAGE_WIDTH) / 2) * Math.abs(scale.x || 1),
            y: ((size && size.height > 0 ? size.height : HEX_GRID_IMAGE_HEIGHT) / 2) * Math.abs(scale.y || 1),
        };
    }

    applyFlipTransform(x: number, y: number, z: number): void {
        const node = this.node;
        if (!node || node.isValid === false) return;
        if (node.position.y !== y) node.setPosition(x, y, z);
        if (node.scale.x !== 1 || node.scale.y !== 1) node.setScale(1, 1, 1);
    }

    settleFlip(x: number, y: number, z: number, toFrame: SpriteFrame | null, material: Material): void {
        const node = this.node;
        if (node && node.isValid !== false) {
            node.setPosition(x, y, z);
            if (node.scale.x !== 1 || node.scale.y !== 1) node.setScale(1, 1, 1);
        }
        this.hideRevealVisual();
        if (toFrame) this.setGroundSpriteFrame(toFrame);
        this.clearGroundMaterial(material);
    }

    prepareReveal(): boolean {
        if (!this.groundSprite) return false;
        this.revealSprite = this.ensureOverlaySprite(HEX_REVEAL_NODE_NAME);
        return true;
    }

    applyRevealVisual(scale: number, frame: SpriteFrame | null): void {
        const reveal = this.revealSprite;
        if (!reveal || !reveal.node || reveal.node.isValid === false) return;
        const visible = scale > 0;
        reveal.node.active = visible;
        if (!visible) return;
        if (frame) reveal.spriteFrame = frame;
        if (reveal.node.scale.x !== scale) reveal.node.setScale(scale, scale, 1);
    }

    hideRevealVisual(): void {
        const reveal = this.revealSprite;
        if (!reveal || !reveal.node || reveal.node.isValid === false) return;
        reveal.node.active = false;
        if (reveal.node.scale.x !== 1 || reveal.node.scale.y !== 1) reveal.node.setScale(1, 1, 1);
    }

    prepareRecolor(from: SpriteFrame, to: SpriteFrame): boolean {
        if (!this.groundSprite) return false;
        const newSprite = this.ensureOverlaySprite(HEX_RECOLOR_NEW_NODE_NAME, 0);
        const oldSprite = this.ensureOverlaySprite(HEX_RECOLOR_OLD_NODE_NAME, 1);
        this.recolorNewSprite = newSprite;
        this.recolorOldSprite = oldSprite;
        this.recolorNewOpacity = newSprite.node.getComponent(UIOpacity) ?? newSprite.node.addComponent(UIOpacity);
        this.recolorOldOpacity = oldSprite.node.getComponent(UIOpacity) ?? oldSprite.node.addComponent(UIOpacity);
        oldSprite.spriteFrame = from;
        newSprite.spriteFrame = to;
        return true;
    }

    applyRecolorFrame(outScale: number, outOpacity: number, inScale: number, inOpacity: number): void {
        this.setGroundVisible(false);
        this.applyOverlayPose(this.recolorOldSprite?.node ?? null, this.recolorOldOpacity, outScale, outOpacity);
        this.applyOverlayPose(this.recolorNewSprite?.node ?? null, this.recolorNewOpacity, inScale, inOpacity);
    }

    settleRecolor(toFrame: SpriteFrame): void {
        const ground = this.groundSprite;
        if (ground?.isValid !== false && ground) {
            ground.spriteFrame = toFrame;
            ground.enabled = true;
        }
        this.hideOverlayPose(this.recolorOldSprite?.node ?? null, this.recolorOldOpacity);
        this.hideOverlayPose(this.recolorNewSprite?.node ?? null, this.recolorNewOpacity);
    }

    applySpawnVisual(scale: number, opacity: number): void {
        const node = this.node;
        if (!node || node.isValid === false) return;
        if (node.scale.x !== scale || node.scale.y !== scale) node.setScale(scale, scale, 1);
        const target = this.ensureGroundOpacity();
        if (target) target.opacity = Math.round(opacity * 255);
    }

    resetSpawnVisual(): void {
        const node = this.node;
        if (node && node.isValid !== false && (node.scale.x !== 1 || node.scale.y !== 1)) {
            node.setScale(1, 1, 1);
        }
        const target = this.groundOpacity;
        if (target && target.isValid !== false) target.opacity = 255;
    }

    private ensureGroundOpacity(): UIOpacity | null {
        if (this.groundOpacity?.isValid !== false && this.groundOpacity) return this.groundOpacity;
        if (!this.node || this.node.isValid === false) return null;
        this.groundOpacity = this.node.getComponent(UIOpacity) ?? this.node.addComponent(UIOpacity);
        return this.groundOpacity;
    }

    private ensureOverlaySprite(name: string, siblingIndex?: number): Sprite {
        const existingNode = this.node.getChildByName(name);
        const existing = existingNode?.getComponent(Sprite);
        if (existing) return existing;
        const child = existingNode ?? new Node(name);
        child.layer = this.node.layer;
        if (!existingNode) child.setParent(this.node);
        if (typeof siblingIndex === 'number') child.setSiblingIndex(siblingIndex);
        child.active = false;
        if (!child.getComponent(UITransform)) child.addComponent(UITransform);
        const sprite = existing ?? child.addComponent(Sprite);
        sprite.trim = false;
        sprite.sizeMode = Sprite.SizeMode.RAW;
        return sprite;
    }

    private applyOverlayPose(node: Node | null, opacity: UIOpacity | null, scale: number, alpha: number): void {
        if (!node || node.isValid === false || !opacity || opacity.isValid === false) return;
        const visible = alpha > 0.004;
        node.active = visible;
        if (node.scale.x !== scale || node.scale.y !== scale) node.setScale(scale, scale, 1);
        opacity.opacity = visible ? Math.round(Math.min(1, alpha) * 255) : 0;
    }

    private hideOverlayPose(node: Node | null, opacity: UIOpacity | null): void {
        if (node && node.isValid !== false) {
            node.active = false;
            if (node.scale.x !== 1 || node.scale.y !== 1) node.setScale(1, 1, 1);
        }
        if (opacity && opacity.isValid !== false) opacity.opacity = 255;
    }
}
