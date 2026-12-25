import { Node, Sprite, SpriteFrame, UITransform } from 'cc';
import type { IBigMapPlotFootprintBox } from './BigMapBasePresentation';
import { BIGMAP_DOCK_COLORS, BIGMAP_HUD_COLORS, BIGMAP_SKIN_COLORS } from './BigMapTheme';
export { BIGMAP_DOCK_COLORS, BIGMAP_HUD_COLORS, BIGMAP_SKIN_COLORS };

export function requireBigMapTransform(node: Node): UITransform {
    const transform = node.getComponent(UITransform);
    if (!transform) throw new Error(`[BigMap] ${node.name} 缺少 UITransform`);
    return transform;
}

export function fitBigMapSprite(sprite: Sprite, frame: SpriteFrame | null, width: number, x = 0, y = 0): void {
    sprite.spriteFrame = frame;
    sprite.node.active = !!frame;
    if (!frame) return;
    const scale = width / Math.max(1, frame.rect.width);
    sprite.node.setScale(scale, scale, 1);
    sprite.node.setPosition(x - frame.offset.x * scale, y - frame.offset.y * scale, 0);
}

export function fitBigMapPlotIcon(
    sprite: Sprite,
    frame: SpriteFrame | null,
    box: IBigMapPlotFootprintBox | null,
    x: number,
    y: number,
    visualScale: number,
    tileWidth: number,
    tileHeight: number,
): number {
    sprite.spriteFrame = frame;
    sprite.node.active = !!frame;
    if (!frame) return 0;

    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.trim = false;

    const ratio = Math.max(1, frame.rect.width) / Math.max(1, frame.rect.height);
    const scale = Number.isFinite(visualScale) && visualScale > 0 ? visualScale : 1;
    // 视觉缩放只放大绘制：上限取足迹盒（多格建筑）或单格（普通建筑），再乘 scale。
    const maxHeight = (box?.height ?? tileHeight) * scale;
    const maxWidth = (box?.width ?? tileWidth) * scale;
    const height = Math.min(maxHeight, maxWidth / ratio);
    const width = height * ratio;
    requireBigMapTransform(sprite.node).setContentSize(width, height);
    sprite.node.setScale(1, 1, 1);
    sprite.node.setPosition(x, y, 0);
    return height;
}
