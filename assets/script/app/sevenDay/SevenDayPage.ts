import { _decorator, Button, Color, game, Label, Node } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { FW } from '../../framework/FW';
import { requestMainJump } from '../main/MainJump';
import { loadArt } from '../card/CardLineupIcons';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { sevenDayRepository, type ISevenDayRepository } from './SevenDayRepository';
import { loadQualityFrameMap } from '../common/QualityFrameLoader';
import { SevenDaySessionCoordinator, type ISevenDayViewState } from './SevenDaySessionCoordinator';
import { SevenDayDayTab } from './SevenDayDayTab';
import { SevenDayPageTab } from './SevenDayPageTab';
import { SevenDayPointBox } from './SevenDayPointBox';
import { SevenDayRewardRow } from './SevenDayRewardRow';

const { ccclass, property } = _decorator;

@ccclass('SevenDayPage')
export class SevenDayPage extends PopupBase {
    static prefabPath = 'ui/SevenDay/SevenDay';

    @property({ type: Node, tooltip: 'CloseBtn：右上角关闭按钮（挂 cc.Button）' })
    closeButton: Node = null!;

    @property({ type: Label, tooltip: 'TimeLabel：剩余时间（`3天12时`）' })
    timeLabel: Label = null!;

    @property({ type: Node, tooltip: 'TabBar：页签栏（`pageTabs` 的父节点，`SHOW_PAGE_TAB_BAR` 关时整块隐藏）' })
    tabBar: Node = null!;

    @property({ type: [SevenDayDayTab], tooltip: 'DayBar 下的 7 个天数按钮（按 Day1 → Day7 顺序拖进来）' })
    dayTabs: SevenDayDayTab[] = [];

    @property({ type: [SevenDayPageTab], tooltip: 'TabBar 下的页签（按 Tab1 → Tab3 顺序拖进来）' })
    pageTabs: SevenDayPageTab[] = [];

    @property({ type: [SevenDayPointBox], tooltip: 'BoxBar 下的 5 个积分宝箱（按 Box1 → Box5 顺序拖进来）' })
    boxes: SevenDayPointBox[] = [];

    @property({ type: VirtualScrollView, tooltip: 'RowView：奖励行列表（自带虚拟列表 + Mask）' })
    rowList: VirtualScrollView = null!;

    @property({ type: Label, tooltip: 'PointLabel：当前积分' })
    pointLabel: Label = null!;

    @property({ type: Label, tooltip: 'Hint：提示行（离线 / 空配置 / 操作失败时替换掉页签名）' })
    hintLabel: Label = null!;

    @property({ type: Color, tooltip: '提示文字异常态颜色；正常态取 prefab Label 颜色' })
    hintErrorColor: Color = new Color(226, 88, 74, 255);

    private static readonly SHOW_PAGE_TAB_BAR = false;

    private repo: ISevenDayRepository = sevenDayRepository;
    private readonly hintIdleColor = new Color();
    private lastDataRevision = -1;
    private readonly coordinator = new SevenDaySessionCoordinator({
        repo: this.repo,
        caller: this,
        isAlive: () => this.isPopupOpen && this.isValid,
        frameTimeMs: () => game.totalTime,
        loadQualityFrames: () => loadQualityFrameMap(),
        loadIconFrame: (ref) => loadArt(ref.name, ref.root),
        showReward: (goods) => {
            FW.ShowReward(goods);
        },
        requestJump: (goto) => {
            requestMainJump(this, { goto });
        },
        showPageTabBar: SevenDayPage.SHOW_PAGE_TAB_BAR,
    });
    private readonly onRowActionIndex = (index: number): void => {
        this.coordinator.activateRow(index);
    };

    protected onInit(): void {
        this.hintIdleColor.set(this.hintLabel.color);
        this.coordinator.setViewListener((view) => this.renderView(view));
        this.closeButton.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.rowList.renderItemFn = (node, index) => this.renderRow(node, index);

        for (const tab of this.dayTabs) tab.node.on(Button.EventType.CLICK, this.onDayClick, this);
        for (const tab of this.pageTabs) tab.node.on(Button.EventType.CLICK, this.onPageTabClick, this);
        for (const box of this.boxes) box.boxButton.on(Button.EventType.CLICK, this.onBoxClick, this);
    }

    protected async onOpen(): Promise<void> {
        await this.coordinator.open();
    }

    setRepository(repository: ISevenDayRepository): void {
        this.repo = repository;
        this.coordinator.setRepository(repository);
    }

    protected update(_deltaTime: number): void {
        this.coordinator.tick();
    }

    onDestroy(): void {
        this.coordinator.dispose();
        super.onDestroy();
    }

    private renderView(view: ISevenDayViewState): void {
        this.timeLabel.string = view.timeText;
        this.setHint(view.hintText, view.hintError);
        if (view.dataRevision === this.lastDataRevision) return;
        this.lastDataRevision = view.dataRevision;
        this.tabBar.active = view.showTabBar;
        for (const tab of this.dayTabs) {
            const item = view.dayTabs[tab.day - 1];
            if (!item || item.hidden) {
                tab.hide();
                continue;
            }
            tab.node.active = true;
            tab.render(item.label, item.unlocked, item.selected, item.hasRedDot);
        }
        for (let index = 0; index < this.pageTabs.length; index++) {
            const tab = this.pageTabs[index];
            const item = view.pageTabs[index];
            if (!item || item.hidden) {
                tab.hide();
                continue;
            }
            tab.node.active = true;
            tab.render(item.typeName, item.selected, item.hasRedDot);
        }
        for (const box of this.boxes) {
            const item = view.boxes[box.slot];
            if (!item || item.hidden) {
                box.hide();
                continue;
            }
            box.node.active = true;
            box.render(item.need, item.progress, item.state, item.qualityFrame, item.iconFrame);
        }
        this.pointLabel.string = view.pointText;
        this.rowList.refreshList(view.rowCount);
    }

    private renderRow(node: Node, index: number): void {
        const view = node.getComponent(SevenDayRewardRow);
        view.setActionIndex(index);
        view.onAction = this.onRowActionIndex;
        const rowView = this.coordinator.rowViewAt(index);
        if (!rowView) {
            view.hide();
            return;
        }
        node.active = true;
        view.render(rowView);
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private onDayClick(button: Button): void {
        const tab = button.node.getComponent(SevenDayDayTab);
        if (!tab) return;
        this.coordinator.selectDay(tab.day);
    }

    private onPageTabClick(button: Button): void {
        const tab = button.node.getComponent(SevenDayPageTab);
        if (!tab) return;
        this.coordinator.selectPageTab(tab.typeName);
    }

    private onBoxClick(button: Button): void {
        const box = this.boxes.find((entry) => entry.boxButton === button.node);
        if (!box) return;
        this.coordinator.activateBox(box.slot);
    }

    private setHint(text: string, error: boolean = false): void {
        this.hintLabel.string = text;
        this.hintLabel.color = error ? this.hintErrorColor : this.hintIdleColor;
    }
}