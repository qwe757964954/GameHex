import {
    _decorator, Button, instantiate, Label, Node, UITransform,
} from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import type { IPopupOpenParams } from '../../framework/ui/PopupDef';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import type { IRoleUiPort } from './RoleUiPort';
import { RoleEvent, type RoleOutputEvent, RoleIntent, RoleOutput } from './RoleEvents';
import { EquipDecomposeFilterPickEvent, EquipDecomposeFilterRow } from './EquipDecomposeFilterRow';
import { EquipDecomposeItem, type IEquipDecomposeItemViewData } from './EquipDecomposeItem';
import {
    EQUIP_DECOMPOSE_MAX,
    EQUIP_DECOMPOSE_QUALITY_MAX,
    autoSelectDecompose,
    decomposeFitsFilter,
    decomposeRankOptions,
    toggleDecomposeSelection,
    type IEquipDecomposeFilter,
} from './EquipDecomposeTable';
import { ROLE_TEXTS, roleQualityName } from './RoleTexts';
import { bagRankText } from './RoleTable';
import { loadRoleBagIcon, loadRoleQualityFrame } from './RoleArtLoader';
import type { IRoleBagEntry } from './RoleTypes';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

enum FilterMenu {
    Rank = 'rank',
    Quality = 'quality',
}

export interface IEquipDecomposeOpenParams {
    port: IRoleUiPort;
}

@ccclass('EquipDecomposePopup')
export class EquipDecomposePopup extends PopupBase {
    static prefabPath = 'ui/Role/EquipDecomposePopup';

    @property({ type: Button, tooltip: '关闭按钮' })
    btnClose: Button = null!;

    @property({ type: Button, tooltip: '阶级筛选条' })
    btnRankFilter: Button = null!;

    @property({ type: Label, tooltip: '阶级筛选标题' })
    private rankFilterLabel: Label = null!;

    @property({ type: Node, tooltip: '阶级筛选展开箭头' })
    rankArrow: Node = null!;

    @property({ type: Button, tooltip: '品质筛选条' })
    btnQualityFilter: Button = null!;

    @property({ type: Label, tooltip: '品质筛选标题' })
    private qualityFilterLabel: Label = null!;

    @property({ type: Node, tooltip: '品质筛选展开箭头' })
    qualityArrow: Node = null!;

    @property({ type: UITransform, tooltip: '阶级下拉列表' })
    rankList: UITransform = null!;

    @property({ type: UITransform, tooltip: '品质下拉列表' })
    qualityList: UITransform = null!;

    @property({ type: UITransform, tooltip: '下拉行模板（隐藏）' })
    filterRowTemplate: UITransform = null!;

    @property({ tooltip: '下拉列表顶部内边距' })
    filterPaddingTop = 0;

    @property({ tooltip: '下拉列表底部内边距' })
    filterPaddingBottom = 0;

    @property({ type: VirtualScrollView, tooltip: '装备虚拟网格' })
    grid: VirtualScrollView = null!;

    @property({ type: Node, tooltip: '空态提示' })
    emptyLabel: Node = null!;

    @property({ type: Node, tooltip: '奖励格容器' })
    rewardContent: Node = null!;

    @property({ type: Node, tooltip: '奖励格模板（潜藏）' })
    rewardTemplate: Node = null!;

    @property({ type: Button, tooltip: '分解按钮' })
    btnConfirm: Button = null!;

    private rankLimit = -1;
    private qualityLimit = -1;
    private menu: FilterMenu | null = null;
    private readonly selectedIds = new Set<string>();
    private readonly rankRows: EquipDecomposeFilterRow[] = [];
    private readonly qualityRows: EquipDecomposeFilterRow[] = [];
    private decomposePending = false;
    private refreshRevision = 0;
    private items: readonly IEquipDecomposeItemViewData[] = [];
    private readonly itemViews = new Map<Node, EquipDecomposeItem>();
    private port: IRoleUiPort | null = null;

