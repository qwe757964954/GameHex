import { _decorator, Button, Component, instantiate, Label, Node, Prefab } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { RedDot } from '../common/RedDot';
import { RewardItemView } from '../common/RewardItemView';
import { FundEvent } from './FundEvents';
import type { IFundCell, IFundRow } from './FundModel';

const { ccclass, property } = _decorator;

@ccclass('FundRow')
export class FundRow extends Component {
    @property(Prefab) rewardPrefab: Prefab = null!;
    @property([Node]) holders: Node[] = [];
    @property([Button]) actions: Button[] = [];
    @property([Node]) locks: Node[] = [];
    @property([Node]) checks: Node[] = [];

    /** 两格红点都是 `ui/common/RedDot.prefab` 的嵌套实例 ⇒ 绑实例根节点，组件运行时取。 */
    @property([Node]) dots: Node[] = [];
    @property(Label) milestone: Label = null!;
    @property(Node) reached: Node = null!;
    @property(Node) chapter: Node = null!;
    @property(Label) tier: Label = null!;
    @property(Label) cost: Label = null!;

    private readonly items: RewardItemView[] = [];
    private row: IFundRow | null = null;
    private canBuy = false;

    protected onLoad(): void {
        for (const action of this.actions) action.node.on(Button.EventType.CLICK, this.click, this);
    }

    render(row: IFundRow, canBuy: boolean, busy: boolean): void {
        this.row = row;
        this.canBuy = canBuy;
        this.milestone.string = row.milestone;
        this.reached.active = !!row.free && !row.free.locked;
        this.chapter.active = !row.free;
        this.tier.string = row.tier;
        this.cost.string = row.cost;
        this.renderCell(0, row.free, busy);
        this.renderCell(1, row.reward, busy);
    }

    private renderCell(index: number, cell: IFundCell | null, busy: boolean): void {
        this.holders[index].active = !!cell;
        this.locks[index].active = !!cell?.locked;
        this.checks[index].active = !!cell?.taken;
        // 红点走共用组件（`ui/common/RedDot.prefab`，普通红点 = spine「红点闪闪」）：只翻根节点会「根开着、子里全灭」。
        this.dots[index].getComponent(RedDot).setRedDot(!!cell?.claimable);
        // 可领或可购买时由上层按钮接管，其他状态保留公共奖励格的物品详情。
        this.actions[index].node.active = !busy && !!cell && (cell.canTake || (index === 1 && this.canBuy));
        if (!cell) return;
        if (!this.items[index]) {
            const item = instantiate(this.rewardPrefab);
            item.setParent(this.holders[index]);
            this.items[index] = item.getComponent(RewardItemView);
        }
        this.items[index].render(cell);
    }

    private click(button: Button): void {
        const row = this.row;
        if (!row) return;
        const cell = button === this.actions[0] ? row.free : row.reward;
        if (cell?.canTake) EventMgr.instance.emit(FundEvent.Claim, cell);
        else if (this.canBuy) EventMgr.instance.emit(FundEvent.Buy);
    }
}
