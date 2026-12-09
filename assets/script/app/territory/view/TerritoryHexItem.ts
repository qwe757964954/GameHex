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
/** 「新地皮」临时节点名（首次翻格按需挂载，不预建 400 格）。 */
const HEX_REVEAL_NODE_NAME = 'Reveal';
/** 「新/旧地皮」临时换色节点名（首次换色按需挂载；New 在下、Old 在上）。 */
const HEX_RECOLOR_NEW_NODE_NAME = 'RecolorNew';
const HEX_RECOLOR_OLD_NODE_NAME = 'RecolorOld';

/**
 * 六边格预制体 Item 组件（`ui/territory/TerritoryHex.prefab` 根组件）。
 * 封装单格节点与子节点的全部渲染与状态修改：层级同步、回池复位、地皮/格面框更新、
 * 翻格/换色/生成表现写入，避免对象池与动画协作者从外部直接操纵格内节点与子组件。
 */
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

    /** 纯单测夹具未传 `hexPrefab` 时的兜底构建，与预制体保持同等组件结构。 */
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

    /** 当前地皮贴图帧（只读）。 */
    get groundFrame(): SpriteFrame | null {
        return this.groundSprite?.spriteFrame ?? null;
    }

    /** 同步整格与子节点的渲染层。 */
    applyLayer(layer: number): void {
        if (this.node.layer !== layer) this.node.layer = layer;
        for (const child of this.node.children) {
            if (child.layer !== layer) child.layer = layer;
        }
    }

    /** 出池激活并挂入网格层（内置回池复位与格面框台面落点对齐）。 */
    prepareForCell(cellId: number, gridLayer: Node): void {
        this.resetForPool();
        this.node.name = `Hex_${cellId}`;
        this.node.active = true;
        this.node.setParent(gridLayer);
    }

    /** 回池收纳：停用并移入对象池容器。 */
    recycleToPool(poolRoot: Node): void {
        this.node.active = false;
        this.node.setParent(poolRoot);
    }

    /** 回池/出池复位整格状态（缩放、地皮、格面框、透明度与动画临时子节点）。 */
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

    /** 渲染地皮帧并同步节点尺寸（幂等）。 */
    applyGroundFrame(frame: SpriteFrame | null): void {
        const sprite = this.groundSprite;
        if (!sprite) return;
        if (sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
        sprite.enabled = frame !== null;
        if (sprite.color && sprite.color !== Color.WHITE && !sprite.color.equals?.(Color.WHITE)) {
            sprite.color = Color.WHITE;
        }
        const size = frame?.originalSize;
        const width = size && size.width > 0 ? size.width : HEX_GRID_IMAGE_WIDTH;
        const height = size && size.height > 0 ? size.height : HEX_GRID_IMAGE_HEIGHT;
        const current = this.groundTransform.contentSize;
        if (current.width === width && current.height === height) return;
        this.groundTransform.setContentSize(width, height);
    }

    /** 渲染格面状态框并同步框体显隐与尺寸（幂等）。 */
    applyBorderFrame(frame: SpriteFrame | null): void {
        const sprite = this.frameSprite;
        if (!sprite) return;
        const visible = frame !== null;
        if (sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
        sprite.enabled = visible;
        if (this.frameNode.active !== visible) this.frameNode.active = visible;
        if (!frame) return;
        const size = frame.originalSize;
        const width = size && size.width > 0 ? size.width : HEX_GRID_FACE_WIDTH;
        const height = size && size.height > 0 ? size.height : HEX_GRID_FACE_HEIGHT;
        const current = this.frameTransform.contentSize;
        if (current.width === width && current.height === height) return;
        this.frameTransform.setContentSize(width, height);
    }

    /** 控制地皮精灵开关（幂等；换色期间隐藏格根地皮避免垫底闪烁）。 */
    setGroundVisible(visible: boolean): void {
        const sprite = this.groundSprite;
        if (sprite && sprite.isValid !== false && sprite.enabled !== visible) sprite.enabled = visible;
    }

    /** 仅切换地皮精灵帧（翻格换脸/收口使用，不改尺寸）。 */
    setGroundSpriteFrame(frame: SpriteFrame | null): void {
        const sprite = this.groundSprite;
        if (sprite && sprite.isValid !== false && sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
    }

    /** 绑定地皮自定义材质（翻格碎裂着色器使用）。 */
    setGroundMaterial(material: Material | null): void {
        const sprite = this.groundSprite;
        if (sprite && sprite.isValid !== false) sprite.customMaterial = material;
    }

    /** 若当前仍挂着指定自定义材质则摘回 null，恢复静态合批。 */
    clearGroundMaterial(expected: Material): void {
        const sprite = this.groundSprite;
        if (sprite && sprite.isValid !== false && sprite.customMaterial === expected) {
            sprite.customMaterial = null;
        }
    }

    /** 取格子的世界空间半尺寸（供翻格碎裂着色器做格内归一化）。 */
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

    /** 翻格原地碎裂期间保持格根位置与单位缩放，防止偏移。 */
    applyFlipTransform(x: number, y: number, z: number): void {
        const node = this.node;
        if (!node || node.isValid === false) return;
        if (node.position.y !== y) node.setPosition(x, y, z);
        if (node.scale.x !== 1 || node.scale.y !== 1) node.setScale(1, 1, 1);
    }

    /** 翻格收口：复位格根位置缩放、收起新地皮层、落回新帧并摘掉自定义材质。 */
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

    /** 首次翻格按需挂载新地皮叠加层并复用。 */
    prepareReveal(): boolean {
        if (!this.groundSprite) return false;
        this.revealSprite = this.ensureOverlaySprite(HEX_REVEAL_NODE_NAME);
        return true;
    }

    /** 翻格「新地皮从格心放大填充」：缩放只写在 Reveal 子节点，不动格根。 */
    applyRevealVisual(scale: number, frame: SpriteFrame | null): void {
        const reveal = this.revealSprite;
        if (!reveal || !reveal.node || reveal.node.isValid === false) return;
        const visible = scale > 0;
        if (reveal.node.active !== visible) reveal.node.active = visible;
        if (!visible) return;
        if (frame && reveal.spriteFrame !== frame) reveal.spriteFrame = frame;
        if (reveal.node.scale.x !== scale) reveal.node.setScale(scale, scale, 1);
    }

    /** 收起翻格新地皮层并复位缩放。 */
    hideRevealVisual(): void {
        const reveal = this.revealSprite;
        if (!reveal || !reveal.node || reveal.node.isValid === false) return;
        if (reveal.node.active) reveal.node.active = false;
        if (reveal.node.scale.x !== 1 || reveal.node.scale.y !== 1) reveal.node.setScale(1, 1, 1);
    }

    /** 首次换色按需准备 `RecolorNew`（下）与 `RecolorOld`（上）临时层并写入目标帧。 */
    prepareRecolor(from: SpriteFrame, to: SpriteFrame): boolean {
        if (!this.groundSprite) return false;
        const newSprite = this.ensureOverlaySprite(HEX_RECOLOR_NEW_NODE_NAME, 0);
        const oldSprite = this.ensureOverlaySprite(HEX_RECOLOR_OLD_NODE_NAME, 1);
        this.recolorNewSprite = newSprite;
        this.recolorOldSprite = oldSprite;
        this.recolorNewOpacity = newSprite.node.getComponent(UIOpacity) ?? newSprite.node.addComponent(UIOpacity);
        this.recolorOldOpacity = oldSprite.node.getComponent(UIOpacity) ?? oldSprite.node.addComponent(UIOpacity);
        if (oldSprite.spriteFrame !== from) oldSprite.spriteFrame = from;
        if (newSprite.spriteFrame !== to) newSprite.spriteFrame = to;
        return true;
    }

    /** 写入一帧换色表现：隐藏格根地皮并分别更新新旧临时层，不改动格根缩放。 */
    applyRecolorFrame(outScale: number, outOpacity: number, inScale: number, inOpacity: number): void {
        this.setGroundVisible(false);
        this.applyOverlayPose(this.recolorOldSprite?.node ?? null, this.recolorOldOpacity, outScale, outOpacity);
        this.applyOverlayPose(this.recolorNewSprite?.node ?? null, this.recolorNewOpacity, inScale, inOpacity);
    }

    /** 换色收口：恢复格根地皮为新帧，收起并复位两个临时层。 */
    settleRecolor(toFrame: SpriteFrame): void {
        const ground = this.groundSprite;
        if (ground?.isValid !== false && ground) {
            if (ground.spriteFrame !== toFrame) ground.spriteFrame = toFrame;
            if (!ground.enabled) ground.enabled = true;
        }
        this.hideOverlayPose(this.recolorOldSprite?.node ?? null, this.recolorOldOpacity);
        this.hideOverlayPose(this.recolorNewSprite?.node ?? null, this.recolorNewOpacity);
    }

    /** 写入一帧新地块生成表现（整格缩放 + 透明度）。 */
    applySpawnVisual(scale: number, opacity: number): void {
        const node = this.node;
        if (!node || node.isValid === false) return;
        if (node.scale.x !== scale || node.scale.y !== scale) node.setScale(scale, scale, 1);
        const target = this.ensureGroundOpacity();
        const byte = Math.round(opacity * 255);
        if (target && target.opacity !== byte) target.opacity = byte;
    }

    /** 生成动画收口：整格缩放置回 1、透明度置满。 */
    resetSpawnVisual(): void {
        const node = this.node;
        if (node && node.isValid !== false && (node.scale.x !== 1 || node.scale.y !== 1)) {
            node.setScale(1, 1, 1);
        }
        const target = this.groundOpacity;
        if (target && target.isValid !== false && target.opacity !== 255) target.opacity = 255;
    }

    private ensureGroundOpacity(): UIOpacity | null {
        if (this.groundOpacity?.isValid !== false && this.groundOpacity) return this.groundOpacity;
        if (!this.node || this.node.isValid === false) return null;
        this.groundOpacity = this.node.getComponent(UIOpacity) ?? this.node.addComponent(UIOpacity);
        return this.groundOpacity;
    }

    /** 按需创建并复用格内临时叠加 Sprite（翻格新地皮 / 换色前后层）。 */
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
        if (node.active !== visible) node.active = visible;
        if (node.scale.x !== scale || node.scale.y !== scale) node.setScale(scale, scale, 1);
        const value = visible ? Math.round(Math.min(1, alpha) * 255) : 0;
        if (opacity.opacity !== value) opacity.opacity = value;
    }

    private hideOverlayPose(node: Node | null, opacity: UIOpacity | null): void {
        if (node && node.isValid !== false) {
            if (node.active) node.active = false;
            if (node.scale.x !== 1 || node.scale.y !== 1) node.setScale(1, 1, 1);
        }
        if (opacity && opacity.isValid !== false && opacity.opacity !== 255) opacity.opacity = 255;
    }
}
