import { _decorator, Button, Color, Label, Node, SpriteFrame } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { loadIconByArtPath } from '../card/CardLineupIcons';
import { loadQualityFrameMap } from '../common/QualityFrameLoader';
import { RedDot } from '../common/RedDot';
import { CacheMgr } from '../cache/CacheMgr';
import type { IFirstRechargeItemInfo } from './FirstRechargeArt';
import { FirstRechargeDayRow } from './FirstRechargeDayRow';
import { firstRechargeRepository, type IFirstRechargeRepository, type IFirstRechargeSnapshot } from './FirstRechargeRepository';
import { FirstRechargeTierTab } from './FirstRechargeTierTab';
import { buttonStateOf, dayStateOf, tierRedDotOf, visibleTierIndexes, type IFirstRechargeTier, FirstRechargeButtonState } from './FirstRechargeTable';
import { FIRST_RECHARGE_TEXTS } from './FirstRechargeTexts';
import { EventMgr } from '../../framework/event/EventMgr';
import { OfferAction, OfferEvent, OfferState, submitOffer, type OfferOutput } from '../main/OfferEvents';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('FirstRechargePage')
export class FirstRechargePage extends PopupBase {
    static prefabPath = 'ui/FirstRecharge/FirstRecharge';

    @property({ type: Label, tooltip: 'UnitName：压名牌上的兵种名（如「兽人民兵」）' })
    unitNameLabel: Label = null!;

    @property({ type: Node, tooltip: 'CloseBtn：右上角关闭按钮（挂 cc.Button）' })
    closeButton: Node = null!;

    @property({ type: Node, tooltip: 'TierBar：档位栏（下面挂 4 个 FirstRechargeTierTab）' })
    tierBar: Node = null!;

    @property({ type: Node, tooltip: 'DayList：天数列表（下面挂 3 个 FirstRechargeDayRow）' })
    dayList: Node = null!;

    @property({ type: Node, tooltip: 'BtnBuy：底部按钮（挂 cc.Button）' })
    buyButton: Node = null!;

    @property({ type: Label, tooltip: 'BtnBuy/Label：按钮文案' })
    buyLabel: Label = null!;

    @property({ type: RedDot, tooltip: 'BtnBuy/RedDot：可领取红点（默认隐藏）' })
    buyRedDot: RedDot = null!;

    @property({ type: Label, tooltip: 'Hint：底板里的副标题，异常时被离线 / 失败提示顶掉' })
    hintLabel: Label = null!;

    @property({ type: Color, tooltip: '提示文字：异常态颜色；正常态取 prefab Label 颜色' })
    hintErrorColor: Color = new Color(226, 88, 74, 255);

    private repo: IFirstRechargeRepository = firstRechargeRepository;

    private buyAction: Button = null!;

    private readonly hintIdleColor = new Color();

    private snapshot: IFirstRechargeSnapshot | null = null;
    private selectedTierId = 0;
    private busy = false;
    private presentRevision = 0;
    private loadRevision = 0;
    private qualityFrames: Map<string, SpriteFrame> | null = null;

    private subtitle = '';

    protected onInit(): void {
        EventMgr.instance.on(OfferEvent.Output, this.onOfferOutput, this);
        this.hintIdleColor.set(this.hintLabel.color);
        this.subtitle = this.hintLabel.string;

        this.buyAction = this.buyButton.getComponent(Button);
        this.closeButton.getComponent(Button).node.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.buyAction.node.on(Button.EventType.CLICK, this.onBuyClick, this);

        for (const tab of this.tierTabs) {
            tab.node.on(Button.EventType.CLICK, this.onTierTabClick, this);
        }
    }

    protected async onOpen(): Promise<void> {
        this.busy = false;
        this.selectedTierId = 0;
        this.setHint('');
        CacheMgr.instance.setEventUpdate('CmdFirstRechargeNew', this, this.onFirstRechargeCacheUpdate);
        await this.repo.refreshFromServer(this);
        if (!this.alive) return;
        await this.reload();
    }

