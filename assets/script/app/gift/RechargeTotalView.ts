import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { RECHARGE_TEXTS, formatText } from './GiftTexts';
import type { IGiftSlotFrame } from './GiftRewardSlot';
import { RechargeChest } from './RechargeChest';
import { RechargeProgressBar } from './RechargeProgressBar';
import { RechargeTotalRow, type IRechargeTotalRowTexts } from './RechargeTotalRow';
import { RechargeRowState } from './RechargeActivityTable';

const { ccclass, property } = _decorator;

export interface IRechargeTotalRowPresent {
    readonly title: string;
    readonly state: RechargeRowState;
    readonly rechargeProcess: number;
    readonly slots: readonly IGiftSlotFrame[];
}

export interface IRechargeTotalChestPresent {
    readonly rechargeProcess: number;
    readonly taken: boolean;
    readonly reachable: boolean;
    readonly progressText: string;
    readonly qualityFrame: SpriteFrame | null;
    readonly iconFrame: SpriteFrame | null;
}

export interface IRechargeTotalPresentData {
    readonly selectedTab: number;
    readonly tabOrder: readonly number[];
    readonly tabLabels: ReadonlyMap<number, string>;
    readonly introText: string;
    readonly progressValue: number;
    readonly progressMax: number;
    readonly listActivityId: number;
    readonly chestActivityId: number;
    readonly chests: readonly IRechargeTotalChestPresent[];
    readonly rows: readonly IRechargeTotalRowPresent[];
}

@ccclass('RechargeTotalView')
export class RechargeTotalView extends Component {
    @property({ type: [Node], tooltip: 'TabTotal/TabGift：两个页签（按 x 排序）' })
    tabs: Node[] = [];

    @property({ type: RechargeProgressBar, tooltip: 'RechargeTopProgress：顶部总进度条（原稿不带文本）' })
    topProgress: RechargeProgressBar = null!;

    @property({ type: Label, tooltip: 'RechargeIntro/Text：活动介绍正文' })
    introLabel: Label = null!;

    @property({ type: [RechargeChest], tooltip: 'Chest1/Chest2：顶部两个宝箱（按 x 排序）' })
    chests: RechargeChest[] = [];

    @property({ type: VirtualScrollView, tooltip: 'List：档位行列表（自带虚拟列表 + Mask）' })
    rowList: VirtualScrollView = null!;

    onSwitchTab: ((tab: number) => void) | null = null;

    onClaim: ((activityId: number, rechargeProcess: number) => void) | null = null;

    onGoto: ((rechargeProcess: number) => void) | null = null;

    private rowViews: IRechargeTotalRowPresent[] = [];

    private chestViews: readonly IRechargeTotalChestPresent[] = [];

    private tabOrder: readonly number[] = [];

    private selectedTab = 0;

    private listActivityId = 0;

    private chestActivityId = 0;

    private tabOnFrame: SpriteFrame | null = null;

    private tabOffFrame: SpriteFrame | null = null;

