import { _decorator, Component, Label } from 'cc';

import { EventMgr } from '../../framework/event/EventMgr';
import { countItem } from '../card/ItemBag';
import { CacheMgr } from '../net/CacheMgr';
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

/**
 * 商城分段页根脚本，5 个分段 prefab（StoreGemBox / StoreLevelGift / StoreGold /
 * StoreSilver / StoreGoods）共用。
 *
 * 职责只剩两条：按 `STORE_SECTIONS` 写段标题；把段表交给每张卡（卡自己持有零件引用与点击）。
 * 卡片的引用与按钮都在各自的 item 组件上绑（`StoreChestCard` / `StoreGiftCard` /
 * `StoreGoldCard` / `StoreSilverCard` / `StoreGoodsCard`），本脚本**不按节点名查任何节点** ——
 * 想改版面就改 prefab 的绑定，不用动代码。
 *
 * 只绑当前段用得到的那组：`gemCards` 只出现在宝箱段，`giftCard` 只出现在关卡礼包段，
 * 其余三段的 `goldCards` / `silverCards` / `goodsCards` 同理；没绑的数组是空数组，
 * 单选引用（`giftCard`）由 `sectionKey` 决定要不要碰。
 *
 * gem 段的「拥有」按固定钥匙类型判断，「消耗」按实际扣费显示；两者都随背包和钱包刷新。
 * 点击意图经 `intent` 直接发到 `StoreEvent.Action`，由商城控制器统一处理。
 * 5 个分段由外壳一次性实例化，不做虚拟化。
 */
@ccclass('StoreSectionPage')
export class StoreSectionPage extends Component {
    @property({ type: Label, tooltip: 'Title：段标题' })
    titleLabel: Label = null!;

    /** 字符串键与 STORE_SECTIONS 的 key 一一对应；prefab 里存数字枚举容易跨版本错位。 */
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

    /** 本段配置；`onLoad` 里由 `storeSectionOf` 校验并写入，之后只读。 */
    private config: IStoreSection = null!;

    onLoad(): void {
        // 段键与段配置是构建期就定死的一一对应（D4 用例锁了 5 个 prefab 的取值）：
        // 这里收窄一次、配错当场抛，不再每次 `find` 一遍再返回 `| null` 加一层降级分支。
        this.config = storeSectionOf(this.sectionKey);
        this.attachCards();
        this.titleLabel.string = this.config.title;
        this.refresh();
        // 宝箱段的拥有数量和消耗货币都依赖背包与钱包缓存；其余段来自静态表，不需要订阅。
        if (this.config.key === StoreSectionKey.Gem) {
            CacheMgr.instance.setEventUpdate('CmdItem', this, this.onChestWalletChanged);
            CacheMgr.instance.setEventUpdate('CmdRole', this, this.onChestWalletChanged);
        }
    }

    onDestroy(): void {
        CacheMgr.instance.removeEventCaller('CmdItem', this);
        CacheMgr.instance.removeEventCaller('CmdRole', this);
    }

    /**
     * 卡片点击统一走这里。
     *
     * 分段 prefab 是**嵌套实例**，不能反向引用父预制体里的 `StorePage`（编辑器不支持这种引用），
     * 所以段页直接通过 `StoreEvent.Action` 派发意图给控制器，
     * 段页因此不需要沿父链 `getComponent(StorePage)`。
     */
    intent(kind: StoreActionKind, context: IStoreActionContext): void {
        EventMgr.instance.emit(StoreEvent.Action, { kind, context } satisfies IStoreActionEvent);
    }

    /** 把 this 注入每张卡；只有本段绑了的那组会被遍历到。 */
    private attachCards(): void {
        for (const card of this.gemCards) card.attachPage(this);
        for (const card of this.goldCards) card.attachPage(this);
        for (const card of this.silverCards) card.attachPage(this);
        for (const card of this.goodsCards) card.attachPage(this);
        if (this.config.key === StoreSectionKey.Gift) this.giftCard.attachPage(this);
    }

    /** 背包或钱包变化后重刷宝箱段。 */
    private readonly onChestWalletChanged = (): void => {
        if (this.config.key !== StoreSectionKey.Gem) return;
        this.refreshGem();
    };

    /** 按段键回填图标和文案。 */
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

    /**
     * 消耗条按实际扣费显示：钥匙够就用本档钥匙，不够就退到备选货币。
     * 与拥有条相反，这里必须用兜底后的价格类型。
     */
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
