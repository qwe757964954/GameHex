import { Node, Sprite, SpriteFrame, UITransform } from 'cc';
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
