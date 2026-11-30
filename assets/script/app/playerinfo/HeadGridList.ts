import { _decorator, Component, EventTouch, Layout, Node, UITransform } from 'cc';

const { ccclass, property } = _decorator;

/** 拖动超过这个距离（像素）就不算「点一格」—— 否则滑列表会误触选中。 */
const TAP_TOLERANCE = 12;

/**
 * 「更换头像」的按行虚拟网格列表（4 列 × 2 行 = 8 个固定槽位）。
 *
 * 槽位位置固定，滚动只换数据窗口（不移动 `Content`）：
 *   槽位 i 的视觉行 = ⌊i / 列数⌋，显示的数据行 = topRow + ⌊i / 列数⌋，
 *   dataIndex = (topRow + ⌊i / 列数⌋) × 列数 + (i % 列数)。
 * 代价是拖动时不跟手、松手才换数据；列表规模小（20 来条），不做池化。
 *
 * ⚠️ 点击走 `TOUCH_END`（槽位没有 `cc.Button`）。
 * ⚠️ `renderItem` 只在 `bindSlots()` 里按当前 `dataIndex` 现取，回调不捕获第一次的入参
 *    （槽位会被不同数据复用，捕获了就永远显示第一条）。
 */
@ccclass('HeadGridList')
export class HeadGridList extends Component {
    @property({ type: Node, tooltip: 'Content：槽位容器（不参与滚动，子节点 = 8 个 ChangeHeadItem 槽位）' })
    content: Node = null!;

    /** 铺一格（每次重绑时按 `dataIndex` 现取数据）。 */
    renderItem: ((node: Node, dataIndex: number) => void) | null = null;

    /** 点一格（参数是数据下标，不是槽位下标）。 */
    onItemClick: ((dataIndex: number) => void) | null = null;

    /** 数据总数。 */
    private _total = 0;
    /** 当前顶行下标。 */
    private _topRow = 0;
    /** 最大顶行下标。 */
    private _maxTopRow = 0;
    /** 按下时的 UI 坐标 y。 */
    private _dragStartY = 0;
    /** 按下时的顶行下标（拖动按它折算）。 */
    private _dragStartRow = 0;
    private _dragging = false;
    /** 每个槽位当前承载的数据下标（`-1` = 空槽），点击时靠它把「槽位」翻成「数据下标」。 */
    private _slotDataIndex: number[] = [];
    /** 本轮触摸是否移动过（超过容差）—— 拖动列表时不该误触「点一格」。 */
    private _moved = false;

    // ============================================================
    // 生命周期
    // ============================================================

    protected onLoad(): void {
        this.node.on(Node.EventType.TOUCH_START, this.onTouchStart, this);
        this.node.on(Node.EventType.TOUCH_MOVE, this.onTouchMove, this);
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this.onTouchEnd, this);

        // 槽位点击只在这里绑一次。闭包捕获的是槽位序号（固定不变）；数据下标每次重绑都会变，
        // 捕获了就会「点第 3 格触发第 1 格的逻辑」。
        const slots = this.slots;
        for (let i = 0; i < slots.length; i += 1) {
            slots[i].on(Node.EventType.TOUCH_END, () => this.onSlotTap(i));
        }
    }

    // ============================================================
    // 对外
    // ============================================================

    /** 预置槽位（按 `Content` 的子节点序，不是运行时创建）。 */
    get slots(): Node[] {
        return this.content ? [...this.content.children] : [];
    }

    /**
     * 重铺列表。
     *
     * @param total 数据总数（`0` 时清空所有槽位并归零滚动）
     */
    refreshList(total: number): void {
        this._total = Math.max(0, Math.floor(Number(total) || 0));
        const rows = Math.max(1, Math.ceil(this._total / this.columns));
        const contentH = this.contentHeight(rows);
        this._maxTopRow = Math.max(0, Math.ceil((contentH - this.viewHeight) / this.stepY));

        // `Content` 尺寸只记录内容总高，不参与滚动。
        const contentUi = this.content.getComponent(UITransform);
        contentUi.setContentSize(contentUi.contentSize.width, contentH);

        // 不重置 `_topRow`，只在越界时收敛：点一格改选中态后也会调 `refreshList`，
        // 重置顶行会让列表「自己跳回顶部」。
        this._topRow = Math.min(this._topRow, this._maxTopRow);
        this.bindSlots();
    }

    /** 供测试 / 探针读取。 */
    get total(): number {
        return this._total;
    }

    /** 当前顶行下标。 */
    get topRow(): number {
        return this._topRow;
    }

    /** 是否正在拖动（探针用）。 */
    get isDragging(): boolean {
        return this._dragging;
    }

    /** 某个槽位当前承载的数据下标（探针用；`-1` = 空槽）。 */
    slotDataIndexOf(slot: number): number {
        return this._slotDataIndex[slot] ?? -1;
    }

    /** 供探针直接改滚动行（绕过触摸）。 */
    scrollToRow(row: number): void {
        this._topRow = Math.max(0, Math.min(this._maxTopRow, Math.floor(row) || 0));
        this.bindSlots();
    }

    // ============================================================
    // 内部：槽位与滚动
    // ============================================================

    private get layout(): Layout | null {
        return this.content.getComponent(Layout) ?? null;
    }

    /** 列数 / 行步进 / 格高全部来自 Content 的 Grid Layout。 */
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

    /** 内容总高（按行数算，末行不留 gap）。 */
    private contentHeight(rows: number): number {
        return rows * this.stepY - this.spacingY;
    }

    /**
     * 把 8 个槽位重绑到当前窗口的数据（公式见类注释）。
     *
     * 每个槽位都写 `dataIndex` 与显隐：槽位复用后「没数据就不动」会把上一屏的图留在屏幕上；
     * 超出总数的槽位显式 `active = false`。
     */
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
            // 回调按当前数据下标现取，不闭包捕获。
            this.renderItem?.(node, dataIndex);
        }
    }

    // ---------- 拖动 ----------

    private onTouchStart(event: EventTouch): void {
        this._moved = false;
        this._dragStartY = event.getUILocation().y;
        this._dragStartRow = this._topRow;
        this._dragging = this._maxTopRow > 0;
    }

    /**
     * 拖动：按累积位移实时折算行并重绑（离散换行，不做跟手位移）。
     *
     * 方向：手指上拖（`dy < 0`）⇒ 想看后面的数据 ⇒ 顶行增大。
     */
    private onTouchMove(event: EventTouch): void {
        if (!this._dragging) return;
        const dy = event.getUILocation().y - this._dragStartY;
        if (Math.abs(dy) > TAP_TOLERANCE) this._moved = true;
        const row = this._dragStartRow - dy / this.stepY;
        const rounded = Math.max(0, Math.min(this._maxTopRow, Math.round(row)));
        if (rounded !== this._topRow) {
            this._topRow = rounded;
            this.bindSlots();
        }
    }

    private onTouchEnd(): void {
        this._dragging = false;
    }

    /**
     * 点了一个槽位。
     *
     * ⚠️ 事件顺序：槽位的 `TOUCH_END` 在网格节点之前触发（子节点先收）⇒ 这里读到的
     * `_moved` 已是本轮触摸的最终值，能挡掉「滑完列表手抬起」那一下。
     */
    private onSlotTap(slot: number): void {
        if (this._moved) return;
        const dataIndex = this._slotDataIndex[slot] ?? -1;
        if (dataIndex < 0 || dataIndex >= this._total) return;
        this.onItemClick?.(dataIndex);
    }
}
