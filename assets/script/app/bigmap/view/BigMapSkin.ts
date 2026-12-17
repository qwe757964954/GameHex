import { Color, Graphics, Node, Sprite, SpriteFrame, UITransform } from 'cc';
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

export function drawBigMapCardPanel(
    graphics: Graphics,
    width: number,
    height: number,
    radius = 12,
    fill: Color = BIGMAP_HUD_COLORS.card,
): void {
    const r = Math.max(0, Math.min(radius, Math.min(width, height) / 2));

    const maxInset = Math.max(1, Math.floor(Math.min(width, height) / 2) - 1);
    const inset = Math.min(2, maxInset);
    const lineInset = Math.min(4, maxInset);
    graphics.clear();

    graphics.fillColor = BIGMAP_HUD_COLORS.rim;
    graphics.roundRect(-width / 2, -height / 2, width, height, r);
    graphics.fill();

    graphics.fillColor = fill;
    graphics.roundRect(-width / 2 + inset, -height / 2 + inset, width - inset * 2, height - inset * 2, Math.max(0, r - inset));
    graphics.fill();

    if (width - lineInset * 2 > 0 && height - lineInset * 2 > 0) {
        graphics.strokeColor = BIGMAP_HUD_COLORS.line;
        graphics.lineWidth = 1;
        graphics.roundRect(
            -width / 2 + lineInset, -height / 2 + lineInset,
            width - lineInset * 2, height - lineInset * 2, Math.max(0, r - lineInset),
        );
        graphics.stroke();
    }
}
