import { _decorator, CCInteger, Component, Layout, type SpriteFrame, UITransform, Widget } from 'cc';
import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../net/CacheMgr';
import { readRoleRow } from '../main/MainRoleRow';
import { MainResBarSlot } from '../main/MainResBarSlot';
import { buildResBarSlots, buildRoleResBarSlots, formatResBarAmountText, type ResBarSlot } from '../main/MainResBarTypes';
import { ITEM_TABLE, OPEN_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import {
    IItemRefRow, IOpenRefRow, IResPropertyRow, RES_BAR_MAX_SLOTS,
    parseResKeys, resIconArt, resolveResBarCells, ResBarCell,
} from './ResTypes';

const { ccclass, property } = _decorator;

/** 宿主传入的多格快照条目（用于混合货币与背包道具的顶栏渲染）。 */
export interface IResBarEntry {
    readonly key: string;
    readonly amount: number;
    readonly iconArt?: string;
    readonly iconFrame?: SpriteFrame | null;
    readonly showPlus?: boolean;
}

interface IResolvedConfig {
    readonly keys: readonly string[];
    readonly iconByKey: ReadonlyMap<string, string>;
    readonly propRows: readonly IResPropertyRow[] | null;
}

/** 静态配置表缓存（全工程共享，按需读一次；切账号/测试可调用 clearResBarTableCache 复位）。 */
const tableCache = new Map<string, readonly unknown[] | null>();

export function clearResBarTableCache(): void {
    tableCache.clear();
}

/**
 * 顶部货币条（`ui/common/ResBar`），全工程统一采用 ArenaRoot 样式。
 * 玩家信息块归 `MainResBar`；这里只管货币/材料格。
 *
 * 接入二选一：
 * - 自驱动模式（`itemMode = false`）：`openRefId` 读 `open.json` 的 `resShowType`，否则回退 `resKeys`（逗号分隔 `roleProperty.key`）；
 *   `onLoad` 订阅 `CmdRole` 缓存更新后同步按需刷新（静态表只读一次，数值未变跳过重绘）。
 * - 外部快照模式（`itemMode = true`）：宿主调用 `renderEntries` 传入混合货币/背包道具快照。
 *
 * 三格都绑在公共件内部，槽位不足时多余格子 `render(null)` 整格隐藏。
 */
@ccclass('ResBar')
export class ResBar extends Component {
    @property(Layout) slotsLayout: Layout = null!;
    @property(UITransform) barTransform: UITransform = null!;
    @property(Widget) barWidget: Widget = null!;

    @property({ type: MainResBarSlot, tooltip: 'Res0：第 1 格（顺序 = openRefId 的 resShowType / resKeys）' })
    slot0: MainResBarSlot = null!;

    @property({ type: MainResBarSlot, tooltip: 'Res1：第 2 格' })
    slot1: MainResBarSlot = null!;

    @property({ type: MainResBarSlot, tooltip: 'Res2：第 3 格（keys 不足 3 个时整格隐藏）' })
    slot2: MainResBarSlot = null!;

    @property({ type: CCInteger, tooltip: 'openRefId：open.json 的 refId（如天赋页 18）；0 = 用 resKeys' })
    openRefId = 0;

    @property({ tooltip: 'resKeys：逗号分隔的 roleProperty 名（如 coin,gold）；openRefId>0 时作兜底' })
    resKeys = 'coin,gold';

    @property({ tooltip: '外部快照模式：关闭 CmdRole 自订阅，由宿主调用 renderEntries 驱动' })
    itemMode = false;

    /** 防止首轮异步读表重入；读表期间到达的新推送记脏并在读表后立刻补刷。 */
    private loading = false;
    private dirty = false;

    /** 已解析的静态槽位配置（keys + 图标映射）；落地后后续 CmdRole 推送走同步快路径。 */
    private resolved: IResolvedConfig | null = null;

    /** 上一次渲染的展示签名（按槽位记录 key:amount:cap），用于屏蔽无关 CmdRole 字段推送。 */
    private lastSignature = '';

    /** 是否有扣除反馈在播（空闲时 `update` 直接返回，不逐帧空转）。 */
    private feedbackActive = false;

    /** `CmdRole` 缓存变化回调（箭头函数属性：引用稳定，供 onDestroy 精确摘除）。 */
    private onRoleCacheUpdate = (): void => {
        if (this.resolved) {
            this.syncFromRoleCache(this.resolved);
            return;
        }
        void this.reload();
    };

    onLoad(): void {
        if (this.itemMode) return;
        CacheMgr.instance.setEventUpdate('CmdRole', this, this.onRoleCacheUpdate);
        void this.reload();
    }

    onDestroy(): void {
        if (this.itemMode) return;
        CacheMgr.instance.removeEventUpdate('CmdRole', this, this.onRoleCacheUpdate);
    }

    /** 多格快照渲染（支持货币与背包道具混排），复用同套数字格式、自适应排版与扣减反馈。 */
    renderEntries(entries: readonly IResBarEntry[]): void {
        const limited = entries.slice(0, RES_BAR_MAX_SLOTS);
        const slots: ResBarSlot[] = limited.map((entry) => ({
            key: entry.key,
            amount: entry.amount,
            cap: 0,
            valueText: formatResBarAmountText(entry.key, entry.amount),
            iconArt: entry.iconArt ?? '',
            showPlus: entry.showPlus ?? true,
        }));
        const frames = limited.map((entry) => entry.iconFrame);
        this.lastSignature = '';
        this.renderSlots(slots, frames);
    }

    /**
     * 读表（一次缓存）+ 读缓存 → 逐格渲染。失败降级，不抛。
     * 拿不到 `CmdRole` 时照旧按 keys 摆骨架（数值 0），避免退回 prefab 默认三格全亮。
     */
    async reload(): Promise<void> {
        if (this.itemMode) return;
        if (this.loading) {
            this.dirty = true;
            return;
        }
        this.loading = true;
        try {
            const [propRows, openRows, itemRows] = await this.readTables();
            if (!this.isValid) return;
            const { keys, iconByKey } = this.resolveCells(openRows, propRows, itemRows);
            this.resolved = { keys, iconByKey, propRows };
            this.lastSignature = '';
            this.syncFromRoleCache(this.resolved);
        } catch (error) {
            console.error('[ResBar] 货币条刷新失败', error);
        } finally {
            this.loading = false;
            if (this.dirty && this.isValid && this.resolved) {
                this.dirty = false;
                this.syncFromRoleCache(this.resolved);
            }
        }
    }

    /** 逐帧推进扣除反馈（唯一心跳：单格滚动/闪烁/飘字统一由这里驱动，不建 tween）。 */
    update(dt: number): void {
        if (!this.feedbackActive) return;
        let busy = false;
        if (this.slot0) busy = this.slot0.step(dt) || busy;
        if (this.slot1) busy = this.slot1.step(dt) || busy;
        if (this.slot2) busy = this.slot2.step(dt) || busy;
        this.feedbackActive = busy;
    }

    private syncFromRoleCache(config: IResolvedConfig): void {
        const iconOf = (key: string): string => config.iconByKey.get(key) ?? resIconArt(key, config.propRows);
        const role = readRoleRow();
        if (!role) console.warn('[ResBar] 拿不到 CmdRole 缓存（登录前 / 缓存未落地），数值按 0 显示');
        const slots = role
            ? buildRoleResBarSlots(role, config.keys, iconOf)
            : buildResBarSlots(config.keys, iconOf);
        const signature = slots.map((slot) => `${slot.key}:${slot.amount}:${slot.cap}`).join('|');
        if (signature === this.lastSignature) return;
        this.lastSignature = signature;
        this.renderSlots(slots);
    }

    private renderSlots(slots: readonly ResBarSlot[], iconFrames?: readonly (SpriteFrame | null | undefined)[]): void {
        // 固定位渲染：未绑定的槽位直接跳过，不让后面的数据顶位，也不分配临时数组。
        this.renderSlot(this.slot0, slots[0] ?? null, iconFrames?.[0]);
        this.renderSlot(this.slot1, slots[1] ?? null, iconFrames?.[1]);
        this.renderSlot(this.slot2, slots[2] ?? null, iconFrames?.[2]);
        if (this.slotsLayout.enabled) {
            this.barTransform.height = this.slotsLayout.cellSize.height;
            this.slotsLayout.updateLayout();
            this.barWidget.updateAlignment();
        }
    }

    private renderSlot(
        slot: MainResBarSlot | null,
        cell: ResBarSlot | null,
        iconFrame?: SpriteFrame | null,
    ): void {
        if (!slot) return;
        slot.render(cell, iconFrame);
        if (slot.isFeedbackPlaying) this.feedbackActive = true;
    }

    private async readTables(): Promise<
        [readonly IResPropertyRow[] | null, readonly IOpenRefRow[] | null, readonly IItemRefRow[] | null]
    > {
        const fromOpen = this.openRefId > 0;
        return Promise.all([
            this.readTable<IResPropertyRow>(ROLE_PROPERTY_TABLE),
            fromOpen ? this.readTable<IOpenRefRow>(OPEN_TABLE) : null,
            fromOpen ? this.readTable<IItemRefRow>(ITEM_TABLE) : null,
        ]);
    }

    private async readTable<T>(name: string): Promise<readonly T[] | null> {
        if (tableCache.has(name)) {
            return (tableCache.get(name) as readonly T[] | null) ?? null;
        }
        try {
            const rows = ((await RefUtil.instance.getRefAllAsync(name)) as readonly T[] | null) ?? null;
            if (rows) tableCache.set(name, rows);
            return rows;
        } catch (error) {
            console.warn(`[ResBar] ${name} 表读取失败，走兜底口径`, error);
            return null;
        }
    }

    private resolveCells(
        openRows: readonly IOpenRefRow[] | null,
        propRows: readonly IResPropertyRow[] | null,
        itemRows: readonly IItemRefRow[] | null,
    ): { keys: readonly string[]; iconByKey: ReadonlyMap<string, string> } {
        const iconByKey = new Map<string, string>();
        if (this.openRefId > 0) {
            const cells = resolveResBarCells(this.openRefId, openRows, propRows, itemRows);
            const usable = cells.filter((cell) => cell.kind === ResBarCell.RoleProperty && cell.key !== '');
            if (usable.length === 0 && cells.length === 0) {
                console.warn(
                    `[ResBar] open.json refId=${this.openRefId} 解析不出货币（表缺失 / 该行没配 resShowType），回退 resKeys`,
                );
            } else if (usable.length < cells.length) {
                const skipped = cells.filter((cell) => cell.kind !== ResBarCell.RoleProperty || cell.key === '');
                console.warn(
                    `[ResBar] refId=${this.openRefId} 有 ${skipped.length} 格的数据源还没接（` +
                        skipped.map((cell) => `${cell.refId}:${cell.kind}`).join(' / ') +
                        `），本次只画 ${usable.length} 格`,
                );
            }
            if (usable.length > 0) {
                for (const cell of usable) iconByKey.set(cell.key, cell.icon);
                return { keys: this.clampKeys(usable.map((cell) => cell.key)), iconByKey };
            }
        }
        return { keys: this.clampKeys(parseResKeys(this.resKeys)), iconByKey };
    }

    private clampKeys(keys: readonly string[]): readonly string[] {
        if (keys.length <= RES_BAR_MAX_SLOTS) return keys;
        console.warn(
            `[ResBar] keys 有 ${keys.length} 个，超过 ${RES_BAR_MAX_SLOTS} 格上限，只显示前 ${RES_BAR_MAX_SLOTS} 个`,
        );
        return keys.slice(0, RES_BAR_MAX_SLOTS);
    }
}