    protected onClose(): void {
        EventMgr.instance.emit(OfferEvent.Close, this);
        CacheMgr.instance.removeEventUpdate('CmdFirstRechargeNew', this, this.onFirstRechargeCacheUpdate);
        this.busy = false;
    }

    onDestroy(): void {
        EventMgr.instance.emit(OfferEvent.Close, this);
        EventMgr.instance.offTarget(this);
        super.onDestroy();
    }

    private readonly onFirstRechargeCacheUpdate = (): void => {
        void this.reload();
    };

    setRepository(repository: IFirstRechargeRepository): void {
        this.repo = repository;
    }

    private async reload(): Promise<void> {
        const revision = ++this.loadRevision;
        const snapshot = await this.repo.load();
        if (!this.alive || revision !== this.loadRevision) return;
        this.snapshot = snapshot;

        const tiers = snapshot.tiers;
        if (tiers.length === 0) {
            this.presentEmpty();
            return;
        }
        const visible = visibleTierIndexes(tiers, snapshot.states);
        const selectedVisible = visible.some((index) => tiers[index].id === this.selectedTierId);
        if (!selectedVisible) {
            this.selectedTierId = visible.length > 0 ? tiers[visible[0]].id : tiers[0].id;
        }
        await this.present();
    }

    private async present(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const tiers = snapshot.tiers;
        const revision = ++this.presentRevision;

        this.presentTabs(tiers, snapshot);

        const tier = this.selectedTier(tiers);
        if (!tier) {
            this.presentEmpty();
            return;
        }

        const [qualityFrames, frames] = await Promise.all([
            this.loadQualityFrames(),
            this.loadIconFrames(tier, snapshot.items),
        ]);
        if (!this.alive || revision !== this.presentRevision) return;

        const state = snapshot.states.get(tier.id);
        const rows = this.dayRows;
        for (let index = 0; index < rows.length; index++) {
            const day = index + 1;
            const rewards = tier.days[index] ?? [];
            if (rewards.length === 0) {
                rows[index].hide();
                continue;
            }
            rows[index].node.active = true;
            rows[index].render({
                day,
                state: dayStateOf(state, day, snapshot.now),
                rewards,
                items: snapshot.items,
                iconFrames: frames,
                qualityFrames,
            });
        }

        this.presentHeadline(tier, snapshot);
        this.presentBuyButton(tier, snapshot);
    }

    private presentHeadline(tier: IFirstRechargeTier, snapshot: IFirstRechargeSnapshot): void {
        const resId = tier.days[0]?.[0]?.resId ?? 0;
        const name = snapshot.items.get(resId)?.name ?? '';
        if (name.length === 0) return;
        this.unitNameLabel.string = name;
        const texts = FIRST_RECHARGE_TEXTS;
        this.subtitle = `${texts.gainPrefix}${name}${texts.gainSuffix}`;
        this.setHint('');
    }

    private presentTabs(tiers: readonly IFirstRechargeTier[], snapshot: IFirstRechargeSnapshot): void {
        const visible = visibleTierIndexes(tiers, snapshot.states);
        const tabs = this.tierTabs;
        for (let index = 0; index < tabs.length; index++) {
            const tier = tiers[index];
            if (!tier || !visible.includes(index)) {
                tabs[index].hide();
                continue;
            }
            tabs[index].node.active = true;
            tabs[index].render(
                this.priceText(tier),
                tier.id === this.selectedTierId,
                tier.id === this.selectedTierId ? 0 : tierRedDotOf(snapshot.states.get(tier.id), snapshot.now),
            );
        }
    }

    private presentBuyButton(tier: IFirstRechargeTier, snapshot: IFirstRechargeSnapshot): void {
        const texts = FIRST_RECHARGE_TEXTS;
        const state = buttonStateOf(snapshot.states.get(tier.id), snapshot.now);
        if (state === FirstRechargeButtonState.Buy) {
            this.buyLabel.string = this.priceText(tier);
        } else {
            this.buyLabel.string = state === FirstRechargeButtonState.Claim ? texts.claim : texts.taken;
        }
        this.buyRedDot.setRedDot(state === FirstRechargeButtonState.Claim);
        this.buyAction.interactable = state !== FirstRechargeButtonState.Taken && !this.busy;
    }

