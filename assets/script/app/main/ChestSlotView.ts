import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { CHEST_EVENTS } from './ChestEvents';
import { ChestSlotAction, ChestSlotState, IChestSlotData, chestActionCaption } from './ChestTypes';

const { ccclass, property } = _decorator;

@ccclass('ChestSlotView')
export class ChestSlotView extends Component {
    @property({ type: Sprite, tooltip: 'Card：卡片底（蓝 / 金 / 空槽三选一）' })
    card: Sprite = null;

    @property({ type: Node, tooltip: 'Timer：顶部计时条容器' })
    timer: Node = null!;

    @property({ type: Node, tooltip: 'Timer/TimeBg：仅激活倒计时中显示的进度条' })
    timeBg: Node = null;

    @property({ type: Node, tooltip: 'Timer/Clock：闹钟图标' })
    clock: Node = null;

    @property({ type: Sprite, tooltip: 'Timer/TimeBg/TimeFill：进度填充（FILLED）' })
    timeFill: Sprite = null;

    @property({ type: Label, tooltip: 'Timer/TimeText：剩余时间文本' })
    timeText: Label = null;

    @property({ type: UITransform, tooltip: 'Timer/TimeText：时间文本布局' })
    timeTextTransform: UITransform = null;

    @property({ type: Sprite, tooltip: 'Box：宝箱图' })
    box: Sprite = null;

    @property({ type: Label, tooltip: 'NameLabel：宝箱名字' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'EmptyLabel：「空槽位」' })
    emptyLabel: Label = null!;

    @property({ type: Node, tooltip: 'Cost：闪电 + 体力数字（空槽态）' })
    cost: Node = null!;

    @property({ type: Label, tooltip: 'Cost/Count：体力数字' })
    costLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Btn：按钮底（金 / 蓝 / 绿三选一）' })
    btn: Sprite = null;

    @property({ type: Label, tooltip: 'Btn/BtnLabel：按钮文案' })
    btnLabel: Label = null;

    @property({ type: Node, tooltip: 'Btn/SpeedUpIcon：加速按钮的视频图标' })
    speedUpIcon: Node = null;

    @property({ tooltip: '加速态图标与文案之间的间距' })
    speedUpIconGap = 4;

    @property({ tooltip: '加速态文案的字间距' })
    speedUpTextSpacing = 2;

    @property({ group: '布局', tooltip: '等待态时钟与时长之间的间距' })
    timerGap = 4;

    private static cardFrames: { blue: SpriteFrame | null; gold: SpriteFrame | null; empty: SpriteFrame | null } =
        { blue: null, gold: null, empty: null };
    private static btnFrames: { gold: SpriteFrame | null; blue: SpriteFrame | null; green: SpriteFrame | null } =
        { gold: null, blue: null, green: null };

    private dataIndex = -1;
    private actionEnabled = false;
    private timeTextMaxWidth = 0;
    private timeTextMaxHeight = 0;
    private timeTextBaseX = 0;
    private clockBaseX = 0;
    private clockWidth = 0;
    private btnLabelWidth = 0;
    private layoutCaptured = false;

    static setArt(
        cards: { blue: SpriteFrame | null; gold: SpriteFrame | null; empty: SpriteFrame | null },
        buttons: { gold: SpriteFrame | null; blue: SpriteFrame | null; green: SpriteFrame | null },
    ): void {
        ChestSlotView.cardFrames = { ...cards };
        ChestSlotView.btnFrames = { ...buttons };
    }

    onLoad(): void {
        this.captureLayoutBaseline();
        this.btn.node.on(Button.EventType.CLICK, this.handleAction, this);
        this.node.on(Button.EventType.CLICK, this.handleAction, this);
    }

    private captureLayoutBaseline(): void {
        if (this.layoutCaptured) return;
        if (!this.clock || !this.timeText || !this.timeTextTransform || !this.btnLabel) return;
        this.layoutCaptured = true;
        this.timeTextMaxWidth = this.timeTextTransform.width;
        this.timeTextMaxHeight = this.timeTextTransform.height;
        this.timeTextBaseX = this.timeText.node.position.x;
        this.clockBaseX = this.clock.position.x;
        this.clockWidth = this.clock.getComponent(UITransform).width;
        this.btnLabelWidth = this.btnLabel.node.getComponent(UITransform).width;
    }

    private handleAction(): void {
        if (!this.actionEnabled) return;
        EventMgr.instance.emit(CHEST_EVENTS.SLOT_ACTION, this.dataIndex);
    }

    guideAnchorNode(): Node | null {
        return this.btn?.node?.isValid ? this.btn.node : null;
    }

