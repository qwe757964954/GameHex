import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import type { ILeagueDiscountRowView } from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';

const { ccclass, property } = _decorator;

@ccclass('LeagueDiscountRow')
export class LeagueDiscountRow extends Component {
    @property({ type: Label, tooltip: 'lab_who：砍价的成员名（24px）' })
    whoLabel: Label = null!;

    @property({ type: Label, tooltip: 'n43：「砍价」二字（ 静态文本，老端从没赋值）' })
    actionLabel: Label = null!;

    @property({ type: Label, tooltip: 'lab_price：该成员砍掉的额度（24px）' })
    priceLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'icon：货币图标（金币 `图标_幻灵玉`）' })
    icon: Sprite = null!;

    private current: ILeagueDiscountRowView | null = null;

    get view(): ILeagueDiscountRowView | null {
        return this.current;
    }

    render(view: ILeagueDiscountRowView | null, iconFrame: SpriteFrame | null): void {
        this.current = view;

        if (!view) {
            this.hide();
            return;
        }

        this.whoLabel.string = view.name;
        this.priceLabel.string = String(view.value);
        this.actionLabel.string = LEAGUE_TEXTS.discount.rowAction;
        if (iconFrame) this.icon.spriteFrame = iconFrame;
    }

    hide(): void {
        this.current = null;
        this.node.active = false;
    }
}