    private presentEmpty(): void {
        for (const tab of this.tierTabs) tab.hide();
        for (const row of this.dayRows) row.hide();
        this.buyRedDot.setRedDot(0);
        this.buyAction.interactable = false;
        this.buyLabel.string = FIRST_RECHARGE_TEXTS.buyPrefix;
        this.setHint(FIRST_RECHARGE_TEXTS.empty, true);
    }

    private onTierTabClick(button?: Button): void {
        const node = button?.node;
        if (!node) return;
        const tab = this.tierTabs.find(item => item.node === node);
        if (tab) this.onTierClick(tab);
    }

    private onTierClick(tab: FirstRechargeTierTab): void {
        if (this.busy) return;
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const index = this.tierTabs.indexOf(tab);
        const tier = snapshot.tiers[index];
        if (!tier || tier.id === this.selectedTierId) return;
        this.selectedTierId = tier.id;
        void this.present();
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private onBuyClick(): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const tier = this.selectedTier(snapshot.tiers);
        if (tier) submitOffer(this, {
            kind: OfferAction.First, id: tier.id, rmb: tier.rmb, now: snapshot.now, state: snapshot.states.get(tier.id),
        });
    }

    private async onOfferOutput({ owner, status: result }: OfferOutput): Promise<void> {
        if (owner !== this || !this.alive) return;
        const texts = FIRST_RECHARGE_TEXTS;
        if (result === OfferState.Taken) return this.setHint(texts.taken);
        this.busy = result === OfferState.Started;
        if (this.busy) {
            this.buyAction.interactable = false;
            this.setHint('');
            return;
        }
        if (result === NetRequestStatus.Offline || result === NetRequestStatus.Failed) {
            await this.present();
            if (!this.alive) return;
            this.setHint(result === NetRequestStatus.Offline ? texts.offline : texts.failed, true);
            return;
        }
        await this.reload();
    }

    private selectedTier(tiers: readonly IFirstRechargeTier[]): IFirstRechargeTier | undefined {
        return tiers.find((tier) => tier.id === this.selectedTierId) ?? tiers[0];
    }

    private priceText(tier: IFirstRechargeTier): string {
        return `${FIRST_RECHARGE_TEXTS.buyPrefix}${tier.price}`;
    }

    private get tierTabs(): FirstRechargeTierTab[] {
        return this.tierBar.getComponentsInChildren(FirstRechargeTierTab)
            .slice()
            .sort((a, b) => a.node.position.x - b.node.position.x);
    }

    private get dayRows(): FirstRechargeDayRow[] {
        return this.dayList.getComponentsInChildren(FirstRechargeDayRow)
            .slice()
            .sort((a, b) => a.node.position.x - b.node.position.x);
    }

    private async loadIconFrames(
        tier: IFirstRechargeTier,
        items: ReadonlyMap<number, IFirstRechargeItemInfo>,
    ): Promise<Map<number, SpriteFrame>> {
        const frames = new Map<number, SpriteFrame>();
        const wanted = new Map<number, string>();
        for (const rewards of tier.days) {
            for (const reward of rewards) {
                if (wanted.has(reward.resId)) continue;
                const iconPath = items.get(reward.resId)?.icon;
                if (iconPath) wanted.set(reward.resId, iconPath);
            }
        }

        await Promise.all(Array.from(wanted.entries()).map(async ([resId, iconPath]) => {
            const frame = await loadIconByArtPath(iconPath);
            if (frame) frames.set(resId, frame);
        }));
        return frames;
    }

    private async loadQualityFrames(): Promise<Map<string, SpriteFrame>> {
        const cached = this.qualityFrames;
        if (cached) return cached;
        const frames = await loadQualityFrameMap();
        this.qualityFrames = frames;
        return frames;
    }

    private setHint(text: string, error: boolean = false): void {
        this.hintLabel.string = text.length > 0 ? text : this.subtitle;
        this.hintLabel.color = error ? this.hintErrorColor : this.hintIdleColor;
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
