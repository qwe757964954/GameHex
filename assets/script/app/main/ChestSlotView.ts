import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { CHEST_EVENTS } from './ChestEvents';
import { ChestSlotAction, ChestSlotState, IChestSlotData, chestActionCaption } from './ChestTypes';

const { ccclass, property } = _decorator;

/**
 * 宝箱单格（`ui/main/ChestSlot.prefab`）：宝箱态（Counting / Ready）与空槽态（Empty）共用节点、靠显隐切。
 * 宝箱态显示 Card / Box / NameLabel / Timer；空槽态显示 EmptyLabel / Cost。
 */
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

    /** 三张卡底 + 三张按钮底，由 `ChestBar` 在装配时灌进来。 */
    private static cardFrames: { blue: SpriteFrame | null; gold: SpriteFrame | null; empty: SpriteFrame | null } =
        { blue: null, gold: null, empty: null };
    private static btnFrames: { gold: SpriteFrame | null; blue: SpriteFrame | null; green: SpriteFrame | null } =
        { gold: null, blue: null, green: null };

    /** 本格在界面数组里的下标（点击时随事件回传；服务端 `item.index` 是 1~4，不是它）。 */
    private dataIndex = -1;
    /** 这一格现在能不能点（门闩用布尔字段，不拿「回调有没有值」当门闩）。 */
    private actionEnabled = false;
    /** 时间文本的测量上限：来自 prefab 的 UITransform。 */
    private timeTextMaxWidth = 0;
    private timeTextMaxHeight = 0;
    private timeTextBaseX = 0;
    /** 倒计时态时钟的基准 x；首帧从 prefab 读取，等待态改过后切回来必须复原。 */
    private clockBaseX = 0;
    /** 时钟图标宽度；首帧从 prefab 的 UITransform 读取。 */
    private clockWidth = 0;
    /** 按钮文案的宽度上限：来自 prefab 的 UITransform。 */
    private btnLabelWidth = 0;
    /** 上面这几份基准是否已经从 prefab 抓过（见 `captureLayoutBaseline`）。 */
    private layoutCaptured = false;

    /** 由宿主一次性注入美术（三张卡底 / 三张按钮底）。 */
    static setArt(
        cards: { blue: SpriteFrame | null; gold: SpriteFrame | null; empty: SpriteFrame | null },
        buttons: { gold: SpriteFrame | null; blue: SpriteFrame | null; green: SpriteFrame | null },
    ): void {
        ChestSlotView.cardFrames = { ...cards };
        ChestSlotView.btnFrames = { ...buttons };
    }

    onLoad(): void {
        this.captureLayoutBaseline();
        // cc.Button 会停止触摸事件冒泡，必须监听实际按钮的 CLICK。
        this.btn.node.on(Button.EventType.CLICK, this.handleAction, this);
        // 格子根节点也挂 `cc.Button`（NONE、target=null）：点卡面 / 宝箱图 / 名字都算一次。
        // 里面那颗 Btn 会吞掉自己的 CLICK（Button 停冒泡），同一次点击不会触发两遍。
        this.node.on(Button.EventType.CLICK, this.handleAction, this);
    }

    /**
     * 从 prefab 抓一次基准几何：时钟 / 文字原点、文本测量上限、按钮字宽。
     *
     * 不能只在 `onLoad` 里抓：`ChestBar` 在 prefab 上 `active=false`，而宿主 `MainPage.start()`
     * 先 `renderChests(空槽)` 跑一遍 `render()` —— 那帧槽位未激活、`onLoad` 没跑，基准全 0，
     * 却又把节点摆到 `x=0`、把文本框改成 `0×0`；等 `onLoad` 执行时读到的是被自己改坏的值，
     * 倒计时排版永久错误且不自愈。
     *
     * 所以在第一次 `render()` 之前抓：`render` 是唯一会动这几个节点的地方；抓完置 `layoutCaptured`，
     * `onLoad` 再调一次是空操作；refs 没绑（测试桩）就跳过、不置位。
     */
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

    /**
     * 引导挖孔要指的节点：按钮本体。
     *
     * 用按钮而不是整格（`this.node`）：格子上半是卡面与宝箱图，点卡面也会触发同一次点击，
     * 但引导说的是「点击解锁」，光圈应该只框那颗写着「解锁」的按钮。
     */
    guideAnchorNode(): Node | null {
        return this.btn?.node?.isValid ? this.btn.node : null;
    }

    /** 全量赋值；空槽仅在被宝箱栏选为战斗入口时显示按钮及消耗。 */
    render(data: IChestSlotData, showBattleEntry = true, dataIndex = -1): void {
        // 必须早于下面任何一次 `setPosition` / `setContentSize`（见 `captureLayoutBaseline`）。
        this.captureLayoutBaseline();
        const empty = data.state === ChestSlotState.Empty;
        const isUnactivated = data.action === ChestSlotAction.Activate;
        const isCounting = data.state === ChestSlotState.Counting;
        const isSpeedUp = data.action === ChestSlotAction.SpeedUp;

        // 蓝卡表示尚未完成等待（未激活或倒计时中），金卡表示等待结束可开。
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
                // h/m/s 文本长短不同，按本帧真实字宽将图标和文字整体居中。
                this.timeText.overflow = Label.Overflow.NONE;
                this.timeText.updateRenderData(true);
                textWidth = Math.min(this.timeTextTransform.width, this.timeTextMaxWidth);
            }
            this.timeText.overflow = Label.Overflow.SHRINK;
            this.timeTextTransform.setContentSize(textWidth, this.timeTextMaxHeight);
            // 两种排版，时钟位置都由字宽 / prefab 决定，不写死第三个数：
            // · 等待态（无胶囊）：时钟 + 时长按本帧真实字宽整体居中；
            // · 倒计时态（有胶囊）：时钟回到 `clockBaseX`，落在胶囊左侧。
            // prefab 口径：时钟右沿 -49.5 / 胶囊左沿 -45.5，留 4px 缝；26 + 4 + 121 = 151，与卡面同宽、以 0 居中。
            // 改这三个数任一都要重算整组，`tests/chest-bar.test.ts` C7 会挡。
            this.clock.setPosition(
                isCounting ? this.clockBaseX : -(textWidth + this.timerGap) / 2, 0, 0);
            this.timeText.node.setPosition(
                isCounting ? this.timeTextBaseX : (this.clockWidth + this.timerGap) / 2, 0, 0);
        }
    }

    /**
     * 按钮文案落点：加速态要和左侧视频图标拼成一组整体居中。
     *
     * 老口径写死 `x = 16` 是配「-30分钟」5 字的；文案缩成「加速」后图标仍钉在 -43，
     * 中间会空出 20 多像素。所以按「图标 + 间隔 + 文字」整体居中。
     * 字宽按 `字数 × fontSize` 估，不开关 `Overflow` 量真宽：那会把 SHRINK 的框永久改窄。
     */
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

    /**
     * 按钮底三态：蓝 = 开始战斗（空槽）；绿 = 等待中「加速」/ 等待结束「开启」；金 = 解锁（还没开始等）。
     */
    private static buttonFrame(action: ChestSlotAction): SpriteFrame | null {
        if (action === ChestSlotAction.Battle) return ChestSlotView.btnFrames.blue;
        if (action === ChestSlotAction.SpeedUp || action === ChestSlotAction.Open) {
            return ChestSlotView.btnFrames.green;
        }
        return ChestSlotView.btnFrames.gold;
    }

    /**
     * 按钮文案四种状态，全部来自 `chestActionCaption`（与详情弹窗主按钮同源），视图不自己写文案。
     */
    private static actionText(data: IChestSlotData): string {
        return chestActionCaption(data.action, data.canActivate);
    }

    /** 秒 → 紧凑英文时长；省略为零的单位，超过 24 小时继续累计小时。 */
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

    /** 激活后的剩余时间固定时分秒，超过一天累计小时。 */
    static formatCountdown(seconds: number): string {
        const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
        return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
            .map((part) => String(part).padStart(2, '0')).join(':');
    }
}
