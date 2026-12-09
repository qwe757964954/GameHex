import { _decorator, Component, Label, Sprite, type SpriteFrame } from 'cc';
import { ROLE_THEME_COLORS } from './RoleTheme';

const { ccclass, property } = _decorator;

/**
 * 数字配色：纸底上「够」用墨色、「不够」用警示红（与 `EquipEvolveCostItem` 同一口径）。
 *
 * 不要改回「深棕 + 近黑描边」：详情卡是米色纸底，2px 描边会把 19px 的数字糊成黑块。
 */
const ENOUGH_COLOR = ROLE_THEME_COLORS.equipInk;
const LACK_COLOR = ROLE_THEME_COLORS.costLack;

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
        const color = enough ? ENOUGH_COLOR : LACK_COLOR;
        this.ownedLabel.string = String(owned);
        this.ownedLabel.color = color;
        this.needLabel.string = `/${need}`;
        this.needLabel.color = color;
    }
}
