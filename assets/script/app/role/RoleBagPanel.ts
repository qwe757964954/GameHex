import {
    _decorator, Component, Label, Node, type SpriteFrame, Widget,
} from 'cc';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { RoleEvent, RoleIntent } from './RoleEvents';
import { ROLE_BAG_ICON_FULL_BOX, RoleBagKind, roleBagIconBox, type IRoleDecomposeResult, type IRoleGemEntry, type IRoleBagEntry, type RoleBagTabId } from './RoleTypes';
import { ItemInfoPage } from '../itemdetail/ItemInfoPage';
import { loadRoleBagIcon, loadRoleQualityFrame } from './RoleArtLoader';
import type { IRoleUiPort } from './RoleUiPort';
import { bagCountText, bagRankText } from './RoleTable';
import { ROLE_TEXTS } from './RoleTexts';
import { RoleBagItem } from './RoleBagItem';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('RoleBagPanel')
export class RoleBagPanel extends Component {
    @property({ type: Node, tooltip: 'Grid：背包网格节点（其上挂 VirtualScrollView，gridCount=6）' })
    grid: Node = null!;

    @property({ type: Node, tooltip: 'EmptyTip：空背包提示（无条目时显示）' })
    emptyTip: Node = null!;

    private list: VirtualScrollView = null!;

    private panelWidget: Widget = null!;
    private panelTopBase = 0;
    private topExtra = 0;

    private emptyTipLabel: Label = null!;

    private entries: IRoleBagEntry[] = [];
    private iconFrames: Array<SpriteFrameLike> = [];
    private readonly qualityFrames = new Map<number, SpriteFrameLike>();
    private revision = 0;
    private inited = false;
    private port: IRoleUiPort | null = null;

    private tab: RoleBagTabId = 1;

    protected onLoad(): void {
        this.ensureInit();
    }

    private ensureInit(): void {
        if (this.inited) return;
        this.inited = true;

        this.list = this.grid.getComponent(VirtualScrollView);
        this.panelWidget = this.node.getComponent(Widget);
        this.panelTopBase = this.panelWidget.top;
        this.emptyTipLabel = this.emptyTip.getComponent(Label);

        this.list.renderItemFn = (node: Node, index: number) => this.renderItem(node, index);
        this.list.onItemClickFn = (_node: Node, index: number) => this.onItemClick(index);
    }

    bindPort(port: IRoleUiPort): void {
        this.port = port;
    }

    async show(tab: RoleBagTabId, gemEquipId = 0): Promise<void> {
        this.ensureInit();
        this.tab = tab;

        const entries = this.port?.bagEntries(tab) ?? [];
        const filtered = tab === 1 && gemEquipId
            ? entries.filter(entry => (entry as IRoleGemEntry).equipId === gemEquipId)
            : [...entries];

        await this.present(filtered, ROLE_TEXTS.equipEmpty);
        this.list.refreshViewportSize();
    }

    setTopExtra(extra: number): void {
        this.ensureInit();
        if (extra === this.topExtra) return;
        this.topExtra = extra;
        this.panelWidget.top = this.panelTopBase - extra;
        this.panelWidget.updateAlignment();
        this.list.refreshViewportSize();
    }

    async finishDecompose(result: IRoleDecomposeResult): Promise<void> {
        if (!this.isValid) return;
        if (result.status !== NetRequestStatus.Ok) {
            FW.showTip(ROLE_TEXTS.decomposeFailed);
            return;
        }
        if (result.rewards.length === 0) FW.showTip(ROLE_TEXTS.decomposeDone);
        await this.show(this.tab);
        EventMgr.instance.emit(RoleEvent.EquipChanged);
    }

    hide(): void {
        this.ensureInit();
        this.revision += 1;
        this.entries = [];
        this.iconFrames = [];
        this.list.refreshList(0);
    }

    private async present(entries: IRoleBagEntry[], emptyText: string): Promise<boolean> {
        const rev = (this.revision += 1);
        this.entries = entries;

        const icons = await Promise.all(entries.map((e) => loadRoleBagIcon(e)));
        if (rev !== this.revision) return false;
        this.iconFrames = icons;

        const qualities = Array.from(new Set([1, ...entries.map((e) => e.quality)]));
        await Promise.all(qualities.map(async (q) => {
            this.qualityFrames.set(q, await loadRoleQualityFrame(q));
        }));
        if (rev !== this.revision) return false;

        this.list.refreshList(this.entries.length);
        this.list.scrollToTop(false);
        this.emptyTipLabel.string = emptyText;
        this.emptyTip.active = this.entries.length === 0;
        return true;
    }

    private renderItem(node: Node, index: number): void {
        const item = node.getComponent(RoleBagItem);
        if (!item) return;

        const entry = this.entries[index];
        if (!entry) {
            node.active = false;
            return;
        }

        const gem = entry.kind === RoleBagKind.Gem ? entry as IRoleGemEntry : null;
        const iconFrame = this.iconFrames[index] ?? null;
        const iconBox = entry.kind === RoleBagKind.Item && iconFrame
            ? roleBagIconBox(entry.resId, iconFrame.originalSize)
            : ROLE_BAG_ICON_FULL_BOX;
        item.render(
            this.qualityFrames.get(entry.quality) ?? null,
            iconFrame,
            {
                selected: false,
                equipped: entry.equipped,
                upMark: entry.upMark,
                redDot: false,
                masked: gem?.masked ?? false,
                checked: false,
            },
            bagCountText(entry),
            bagRankText(entry),
            iconBox,
        );
    }

    private onItemClick(index: number): void {
        const entry = this.entries[index];
        if (!entry) return;
        if (entry.kind === RoleBagKind.Gem) {
            EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Gem, id: (entry as IRoleGemEntry).gemId });
            return;
        }
        if (entry.kind === RoleBagKind.Equip) {
            if (entry.uniqueId) EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Equip, id: entry.uniqueId });
            return;
        }
        void ItemInfoPage.open({
            userData: { resId: entry.resId, number: entry.count },
            allowMultiple: true,
        });
    }
}

type SpriteFrameLike = SpriteFrame | null;
