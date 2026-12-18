import { _decorator, Button, Component, EventTouch, Layout, Node, UITransform } from 'cc';

const { ccclass, property } = _decorator;

const TAP_TOLERANCE = 12;

@ccclass('HeadGridList')
export class HeadGridList extends Component {
    @property({ type: Node, tooltip: 'Content：槽位容器（不参与滚动，子节点 = 8 个 ChangeHeadItem 槽位）' })
    content: Node = null!;

    renderItem: ((node: Node, dataIndex: number) => void) | null = null;

    onItemClick: ((dataIndex: number) => void) | null = null;

    private _total = 0;
    private _topRow = 0;
    private _maxTopRow = 0;
    private _dragStartY = 0;
    private _dragStartRow = 0;
    private _dragging = false;
    private _slotDataIndex: number[] = [];
    private _moved = false;

    private readonly _slotIndexByNode = new Map<Node, number>();

    protected onLoad(): void {
        this.node.on(Node.EventType.TOUCH_START, this.onTouchStart, this, true);
        this.node.on(Node.EventType.TOUCH_MOVE, this.onTouchMove, this, true);
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this, true);
        this.node.on(Node.EventType.TOUCH_CANCEL, this.onTouchEnd, this, true);

        const slots = this.slots;
        for (let i = 0; i < slots.length; i += 1) {
            this._slotIndexByNode.set(slots[i], i);
            slots[i].on(Button.EventType.CLICK, this.onSlotButtonClick, this);
        }
    }

    protected onDestroy(): void {
        this.node.off(Node.EventType.TOUCH_START, this.onTouchStart, this, true);
        this.node.off(Node.EventType.TOUCH_MOVE, this.onTouchMove, this, true);
        this.node.off(Node.EventType.TOUCH_END, this.onTouchEnd, this, true);
        this.node.off(Node.EventType.TOUCH_CANCEL, this.onTouchEnd, this, true);

        for (const node of this._slotIndexByNode.keys()) {
            if (!node.isValid) continue;
            node.off(Button.EventType.CLICK, this.onSlotButtonClick, this);
        }
        this._slotIndexByNode.clear();
    }

    get slots(): Node[] {
        return this.content ? [...this.content.children] : [];
    }

    refreshList(total: number): void {
        this._total = Math.max(0, Math.floor(Number(total) || 0));
        const rows = Math.max(1, Math.ceil(this._total / this.columns));
        const stepY = this.stepY;
        const contentH = stepY > 0 ? this.contentHeight(rows) : 0;
        this._maxTopRow = stepY > 0 ? Math.max(0, Math.ceil((contentH - this.viewHeight) / stepY)) : 0;

        const contentUi = this.content.getComponent(UITransform);
        contentUi.setContentSize(contentUi.contentSize.width, contentH);

        this._topRow = Math.min(this._topRow, this._maxTopRow);
        this.bindSlots();
    }

    get total(): number {
        return this._total;
    }

    get topRow(): number {
        return this._topRow;
    }

    get isDragging(): boolean {
        return this._dragging;
    }

    slotDataIndexOf(slot: number): number {
        return this._slotDataIndex[slot] ?? -1;
    }

    scrollToRow(row: number): void {
        this._topRow = Math.max(0, Math.min(this._maxTopRow, Math.floor(row) || 0));
        this.bindSlots();
    }

    private get layout(): Layout | null {
        return this.content.getComponent(Layout) ?? null;
    }

    private get columns(): number {
        return Math.max(1, this.layout?.constraintNum ?? this.slots.length);
    }

    private get itemHeight(): number {
        return this.slots[0]?.getComponent(UITransform)?.height ?? 0;
    }

    private get spacingY(): number {
        return this.layout?.spacingY ?? 0;
    }

    private get stepY(): number {
        return this.itemHeight + this.spacingY;
    }

    private get viewHeight(): number {
        const h = this.node.getComponent(UITransform)?.contentSize.height ?? 0;
        return h > 0 ? h : this.itemHeight * 2 + this.spacingY;
    }

    private contentHeight(rows: number): number {
        return rows * this.stepY - this.spacingY;
    }

    private bindSlots(): void {
        const slots = this.slots;
        for (let i = 0; i < slots.length; i += 1) {
            const node = slots[i];
            const row = this._topRow + Math.floor(i / this.columns);
            const dataIndex = row * this.columns + (i % this.columns);
            const has = dataIndex >= 0 && dataIndex < this._total;
            node.active = has;
            this._slotDataIndex[i] = has ? dataIndex : -1;
            if (!has) continue;
            this.renderItem?.(node, dataIndex);
        }
    }

    private onTouchStart(event: EventTouch): void {
        this._moved = false;
        this._dragStartY = event.getUILocation().y;
        this._dragStartRow = this._topRow;
        this._dragging = this._maxTopRow > 0;
    }

    private onTouchMove(event: EventTouch): void {
        if (!this._dragging) return;
        const stepY = this.stepY;
        if (stepY <= 0) return;
        const dy = event.getUILocation().y - this._dragStartY;
        if (Math.abs(dy) > TAP_TOLERANCE) this._moved = true;
        const row = this._dragStartRow - dy / stepY;
        const rounded = Math.max(0, Math.min(this._maxTopRow, Math.round(row)));
        if (rounded !== this._topRow) {
            this._topRow = rounded;
            this.bindSlots();
        }
    }

    private onTouchEnd(): void {
        this._dragging = false;
    }

    private onSlotButtonClick(button?: Button): void {
        const node = button?.node;
        if (!node) return;
        const slot = this._slotIndexByNode.get(node) ?? -1;
        if (slot >= 0) this.onSlotTap(slot);
    }

    private onSlotTap(slot: number): void {
        if (this._moved) return;
        const dataIndex = this._slotDataIndex[slot] ?? -1;
        if (dataIndex < 0 || dataIndex >= this._total) return;
        this.onItemClick?.(dataIndex);
    }
}
