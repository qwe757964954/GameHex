import { _decorator, Button, Component, Node, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { CHEST_EVENTS } from './ChestEvents';
import { ChestSlotView } from './ChestSlotView';
import { resolveChestPanelX } from './MainHudMotion';
import { ChestSlotAction, ChestSlotState, type IChestSlotData } from './ChestTypes';
import { GuideFocusAnchor } from '../guide/ui/GuideFocusAnchor';
import { CHEST_GUIDE_FOCUS } from './ChestGuideConfig';

const { ccclass, property } = _decorator;
const CHEST_PANEL_SLIDE_SECONDS = 0.28;
const CHEST_COLLAPSE_HIT_AREA_SIZE = { width: 96, height: 180 };

/**
 * 主城底部宝箱栏（720×317 压在底栏上沿）：4 个 ChestSlot + 左右翻页，卡底蓝 / 金 / 空三态。
 * 状态由外部 render 喂入，本组件只做幂等全量赋值；槽位用 getComponentsInChildren 按 x 排序
 * （不走 @property 数组，MCP 写不了）。
 */
@ccclass('ChestBar')
export class ChestBar extends Component {
    @property({ type: Node, tooltip: 'List：槽位容器（里面放 4 个 ChestSlot 实例）' })
    list: Node = null;

    @property({ type: Node, tooltip: 'Prev：左翻箭头' })
    prevButton: Node = null;

    @property({ type: Node, tooltip: 'Next：右翻箭头' })
    nextButton: Node = null;

    @property({ type: SpriteFrame, tooltip: '卡底·蓝色（list_01）' })
    cardBlue: SpriteFrame = null;

    @property({ type: SpriteFrame, tooltip: '卡底·金色（list_02）' })
    cardGold: SpriteFrame = null;

    @property({ type: SpriteFrame, tooltip: '卡底·空槽（list_04）' })
    cardEmpty: SpriteFrame = null;

    @property({ type: SpriteFrame, tooltip: '按钮·金色「解锁」（btn_01）' })
    btnGold: SpriteFrame = null;

    @property({ type: SpriteFrame, tooltip: '按钮·蓝色「开始战斗」（btn_02）' })
    btnBlue: SpriteFrame = null;

    @property({ type: SpriteFrame, tooltip: '按钮·绿色「-30分钟 / 开启」（btn_03）' })
    btnGreen: SpriteFrame = null;

    private slots: ChestSlotView[] = [];

    private openX: number | null = null;
    private isOpen = false;
    private motionFromX = 0;
    private motionToX = 0;
    private motionStartedAt = 0;
    private isMoving = false;

    get opened(): boolean { return this.isOpen; }

    onLoad(): void {
        this.captureOpenX();
        this.ensureSlots();
        this.prevButton.on(Node.EventType.TOUCH_END, this.onPrev, this);
        this.nextButton.on(Node.EventType.TOUCH_END, this.onNext, this);
        this.createCollapseHitArea();
    }

    /** 设置展开状态；关闭时整栏从左侧滑出视口。 */
    setOpen(open: boolean, animate = true): void {
        this.captureOpenX();
        this.isOpen = open;
        const fromX = this.node.position.x;
        const toX = open ? this.openX! : this.closedX();
        if (open) this.node.active = true;
        if (!animate) {
            this.isMoving = false;
            this.node.setPosition(toX, this.node.position.y, this.node.position.z);
            this.node.active = open;
            return;
        }
        this.motionFromX = fromX;
        this.motionToX = toX;
        this.motionStartedAt = Date.now() / 1000;
        this.isMoving = Math.abs(fromX - toX) > 0.01;
        if (!this.isMoving) {
            this.node.active = open;
            return;
        }
        // 只在滑动期间按帧推进，静止时不进函数（不用 update 空转）
        this.unschedule(this.stepMotion);
        this.schedule(this.stepMotion, 0);
    }

    /** 开合滑入动画的一帧（`setOpen` 期间才调度）。 */
    private readonly stepMotion = (): void => {
        const now = Date.now() / 1000;
        const x = resolveChestPanelX(
            this.motionFromX,
            this.motionToX,
            this.motionStartedAt,
            now,
            CHEST_PANEL_SLIDE_SECONDS,
        );
        this.node.setPosition(x, this.node.position.y, this.node.position.z);
        if (now - this.motionStartedAt < CHEST_PANEL_SLIDE_SECONDS) return;
        this.isMoving = false;
        this.unschedule(this.stepMotion);
        this.node.active = this.isOpen;
    };

    onDisable(): void {
        this.unschedule(this.stepMotion);
    }

    private captureOpenX(): void {
        if (this.openX !== null) return;
        this.openX = this.node.position.x;
    }

    private closedX(): number {
        // ChestBar 根节点在 ArenaRoot.prefab 上带 UITransform（720×317）和 Widget。
        const width = this.node.getComponent(UITransform).width;
        return this.openX! - width;
    }

    /** 额外放大左箭头的点击范围，箭头 Sprite 自身尺寸保持原样。 */
    private createCollapseHitArea(): void {
        const hitArea = new Node('ChestCollapseHitArea');
        hitArea.layer = this.node.layer;
        hitArea.addComponent(UITransform).setContentSize(
            CHEST_COLLAPSE_HIT_AREA_SIZE.width,
            CHEST_COLLAPSE_HIT_AREA_SIZE.height,
        );
        const button = hitArea.addComponent(Button);
        button.target = hitArea;
        hitArea.setPosition(this.prevButton.position);
        hitArea.setParent(this.node);
        hitArea.on(Node.EventType.TOUCH_END, this.onPrev, this);
    }

    /**
     * 惰性装配槽位与美术（幂等）：父节点 onLoad 早于子节点，宿主先 render 时 slots 还空，render 前补一次。
     */
    private ensureSlots(): ChestSlotView[] {
        if (this.slots.length === 0) {
            ChestSlotView.setArt(
                { blue: this.cardBlue, gold: this.cardGold, empty: this.cardEmpty },
                { gold: this.btnGold, blue: this.btnBlue, green: this.btnGreen },
            );
            this.slots = this.list.getComponentsInChildren(ChestSlotView)
                .slice()
                .sort((a, b) => a.node.position.x - b.node.position.x);
        }
        return this.slots;
    }

    /** 左箭头：展开态先收起，否则上一页。 */
    private onPrev(): void {
        if (this.isOpen) {
            EventMgr.instance.emit(CHEST_EVENTS.COLLAPSE);
            return;
        }
        EventMgr.instance.emit(CHEST_EVENTS.PAGE, -1);
    }

    private onNext(): void {
        EventMgr.instance.emit(CHEST_EVENTS.PAGE, 1);
    }

    /** 全量渲染：按数组顺序填槽位，多出来的隐藏；点击由 ChestSlotView 自己 emit。 */
    render(data: readonly IChestSlotData[]): void {
        const slots = this.ensureSlots();
        let hasBattleEntry = false;
        // 引导 9-2「点击解锁」要挖的那一格：本页第一颗**现在就能解锁**的槽位。
        // 空槽（「开始战斗」）不算；队列里已经有别的箱子在计时时 `canActivate=false`、按钮写着
        // 「等待解锁」，点它只会弹提示 —— 那种也不圈，宁可这一步先不指（等它轮到）。
        let guideSlot: ChestSlotView | null = null;
        for (let index = 0; index < slots.length; index += 1) {
            const slot = slots[index];
            const item = data[index];
            if (!item) {
                slot.node.active = false;
                continue;
            }
            const isEmpty = item.state === ChestSlotState.Empty;
            const showBattleEntry = isEmpty && !hasBattleEntry;
            if (showBattleEntry) hasBattleEntry = true;
            slot.node.active = true;
            slot.render(item, showBattleEntry, index);
            if (!guideSlot && item.action === ChestSlotAction.Activate && item.canActivate) guideSlot = slot;
        }
        this.applyUnlockGuideAnchor(guideSlot);
    }

    /**
     * 战斗宝箱引导 `9-2` 的挖孔目标：本页第一颗「解锁」按钮。
     *
     * 锚点挂在**槽位自己的按钮节点**上，不挂 `ChestBar` 根：根是 720×317 的整栏，
     * 挖出来会把「开始战斗」和翻页箭头一起点亮。每帧全量写 —— 翻页、解锁完那一拍
     * 都要把上一格残留的 key 清掉，否则光圈会停在一颗已经变成「开启」的按钮上。
     */
    private applyUnlockGuideAnchor(target: ChestSlotView | null): void {
        for (const slot of this.slots) {
            const node = slot.guideAnchorNode();
            if (!node?.isValid) continue;
            const anchor = node.getComponent(GuideFocusAnchor) ?? node.addComponent(GuideFocusAnchor);
            const key = slot === target ? CHEST_GUIDE_FOCUS.unlock : '';
            if (anchor.key === key) continue;
            anchor.key = key;
            anchor.alsoKey = '';
            // 战斗宝箱这几步都是单孔，手指跟主孔；顺手清掉别的面板留下的指向。
            anchor.handKey = '';
            if (key) anchor.shownAt = Date.now();
        }
    }

    /** 翻页箭头是否显示（只有一页时收起）。 */
    setPageButtonsVisible(visible: boolean): void {
        this.prevButton.active = visible;
        this.nextButton.active = visible;
    }
}