    protected onLoad(): void {
        this.captureTabFrames();

        const tabs = this.tabsSorted;
        for (let index = 0; index < tabs.length; index++) {
            tabs[index].on(Button.EventType.CLICK, this.onTabButtonClick, this);
        }

        const chests = this.chestsSorted;
        for (let index = 0; index < chests.length; index++) {
            chests[index].onAction = () => this.emitChest(index);
        }
        this.rowList.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    present(data: IRechargeTotalPresentData): void {
        this.tabOrder = data.tabOrder;
        this.selectedTab = data.selectedTab;
        this.listActivityId = data.listActivityId;
        this.chestActivityId = data.chestActivityId;

        this.presentTabs(data);
        this.presentIntro(data.introText);
        this.presentTop(data);
        this.presentChests(data.chests);
        this.presentRows(data.rows);
    }

    private get tabsSorted(): Node[] {
        return this.tabs.slice().sort((a, b) => a.position.x - b.position.x);
    }

    private get chestsSorted(): RechargeChest[] {
        return this.chests.slice().sort((a, b) => a.node.position.x - b.node.position.x);
    }

    private captureTabFrames(): void {
        const tabs = this.tabsSorted;
        this.tabOnFrame = tabs[0]?.getComponent(Sprite)?.spriteFrame ?? null;
        this.tabOffFrame = tabs[1]?.getComponent(Sprite)?.spriteFrame ?? null;
    }

    private presentTabs(data: IRechargeTotalPresentData): void {
        const tabs = this.tabsSorted;
        for (let index = 0; index < tabs.length; index++) {
            const tab = data.tabOrder[index];
            const node = tabs[index];
            if (tab === undefined) {
                node.active = false;
                continue;
            }
            node.active = true;
            const selected = tab === data.selectedTab;
            const sprite = node.getComponent(Sprite);
            const frame = selected ? this.tabOnFrame : this.tabOffFrame;
            if (sprite && frame) sprite.spriteFrame = frame;
            const label = node.getChildByName('Label')?.getComponent(Label);
            if (label) label.string = data.tabLabels.get(tab) ?? '';
        }
    }

    private onTabButtonClick(button?: Button): void {
        const node = button?.node;
        if (!node) return;
        const index = this.tabsSorted.indexOf(node);
        if (index >= 0) this.emitSwitch(index);
    }

    private emitSwitch(index: number): void {
        const tab = this.tabOrder[index];
        if (tab === undefined || tab === this.selectedTab) return;
        this.onSwitchTab?.(tab);
    }

    private presentIntro(text: string): void {
        this.introLabel.node.parent.active = text.length > 0;
        this.introLabel.string = text;
    }

    private presentTop(data: IRechargeTotalPresentData): void {
        this.topProgress.render(data.progressValue, data.progressMax);
    }

    private presentChests(chests: readonly IRechargeTotalChestPresent[]): void {
        this.chestViews = Array.from(chests);
        const views = this.chestsSorted;
        for (let index = 0; index < views.length; index++) {
            const view = chests[index];
            if (!view) {
                views[index].hide();
                continue;
            }
            views[index].render(view.taken, view.reachable, view.progressText, view.qualityFrame, view.iconFrame);
        }
    }

    private emitChest(index: number): void {
        const view = this.chestViews[index];
        if (!view) return;
        if (view.taken || !view.reachable) return;
        this.onClaim?.(this.chestActivityId, view.rechargeProcess);
    }

    private presentRows(rows: readonly IRechargeTotalRowPresent[]): void {
        this.rowViews = Array.from(rows);
        this.rowList.refreshList(this.rowViews);
        this.rowList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const view = node.getComponent(RechargeTotalRow);
        view.onAction = () => {
            const row = this.rowViews[index];
            if (!row) return;
            if (row.state === RechargeRowState.Claimable) this.onClaim?.(this.listActivityId, row.rechargeProcess);
            else if (row.state === RechargeRowState.Undone) this.onGoto?.(row.rechargeProcess);
        };

        const row = this.rowViews[index];
        if (!row) {
            view.hide();
            return;
        }
        view.render(
            row.title,
            row.state,
            RECHARGE_TOTAL_ROW_TEXTS,
            row.slots,
            null,
        );
    }

    static rowTitle(rechargeProcess: number, curProcess: number): string {
        return formatText(RECHARGE_TEXTS.totalRowTitle, rechargeProcess, curProcess);
    }

    static chestProgress(curProcess: number, rechargeProcess: number): string {
        return formatText(RECHARGE_TEXTS.progressText, curProcess, rechargeProcess);
    }
}

const RECHARGE_TOTAL_ROW_TEXTS: IRechargeTotalRowTexts = {
    claim: RECHARGE_TEXTS.btnClaim,
    goto: RECHARGE_TEXTS.btnGoto,
};
