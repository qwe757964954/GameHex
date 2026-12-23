import { _decorator, Component, Label, Node, Sprite, UITransform } from 'cc';
import { applyStoreIcon } from './StoreIcon';
import type { IStoreProbabilityRowView } from './StoreProbability';
import { STORE_THEME_COLORS } from './StoreTheme';

const { ccclass, property } = _decorator;

const MYTHIC_QUALITY = 6;
const NAME_WIDTH_WITH_PERCENT = 240;
const NAME_WIDTH_NO_PERCENT = 370;

@ccclass('StoreProbabilityRow')
export class StoreProbabilityRow extends Component {
    @property({ type: Node, tooltip: '稀有度标签容器' })
    tagNode: Node = null!;

    @property({ type: Sprite, tooltip: '稀有度标签描边底' })
    tagBorder: Sprite = null!;

    @property({ type: Sprite, tooltip: '稀有度标签填充底' })
    tagFill: Sprite = null!;

    @property({ type: Label, tooltip: '稀有度标签文字' })
    tagLabel: Label = null!;

    @property({ type: Sprite, tooltip: '左侧物品图标' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: '奖励名称与数量' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: '右侧概率百分比' })
    percentLabel: Label = null!;

    render(row: IStoreProbabilityRowView, requester: { readonly isValid: boolean }): void {
        this.node.active = true;
        const hasTag = row.tag.length > 0;
        this.tagNode.active = hasTag;
        if (hasTag) {
            const mythic = row.quality >= MYTHIC_QUALITY;
            this.tagBorder.color = mythic
                ? STORE_THEME_COLORS.probabilityTagMythicBorder
                : STORE_THEME_COLORS.probabilityTagLegendaryBorder;
            this.tagFill.color = mythic
                ? STORE_THEME_COLORS.probabilityTagMythicFill
                : STORE_THEME_COLORS.probabilityTagLegendaryFill;
            this.tagLabel.string = row.tag;
        }
        this.icon.node.active = !hasTag && row.iconPath.length > 0;
        if (this.icon.node.active) applyStoreIcon(this.icon, row.iconPath, requester);
        this.nameLabel.string = row.nameText;
        this.applyNameWidth(row.showPercent ? NAME_WIDTH_WITH_PERCENT : NAME_WIDTH_NO_PERCENT);
        this.percentLabel.node.active = row.showPercent;
        this.percentLabel.string = row.percentText;
    }

    private applyNameWidth(width: number): void {
        const transform = this.nameLabel.node.getComponent(UITransform);
        if (transform) transform.setContentSize(width, transform.height);
    }
}