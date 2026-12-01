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

/**
 *画一块领地页 HUD 卡：近黑描边 → 深板岩底 → 铜金细线，三层叠出来。
 *
 *为什么手画而不是贴 `hud_player_card` 九宫：
 * · 那张图 没有九宫边（`.meta` 里 border 全 0），是给固定 335×122 用的；我们这一堆面板从
 *   62 高的资源条到 400 高的弹窗都有，SIMPLE 拉伸会把圆角和右上角那块小装饰一起拉糊；
 * · 卡面本身就是「纯色 + 描边」，手画能精确对齐 2px 边和 1px 金线，还省一张贴图。
 *
 *三层与木牌皮肤同构（只是配色换了），所以调用点只改函数名。
 *
 *@param radius 圆角；顶栏给 0（通栏），浮层卡片给 12~14。
 */
export function drawBigMapCardPanel(
    graphics: Graphics,
    width: number,
    height: number,
    radius = 12,
    fill: Color = BIGMAP_HUD_COLORS.card,
): void {
    const r = Math.max(0, Math.min(radius, Math.min(width, height) / 2));
    // inset 只跟「厚度」有关，不能跟圆角挂钩：通栏条是 radius 0，
    //   若写成 `min(2, r)`，圆角 0 就 inset 0 ⇒ 底色盖满整块、描边和金线全没了。
    const maxInset = Math.max(1, Math.floor(Math.min(width, height) / 2) - 1);
    const inset = Math.min(2, maxInset);
    const lineInset = Math.min(4, maxInset);
    graphics.clear();
    //1) 描边：整块铺近黑，露出来的那 2px 就是边框。
    graphics.fillColor = BIGMAP_HUD_COLORS.rim;
    graphics.roundRect(-width / 2, -height / 2, width, height, r);
    graphics.fill();
    //2) 卡面：往里收 2px。
    graphics.fillColor = fill;
    graphics.roundRect(-width / 2 + inset, -height / 2 + inset, width - inset * 2, height - inset * 2, Math.max(0, r - inset));
    graphics.fill();
    //3) 铜金细线：再往里收 2px，1px —— 只提一条亮边，别做成第二道框。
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