    protected onInit(): void {
        this.grid.renderItemFn = this.renderGridItem.bind(this);
        this.bindEvents();
    }

    protected onOpen(params?: IPopupOpenParams<IEquipDecomposeOpenParams> | IEquipDecomposeOpenParams): Promise<void> {
        const data = (params && 'userData' in params ? params.userData : params) as IEquipDecomposeOpenParams | undefined;
        this.port = data?.port ?? this.port;
        this.rankLimit = -1;
        this.qualityLimit = -1;
        this.decomposePending = false;
        this.hideFilterLists();
        this.selectFiltered();
        this.renderControls();
        EventMgr.instance.on(RoleEvent.Output, this.onRoleOutput, this);
        EventMgr.instance.on(RoleEvent.DecomposeItemClick, this.onItemClick, this);
        return this.refresh();
    }

    protected onClose(): void {
        EventMgr.instance.offTarget(this);
        this.decomposePending = false;
        this.menu = null;
    }

    onDestroy(): void {
        EventMgr.instance.offTarget(this);
        super.onDestroy();
    }

    protected canCloseOnBlank(): boolean {
        if (this.menu !== null) {
            this.hideFilterLists();
            return false;
        }
        return true;
    }

    private bindEvents(): void {
        this.btnClose.node.on(Button.EventType.CLICK, this.onCloseButtonClick, this);
        this.btnRankFilter.node.on(Button.EventType.CLICK, this.onRankFilterClick, this);
        this.btnQualityFilter.node.on(Button.EventType.CLICK, this.onQualityFilterClick, this);
        this.rankList.node.on(EquipDecomposeFilterPickEvent.TYPE, this.pickRank, this);
        this.qualityList.node.on(EquipDecomposeFilterPickEvent.TYPE, this.pickQuality, this);
        this.btnConfirm.node.on(Button.EventType.CLICK, this.onConfirmButtonClick, this);
    }

    private onCloseButtonClick(): void {
        this.close();
    }

    private onRankFilterClick(): void {
        this.toggleMenu(FilterMenu.Rank);
    }

    private onQualityFilterClick(): void {
        this.toggleMenu(FilterMenu.Quality);
    }

    private onConfirmButtonClick(): void {
        this.confirm();
    }

    private toggleMenu(menu: FilterMenu): void {
        this.menu = this.menu === menu ? null : menu;
        this.applyMenuState();
    }

    private hideFilterLists(): void {
        this.menu = null;
        this.applyMenuState();
    }

    private applyMenuState(): void {
        this.rankList.node.active = this.menu === FilterMenu.Rank;
        this.qualityList.node.active = this.menu === FilterMenu.Quality;
        this.rankArrow.setScale(1, this.menu === FilterMenu.Rank ? 1 : -1, 1);
        this.qualityArrow.setScale(1, this.menu === FilterMenu.Quality ? 1 : -1, 1);
        this.renderFilterChecks();
    }

    private syncFilterOptions(entries: readonly IRoleBagEntry[]): void {
        this.syncRankRows(decomposeRankOptions(this.candidateFacts(entries)));
        this.buildQualityRows();
        this.renderFilterChecks();
        this.renderFilterTitles();
    }

    private syncRankRows(ranks: readonly number[]): void {
        const values = [-1, ...ranks];
        const unchanged = values.length === this.rankRows.length
            && values.every((value, index) => value === this.rankRows[index].value);
        if (unchanged) return;

        this.clearFilterRows(this.rankRows);
        for (const value of values) {
            this.rankRows.push(this.createFilterRow(
                this.rankList.node,
                value < 0 ? ROLE_TEXTS.decomposeAll : `${value}阶及以下`,
                value,
            ));
        }
        if (!values.includes(this.rankLimit)) this.rankLimit = -1;
        this.layoutFilterRows(this.rankList, this.rankRows);
    }