    render(data: IChestSlotData, showBattleEntry = true, dataIndex = -1): void {
        this.captureLayoutBaseline();
        const empty = data.state === ChestSlotState.Empty;
        const isUnactivated = data.action === ChestSlotAction.Activate;
        const isCounting = data.state === ChestSlotState.Counting;
        const isSpeedUp = data.action === ChestSlotAction.SpeedUp;

        const cardFrame = empty ? ChestSlotView.cardFrames.empty
            : (isUnactivated || isCounting ? ChestSlotView.cardFrames.blue : ChestSlotView.cardFrames.gold);
        if (cardFrame) this.card.spriteFrame = cardFrame;

        const btnFrame = ChestSlotView.buttonFrame(data.action);
        if (btnFrame) this.btn.spriteFrame = btnFrame;

        this.box.node.active = !empty;
        this.nameLabel.node.active = !empty;
        this.timer.active = !empty && (isUnactivated || isCounting);
        this.timeBg.active = !empty && isCounting;
        this.speedUpIcon.active = isSpeedUp;
        const hasButton = !empty || showBattleEntry;
        this.btn.node.active = hasButton;
        this.dataIndex = dataIndex;
        this.actionEnabled = hasButton;
        this.emptyLabel.node.active = empty;
        this.cost.active = empty && showBattleEntry && data.cost > 0;

        if (!empty) this.nameLabel.string = data.name;
        this.costLabel.string = String(data.cost);
        this.btnLabel.string = ChestSlotView.actionText(data);
        this.btnLabel.isBold = true;
        this.btnLabel.spacingX = isSpeedUp ? this.speedUpTextSpacing : 0;
        this.layoutButtonLabel(isSpeedUp);

        if (this.timer.active) {
            const total = data.totalSeconds > 0 ? data.totalSeconds : 1;
            const ratio = Math.max(0, Math.min(1, 1 - data.remainSeconds / total));
            this.timeFill.fillRange = isCounting ? ratio : 0;
            this.timeText.string = isCounting
                ? ChestSlotView.formatCountdown(data.remainSeconds)
                : ChestSlotView.formatRemain(data.totalSeconds);
            let textWidth = this.timeTextMaxWidth;
            if (isUnactivated) {
                this.timeText.overflow = Label.Overflow.NONE;
                this.timeText.updateRenderData(true);
                textWidth = Math.min(this.timeTextTransform.width, this.timeTextMaxWidth);
            }
            this.timeText.overflow = Label.Overflow.SHRINK;
            this.timeTextTransform.setContentSize(textWidth, this.timeTextMaxHeight);
            this.clock.setPosition(
                isCounting ? this.clockBaseX : -(textWidth + this.timerGap) / 2, 0, 0);
            this.timeText.node.setPosition(
                isCounting ? this.timeTextBaseX : (this.clockWidth + this.timerGap) / 2, 0, 0);
        }
    }

    private layoutButtonLabel(speedUp: boolean): void {
        const labelNode = this.btnLabel.node;
        if (!speedUp) {
            labelNode.setPosition(0, 0, 0);
            return;
        }
        const textWidth = Math.min(
            this.btnLabel.string.length * this.btnLabel.fontSize + this.speedUpTextSpacing,
            this.btnLabelWidth,
        );
        const iconWidth = this.speedUpIcon.getComponent(UITransform).width;
        const left = -(iconWidth + this.speedUpIconGap + textWidth) / 2;
        this.speedUpIcon.setPosition(left + iconWidth / 2, 0, 0);
        labelNode.setPosition(left + iconWidth + this.speedUpIconGap + textWidth / 2, 0, 0);
    }

    private static buttonFrame(action: ChestSlotAction): SpriteFrame | null {
        if (action === ChestSlotAction.Battle) return ChestSlotView.btnFrames.blue;
        if (action === ChestSlotAction.SpeedUp || action === ChestSlotAction.Open) {
            return ChestSlotView.btnFrames.green;
        }
        return ChestSlotView.btnFrames.gold;
    }

    private static actionText(data: IChestSlotData): string {
        return chestActionCaption(data.action, data.canActivate);
    }

    static formatRemain(seconds: number): string {
        const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const secondsRemaining = total % 60;
        const parts: string[] = [];
        if (hours > 0) parts.push(`${hours}h`);
        if (minutes > 0) parts.push(`${minutes}m`);
        if (secondsRemaining > 0 || parts.length === 0) parts.push(`${secondsRemaining}s`);
        return parts.join(' ');
    }

    static formatCountdown(seconds: number): string {
        const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
        return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
            .map((part) => String(part).padStart(2, '0')).join(':');
    }
}
