import { _decorator, Component, Label, Node, SpriteFrame } from 'cc';
import { GiftLingYuCard } from './GiftLingYuCard';

const { ccclass, property } = _decorator;

export interface IGiftLingYuCardView {
    readonly id: number;
    readonly title: string;
    readonly coin: string;
    readonly price: string;
    readonly firstBuy: boolean;
    readonly iconFrame: SpriteFrame | null;
    readonly buttonFrame: SpriteFrame | null;
}

export interface IGiftLingYuPresentData {
    readonly cards: readonly IGiftLingYuCardView[];
    readonly bannerText: string;
}

@ccclass('GiftLingYuView')
export class GiftLingYuView extends Component {
    @property({ type: Node, tooltip: 'CardBar：档位卡容器（预摆 6 个 GiftLingYuCard）' })
    cardBar: Node = null!;

    @property({ type: Label, tooltip: 'Banner：顶部条文案' })
    bannerLabel: Label = null!;

    onPay: ((id: number) => void) | null = null;

    private cardViews: IGiftLingYuCardView[] = [];

    protected onLoad(): void {
        const cards = this.cards;
        for (let index = 0; index < cards.length; index++) {
            cards[index].bind(index, (clicked) => this.emitPay(clicked));
        }
    }

    present(data: IGiftLingYuPresentData): void {
        this.cardViews = Array.from(data.cards);
        this.bannerLabel.string = data.bannerText;

        const cards = this.cards;
        for (let index = 0; index < cards.length; index++) {
            const view = this.cardViews[index];
            if (!view) {
                cards[index].node.active = false;
                continue;
            }
            cards[index].node.active = true;
            cards[index].render(
                view.title,
                view.coin,
                view.price,
                view.firstBuy,
                view.iconFrame,
                view.buttonFrame,
            );
        }
    }

    private emitPay(index: number): void {
        const view = this.cardViews[index];
        if (!view) return;
        this.onPay?.(view.id);
    }

    private get cards(): GiftLingYuCard[] {
        return this.cardBar.getComponentsInChildren(GiftLingYuCard)
            .sort((a, b) => (b.node.position.y - a.node.position.y)
                || (a.node.position.x - b.node.position.x));
    }
}
