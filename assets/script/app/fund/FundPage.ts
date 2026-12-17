import { _decorator, Button, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { RedDot } from '../common/RedDot';
import { FundEvent } from './FundEvents';
import type { IFundState } from './FundModel';
import { FundRow } from './FundRow';
import { FundTab } from './FundTab';

const { ccclass, property } = _decorator;

@ccclass('FundPage')
export class FundPage extends PopupBase {
    static prefabPath = 'ui/Fund/Fund';

    @property(Button) closeButton: Button = null!;
    @property(Label) description: Label = null!;
    @property(Label) progress: Label = null!;
    @property(VirtualScrollView) tabs: VirtualScrollView = null!;
    @property(VirtualScrollView) list: VirtualScrollView = null!;
    @property(Label) leftTitle: Label = null!;
    @property(Label) middleTitle: Label = null!;
    @property(Label) rightTitle: Label = null!;
    @property(Button) buy: Button = null!;
    @property(Sprite) buySprite: Sprite = null!;
    @property(Label) buyLabel: Label = null!;
    @property(Button) claim: Button = null!;
    @property(Sprite) claimSprite: Sprite = null!;

    /** 一键领取上的红点是 `ui/common/RedDot.prefab` 的嵌套实例 ⇒ 绑实例根节点，组件运行时取。 */
    @property({ type: Node, tooltip: 'RedDot：一键领取的红点实例根节点（ui/common/RedDot.prefab）' })
    claimDot: Node = null!;
    @property(Node) preview: Node = null!;
    @property(Node) chapterArt: Node = null!;

    private state: IFundState | null = null;

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.buy.node.on(Button.EventType.CLICK, this.onBuy, this);
        this.claim.node.on(Button.EventType.CLICK, this.onClaim, this);
        this.tabs.renderItemFn = (node, index) => this.renderTab(node, index);
        this.list.renderItemFn = (node, index) => this.renderRow(node, index);
        EventMgr.instance.on(FundEvent.Render, this.render, this);
    }

    protected onOpen(state: IFundState): void {
        this.render(state);
    }

    protected onClose(): void {
        EventMgr.instance.offTarget(this);
        EventMgr.instance.emit(FundEvent.Close);
    }

    private onBuy(): void {
        EventMgr.instance.emit(FundEvent.Buy);
    }

    private onClaim(): void {
        EventMgr.instance.emit(FundEvent.Claim);
    }

    private render(state: IFundState): void {
        const changed = state.selected.stage !== this.state?.selected.stage;
        this.state = state;
        const chapter = state.selected.stage > 0;
        this.description.string = state.description;
        this.progress.string = state.progress;
        this.leftTitle.string = chapter ? '基金档位' : '免费奖励';
        this.middleTitle.string = chapter ? '通关章节' : '角色等级';
        this.rightTitle.string = chapter ? '奖励预览' : '进阶奖励';
        this.preview.active = chapter;
        this.chapterArt.active = chapter && state.selected.rows.length <= 3;
        this.buy.node.active = !chapter;
        this.buy.interactable = state.canBuy;
        this.buySprite.grayscale = !state.canBuy;
        this.buyLabel.string = state.buyText;
        this.claim.node.active = !chapter;
        this.claim.interactable = !!state.claim;
        this.claimSprite.grayscale = !state.claim;
        this.claimDot.getComponent(RedDot).setRedDot(!!state.hasRedDot && !state.busy);
        this.tabs.refreshList(state.tabs.length);
        this.list.refreshList(state.selected.rows.length);
        if (changed) {
            const target = state.claim ? state.claim.level - 1 : 0;
            this.list.scrollToIndex(Math.max(0, target - 1));
        }
    }

    private renderTab(node: Node, index: number): void {
        const state = this.state;
        if (!state) return;
        const tab = state.tabs[index];
        node.getComponent(FundTab).render(tab, tab.stage === state.selected.stage, !tab.stage && state.hasRedDot);
    }

    private renderRow(node: Node, index: number): void {
        const state = this.state;
        if (!state) return;
        node.getComponent(FundRow).render(state.selected.rows[index], state.canBuy, state.busy);
    }
}
