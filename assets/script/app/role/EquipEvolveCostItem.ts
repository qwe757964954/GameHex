import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import { formatResourceAmount } from '../../core/math/CompactNumber';
import { ROLE_THEME_COLORS } from './RoleTheme';
import type { IRoleEquipCostFact } from './RoleTypes';

const { ccclass, property } = _decorator;

const ENOUGH_COLOR = ROLE_THEME_COLORS.costEnough;
const LACK_COLOR = ROLE_THEME_COLORS.costLack;

@ccclass('EquipEvolveCostItem')
export class EquipEvolveCostItem extends Component {
    @property({ type: Sprite, tooltip: '消耗物品图标' })
    iconSprite: Sprite = null!;

    @property({ type: Label, tooltip: '消耗数量标签' })
    costLabel: Label = null!;

    setCost(fact: IRoleEquipCostFact, iconFrame?: SpriteFrame | null): void {
        this.node.active = true;
        this.costLabel.string = `${formatResourceAmount(fact.owned)}/${formatResourceAmount(fact.need)}`;
        this.costLabel.color = fact.owned >= fact.need ? ENOUGH_COLOR : LACK_COLOR;
        if (iconFrame) {
            this.iconSprite.spriteFrame = iconFrame;
            this.iconSprite.node.active = true;
        } else {
            this.iconSprite.node.active = false;
        }
    }
}
