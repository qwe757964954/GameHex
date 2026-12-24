import { _decorator, CCInteger, Component, Layout, type SpriteFrame, UITransform, Widget } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../cache/CacheMgr';
import { readRoleRow } from '../main/MainRoleRow';
import { MainResBarSlot } from '../main/MainResBarSlot';
import { buildResBarSlots, buildRoleResBarSlots, formatResBarAmountText, type ResBarSlot } from '../main/MainResBarTypes';
import { ITEM_TABLE, OPEN_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import {
    IItemRefRow, IOpenRefRow, IResPropertyRow, RES_BAR_MAX_SLOTS,
    parseResKeys, resIconArt, resolveResBarCells, ResBarCell, ResBarEvent, type IResBarShortageEvent,
} from './ResTypes';

const { ccclass, property } = _decorator;

export interface IResBarEntry {
    readonly key: string;
    readonly amount: number;
    readonly iconArt?: string;
    readonly iconFrame?: SpriteFrame | null;
    readonly showPlus?: boolean;
    /** 上限（体力 `当前/上限` 用；缺省 0） */
    readonly cap?: number;
    /** 已知时的显示文本；缺省用 formatResBarAmountText 生成 */
    readonly valueText?: string;
    /** false = 数值未知：只显示 valueText，不播增减反馈 */
    readonly amountKnown?: boolean;
    /** 滚动/收尾文本口径（如大地图 K 缩写）；缺省走 formatResBarAmountText */
    readonly formatAmount?: (amount: number, cap: number) => string;
}

interface IResolvedConfig {
    readonly keys: readonly string[];
    readonly iconByKey: ReadonlyMap<string, string>;
    readonly propRows: readonly IResPropertyRow[] | null;
}

const tableCache = new Map<string, readonly unknown[] | null>();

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

    @property({ type: MainResBarSlot, tooltip: 'Res3：第 4 格（大地图基地 4 格 / 世界 5 格网格；不足时整格隐藏）' })
    slot3: MainResBarSlot | null = null;

    @property({ type: MainResBarSlot, tooltip: 'Res4：第 5 格（大地图世界模式金币格；不足时整格隐藏）' })
    slot4: MainResBarSlot | null = null;

    @property({ type: CCInteger, tooltip: 'openRefId：open.json 的 refId（如天赋页 18）；0 = 用 resKeys' })
    openRefId = 0;

    @property({ tooltip: 'resKeys：逗号分隔的 roleProperty 名（如 coin,gold）；openRefId>0 时作兜底' })
    resKeys = 'coin,gold';

    @property({ tooltip: '外部快照模式：关闭 CmdRole 自订阅，由宿主调用 renderEntries 驱动' })
    itemMode = false;

    private loading = false;
    private dirty = false;

    private resolved: IResolvedConfig | null = null;

    private lastSignature = '';

    private feedbackActive = false;

    private onRoleCacheUpdate = (): void => {
        if (this.resolved) {
            this.syncFromRoleCache(this.resolved);
            return;
        }
        void this.reload();
    };

    onLoad(): void {
        EventMgr.instance.on(ResBarEvent.Shortage, this.onShortage, this);
        if (this.itemMode) return;
        CacheMgr.instance.setEventUpdate('CmdRole', this, this.onRoleCacheUpdate);
        void this.reload();
    }

    onDestroy(): void {
        EventMgr.instance.off(ResBarEvent.Shortage, this.onShortage, this);
        if (this.itemMode) return;
        CacheMgr.instance.removeEventUpdate('CmdRole', this, this.onRoleCacheUpdate);
    }

    private onShortage(event: IResBarShortageEvent): void {
        const key = event?.key ?? '';
        if (!key || !this.node.activeInHierarchy) return;
        for (const slot of [this.slot0, this.slot1, this.slot2]) {
            if (!slot || slot.resourceKey !== key) continue;
            slot.playShortageFeedback();
            if (slot.isFeedbackPlaying) this.feedbackActive = true;
        }
    }

    renderEntries(entries: readonly IResBarEntry[]): void {
        const limited = entries.slice(0, RES_BAR_MAX_SLOTS);
        const slots: ResBarSlot[] = limited.map((entry) => {
            const cap = entry.cap ?? 0;
            return {
                key: entry.key,
                amount: entry.amount,
                cap,
                valueText: entry.valueText ?? formatResBarAmountText(entry.key, entry.amount, cap),
                iconArt: entry.iconArt ?? '',
                showPlus: entry.showPlus ?? true,
                amountKnown: entry.amountKnown,
                formatAmount: entry.formatAmount,
            };
        });
        const frames = limited.map((entry) => entry.iconFrame);
        this.lastSignature = '';
        this.renderSlots(slots, frames);
    }

    async reload(): Promise<void> {
        if (this.itemMode) return;
        if (this.loading) {
            this.dirty = true;
            return;
        }
        this.loading = true;
        this.dirty = false;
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
            if (this.dirty) {
                this.dirty = false;
                if (this.isValid && this.resolved) this.syncFromRoleCache(this.resolved);
            }
        }
    }

    update(dt: number): void {
        if (!this.feedbackActive) return;
        let busy = false;
        if (this.slot0) busy = this.slot0.step(dt) || busy;
        if (this.slot1) busy = this.slot1.step(dt) || busy;
        if (this.slot2) busy = this.slot2.step(dt) || busy;
        if (this.slot3) busy = this.slot3.step(dt) || busy;
        if (this.slot4) busy = this.slot4.step(dt) || busy;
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
        this.renderSlot(this.slot0, slots[0] ?? null, iconFrames?.[0]);
        this.renderSlot(this.slot1, slots[1] ?? null, iconFrames?.[1]);
        this.renderSlot(this.slot2, slots[2] ?? null, iconFrames?.[2]);
        this.renderSlot(this.slot3, slots[3] ?? null, iconFrames?.[3]);
        this.renderSlot(this.slot4, slots[4] ?? null, iconFrames?.[4]);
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
