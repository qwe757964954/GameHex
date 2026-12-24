import { _decorator, Button, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { CHEST_EVENTS } from './ChestEvents';
import { PanelHeader } from '../common/PanelHeader';
import { RewardItemView, type IRewardItemData } from '../common/RewardItemView';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { formatChestCountdown } from './ChestTypes';

const { ccclass, property } = _decorator;

interface IChestOpenButtonState {
    readonly caption: string;
    readonly countdown: string;
    readonly speedUp: boolean;
    readonly enabled: boolean;
}

export interface IChestOpenButtonRefresh {
    readonly caption: string;
    readonly speedUp: boolean;
    readonly enabled?: boolean;
}

export interface IChestDetailContent {
    readonly name: string;
    readonly qualityText: string;
    readonly countText: string;
    readonly icon: SpriteFrame | null;
    readonly qualityFrame: SpriteFrame | null;
    readonly rewards: readonly IRewardItemData[];
    readonly fastOpenCost: number;
    readonly fastOpenEnabled: boolean;
    readonly openCaption: string;
    readonly openCountdown: string;
    readonly openEnabled: boolean;
    readonly openSpeedUp: boolean;
    readonly costIcon: SpriteFrame | null;
}

@ccclass('ChestDetailPanel')
export class ChestDetailPanel extends PopupBase {
    static prefabPath = 'ui/main/ChestDetailPanel';

    @property({ type: Sprite, group: '节点引用', tooltip: 'Panel/QualityFrame：品质框' })
    private qualityFrame: Sprite = null;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Panel/ChestIcon：宝箱图标' })
    private chestIcon: Sprite = null;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/ChestName：宝箱名' })
    private nameLabel: Label = null;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/QualityText：品质' })
    private qualityLabel: Label = null;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/CountText：数量' })
    private countLabel: Label = null;

    @property({ type: VirtualScrollView, group: '节点引用', tooltip: 'Panel/ItemSlots：奖励说明（itemPrefab = ChestDetailRewardItem）' })
    private dropList: VirtualScrollView = null;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnSecondary：立即打开（花银币）' })
    private fastButton: Button = null;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnSecondary/Label' })
    private fastLabel: Label = null;

    @property({ type: Node, group: '节点引用', tooltip: 'BtnSecondary/CostBg：费用底' })
    private fastCostRoot: Node = null;

    @property({ type: Sprite, group: '节点引用', tooltip: 'BtnSecondary/CostIcon：银币图标' })
    private fastCostIcon: Sprite = null;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnSecondary/CostLabel：费用数字' })
    private fastCostLabel: Label = null;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnPrimary：打开 / 倒计时' })
    private openButton: Button = null;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnPrimary/Label：打开' })
    private openLabel: Label = null;

    @property({ type: Node, group: '节点引用', tooltip: 'BtnPrimary/CostBg：倒计时底' })
    private openCostRoot: Node = null;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnPrimary/CostLabel：倒计时文本' })
    private openCostLabel: Label = null;

    @property({ type: Sprite, group: '节点引用', tooltip: 'BtnPrimary：主按钮底图（加速态换绿）' })
    private openFrame: Sprite = null!;

    @property({ type: SpriteFrame, group: '节点引用', tooltip: '按钮·绿色「加速」（复用公共按钮 btn_secondary_green，与主按钮同九宫格）' })
    private openSpeedUpFrame: SpriteFrame = null;

    @property({ type: Node, group: '节点引用', tooltip: 'BtnPrimary/SpeedUpIcon：加速播放图标（chest_bolt）' })
    private openSpeedUpIcon: Node = null!;

    @property({ group: '布局', tooltip: '无倒计时时文案中心 y；两行态 y 取自 prefab' })
    private openLabelCenterY = 0;

    @property({ group: '布局', tooltip: '加速态播放图标与文案的间距' })
    private openSpeedUpIconGap = 6;

    @property({ type: PanelHeader, group: '节点引用', tooltip: 'Panel/Title：标题栏（木牌 + 标题 + 关闭钮）' })
    private header: PanelHeader = null!;

    private fallbackChestIcon: SpriteFrame | null = null;
    private defaultOpenFrame: SpriteFrame | null = null;
    private openCaption = '';
    private openSpeedUp = false;
    private openLabelY = 0;
    private openLabelX = 0;
    private openLabelTwoLineY = 0;

    protected onInit(): void {
        this.fallbackChestIcon = this.chestIcon.spriteFrame;
        this.openLabelX = this.openLabel.node.position.x;
        this.openLabelTwoLineY = this.openLabel.node.position.y;
        this.openLabelY = this.openLabelTwoLineY;
        this.defaultOpenFrame = this.openFrame.spriteFrame ?? null;
        this.dropList.renderItemFn = this.renderReward;
        this.header.bindClose(() => this.handleClose());
        this.fastButton.node.on(Button.EventType.CLICK, this.handleFastOpen, this);
        this.openButton.node.on(Button.EventType.CLICK, this.handleOpen, this);
    }

    protected onOpen(userData?: unknown): void {
        if (userData) this.applyContent(userData as IChestDetailContent);
    }

    protected onClose(): void {
        EventMgr.instance.emit(CHEST_EVENTS.CLOSE);
    }

    applyContent(content: IChestDetailContent): void {
        this.nameLabel.string = content.name;
        this.qualityLabel.string = content.qualityText;
        this.countLabel.string = content.countText;
        this.chestIcon.spriteFrame = content.icon ?? this.fallbackChestIcon;
        this.qualityFrame.spriteFrame = content.qualityFrame;

        this.rewards = content.rewards;
        this.dropList.setTotalCount(content.rewards.length);

        this.fastLabel.string = '立即打开';
        this.fastButton.interactable = content.fastOpenEnabled;
        const hasCost = Number.isFinite(content.fastOpenCost) && content.fastOpenCost > 0;
        this.fastCostLabel.string = hasCost ? String(Math.round(content.fastOpenCost)) : '';
        this.fastCostRoot.active = hasCost;

        this.applyOpenButton({
            caption: content.openCaption,
            countdown: content.openCountdown,
            speedUp: content.openSpeedUp === true,
            enabled: content.openEnabled,
        });
        if (content.costIcon) this.fastCostIcon.spriteFrame = content.costIcon;
    }

    updateCountdown(
        remainSeconds: number,
        isCounting = true,
        state?: IChestOpenButtonRefresh,
    ): void {
        this.applyOpenButton({
            caption: state?.caption ?? this.openCaption,
            countdown: remainSeconds > 0 ? formatChestCountdown(remainSeconds) : '',
            speedUp: state?.speedUp ?? this.openSpeedUp,
            enabled: state?.enabled ?? (!isCounting || remainSeconds <= 0),
        });
    }

    private applyOpenButton(state: IChestOpenButtonState): void {
        this.openCaption = state.caption;
        this.openSpeedUp = state.speedUp;
        this.openLabel.string = state.caption;
        this.openButton.interactable = state.enabled;
        const frame = state.speedUp ? this.openSpeedUpFrame : this.defaultOpenFrame;
        if (frame) this.openFrame.spriteFrame = frame;
        this.updateCountdownText(state.countdown);
        this.layoutOpenLabel(state.speedUp);
    }

    private layoutOpenLabel(speedUp: boolean): void {
        const labelNode = this.openLabel.node;
        this.openSpeedUpIcon.active = speedUp;
        if (!speedUp) {
            labelNode.setPosition(this.openLabelX, this.openLabelY);
            return;
        }
        const fontSize = this.openLabel.fontSize;
        const spacing = Number(this.openLabel.spacingX) || 0;
        const chars = Math.max(1, this.openLabel.string.length);
        const textWidth = chars * fontSize + Math.max(0, chars - 1) * spacing;
        const iconWidth = this.openSpeedUpIcon.getComponent(UITransform).width;
        const total = iconWidth + this.openSpeedUpIconGap + textWidth;
        const left = this.openLabelX - total / 2;
        this.openSpeedUpIcon.setPosition(left + iconWidth / 2, this.openLabelY, 0);
        labelNode.setPosition(
            left + iconWidth + this.openSpeedUpIconGap + textWidth / 2,
            this.openLabelY);
    }

    private rewards: readonly IRewardItemData[] = [];

    private readonly renderReward = (item: Node, index: number): void => {
        item.getComponentInChildren(RewardItemView).render(this.rewards[index]);
    };

    private updateCountdownText(text: string): void {
        const hasCountdown = text !== '';
        this.openCostLabel.string = text;
        this.openCostRoot.active = hasCountdown;
        this.openLabelY = hasCountdown ? this.openLabelTwoLineY : this.openLabelCenterY;
        this.openLabel.node.setPosition(this.openLabelX, this.openLabelY);
    }

    private handleFastOpen(): void {
        EventMgr.instance.emit(CHEST_EVENTS.FAST_OPEN);
    }

    private handleOpen(): void {
        EventMgr.instance.emit(CHEST_EVENTS.OPEN);
    }

    private handleClose(): void {
        this.closeByButton();
    }
}
