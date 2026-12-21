import { Color, Node, Sprite, UITransform } from 'cc';
import { getSharedWhiteFrame } from '../../common/CommonPrimitiveFrames';
import type { ZCBossHpBarSlot, ZCDefenceHpBarsLayout } from './ZCHudBossPanel';

/** 首领大血条的填充区尺寸（`ZCBossPanel.prefab` 的 `Bar/Fill`：363×21）。*/
export const ZC_BOSS_HP_BAR_WIDTH = 363;
export const ZC_BOSS_HP_BAR_HEIGHT = 21;

/**
 * 多条血的配色（用户口径：红 / 橙 / 紫 3 种，相邻不同色、最底下一条一定红）。
 * 第 0 条是 prefab 自带的 `Fill`（红色原图），所以这里的红与 `progress_01.png` 的中心色一致。
 */
export const ZC_BOSS_HP_BAR_COLORS: readonly Color[] = Object.freeze([
    Object.freeze(new Color(252, 63, 67, 255)),
    Object.freeze(new Color(255, 146, 48, 255)),
    Object.freeze(new Color(168, 92, 255, 255)),
]);

/**
 * 首领条的多层血条渲染：`Bar/Fill`（prefab 红条）当最底下一条，上面按剩余条数补白底 Sprite 并染色。
 *
 * 条数 / 每条血量 / 最高一条的完成度由 `ZCHudBossPanel` 的纯函数算好传进来（这里只按几何落节点）：
 * - 第 i 条（从下往上，0 起）颜色 = `ZC_BOSS_HP_BAR_COLORS[i % 3]` ⇒ 最底下恒红、相邻恒不同色；
 * - 最底下一条占固定槽位、满条；只有只剩它一条时才按当前血量缩短（红条最后才被打空）；
 * - 最高一条按 `topRatio` 从左往右收短，打空后消失，下一条成为新的最高条。
 */
export class ZCBossHpBars {
    /** 额外血条节点池（下标 = 条号 - 1）；`Fill` 永远承担第 0 条。*/
    private readonly extraStrips: Array<{ node: Node; sprite: Sprite; transform: UITransform }> = [];

    render(fill: Sprite, layout: Readonly<ZCDefenceHpBarsLayout>, slot: Readonly<ZCBossHpBarSlot>): void {
        const fillNode = fill.node;
        const parent = fillNode ? fillNode.parent : null;
        if (!fillNode || !parent) return;

        if (layout.totalBars <= 0) {
            fill.fillRange = 0;
            this.hideExtraFrom(0);
            return;
        }

        const stripHeight = slot.stripHeight;
        const bottomRatio = layout.remainingBars <= 0
            ? 0
            : layout.remainingBars === 1 ? layout.topRatio : 1;
        fill.fillRange = bottomRatio;
        const fillTransform = fillNode.getComponent(UITransform);
        if (fillTransform) fillTransform.setContentSize(ZC_BOSS_HP_BAR_WIDTH, stripHeight);
        fillNode.setPosition(0, -ZC_BOSS_HP_BAR_HEIGHT / 2 + slot.slotHeight / 2, 0);

        for (let index = 1; index < layout.remainingBars; index += 1) {
            const strip = this.ensureExtraStrip(parent, index);
            const ratio = index === layout.remainingBars - 1
                ? Math.max(0, Math.min(1, layout.topRatio)) : 1;
            const width = ZC_BOSS_HP_BAR_WIDTH * ratio;
            strip.sprite.enabled = true;
            strip.sprite.color = ZC_BOSS_HP_BAR_COLORS[index % ZC_BOSS_HP_BAR_COLORS.length];
            strip.transform.setContentSize(width, stripHeight);
            strip.node.setPosition(
                -ZC_BOSS_HP_BAR_WIDTH / 2 + width / 2,
                -ZC_BOSS_HP_BAR_HEIGHT / 2 + (index + 0.5) * slot.slotHeight,
                0,
            );
            strip.node.active = true;
        }
        this.hideExtraFrom(Math.max(0, layout.remainingBars - 1));
    }

    private hideExtraFrom(firstHidden: number): void {
        for (let index = firstHidden; index < this.extraStrips.length; index += 1) {
            const strip = this.extraStrips[index];
            strip.sprite.enabled = false;
            strip.node.active = false;
        }
    }

    private ensureExtraStrip(parent: Node, index: number): { node: Node; sprite: Sprite; transform: UITransform } {
        const poolIndex = index - 1;
        const existing = this.extraStrips[poolIndex];
        if (existing && existing.node.isValid === true && existing.node.parent === parent) return existing;

        const node = new Node(`ZCBossHpBar_${index}`);
        node.layer = parent.layer;
        const transform = node.addComponent(UITransform);
        transform.setContentSize(1, 1);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        sprite.spriteFrame = getSharedWhiteFrame();
        sprite.color = ZC_BOSS_HP_BAR_COLORS[index % ZC_BOSS_HP_BAR_COLORS.length];
        node.setParent(parent);
        const hpText = parent.getChildByName('HpText');
        if (hpText) node.setSiblingIndex(hpText.getSiblingIndex());

        const created = { node, sprite, transform };
        this.extraStrips[poolIndex] = created;
        return created;
    }
}