    private buildQualityRows(): void {
        if (this.qualityRows.length > 0) return;
        this.qualityRows.push(this.createFilterRow(
            this.qualityList.node, ROLE_TEXTS.decomposeAll, -1,
        ));
        for (let quality = 1; quality <= EQUIP_DECOMPOSE_QUALITY_MAX; quality++) {
            this.qualityRows.push(this.createFilterRow(
                this.qualityList.node, `${roleQualityName(quality)}及以下`, quality,
            ));
        }
        this.layoutFilterRows(this.qualityList, this.qualityRows);
    }

    private clearFilterRows(rows: EquipDecomposeFilterRow[]): void {
        for (const row of rows) {
            row.node.removeFromParent();
            row.node.destroy();
        }
        rows.length = 0;
    }

    private createFilterRow(list: Node, text: string, value: number): EquipDecomposeFilterRow {
        const node = instantiate(this.filterRowTemplate.node);
        const row = node.getComponent(EquipDecomposeFilterRow);
        if (!row) {
            node.destroy();
            throw new Error('FilterRowTemplate 缺少 EquipDecomposeFilterRow 组件');
        }
        node.name = value < 0 ? 'Option_All' : `Option_${value}`;
        row.render(text, value);
        list.addChild(node);
        node.active = true;
        return row;
    }

    private layoutFilterRows(list: UITransform, rows: readonly EquipDecomposeFilterRow[]): void {
        const rowHeight = this.filterRowTemplate.height;
        const height = this.filterPaddingTop + this.filterPaddingBottom + rows.length * rowHeight;
        list.height = height;
        for (let index = 0; index < rows.length; index++) {
            rows[index].node.setPosition(0, height - this.filterPaddingTop - (index + 0.5) * rowHeight);
        }
    }

    private renderFilterChecks(): void {
        for (const row of this.rankRows) {
            row.renderSelection(this.rankLimit);
        }
        for (const row of this.qualityRows) {
            row.renderSelection(this.qualityLimit);
        }
    }

    private renderFilterTitles(): void {
        this.rankFilterLabel.string = this.rankLimit < 0
            ? ROLE_TEXTS.decomposeAll
            : ROLE_TEXTS.decomposeRank(this.rankLimit);
        this.qualityFilterLabel.string = this.qualityLimit < 0
            ? ROLE_TEXTS.decomposeAll
            : ROLE_TEXTS.decomposeQuality(this.qualityLimit);
    }

    private pickRank(event: EquipDecomposeFilterPickEvent): void {
        this.rankLimit = event.value;
        this.onFilterChanged();
    }

    private pickQuality(event: EquipDecomposeFilterPickEvent): void {
        this.qualityLimit = event.value;
        this.onFilterChanged();
    }

    private onFilterChanged(): void {
        this.hideFilterLists();
        this.selectFiltered();
        this.renderFilterTitles();
        void this.refresh();
    }

    private filter(): IEquipDecomposeFilter {
        return { rank: this.rankLimit, quality: this.qualityLimit };
    }

    private candidateFacts(entries: readonly IRoleBagEntry[]): Array<{
        uniqueId: string; rank: number; quality: number; decompose: number; equipped: boolean;
    }> {
        return entries.map(entry => ({
            uniqueId: entry.uniqueId ?? '',
            rank: entry.rank,
            quality: entry.quality,
            decompose: entry.decompose ?? 0,
            equipped: entry.equipped,
        }));
    }

    private selectFiltered(): void {
        this.selectedIds.clear();
        const entries = this.port?.decomposeCandidates() ?? [];
        for (const id of autoSelectDecompose(this.candidateFacts(entries), this.filter())) {
            this.selectedIds.add(id);
        }
        this.renderFilterChecks();
    }

    private onItemClick(uniqueId: string, source?: object): void {
        if (this.decomposePending || !(source instanceof EquipDecomposeItem)
            || !source.node.active || this.itemViews.get(source.node) !== source) return;
        const result = toggleDecomposeSelection(Array.from(this.selectedIds), uniqueId, EQUIP_DECOMPOSE_MAX);
        if (result.rejected === 'limit') {
            FW.showTip(ROLE_TEXTS.decomposeLimit);
            return;
        }
        this.selectedIds.clear();
        for (const id of result.selected) this.selectedIds.add(id);
        this.hideFilterLists();
        this.renderChecks();
        this.renderSummary();
    }

