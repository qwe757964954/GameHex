import { _decorator, Component, Label, Sprite, type SpriteFrame } from 'cc';
import { ROLE_THEME_COLORS } from './RoleTheme';

const { ccclass, property } = _decorator;

@ccclass('MilitiaTalentCostItem')
export class MilitiaTalentCostItem extends Component {
    @property({ type: Sprite, tooltip: '消耗图标' })
    private icon: Sprite = null!;

    @property({ type: Label, tooltip: '持有数量' })
    private ownedLabel: Label = null!;

    @property({ type: Label, tooltip: '需要数量' })
    private needLabel: Label = null!;

    /**
     * 铺一行「持有/需要」。
     *
     * @param frame  图标（`null` = 留空，图还在异步加载）
     * @param owned  持有数量
     * @param need   需要数量
     * @param enough 够不够（决定数字配色；由详情数据给出，不在这里重算）
     */
    render(frame: SpriteFrame | null, owned: number, need: number, enough: boolean): void {
        this.icon.spriteFrame = frame;
        this.ownedLabel.string = String(owned);
        this.ownedLabel.color = enough ? ROLE_THEME_COLORS.costEnough : ROLE_THEME_COLORS.costLack;
        this.needLabel.string = `/${need}`;
    }
}
