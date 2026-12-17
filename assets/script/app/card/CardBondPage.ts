import { _decorator, instantiate, Label, Layout, Node, Prefab, ScrollView, Sprite, UITransform } from 'cc';
import { PopupBase, type PopupOpenContext } from '../../framework/ui/PopupBase';
import { cardArtProvider } from './CardArtProvider';
import { CardBondCard } from './CardBondCard';
import type { ICardBondDetail } from './CardLineupEvents';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import { CARD_THEME_COLORS } from './CardTheme';

const { ccclass, property } = _decorator;

@ccclass('CardBondPage')
export class CardBondPage extends PopupBase {
    static prefabPath = 'ui/card/CardBond';

    @property(Sprite) icon: Sprite = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Label) countLabel: Label = null!;
    @property([Label]) tierLabels: Label[] = [];
    @property([Label]) tierStatusLabels: Label[] = [];
    @property([Sprite]) tierBadges: Sprite[] = [];
    @property([Sprite]) tierFills: Sprite[] = [];
    @property([Node]) reachedIcons: Node[] = [];
    @property([Node]) lockedIcons: Node[] = [];
    @property(Layout) cardArea: Layout = null!;
    @property(UITransform) cardBounds: UITransform = null!;
    @property(ScrollView) cardScroll: ScrollView = null!;
    @property(Label) emptyLabel: Label = null!;
    @property(Prefab) cardItem: Prefab = null!;
    private maxColumns = 0;

    protected onInit(): void {
        this.maxColumns = this.cardArea.constraintNum;
        this.emptyLabel.string = CARD_LINEUP_TEXTS.bondEmpty;
    }

    protected onOpen(detail?: ICardBondDetail): void {
        if (!detail) return;
        this.icon.spriteFrame = null;
        this.nameLabel.string = detail.name + CARD_LINEUP_TEXTS.bondTitleSuffix;
        this.countLabel.string = `${CARD_LINEUP_TEXTS.bondOnField}  ${detail.deployed}${CARD_LINEUP_TEXTS.bondCountSeparator}${detail.total}`;
        this.renderTiers(detail);
        this.cardArea.node.destroyAllChildren();
        this.emptyLabel.node.active = detail.cards.length === 0;
    }

    protected async onViewReady(detail: ICardBondDetail | undefined, context: PopupOpenContext): Promise<void> {
        if (!detail) return;
        const count = detail.cards.length;
        if (!count) {
            await this.loadIcon(detail, context);
            return;
        }
        // 先均分行数（5 张排 3+2），再按每行实有卡数分配槽宽，卡面保持原尺寸。
        const grid = this.cardArea;
        const columns = Math.ceil(count / Math.ceil(count / this.maxColumns));
        grid.constraintNum = columns;
        const width = this.cardBounds.width - grid.paddingLeft - grid.paddingRight;
        const cardArt = detail.cards.map(async (item, index) => {
            const node = instantiate(this.cardItem);
            const rowSize = Math.min(columns, count - Math.floor(index / columns) * columns);
            node.getComponent(UITransform).width = (width - (rowSize - 1) * grid.spacingX) / rowSize;
            grid.node.addChild(node);
            const view = node.getComponent(CardBondCard);
            view.render(item);
            const frames = await cardArtProvider.loadLineupCard(item.card, detail.art);
            if (context.cancelled || !view.isValid) return;
            view.setArt(frames);
        });
        this.cardArea.updateLayout();
        this.cardScroll.scrollToTop();
        await Promise.all([this.loadIcon(detail, context), ...cardArt]);
    }

    private async loadIcon(detail: ICardBondDetail, context: PopupOpenContext): Promise<void> {
        const frame = await cardArtProvider.loadBondIcon(detail, detail.art);
        if (context.cancelled || !this.isValid) return;
        this.icon.spriteFrame = frame;
    }

    private renderTiers(detail: ICardBondDetail): void {
        const next = detail.tiers.find((tier) => !tier.reached);
        for (let index = 0; index < this.tierLabels.length; index += 1) {
            const label = this.tierLabels[index];
            const status = this.tierStatusLabels[index];
            const tier = detail.tiers[index];
            const badge = this.tierBadges[index];
            const fill = this.tierFills[index];
            badge.node.active = !!tier;
            label.node.active = !!tier;
            status.node.active = !!tier;
            this.reachedIcons[index].active = tier?.reached === true;
            this.lockedIcons[index].active = !!tier && !tier.reached;
            if (!tier) continue;
            // 左列已经展示出战门槛，仅移除配表中重复的前缀。
            label.string = tier.text.replace(/^出战\d+个[：:]/, '').replace('，', '，\n');
            const progress = tier.reached ? tier.threshold : detail.deployed;
            status.string = `${progress}${CARD_LINEUP_TEXTS.bondCountSeparator}${tier.threshold}`;
            badge.color = tier.reached ? CARD_THEME_COLORS.bondTierReached
                : tier === next ? CARD_THEME_COLORS.bondTierNext : CARD_THEME_COLORS.bondTierLocked;
            fill.fillRange = progress / tier.threshold;
        }
    }
}