    private async refresh(): Promise<void> {
        const context = this.popupOpenContext;
        if (!context || context.cancelled || !this.port) return;
        const revision = ++this.refreshRevision;
        const all = this.port.decomposeCandidates();
        this.syncFilterOptions(all);
        const filter = this.filter();
        const filtered = all.filter(entry => decomposeFitsFilter(entry.rank, entry.quality, filter));
        const items = await Promise.all(filtered.map(async entry => {
            const uniqueId = entry.uniqueId ?? '';
            const [iconFrame, qualityFrame] = await Promise.all([
                uniqueId ? loadRoleBagIcon(entry) : null,
                loadRoleQualityFrame(entry.quality),
            ]);
            return {
                uniqueId,
                iconFrame,
                qualityFrame,
                rankText: bagRankText(entry),
                levelText: entry.rank > 0 ? `Lv.${entry.rank}` : '',
            };
        }));
        if (!this.isValid || context.cancelled || revision !== this.refreshRevision) return;

        this.renderGrid(items);
        this.renderSummary();
    }

    private renderGrid(items: readonly IEquipDecomposeItemViewData[]): void {
        this.items = items;
        const empty = items.length === 0;
        this.emptyLabel.active = empty;
        this.grid.setTotalCount(items.length);
        this.grid.node.active = !empty;
        if (empty) return;

        const scroll = this.grid.nativeScrollView;
        scroll.stopAutoScroll();
        scroll.scrollToTop();
    }

    private renderGridItem(node: Node, index: number): void {
        let item = this.itemViews.get(node);
        if (!item) {
            item = node.getComponent(EquipDecomposeItem);
            if (!item) throw new Error('ItemTemplate 缺少 EquipDecomposeItem 组件');
            this.itemViews.set(node, item);
        }
        const data = this.items[index];
        item.render(data, this.selectedIds.has(data.uniqueId));
    }

    private renderChecks(): void {
        for (const item of this.itemViews.values()) {
            if (item.node.active) item.renderSelection(this.selectedIds.has(item.uniqueId));
        }
    }

    private renderSummary(): void {
        const summary = this.port?.decomposeSummary(Array.from(this.selectedIds))
            ?? { ids: [], count: 0, gain: 0, resId: 0 };
        this.renderReward(summary.gain);
        this.renderControls(summary.count > 0);
    }

    private renderReward(gain: number): void {
        for (const child of this.rewardContent.children.slice()) {
            child.removeFromParent();
            child.destroy();
        }
        const visible = gain > 0;
        this.rewardContent.active = visible;
        if (!visible) return;

        const cell = instantiate(this.rewardTemplate);
        cell.active = true;
        cell.name = 'RewardCell_0';
        this.rewardContent.addChild(cell);
        const count = cell.getChildByName('Count')?.getComponent(Label);
        if (count) count.string = `${gain}`;
    }

    private confirm(): void {
        if (this.decomposePending || this.selectedIds.size === 0) return;
        this.decomposePending = true;
        this.renderControls();
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Decompose, ids: Array.from(this.selectedIds) });
    }

    private renderControls(hasSelection = this.selectedIds.size > 0): void {
        const available = !this.decomposePending;
        this.btnConfirm.interactable = available && hasSelection;
        this.btnClose.interactable = available;
        this.btnRankFilter.interactable = available;
        this.btnQualityFilter.interactable = available;
    }

    private onRoleOutput(output: RoleOutputEvent): void {
        if (!this.decomposePending || output.kind !== RoleOutput.DecomposeDone) return;
        this.decomposePending = false;
        if (output.status === NetRequestStatus.Ok) {
            this.close();
            return;
        }
        this.renderControls();
        void this.refresh();
    }
}
