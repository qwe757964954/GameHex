import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import { LIMIT_TIME_TEXTS } from './LimitTimeActTexts';

const { ccclass, property } = _decorator;

export interface IRewardSlotView {
    frame: SpriteFrame | null;
    icon: SpriteFrame | null;
}

@ccclass('LimitTimeActItem')
export class LimitTimeActItem extends Component {
    @property({ type: Label, tooltip: 'Name：名字（任务行会拼上进度）' })
    nameLabel: Label = null!;

    @property({ type: Button, tooltip: 'ActionBtn：右侧按钮（前往 / 领取 / 购买）' })
    actionButton: Button = null!;

    @property({ type: Label, tooltip: 'ActionLabel：按钮文字' })
    actionLabel: Label = null!;

    @property({ type: Node, tooltip: 'RewardBar：奖励格容器（子节点是奖励格）' })
    rewardBar: Node = null!;

    @property({ type: Label, tooltip: 'LimitLabel：限购文字（礼包 / 限购行用，任务行置空）' })
    limitLabel: Label = null!;

    @property({ type: Label, tooltip: 'DiscountLabel：折扣文字（礼包 / 限购行用）' })
    discountLabel: Label = null!;

    @property({ type: Label, tooltip: 'PriceLabel：价格文字（礼包 / 限购行用）' })
    priceLabel: Label = null!;

    @property({ type: RedDot, tooltip: 'RedDot：可领取红点（工程通用红点）' })
    redDot: RedDot = null!;

    @property({ type: Node, tooltip: 'TakenStamp：已领取印章（任务行用）' })
    takenStamp: Node = null!;

    private defaultFrames: (SpriteFrame | null)[] | null = null;

    renderTask(opts: {
        title: string;
        phase: 'goto' | 'claimable' | 'taken' | 'undone';
        rewards: readonly IRewardSlotView[];
    }): void {
        this.nameLabel.string = opts.title;
        this.actionLabel.string = opts.phase === 'claimable' ? LIMIT_TIME_TEXTS.taskClaim
            : opts.phase === 'taken' ? LIMIT_TIME_TEXTS.taskTaken
                : opts.phase === 'undone' ? LIMIT_TIME_TEXTS.taskUndone : LIMIT_TIME_TEXTS.taskGoto;
        this.actionButton.node.active = opts.phase !== 'taken';
        this.actionButton.interactable = opts.phase !== 'taken' && opts.phase !== 'undone';
        this.takenStamp.active = opts.phase === 'taken';
        this.redDot.setRedDot(opts.phase === 'claimable');
        this.limitLabel.node.active = false;
        this.discountLabel.node.active = false;
        this.priceLabel.node.active = false;
        this.renderRewards(opts.rewards);
    }

    renderGoods(opts: {
        title: string;
        priceText: string;
        limitText: string;
        discountText: string;
        soldout: boolean;
        rewards: readonly IRewardSlotView[];
    }): void {
        this.nameLabel.string = opts.title;
        this.actionLabel.string = opts.soldout ? LIMIT_TIME_TEXTS.goodsSoldout : LIMIT_TIME_TEXTS.goodsBuy;
        this.actionButton.node.active = true;
        this.actionButton.interactable = !opts.soldout;
        this.takenStamp.active = false;
        this.redDot.setRedDot(false);
        this.limitLabel.node.active = opts.limitText.length > 0;
        this.limitLabel.string = opts.limitText;
        this.discountLabel.node.active = opts.discountText.length > 0;
        this.discountLabel.string = opts.discountText;
        this.priceLabel.node.active = opts.priceText.length > 0;
        this.priceLabel.string = opts.priceText;
        this.renderRewards(opts.rewards);
    }

    private defaultFramesOf(): (SpriteFrame | null)[] {
        if (this.defaultFrames) return this.defaultFrames;
        const defaults: (SpriteFrame | null)[] = [];
        for (const slot of this.rewardBar.children) {
            const frame = slot.getComponent(Sprite);
            defaults.push(frame ? frame.spriteFrame : null);
        }
        this.defaultFrames = defaults;
        return defaults;
    }

    private renderRewards(rewards: readonly IRewardSlotView[]): void {
        const defaults = this.defaultFramesOf();
        const slots = this.rewardBar.children;
        for (let i = 0; i < slots.length; i += 1) {
            const slot = slots[i];
            const view = rewards[i];
            if (!view) {
                slot.active = false;
                continue;
            }
            const frame = slot.getComponent(Sprite);
            const iconNode = slot.getChildByName('Icon');
            const icon = iconNode ? iconNode.getComponent(Sprite) : null;
            if (!frame || !iconNode || !icon) {
                slot.active = false;
                continue;
            }
            slot.active = true;
            frame.spriteFrame = view.frame ? view.frame : (defaults[i] ?? null);
            if (view.icon) {
                icon.spriteFrame = view.icon;
                iconNode.active = true;
            } else {
                iconNode.active = false;
            }
        }
    }
}