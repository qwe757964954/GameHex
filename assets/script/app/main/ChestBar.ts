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
        this.prevButton.on(Button.EventType.CLICK, this.onPrev, this);
        this.nextButton.on(Button.EventType.CLICK, this.onNext, this);
        this.createCollapseHitArea();
    }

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
        this.unschedule(this.stepMotion);
        this.schedule(this.stepMotion, 0);
    }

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
        const width = this.node.getComponent(UITransform).width;
        return this.openX! - width;
    }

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
        hitArea.on(Button.EventType.CLICK, this.onPrev, this);
    }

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

    render(data: readonly IChestSlotData[]): void {
        const slots = this.ensureSlots();
        let hasBattleEntry = false;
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

    private applyUnlockGuideAnchor(target: ChestSlotView | null): void {
        for (const slot of this.slots) {
            const node = slot.guideAnchorNode();
            if (!node?.isValid) continue;
            const anchor = node.getComponent(GuideFocusAnchor) ?? node.addComponent(GuideFocusAnchor);
            const key = slot === target ? CHEST_GUIDE_FOCUS.unlock : '';
            if (anchor.key === key) continue;
            anchor.key = key;
            anchor.alsoKey = '';
            anchor.handKey = '';
            if (key) anchor.shownAt = Date.now();
        }
    }

    setPageButtonsVisible(visible: boolean): void {
        this.prevButton.active = visible;
        this.nextButton.active = visible;
    }
}

