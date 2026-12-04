import { _decorator, Button, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { CHEST_EVENTS } from './ChestEvents';
import { PanelHeader } from '../common/PanelHeader';
import { RewardItemView, type IRewardItemData } from '../common/RewardItemView';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { formatChestCountdown } from './ChestTypes';

const { ccclass, property } = _decorator;

/**
 * 「打开」按钮的两种排版（设计稿 = 带倒计时的两行态）：
 * · 有倒计时 → 文案在上（y 取 prefab），胶囊在下；
 * · 无倒计时 → 胶囊隐藏，文案回到按钮正中 `openLabelCenterY`，否则下半截空、字看着偏上。
 * x 用 prefab 现值，代码不写死。
 */

/** 主按钮一次刷新的完整状态：文案 / 倒计时 / 是否加速态 / 可点。 */
interface IChestOpenButtonState {
    readonly caption: string;
    readonly countdown: string;
    readonly speedUp: boolean;
    readonly enabled: boolean;
}

/** 页面每秒及队列变化时传入的按钮状态。 */
export interface IChestOpenButtonRefresh {
    readonly caption: string;
    readonly speedUp: boolean;
    readonly enabled?: boolean;
}

/** 弹窗内容，全部由 `NewTreasureRepository` 的数据 + 配置算出。 */
export interface IChestDetailContent {
    readonly name: string;
    /** 「品质：史诗」这类整句（品质名映射在数据层做，视图不做翻译）。 */
    readonly qualityText: string;
    /** 「数量：1」。 */
    readonly countText: string;
    readonly icon: SpriteFrame | null;
    /** 宝箱品质框（`cu_quality_0N`）。 */
    readonly qualityFrame: SpriteFrame | null;
    readonly rewards: readonly IRewardItemData[];
    /** 「立即打开」的银币消耗；`<= 0` 不显示价格。 */
    readonly fastOpenCost: number;
    readonly fastOpenEnabled: boolean;
    /** 「打开」的按钮文案。 */
    readonly openCaption: string;
    /** 「打开」按钮上的倒计时文本（`01:35:25`）；空串 = 不显示。 */
    readonly openCountdown: string;
    readonly openEnabled: boolean;
    /**
     * 「加速」态：主按钮换绿底 + 文案前加播放 icon；「解锁」/「开启」仍用 prefab 黄底、不带 icon。
     */
    readonly openSpeedUp: boolean;
    /** 「立即打开」那颗按钮上的银币图标（弹窗自己不解表，页面解析好传进来）。 */
    readonly costIcon: SpriteFrame | null;
}

/**
 * 「宝箱详情」弹窗：主界面宝箱栏点宝箱时弹出。
 *
 * 资产 `ui/main/ChestDetailPanel.prefab`（原 `bigmap` 分包，搬到 `resources`：分包图集会递归
 * 覆盖整棵 auto-atlas 树，留在分包等于首屏多拉 16M）。
 * 点击宝箱不再直接开箱：玩家先看清内容与立即打开的代价，再由两颗按钮发请求（语义见 `ChestEvents.ts`）。
 * 尺寸 / 遮罩 / 点空白关闭 / 层级交给 `PopupManager`。
 */
@ccclass('ChestDetailPanel')
export class ChestDetailPanel extends PopupBase {
    /** 目录名必须与磁盘一致（`assets/resources/ui/main/`）。 */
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

    /** 奖励说明：详情卡片内嵌公共 RewardItem。 */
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

    @property({ type: SpriteFrame, group: '节点引用', tooltip: '按钮·绿色「加速」（btn_speed_up，与 btn_open 同形状）' })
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
    /** prefab 上那张黄色主按钮底；加速态结束后要**还原它**，不能留一块绿。 */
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
        // 页面靠这条把 `detailSlot` 清掉（`PopupManager` 单实例，重复 close 无害）
        EventMgr.instance.emit(CHEST_EVENTS.CLOSE);
    }

    /**
     * 全量赋值（幂等）。
     * 换箱子不能靠「再 `open` 一次」：`PopupManager.openAsync` 对同类弹窗单实例去重，
     * 已打开时返回现有实例、不重走 `onOpen`；页面拿 `get(...)` 调这里。
     */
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
        // 传 null 时保留 prefab 上的静态银币图（不要清空）
        if (content.costIcon) this.fastCostIcon.spriteFrame = content.costIcon;
    }

    /**
     * 轻量刷新（页面每秒调）：整窗重开要重写全部标签并重设兄弟顺序、每秒闪一下，这条只碰主按钮。
     * `state` 必须随当前槽位状态一起传 —— 否则点「解锁」后弹窗停在黄色「解锁」，下方栏位已是绿色「加速」。
     */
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

    /**
     * 主按钮全量赋值（幂等）：文案 / 底图 / 播放 icon / 胶囊 / 可点。
     * `applyContent` 与 `updateCountdown` 都走这条，避免半刷新（只改倒计时，文案和底图停在上一态）。
     */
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

    /**
     * 加速态把「播放 icon + 文案」拼成一组整体居中；其余态文案回设计稿 x。
     * 字宽按「字数 × 字号 + 字距」估，与 `ChestSlotView` 一样不开关 `Overflow` 量真宽（会把 SHRINK 框改窄）。
     */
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

    /** 本趟的奖励（`renderItemFn` 按下标现取，别在回调里闭包捕获某一趟的 content）。 */
    private rewards: readonly IRewardItemData[] = [];

    /** 单格渲染 —— 走公共 `RewardItemView`（带概率的那套只有这个弹窗用）。 */
    private readonly renderReward = (item: Node, index: number): void => {
        item.getComponentInChildren(RewardItemView).render(this.rewards[index]);
    };

    private updateCountdownText(text: string): void {
        const hasCountdown = text !== '';
        this.openCostLabel.string = text;
        this.openCostRoot.active = hasCountdown;
        this.openLabelY = hasCountdown ? this.openLabelTwoLineY : this.openLabelCenterY;
        // 两态全量赋值：胶囊一藏就把「打开」放回按钮正中；每次刷新都重算，幂等，不累加偏移。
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
