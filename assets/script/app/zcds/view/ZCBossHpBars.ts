import { Node, Sprite, UITransform } from 'cc';
import { ZC_BOSS_HP_BAR_COLORS } from './ZCTheme';
import { getSharedWhiteFrame } from '../../common/CommonPrimitiveFrames';
import type { ZCDefenceHpBarsLayout } from './ZCHudBossPanel';

/** 首领大血条的填充区尺寸（`ZCBossPanel.prefab` 的 `Bar/Fill`：363×21）。*/
export const ZC_BOSS_HP_BAR_WIDTH = 363;
export const ZC_BOSS_HP_BAR_HEIGHT = 21;

/**
 * 多条血的配色（红 / 橙 / 紫 3 种，相邻不同色、最底下一条一定红）。
 * 第 0 条是 prefab 自带的 `Fill`（红色原图），所以这里的红与 `progress_01.png` 的中心色一致。
 */
export { ZC_BOSS_HP_BAR_COLORS };

/**
 * 首领条的多层血条渲染（2026-12-21 改为「重叠」：所有条都占同一块 363×21，不切竖槽）。
 *
 * - 每条都是整块 363×21、同一个中心，按层号从下往上叠（第 0 条是 prefab 自带 `Fill`，红）；
 * - 第 i 条颜色 = `ZC_BOSS_HP_BAR_COLORS[i % 3]` ⇒ 最底下恒红、相邻恒不同色；
 * - 除最高条外每条满宽；最高条按 `topRatio` 从左往右收短，右缘露出来的就是下面一条的颜色；
 * - 打空后最高条隐藏，下一条顶上；只剩红条一条时才由红条按当前血量缩。
 */
export class ZCBossHpBars {
    /** 额外血条节点池（下标 = 条号 - 1）；`Fill` 永远承担第 0 条。*/
    private readonly extraStrips: Array<{ node: Node; sprite: Sprite; transform: UITransform }> = [];

    render(fill: Sprite, layout: Readonly<ZCDefenceHpBarsLayout>): void {
        const fillNode = fill.node;
        const parent = fillNode ? fillNode.parent : null;
        if (!fillNode || !parent) return;

        const fillTransform = fillNode.getComponent(UITransform);
        if (fillTransform) fillTransform.setContentSize(ZC_BOSS_HP_BAR_WIDTH, ZC_BOSS_HP_BAR_HEIGHT);
        fillNode.setPosition(0, 0, 0);

        if (layout.totalBars <= 0 || layout.remainingBars <= 0) {
            fill.fillRange = 0;
            this.hideExtraFrom(0);
            return;
        }

        const bottomRatio = layout.remainingBars === 1
            ? Math.max(0, Math.min(1, layout.topRatio))
            : 1;
        fill.fillRange = bottomRatio;

        for (let index = 1; index < layout.remainingBars; index += 1) {
            const strip = this.ensureExtraStrip(parent, index);
            const ratio = index === layout.remainingBars - 1
                ? Math.max(0, Math.min(1, layout.topRatio)) : 1;
            const width = ZC_BOSS_HP_BAR_WIDTH * ratio;
            strip.sprite.enabled = true;
            strip.sprite.color = ZC_BOSS_HP_BAR_COLORS[index % ZC_BOSS_HP_BAR_COLORS.length];
            strip.transform.setContentSize(width, ZC_BOSS_HP_BAR_HEIGHT);
            strip.node.setPosition(-ZC_BOSS_HP_BAR_WIDTH / 2 + width / 2, 0, 0);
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
