import { _decorator, Component, Label } from 'cc';

import { EventMgr } from '../../framework/event/EventMgr';
import { countItem } from '../card/ItemBag';
import { CacheMgr } from '../cache/CacheMgr';
import { StoreActionKind, type IStoreActionContext } from './StoreActions';
import { StoreChestCard } from './StoreChestCard';
import { resolveDrawCost } from './StoreCostTable';
import { StoreEvent, type IStoreActionEvent } from './StoreEvents';
import { StoreGiftCard } from './StoreGiftCard';
import { StoreGoldCard } from './StoreGoldCard';
import { StoreGoodsCard } from './StoreGoodsCard';
import { storeRepository } from './StoreRepository';
import { STORE_CHEST_ROWS, STORE_COIN_ICON, STORE_GIFT_ROW, STORE_GOLD_ROWS, STORE_GOODS_ROWS, STORE_SILVER_ROWS } from './StoreShopTable';
import { StoreSilverCard } from './StoreSilverCard';
import { storeSectionOf, type IStoreSection, StoreSectionKey } from './StoreTable';

const { ccclass, property } = _decorator;

@ccclass('StoreSectionPage')
export class StoreSectionPage extends Component {
    @property({ type: Label, tooltip: 'Title：段标题' })
    titleLabel: Label = null!;

    @property({ tooltip: '段键：gem / gift / gold / silver / goods' })
    sectionKey = '';

    @property({ type: [StoreChestCard], tooltip: 'List/Card0..n（只宝石宝箱段绑）' })
    gemCards: StoreChestCard[] = [];

    @property({ type: StoreGiftCard, tooltip: 'List/Card（只关卡礼包段绑）' })
    giftCard: StoreGiftCard = null!;

    @property({ type: [StoreGoldCard], tooltip: 'List/Card0..5（只金币段绑）' })
    goldCards: StoreGoldCard[] = [];

    @property({ type: [StoreSilverCard], tooltip: 'List/Card0..3（只银币段绑）' })
    silverCards: StoreSilverCard[] = [];

    @property({ type: [StoreGoodsCard], tooltip: 'List/Card0..6（只黑市宝物段绑）' })
    goodsCards: StoreGoodsCard[] = [];

    private config: IStoreSection = null!;

    onLoad(): void {
        this.config = storeSectionOf(this.sectionKey);
        this.attachCards();
        this.titleLabel.string = this.config.title;
        this.refresh();
        if (this.config.key === StoreSectionKey.Gem) {
            CacheMgr.instance.setEventUpdate('CmdItem', this, this.onChestWalletChanged);
            CacheMgr.instance.setEventUpdate('CmdRole', this, this.onChestWalletChanged);
        }
    }

    onDestroy(): void {
        CacheMgr.instance.removeEventCaller('CmdItem', this);
        CacheMgr.instance.removeEventCaller('CmdRole', this);
    }

    intent(kind: StoreActionKind, context: IStoreActionContext): void {
        EventMgr.instance.emit(StoreEvent.Action, { kind, context } satisfies IStoreActionEvent);
    }

    private attachCards(): void {
        for (const card of this.gemCards) card.attachPage(this);
        for (const card of this.goldCards) card.attachPage(this);
        for (const card of this.silverCards) card.attachPage(this);
        for (const card of this.goodsCards) card.attachPage(this);
        if (this.config.key === StoreSectionKey.Gift) this.giftCard.attachPage(this);
    }

    private readonly onChestWalletChanged = (): void => {
        if (this.config.key !== StoreSectionKey.Gem) return;
        this.refreshGem();
    };

    refresh(): void {
        switch (this.config.key) {
            case StoreSectionKey.Gem: this.refreshGem(); break;
            case StoreSectionKey.Gift: this.refreshGift(); break;
            case StoreSectionKey.Gold: this.refreshGold(); break;
            case StoreSectionKey.Silver: this.refreshSilver(); break;
            case StoreSectionKey.Goods: this.refreshGoods(); break;
            default: break;
        }
    }

    private refreshGem(): void {
        STORE_CHEST_ROWS.forEach((row, i) => {
            const card = this.gemCards[i];
            card.render(row, i);
            card.renderOwn(countItem(row.keyResId));
        });
        void this.refreshBoxCost();
    }

    private async refreshBoxCost(): Promise<void> {
        for (let i = 0; i < STORE_CHEST_ROWS.length; i += 1) {
            const row = STORE_CHEST_ROWS[i];
            const box = await storeRepository.readGemBox(i + 1);
            if (!box || !this.isValid) return;

            const held = new Map<number, number>();
            for (const resId of [box.priceType, box.priceType3]) {
                if (resId <= 0 || held.has(resId)) continue;
                held.set(resId, await storeRepository.held(resId));
            }
            const heldOf = (resId: number): number => held.get(resId) ?? 0;
            if (!this.isValid) return;

            const card = this.gemCards[i];
            const once = resolveDrawCost(box, heldOf, false);
            card.renderCost(false, once.resId === row.keyResId ? row.keyIcon : STORE_COIN_ICON, String(once.number));
            const ten = resolveDrawCost(box, heldOf, true);
            card.renderCost(true, ten.resId === row.keyResId ? row.keyIcon : STORE_COIN_ICON, String(ten.number));
        }
    }

    private refreshGift(): void {
        this.giftCard.render(STORE_GIFT_ROW);
    }

    private refreshGold(): void {
        STORE_GOLD_ROWS.forEach((row, i) => this.goldCards[i].render(row, i));
    }

    private refreshSilver(): void {
        STORE_SILVER_ROWS.forEach((row, i) => this.silverCards[i].render(row, i));
    }

    private refreshGoods(): void {
        STORE_GOODS_ROWS.forEach((row, i) => this.goodsCards[i].render(row, i));
    }
}
